"""Markdown tables from the results.json of scripts/e5_search.py (formatting only, no computation).

uv run python scripts/e5_search_report.py OUT/results.json
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path


def pct(x):
    return "–" if x is None else f"{x * 100:+.2f}".replace(".", ",")


def num(x, d=2):
    return "–" if x is None else f"{x:.{d}f}".replace(".", ",")


def p3(x):
    return "–" if x is None else (f"{x:.3f}".replace(".", ",") if x >= 0.001 else "<0,001")


def row(r):
    d, c = r["disc"], r["conf"]
    return (
        f"| {r['vid']} | {r['label']} | {r['horizon']} | {d['n']} | {pct(d['base']['mean_car'])} | "
        f"{pct(d['base']['mean_car_net'])} | {num(d['base']['t_bmp_kp'])} | {p3(r['q_long'])} | {p3(r['holm_long'])} | "
        f"{c['n']} | {pct(c['base']['mean_car_net'])} | {num(c['base']['t_bmp_kp'])} |"
    )


HEAD = (
    "| Varyant | Tanım | H | Keşif n | Keşif brüt % | Keşif net % | Keşif t | BH q | Holm p "
    "| 2024 n | 2024 net % | 2024 t |\n"
    "|---|---|---|---|---|---|---|---|---|---|---|---|"
)


def main(path: str) -> None:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    rows = data["rows"]
    print("META", json.dumps(data["meta"], ensure_ascii=False))
    print("\n## survivors long")
    print(HEAD)
    for r in rows:
        if r["long_survivor"]:
            print(row(r))
    print("\n## discovery passes long")
    print(HEAD)
    for r in rows:
        if r["long_disc"]:
            print(row(r))
    print("\n## near misses (positive disc net, not passing), by q then t")
    near = sorted(
        (
            r
            for r in rows
            if not r["long_disc"] and (r["disc"]["base"]["mean_car_net"] or 0) > 0 and r["disc"]["n"] >= 2
        ),
        key=lambda r: (r["q_long"], -(r["disc"]["base"]["t_bmp_kp"] or -99)),
    )
    print(HEAD)
    for r in near[:15]:
        print(row(r))
    print("\n## avoid")
    print(
        "| Varyant | Tanım | H | Keşif n | Keşif brüt % | Keşif brüt t | BH q (brüt) "
        "| 2024 n | 2024 brüt % | 2024 brüt t | Doğrulandı |"
    )
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    av = sorted((r for r in rows if r["avoid_disc"]), key=lambda r: r["q_gross"])
    for r in av:
        d, c = r["disc"], r["conf"]
        print(
            f"| {r['vid']} | {r['label']} | {r['horizon']} | {d['n']} | {pct(d['gross']['mean_car'])} | "
            f"{num(d['gross']['t_bmp_kp'])} | {p3(r['q_gross'])} | {c['n']} | {pct(c['gross']['mean_car'])} | "
            f"{num(c['gross']['t_bmp_kp'])} | {'evet' if r['avoid_survivor'] else 'hayır'} |"
        )
    print("\n## family summary")
    fam = defaultdict(lambda: [0, 0, 0, 0, 0])
    for r in rows:
        f = fam[r["family"]]
        f[0] += 1
        f[1] += r["disc"]["n"] >= 30
        f[2] += (r["disc"]["base"]["mean_car_net"] or 0) > 0 and r["disc"]["n"] >= 30
        f[3] += (
            (r["disc"]["base"]["t_bmp_kp"] or 0) >= 2
            and (r["disc"]["base"]["mean_car_net"] or 0) > 0
            and r["disc"]["n"] >= 30
        )
        f[4] += r["long_disc"]
    for k, v in fam.items():
        print(k, v)
    print("\n## all")
    print(HEAD)
    for r in rows:
        print(row(r))


if __name__ == "__main__":
    main(sys.argv[1])
