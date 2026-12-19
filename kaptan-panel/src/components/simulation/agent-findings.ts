import { NODE_LABELS, type Explain, type NodeName } from "@/lib/domain";
import { fmtInt, fmtPct, fmtTry } from "@/lib/format";
import { ROADS } from "./chart/chart-layout";
import { plainNote, type Finding } from "./agent-explain";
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

/** What one step did in this run and why, from the run document; null while its result has not arrived. */
export function findingOf(node: NodeName, e: Explain | null): Finding | null {
  if (!e) return null;
  switch (node) {
    case "route":
      if (!e.route) return null;
      return {
        did: `Haberi ${ROUTE_WORDS[e.route.route] ?? e.route.route} yoluna gönderdi.`,
        why: e.route.route === "llm"
          ? `KAP konusu “${e.disclosure.subject}” belirli bir türe uymuyor; türünü model tanıyacak.`
          : `KAP konusu “${e.disclosure.subject}”; bu tür haber bu yolun kurallarıyla ölçülür.`,
      };
    case "pre_gate":
      if (!e.pre_gate) return null;
      return e.pre_gate.passed
        ? { did: "Geçirdi.", why: "Şirket izlenen listede, borsa kısıtlaması yok, senin engel listende değil." }
        : { did: "Durdurdu; hiçbir model çağrılmadı.", why: plainNote(e.pre_gate.reasons[0] ?? "") ?? "İlk kontrollerden geçemedi." };
    case "guard":
      if (!e.guard) return null;
      return e.guard.quarantined
        ? { did: "Metni karantinaya aldı.", why: `Modeli kandırmaya çalışan talimat buldu (şüphe ${fmtPct(e.guard.injection_score, 0)}).` }
        : { did: "Metni temiz buldu.", why: `Şüphe puanı ${fmtPct(e.guard.injection_score, 0)}; sınır %90.` };
    case "classifier":
      if (!e.classifier) return null;
      return {
        did: `Haberi ${EVENT_WORDS[e.classifier.event_type] ?? e.classifier.event_type} olarak tanıdı (etkisi ${DIRECTION_WORDS[e.classifier.direction] ?? "belirsiz"}).`,
        why: clip(e.classifier.rationale_tr) || `Güveni ${fmtPct(e.classifier.confidence, 0)}.`,
      };
    case "reader":
      return e.reader ? { did: readerDid(e.reader), why: "Kurallar sözle değil, metindeki rakamlarla çalışır." } : null;
    case "materiality":
      return materialityFinding(e);
    case "evidence":
      return evidenceFinding(e);
    case "merge":
      if (!e.merged) return null;
      return e.merged.degraded
        ? { did: "Bulguları birleştirdi; bazı sonuçlar eksik.", why: "Eksik bulguyu kurallar temkinli sayar." }
        : { did: "Bulguları tek dosyada birleştirdi.", why: "Rakamlar kodla yeniden hesaplandı; bir modelin hesap hatası karara sızmaz." };
    case "skeptic":
      if (!e.skeptic) return null;
      return {
        did: e.skeptic.veto ? "Öneriye karşı çıktı." : e.skeptic.size_multiplier < 1 ? `Tutarı ${fmtPct(e.skeptic.size_multiplier, 0)}’e indirmeyi önerdi.` : "Ciddi bir itirazı olmadı.",
        why: clip(e.skeptic.strongest_counterargument_tr),
      };
    case "rule_engine": {
      if (!e.rule_decision) return null;
      const v = plainVerdict(e);
      return { did: v.headline, why: v.why };
    }
    case "compliance":
      return e.compliance ? { did: COMPLIANCE_WORDS[e.compliance.decision] ?? "Kontrol etti.", why: clip(e.compliance.summary_tr) } : null;
    case "risk_gate":
      return riskFinding(e);
    case "record":
      return { did: "Sonuç belgesini hazırladı.", why: "Simülasyonda hiçbir şey kaydedilmez; belge yalnızca bu sayfada." };
    default:
      return null;
  }
}

/** A model's sentence, cut to fit a hover note. */
function clip(text: string, max = 180): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

function readerDid(r: NonNullable<Explain["reader"]>): string {
  switch (r.kind) {
    case "E1":
      return `${fmtInt(r.transactions.length)} geri alım işlemi çıkardı${r.cumulative_capital_pct !== null ? ` (toplam sermayenin %${r.cumulative_capital_pct.toLocaleString("tr-TR")}’i)` : ""}.`;
    case "E2":
      return `${r.person_or_entity} adına ${fmtInt(r.trades.length)} işlem çıkardı (${r.direction === "buy" ? "alış" : r.direction === "sell" ? "satış" : "alış ve satış"}).`;
    case "E3": {
      const amount = r.amount_try_stated ?? (r.currency === "TRY" || r.currency === "TL" ? r.amount : null);
      const money = amount !== null ? fmtTry(amount) : r.amount_raw ? r.amount_raw : "tutar yazmıyor";
      return `İş: ${r.subject_tr}. Tutar: ${money}.`;
    }
    case "E4":
      return `${r.period} dönemi sonuçlarını çıkardı.`;
  }
}

function materialityFinding(e: Explain): Finding | null {
  const m = e.materiality;
  if (!m) return null;
  const against = DENOMINATOR_WORDS[m.denominator_kind];
  if (!against || !m.denominator) {
    return { did: "Kıyas yapmadı.", why: m.data_gaps.length ? `Veri yok: ${m.data_gaps.join(", ")}.` : "Bu haber türünde büyüklük kıyası gerekmiyor." };
  }
  return { did: `Haberi şirketin ${against} göre tarttı.`, why: `Kıyas: ${fmtTry(m.denominator.value)}. Küçük bir iş büyük bir şirketin hissesini oynatmaz.` };
}

function evidenceFinding(e: Explain): Finding | null {
  const c = e.evidence_card;
  if (!c) return null;
  const s = c.stats;
  if (s.n === 0) return { did: "Benzer olay bulamadı.", why: "Geçmiş örnek olmadan kurallar öneri çıkarmaz." };
  return {
    did: `Geçmişte ${fmtInt(s.n)} benzer olay buldu.`,
    why: `20 gün sonra hisselerin ${fmtPct(s.hit_rate_20d, 0)}’i yükselmişti (ortanca ${fmtPct(s.median_car_20d)}); kanıt ${STRENGTH_WORDS[c.strength] ?? c.strength}.`,
  };
}

function riskFinding(e: Explain): Finding | null {
  if (!e.risk_checks.length) return null;
  const stop = e.risk_checks.find((c) => c.outcome === "reject" || c.outcome === "hold");
  if (stop) return { did: "Durdurdu.", why: stop.detail_tr };
  const resize = e.risk_checks.find((c) => c.outcome === "resize");
  return resize ? { did: "Tutarı küçülttü.", why: resize.detail_tr } : { did: "Geçirdi.", why: "Tutar ve risk sınırları içinde." };
}

/** The steps this one handed the notice to in this run (its roads whose far end also ran), by name. */
export function nextNames(node: NodeName, ran: ReadonlySet<NodeName>): string[] {
  return ROADS.filter((r) => r.from === node && ran.has(r.to)).map((r) => NODE_LABELS[r.to].tr);
}
