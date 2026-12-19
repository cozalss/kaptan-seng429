import { NODE_LABELS, type Explain, type NodeName } from "@/lib/domain";
import { fmtInt, fmtPct, fmtTry } from "@/lib/format";
import { ROADS } from "./chart/chart-layout";
import { plainNote } from "./agent-explain";
import { plainVerdict } from "./plain-verdict";

/** Each route as the reader knows it. */
const ROUTE_WORDS: Readonly<Record<string, string>> = {
  E1: "Pay geri alımı (E1)",
  E2: "Yönetici / ortak işlemi (E2)",
  E3: "Yeni iş / ihale (E3)",
  E4: "Finansal rapor (E4)",
  llm: "genel yol (türünü model tanıyacak)",
};

const EVENT_WORDS: Readonly<Record<string, string>> = {
  E1: "pay geri alımı",
  E2: "yönetici / ortak işlemi",
  E3: "yeni iş / ihale",
  E4: "finansal rapor",
  FILTER: "işlem gerektirmeyen bir haber",
  IGNORE: "al-sat ile ilgisi olmayan bir haber",
};

const DIRECTION_WORDS: Readonly<Record<string, string>> = {
  positive: "olumlu",
  negative: "olumsuz",
  neutral: "nötr",
  unknown: "belirsiz",
};

const DENOMINATOR_WORDS: Readonly<Record<string, string>> = {
  annual_revenue: "yıllık gelirine",
  market_cap: "piyasa değerine",
  paid_in_capital: "sermayesine",
  free_float_mcap: "halka açık piyasa değerine",
};

const STRENGTH_WORDS: Readonly<Record<string, string>> = {
  strong: "güçlü",
  moderate: "orta",
  weak: "zayıf",
  insufficient: "yetersiz",
};

const COMPLIANCE_WORDS: Readonly<Record<string, string>> = {
  pass: "Uygun buldu.",
  escalate: "Emin olamadı; insan bakması gerektiğini söyledi.",
  veto: "Kurallara aykırı buldu ve öneriyi durdurdu.",
};

/** What one step found in this run, in a sentence; null while its result has not arrived. */
export function findingOf(node: NodeName, e: Explain | null): string | null {
  if (!e) return null;
  switch (node) {
    case "route":
      return e.route ? `Haberi ${ROUTE_WORDS[e.route.route] ?? e.route.route} yoluna gönderdi.` : null;
    case "pre_gate":
      if (!e.pre_gate) return null;
      return e.pre_gate.passed
        ? "Geçti: şirket izlenen listede, borsa kısıtlaması yok, senin engel listende değil."
        : `Durdurdu: ${plainNote(e.pre_gate.reasons[0] ?? "") ?? "ilk kontrollerden geçemedi."}`;
    case "guard":
      if (!e.guard) return null;
      return e.guard.quarantined
        ? "Metinde modeli kandırmaya çalışan talimat buldu; metni karantinaya aldı, kimse okumadı."
        : `Tehlikeli talimat bulmadı (şüphe puanı ${fmtPct(e.guard.injection_score, 0)}).`;
    case "classifier":
      if (!e.classifier) return null;
      return `Haberi ${EVENT_WORDS[e.classifier.event_type] ?? e.classifier.event_type} olarak tanıdı; etkisi ${DIRECTION_WORDS[e.classifier.direction] ?? "belirsiz"}. Güveni ${fmtPct(e.classifier.confidence, 0)}.`;
    case "reader":
      return e.reader ? readerFinding(e.reader) : null;
    case "materiality":
      return materialityFinding(e);
    case "evidence":
      return evidenceFinding(e);
    case "merge":
      if (!e.merged) return null;
      return e.merged.degraded
        ? "Bulguları birleştirdi; bazı ajanların sonucu eksik kaldı, kurallar bunu hesaba katar."
        : "Bütün bulguları tek dosyada birleştirdi, rakamları kodla yeniden hesapladı.";
    case "skeptic":
      if (!e.skeptic) return null;
      if (e.skeptic.veto) return `Karşı çıktı: ${e.skeptic.strongest_counterargument_tr}`;
      return `En güçlü karşı görüşü: ${e.skeptic.strongest_counterargument_tr}${e.skeptic.size_multiplier < 1 ? ` Tutarı ${fmtPct(e.skeptic.size_multiplier, 0)}’e indirmeyi önerdi.` : ""}`;
    case "rule_engine":
      if (!e.rule_decision) return null;
      return `Karar: ${plainVerdict(e).headline} ${plainVerdict(e).why}`;
    case "compliance":
      return e.compliance ? `${COMPLIANCE_WORDS[e.compliance.decision] ?? ""} ${e.compliance.summary_tr}`.trim() : null;
    case "risk_gate":
      return riskFinding(e);
    case "record":
      return `Sonuç belgesi hazırlandı: ${plainVerdict(e).headline}`;
    default:
      return null;
  }
}

function readerFinding(r: NonNullable<Explain["reader"]>): string {
  switch (r.kind) {
    case "E1": {
      const n = r.transactions.length;
      return `Metinden ${fmtInt(n)} geri alım işlemi çıkardı${r.cumulative_capital_pct !== null ? `; toplam geri alım sermayenin %${r.cumulative_capital_pct.toLocaleString("tr-TR")}’i` : ""}.`;
    }
    case "E2":
      return `Metinden ${r.person_or_entity} adına ${fmtInt(r.trades.length)} işlem çıkardı (${r.direction === "buy" ? "alış" : r.direction === "sell" ? "satış" : "alış ve satış"}).`;
    case "E3": {
      const amount = r.amount_try_stated ?? (r.currency === "TRY" || r.currency === "TL" ? r.amount : null);
      const money = amount !== null ? fmtTry(amount) : r.amount_raw ? r.amount_raw : "tutar yazmıyor";
      return `İşin konusu: ${r.subject_tr}. Tutar: ${money}${r.counterparty_name ? `; karşı taraf: ${r.counterparty_name}` : ""}.`;
    }
    case "E4":
      return `Metinden ${r.period} dönemi finansal sonuçlarını çıkardı.`;
  }
}

function materialityFinding(e: Explain): string | null {
  const m = e.materiality;
  if (!m) return null;
  const against = DENOMINATOR_WORDS[m.denominator_kind];
  if (!against || !m.denominator) return m.data_gaps.length ? `Kıyas için veri bulamadı (${m.data_gaps.join(", ")}).` : "Kıyas için bir büyüklük gerekmedi.";
  return `Haberi şirketin ${against} göre tarttı (${fmtTry(m.denominator.value)}).${m.data_gaps.length ? ` Eksik veri: ${m.data_gaps.join(", ")}.` : ""}`;
}

function evidenceFinding(e: Explain): string | null {
  const c = e.evidence_card;
  if (!c) return null;
  const s = c.stats;
  if (s.n === 0) return "Geçmişte benzer olay bulamadı.";
  return `Geçmişte ${fmtInt(s.n)} benzer olay buldu: 20 gün sonra hisselerin ${fmtPct(s.hit_rate_20d, 0)}’i yükselmişti (ortanca getiri ${fmtPct(s.median_car_20d)}). Kanıt gücü: ${STRENGTH_WORDS[c.strength] ?? c.strength}.`;
}

function riskFinding(e: Explain): string | null {
  if (!e.risk_checks.length) return null;
  const stop = e.risk_checks.find((c) => c.outcome === "reject" || c.outcome === "hold");
  if (stop) return `Durdurdu: ${stop.detail_tr}`;
  const resize = e.risk_checks.find((c) => c.outcome === "resize");
  return resize ? `Tutarı küçülttü: ${resize.detail_tr}` : "Tutar ve risk sınırları içinde.";
}

/** The steps this one handed the notice to in this run (its roads whose far end also ran), by name. */
export function nextNames(node: NodeName, ran: ReadonlySet<NodeName>): string[] {
  return ROADS.filter((r) => r.from === node && ran.has(r.to)).map((r) => NODE_LABELS[r.to].tr);
}
