import type { Explain, RuleTraceEntry } from "@/lib/domain";
import { notUnderstood } from "./stages";

/**
 * The decision for someone who has never heard of KAP, rules or models: what KAPtan did, why, and what it means for
 * their money, each in one everyday sentence. Read only from the run's own document; the technical reasons stay in
 * the details below it.
 */
export interface PlainVerdict {
  /** What KAPtan did, as one sentence with KAPtan as its subject. */
  headline: string;
  /** Why, in one short everyday sentence. */
  why: string;
  /** What it means for the person's money. */
  money: string;
}

const ANALYST_EVENTS = new Set(["E1", "E2", "E3", "E4"]);
/** A rule's own sentence is shown as it is only when it is this short; a longer one is summed up. */
const SHORT = 80;

const UNTOUCHED = "Hiçbir şey alınmadı ya da satılmadı. Paran olduğu gibi duruyor.";

/** The pre-gate's reason code ("R03_UNIVERSE: …") as the plain fact behind it. */
export const PRE_GATE: Readonly<Record<string, string>> = {
  R03: "Bu şirket, KAPtan’ın izlediği şirketler arasında değil.",
  R04: "Borsa bu hisseye şu an kısıtlama koymuş.",
  R13: "Bu şirketi kendi engel listene eklemişsin.",
};

/** What a rule that did not pass means, in everyday words (backend kaptan.rules: engine, events, late). */
const RULE_WORDS: Readonly<Record<string, string>> = {
  "E1.execution": "Şirket kendi hissesini gerçekten geri almamış",
  "E1.capital_10d": "Şirketin geri aldığı hisse miktarı çok az",
  "E1.no_recent_sale": "Kısa süre önce şirketin içinden biri hisse satmış",
  "E2.open_market": "Hisse borsadan alınmamış",
  "E2.insider_role": "Hisseyi alan kişi şirketin yöneticisi ya da büyük ortağı değil",
  "E2.min_value": "Alınan hissenin tutarı çok küçük",
  "E3.binding": "Anlaşma henüz kesinleşmemiş",
  "E3.amount_in_text": "Duyuruda anlaşmanın tutarı yazmıyor",
  "E3.materiality": "Şirketin aldığı iş, şirketin büyüklüğüne göre çok küçük",
  "E3.not_related_party": "Anlaşma şirketin kendi grubundan bir şirketle yapılmış",
  "E3.not_renewal": "Bu yeni bir iş değil, eski bir anlaşmanın yenilenmesi",
  "E4.sue": "Şirketin kârı beklenenden yeterince iyi değil",
  "E4.ret10d": "Hisse son 10 günde zaten çok yükselmiş",
  "E4.cfo_quality": "Şirketin kârının arkasında yeterince nakit yok",
  "EDGE.edge_cost": "Beklenen kazanç, alım-satım masraflarını karşılamaya yetmiyor",
  "EVIDENCE.n_min": "Geçmişte buna benzeyen yeterince örnek yok",
  "LEAK.ret5d": "Hisse haberden önce zaten çok yükselmiş; haber önceden duyulmuş olabilir",
  "LATE.price_ran": "Hisse haberden sonra çoktan yükselmiş; artık geç",
  "AVOID.not_event": "Bu duyuru, hisse fiyatını etkileyecek türden bir haber değil",
  "AVOID.list": "Bu hisseyi kaçınma listene eklemişsin",
};

/** "≥ %5 yıllık gelir" → "en az %5 yıllık gelir olmalıydı": what the rule looked for, said as a person says it. */
function needed(threshold: string): string {
  const t = threshold.trim();
  if (/^(≥|>)/.test(t)) return `en az ${t.replace(/^(≥|>)\s*/, "")} olmalıydı`;
  if (/^(≤|<)/.test(t)) return `en çok ${t.replace(/^(≤|<)\s*/, "")} olmalıydı`;
  return `aranan: ${t}`;
}

/** The first rule that did not pass, as a sentence with what was found and what was looked for. */
function ruleWords(t: RuleTraceEntry | undefined): string | null {
  if (!t) return null;
  const base = RULE_WORDS[t.rule];
  if (!base) return short(t.detail_tr);
  const found = t.observed && t.threshold ? ` (bulunan ${t.observed}; ${needed(t.threshold)})` : "";
  return `${base}${found}.`;
}

function short(text: string | null | undefined): string | null {
  const t = text?.replace(/^[A-Z][A-Z0-9_]*:\s*/, "").trim();
  if (!t || t.length > SHORT) return null;
  const s = t.charAt(0).toLocaleUpperCase("tr-TR") + t.slice(1);
  return /[.!?…]$/.test(s) ? s : `${s}.`;
}

export function plainVerdict(e: Explain): PlainVerdict {
  if (notUnderstood(e)) return { headline: "KAPtan bu metinde bir haber bulamadı.", why: "Metinde okunacak bir şirket haberi yoktu.", money: UNTOUCHED };
  switch (e.run.outcome) {
    case "PROPOSE": {
      const sell = e.approval?.side === "sell";
      return {
        headline: sell ? "KAPtan bu hisseyi satmayı önerdi." : "KAPtan bu hisseyi almayı önerdi.",
        why: sell ? "Haber hisse için kötü; KAPtan’ın bütün kuralları ve para sınırları satışa izin verdi." : "Haber hisse için iyi; KAPtan’ın bütün kuralları ve para sınırları alıma izin verdi.",
        money: `Bu bir deneme: hiçbir şey ${sell ? "satılmadı" : "alınmadı"}. Gerçekte önce sana sorulurdu; sen onaylamadan tek kuruş harcanmaz.`,
      };
    }
    case "PREGATE_VETO": {
      const code = e.pre_gate?.reasons[0]?.slice(0, 3) ?? "";
      return { headline: "KAPtan bu habere hiç bakmadı.", why: PRE_GATE[code] ?? "Haber, ilk kontrollerden geçemedi.", money: UNTOUCHED };
    }
    case "QUARANTINED":
      return { headline: "KAPtan bu metni tehlikeli buldu ve okumadı.", why: "Metinde, yapay zekâyı kandırmaya çalışan gizli bir komut vardı.", money: UNTOUCHED };
    case "NO_TRADE": {
      if (e.classifier && !ANALYST_EVENTS.has(e.classifier.event_type)) return { headline: "KAPtan bu haberle hiçbir şey yapmadı.", why: "Bu duyuru, hisse fiyatını etkileyecek türden bir haber değil.", money: UNTOUCHED };
      const failed = e.rule_decision?.trace.find((t) => !t.passed);
      return { headline: "KAPtan bu haberle hiçbir şey yapmadı.", why: ruleWords(failed) ?? "Haber, alım-satım için yeterince güçlü değil.", money: UNTOUCHED };
    }
    case "HOLD":
      return { headline: "KAPtan karar veremedi.", why: "Karar vermek için gereken bilgilerden biri eksik kaldı.", money: UNTOUCHED };
    default:
      return { headline: "KAPtan bir karara varamadı.", why: "Çalıştırma yarıda kaldı.", money: UNTOUCHED };
  }
}
