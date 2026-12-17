"""LLM reading of E3/E4 disclosure TEXT, pre-2025 only (docs/proje/metin-sinyali.md). Research, not the live path.

    uv run python scripts/text_score.py sample  --data DIR --out DIR            # fixed-seed sample → ids.txt
    uv run python scripts/text_score.py score   --work DIR [--budget-usd 1.0]   # DeepSeek, as texts arrive
    uv run python scripts/text_score.py analyze --data DIR --work DIR           # once, after >= 95 % scored

- sample: all E3 cluster heads (10-session clustering of `kaptan.evidence.study.cluster`, priced ticker,
  2022-01-01..2024-12-31) + a random E4 cluster-head sample stratified by year (seed 429, E4_PER_YEAR each).
- score: reads the texts of the sample from the live DB (read-only psql), keeps the most informative
  TEXT_CHARS characters, asks DeepSeek for a tiny JSON at temperature 0 and appends it to scores.jsonl keyed by
  disclosure index (reruns are free). Its own budget file (spend.json), hard stop at --budget-usd; the live
  system's daily caps and Redis counters are never touched. The key is read from the stopped archive
  container's environment at runtime and never printed or written. The model sees only the text.
- analyze: the variants of the doc (pre-registered, sha256 recorded) measured with e5_search's holdout code:
  beta_only CAR, event_cost, BMP-KP t, BH over all variants in discovery; 2024 confirms with no re-tuning.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import subprocess
import sys
import time
from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Final

import httpx

from e5_search import (
    PERIODS,
    SEAL,
    Data,
    Notice,
    is_type,
    judge,
    measure,
    to_event,
)
from kaptan.evidence.study import cluster
from kaptan.prices.calendar import IST, CalendarRangeError

SEED: Final = 429
E4_PER_YEAR: Final = 417
LO: Final = datetime(2022, 1, 1, tzinfo=IST)
TEXT_CHARS: Final = 1500
BASE_URL: Final = "https://api.deepseek.com"
#: USD per 1M tokens, the peak prices of config/models.yaml (off-peak is half): spend is never under-counted.
PRICE: Final = {"hit": 0.006, "miss": 0.30, "out": 1.20}
CONTAINER: Final = "kaptan-history-2"
PG: Final = ("docker", "exec", "-i", "kaptan-stack-postgres-1", "psql", "-U", "kaptan_owner", "-d", "kaptan")
MAX_OUT_TOKENS: Final = 120
POLL_S: Final = 120.0

SYSTEM: Final = (
    "Bir Borsa İstanbul şirketinin KAP açıklamasını okuyan bir analistsin. Yalnızca verilen metne bak; "
    "fiyat, tarih sonrası bilgi veya dış bilgi kullanma. Yanıtın SADECE şu JSON olsun:\n"
    '{"d": yön -2..2 (hissedar için haberin sürprizi: -2 çok olumsuz, 0 nötr, 2 çok olumlu), '
    '"m": önem 0..3 (şirket büyüklüğüne göre etkisi), "s": beklentiye göre sürpriz -2..2 ya da null, '
    '"np": [bu dönem net kâr, geçen yıl aynı dönem net kâr] TL (yalnızca finansal raporda ve metinde varsa; '
    'yoksa null), "o": tek satır Türkçe özet (en çok 12 kelime)}'
)


# ── sample ────────────────────────────────────────────────────────────────────────────────────────


def heads(data: Data, code: str) -> list[Notice]:
    """Cluster heads (first notice of each company's 10-session cluster) of a type, priced, 2022-2024."""
    cands = [n for n in data.notices if LO <= n.published_at < SEAL and is_type(n, code) and data.has_prices(n.ticker)]
    by_ref = {f"evt:kap:{n.idx}": n for n in cands}
    events = []
    for n in cands:
        try:
            events.append(to_event(n, None))
        except CalendarRangeError:
            continue
    try:
        kept = cluster(events)
    except CalendarRangeError:  # pragma: no cover - defensive
        kept = events
    return [by_ref[e.ref_id] for e in kept]


def make_sample(data: Data) -> dict[str, Any]:
    e3 = heads(data, "E3")
    e4 = heads(data, "E4")
    rng = random.Random(SEED)  # noqa: S311 - a reproducible sample, not a secret
    by_year: dict[int, list[Notice]] = defaultdict(list)
    for n in e4:
        by_year[n.published_at.astimezone(IST).year].append(n)
    e4_pick: list[Notice] = []
    for y in sorted(by_year):
        pool = sorted(by_year[y], key=lambda n: n.idx)
        e4_pick += rng.sample(pool, min(E4_PER_YEAR, len(pool)))
    return {
        "seed": SEED,
        "e4_per_year": E4_PER_YEAR,
        "e3_heads": len(e3),
        "e4_heads": len(e4),
        "e4_heads_by_year": {y: len(v) for y, v in sorted(by_year.items())},
        "E4": sorted(n.idx for n in e4_pick),
        "E3": sorted(n.idx for n in e3),
    }


def cmd_sample(data_dir: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    s = make_sample(Data(data_dir))
    (out / "sample.json").write_text(json.dumps(s, indent=1), encoding="utf-8")
    (out / "ids.txt").write_text("\n".join(str(i) for i in [*s["E4"], *s["E3"]]) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in s.items() if k not in ("E3", "E4")}), "E3", len(s["E3"]), "E4", len(s["E4"]))


# ── text → prompt ─────────────────────────────────────────────────────────────────────────────────

_BOILER: Final = re.compile(
    r"(Yukarıdaki açıklamalar|Açıklamalarımız|Sorumluluk Beyanı|SORUMLULUK BEYANI|Bu açıklama|"
    r"Özel Durumlar Tebliği|işbu açıklama|yatırımcılarımızın bilgisine)",
    re.I,
)
_PNL_KEYS: Final = re.compile(
    r"^(Hasılat|Satış Gelirleri|BRÜT K[AÂ]R|ESAS FAAL[İI]YET K[AÂ]R|.*VERG[İI] ÖNCES[İI]|.*D[ÖO]NEM K[AÂ]RI|"
    r"NET D[ÖO]NEM K[AÂ]RI|Ana Ortaklık Payları|Faiz Gelirleri|NET FA[İI]Z GEL[İI]R|Net Ücret ve Komisyon)",
    re.I,
)
_PNL_START: Final = re.compile(r"K[AÂ]R VEYA ZARAR (KISMI|TABLOSU)", re.I)
_PNL_END: Final = re.compile(r"D[İI]ĞER KAPSAMLI GEL[İI]R", re.I)


def compact(text: str) -> str:
    """Whitespace squeezed, lines without a word dropped."""
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln and re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]{3}", ln))


def e4_lines(text: str) -> str:
    """Header (company, period, consolidated, audit verdict) + the key income-statement lines."""
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]
    head = lines[:6] + [ln for ln in lines[:80] if ln.startswith(("Denetim Sonucu", "Sunum Para Birimi"))][:2]
    start = next((i for i, ln in enumerate(lines) if _PNL_START.search(ln)), None)
    body: list[str] = []
    if start is not None:
        for ln in lines[start + 1 : start + 150]:
            if _PNL_END.search(ln):
                break
            if _PNL_KEYS.search(ln) and re.search(r"\d", ln):
                body.append(ln)
    if not body:
        body = [ln for ln in lines if _PNL_KEYS.search(ln) and re.search(r"\d", ln)][:12]
    cols = "Sütunlar: [dipnot no] Cari Dönem, Önceki Dönem (geçen yıl aynı dönem), varsa Cari 3 Ay, Önceki 3 Ay"
    return "\n".join([*head, "Kâr veya zarar tablosu:", cols, *dict.fromkeys(body)])


def informative(text: str, kind: str, limit: int = TEXT_CHARS) -> str:
    """E3: the body without the closing boilerplate. E4: header + key income-statement lines."""
    if kind == "E4":
        return e4_lines(text)[:limit]
    body = compact(text)
    m = _BOILER.search(body, 200)
    if m:
        body = body[: m.start()]
    return body[:limit]


# ── scoring ───────────────────────────────────────────────────────────────────────────────────────


def model_name() -> str:
    """The DeepSeek model of config/models.yaml (the repo's own choice)."""
    import yaml

    cfg = yaml.safe_load((Path(__file__).resolve().parents[1] / "config" / "models.yaml").read_text(encoding="utf-8"))
    return str(cfg["providers"]["deepseek"]["model"])


def api_key() -> str:
    """DEEPSEEK_API_KEY of the archive container's environment; never printed."""
    out = subprocess.run(
        ["docker", "inspect", CONTAINER, "--format", "{{json .Config.Env}}"], capture_output=True, check=True, text=True
    )
    for kv in json.loads(out.stdout):
        k, _, v = kv.partition("=")
        if k == "DEEPSEEK_API_KEY" and v:
            return v
    raise SystemExit("no DEEPSEEK_API_KEY in the container environment")


def fetch_texts(ids: Sequence[int]) -> dict[int, str]:
    """Read-only: the Turkish texts of these notices that exist now."""
    if not ids:
        return {}
    arr = ",".join(str(int(i)) for i in ids)
    sql = (
        "\\copy (select disclosure_index, body from core.disclosure_texts where lang='tr' "  # noqa: S608 - int() ids only, read-only
        f"and disclosure_index = any(array[{arr}]::bigint[])) to stdout with csv"
    )
    out = subprocess.run([*PG, "-v", "ON_ERROR_STOP=1", "-c", sql], capture_output=True, check=True)
    import csv
    import io

    rows = csv.reader(io.StringIO(out.stdout.decode("utf-8")))
    return {int(r[0]): r[1] for r in rows}


def cost(usage: Mapping[str, Any]) -> float:
    hit = int(usage.get("prompt_cache_hit_tokens") or 0)
    prompt = int(usage.get("prompt_tokens") or 0)
    miss = int(usage.get("prompt_cache_miss_tokens") or max(prompt - hit, 0))
    out = int(usage.get("completion_tokens") or 0)
    return (hit * PRICE["hit"] + miss * PRICE["miss"] + out * PRICE["out"]) / 1e6


def parse_answer(raw: str) -> dict[str, Any]:
    m = re.search(r"\{.*\}", raw, re.S)
    doc = json.loads(m.group(0) if m else raw)

    def clamp(v: Any, lo: int, hi: int) -> int | None:
        try:
            return max(lo, min(hi, round(float(v))))
        except (TypeError, ValueError):
            return None

    np_ = doc.get("np")
    pair = None
    if isinstance(np_, list) and len(np_) == 2:
        try:
            pair = [float(np_[0]), float(np_[1])]
        except (TypeError, ValueError):
            pair = None
    return {
        "direction": clamp(doc.get("d"), -2, 2),
        "magnitude": clamp(doc.get("m"), 0, 3),
        "surprise": clamp(doc.get("s"), -2, 2),
        "net_profit": pair,
        "one_line_tr": str(doc.get("o") or "")[:200],
    }


@dataclass
class Spend:
    path: Path
    usd: float = 0.0
    calls: int = 0
    tokens_in: int = 0
    tokens_out: int = 0

    @classmethod
    def load(cls, path: Path) -> Spend:
        if path.exists():
            d = json.loads(path.read_text(encoding="utf-8"))
            return cls(path, d["usd"], d["calls"], d["tokens_in"], d["tokens_out"])
        return cls(path)

    def add(self, usage: Mapping[str, Any]) -> None:
        self.usd += cost(usage)
        self.calls += 1
        self.tokens_in += int(usage.get("prompt_tokens") or 0)
        self.tokens_out += int(usage.get("completion_tokens") or 0)
        self.path.write_text(
            json.dumps(
                {"usd": self.usd, "calls": self.calls, "tokens_in": self.tokens_in, "tokens_out": self.tokens_out}
            ),
            encoding="utf-8",
        )


def load_cache(path: Path) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                d = json.loads(line)
                out[int(d["idx"])] = d
    return out


def score_one(client: httpx.Client, model: str, kind: str, text: str, spend: Spend) -> dict[str, Any]:
    """One call; every billed answer is counted before it is parsed (a bad answer is not retried)."""
    kind_tr = "Finansal rapor (E4)" if kind == "E4" else "Önemli olay açıklaması (E3: yeni iş ilişkisi / ihale)"
    body = {
        "model": model,
        "temperature": 0,
        "max_tokens": MAX_OUT_TOKENS,
        "thinking": {"type": "disabled"},  # deepseek-flash reasons by default; the tiny JSON needs none
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": f"Tür: {kind_tr}\nMetin:\n{text}"},
        ],
    }
    for attempt in range(4):
        try:
            r = client.post(f"{BASE_URL}/chat/completions", json=body)
        except httpx.TransportError as exc:
            if attempt == 3:
                raise RuntimeError(f"DeepSeek unreachable: {type(exc).__name__}") from exc
            time.sleep(5 * (attempt + 1))
            continue
        if r.status_code in (429, 500, 502, 503):
            time.sleep(5 * (attempt + 1))
            continue
        r.raise_for_status()
        doc = r.json()
        spend.add(doc.get("usage") or {})
        return parse_answer(doc["choices"][0]["message"]["content"] or "")
    raise RuntimeError("DeepSeek kept refusing")


def cmd_score(work: Path, budget: float, once: bool, only: str | None) -> None:
    sample = json.loads((work / "sample.json").read_text(encoding="utf-8"))
    kinds = {i: "E4" for i in sample["E4"]} | {i: "E3" for i in sample["E3"]}
    if only is not None:
        kinds = {i: k for i, k in kinds.items() if k == only}
    cache_path, spend = work / "scores.jsonl", Spend.load(work / "spend.json")
    cache = load_cache(cache_path)
    key, model = api_key(), model_name()
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    with httpx.Client(headers=headers, timeout=60) as client, cache_path.open("a", encoding="utf-8") as sink:
        while True:
            todo = [i for i in kinds if i not in cache]
            texts = fetch_texts(todo)
            for idx, text in texts.items():
                if spend.usd >= budget:
                    print(f"BUDGET STOP at ${spend.usd:.4f} ({spend.calls} calls)", flush=True)
                    return
                prompt = informative(text, kinds[idx])
                try:
                    ans = score_one(client, model, kinds[idx], prompt, spend)
                except (RuntimeError, httpx.HTTPStatusError, ValueError, KeyError) as exc:
                    print(f"{idx}: {type(exc).__name__}", flush=True)
                    continue
                row = {"idx": idx, "kind": kinds[idx], "chars": len(prompt), **ans}
                cache[idx] = row
                sink.write(json.dumps(row, ensure_ascii=False) + "\n")
                sink.flush()
            left = len(kinds) - len(cache)
            stamp = time.strftime("%H:%M:%S")
            print(f"{stamp} scored {len(cache)}/{len(kinds)} · ${spend.usd:.4f} · {spend.calls} calls", flush=True)
            if left == 0 or once:
                return
            time.sleep(POLL_S)


# ── analysis (pre-registered in docs/proje/metin-sinyali.md) ──────────────────────────────────────

Rule = Callable[[dict[str, Any]], bool]


def _growth_pos(s: dict[str, Any]) -> bool:
    np_ = s.get("net_profit")
    return bool(np_) and np_[0] > 0 and np_[0] > np_[1]


RULES: Final[dict[str, tuple[str, str, Rule]]] = {
    "T01": ("E4", "yön = +2", lambda s: s["direction"] == 2),
    "T02": (
        "E4",
        "yön ≤ −1 (kötü haber; kaçınma tarafı)",
        lambda s: s["direction"] is not None and s["direction"] <= -1,
    ),
    "T03": ("E4", "net kâr > 0 ve geçen yılın aynı döneminden büyük", _growth_pos),
    "T04": ("E3", "önem ≥ 2 ve yön ≥ +1", lambda s: (s["magnitude"] or 0) >= 2 and (s["direction"] or 0) >= 1),
    "T05": ("E3", "önem = 3 ve yön ≥ +1", lambda s: s["magnitude"] == 3 and (s["direction"] or 0) >= 1),
}
HORIZONS: Final = (5, 20)


def variants() -> list[tuple[str, str, str, int, Rule]]:
    return [(f"{rid}-H{h}", kind, label, h, rule) for rid, (kind, label, rule) in RULES.items() for h in HORIZONS]


def cmd_analyze(data_dir: Path, work: Path, min_cover: float) -> None:
    sample = json.loads((work / "sample.json").read_text(encoding="utf-8"))
    cache = load_cache(work / "scores.jsonl")
    total = len(sample["E3"]) + len(sample["E4"])
    cover = len(cache) / total
    if cover < min_cover:
        raise SystemExit(f"only {cover:.1%} of the sample is scored; the analysis needs {min_cover:.0%}")
    data = Data(data_dir)
    by_idx = {n.idx: n for n in data.notices}
    excluded = {k: data.excluded(PERIODS[k][1]) for k in PERIODS}
    rows = []
    for vid, kind, label, h, rule in variants():
        out: dict[str, Any] = {"vid": vid, "family": kind, "label": label, "horizon": h}
        for period, (lo, hi) in PERIODS.items():
            events = [
                to_event(by_idx[i], None)
                for i in sample[kind]
                if i in cache and i in by_idx and lo <= by_idx[i].published_at < hi and rule(cache[i])
            ]
            out[period] = measure(data, events, h, hi, excluded[period])
        rows.append(out)
    judged = judge(rows)
    meta = {
        "variants": len(rows),
        "scored": len(cache),
        "sample": total,
        "script_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    }
    (work / "results.json").write_text(
        json.dumps({"meta": meta, "rows": judged}, ensure_ascii=False, indent=1, default=str), encoding="utf-8"
    )
    print(json.dumps(meta))
    for r in judged:
        d, c = r["disc"], r["conf"]
        print(
            f"{r['vid']:8} disc n={d['n']:4} net={d['base']['mean_car_net']} t={d['base']['t_bmp_kp']} "
            f"q={r['q_long']:.3f} | conf n={c['n']:4} net={c['base']['mean_car_net']} t={c['base']['t_bmp_kp']} "
            f"| survivor={r['long_survivor']} avoid={r['avoid_survivor']}"
        )


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sample")
    s.add_argument("--data", type=Path, required=True)
    s.add_argument("--out", type=Path, required=True)
    sc = sub.add_parser("score")
    sc.add_argument("--work", type=Path, required=True)
    sc.add_argument("--budget-usd", type=float, default=1.0)
    sc.add_argument("--once", action="store_true")
    sc.add_argument("--only", choices=("E3", "E4"), default=None)
    a = sub.add_parser("analyze")
    a.add_argument("--data", type=Path, required=True)
    a.add_argument("--work", type=Path, required=True)
    a.add_argument("--min-cover", type=float, default=0.95)
    args = p.parse_args(argv)
    if args.cmd == "sample":
        cmd_sample(args.data, args.out)
    elif args.cmd == "score":
        cmd_score(args.work, args.budget_usd, args.once, args.only)
    else:
        cmd_analyze(args.data, args.work, args.min_cover)
    return 0


if __name__ == "__main__":
    sys.exit(main())
