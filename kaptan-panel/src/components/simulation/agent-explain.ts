import type { NodeName } from "@/lib/domain";
import { PRE_GATE } from "./plain-verdict";

/** A card's hover note, short: what the step did in this run, why, and where the notice went (null: nothing to add). */
export interface AgentExplain {
  readonly did: string;
  readonly why: string;
  readonly next: string | null;
}

/** What one step did in this run and the reason behind it (agent-findings.ts). */
export interface Finding {
  readonly did: string;
  readonly why: string;
}

export type ExplainState = "done" | "failed" | "waiting" | "skipped" | "pending" | "awaited" | "notrun";

/** Plain words for each step of the graph: what it does and why the system has it. */
const ROLE: Readonly<Record<NodeName, { what: string; why: string }>> = {
  route: {
    what: "Bildirimin konusuna bakıp hangi kural yoluna gideceğini seçer (pay geri alımı, yönetici işlemi, yeni iş, finansal sonuç…).",
    why: "Her haber türü farklı kurallarla değerlendirilir; yanlış yola giren haber yanlış ölçülür.",
  },
  pre_gate: {
    what: "Şirketin KAPtan’ın izlediği listede olup olmadığına, borsanın hisseye kısıtlama koyup koymadığına ve senin engel listene bakar.",
    why: "Bakılmaması gereken bir haber için model çağırıp para harcamamak için en başta durur.",
  },
  guard: {
    what: "Metinde modeli kandırmaya çalışan gizli talimatlar ya da tuhaf içerik var mı diye tarar.",
    why: "Kötü niyetli bir metin modelleri yanlış yönlendiremesin diye okumadan önce kontrol edilir.",
  },
  classifier: {
    what: "Haberin türünü tanır. Konu başlığı yeterince açıksa model hiç çağrılmaz.",
    why: "Sonraki ajanlar haberin ne tür olduğunu bilerek okur.",
  },
  reader: {
    what: "Metinden tutarları, tarihleri, karşı tarafı ve rakamları çıkarır.",
    why: "Kurallar sözle değil rakamla çalışır; rakamlar metnin kendisinden alınmalı.",
  },
  materiality: {
    what: "Haberin şirketin büyüklüğüne göre ne kadar önemli olduğunu tartar (örneğin işin tutarı yıllık gelirin yüzde kaçı).",
    why: "Küçük bir iş, büyük bir şirketin hissesini oynatmaz.",
  },
  evidence: {
    what: "Geçmişte benzer haberlerden sonra hisselerin ne yaptığını arşivden bulur.",
    why: "Bir öneri ancak geçmişte benzer olaylar yeterince sık ve tutarlı sonuç verdiyse anlamlıdır.",
  },
  merge: {
    what: "Ajanların bulgularını tek dosyada toplar ve rakamları kodla yeniden hesaplar.",
    why: "Bir modelin yanlış hesabı karara sızmasın diye sayılar kodla doğrulanır.",
  },
  skeptic: {
    what: "Bulgulara karşı görüş arar: neyin yanlış olabileceğini, neyin eksik kaldığını sorar.",
    why: "Tek bir bakış açısının aşırı iyimserliğini dengeler.",
  },
  rule_engine: {
    what: "Sabit kuralları uygular: eşikler, beklenen kazancın işlem maliyetinden yeterince büyük olması, yeterli sayıda benzer geçmiş olay.",
    why: "Kararı model değil, önceden yazılmış kurallar verir; aynı haber her zaman aynı sonucu alır.",
  },
  compliance: {
    what: "Önerinin SPK kurallarına ve piyasa düzenlemelerine uygun olup olmadığına bakar.",
    why: "Kurallara aykırı bir öneri sana hiç gösterilmemeli.",
  },
  risk_gate: {
    what: "Tutarı ve risk sınırlarını kontrol eder: tek işlemde ne kadar risk alındığı, toplam sınırlar.",
    why: "İyi görünen bir öneri bile paranın fazlasını riske atmamalı.",
  },
  request_approval: {
    what: "Öneriyi sana sunmak için bir onay talebi açar.",
    why: "Hiçbir şey sen onaylamadan olmaz.",
  },
  approval: {
    what: "Öneriyi sen onaylarsın ya da geçersin.",
    why: "Son söz her zaman sende; KAPtan kendi başına işlem yapmaz. Simülasyonda sana sorulmaz.",
  },
  execute: {
    what: "Onaylanan öneri için emir fişi hazırlar; para çekmez, emri sen kendi aracı kurumundan girersin.",
    why: "Otomatik işlem yok: KAPtan yalnızca ne yapılacağını yazar.",
  },
  record: {
    what: "Kararı ve gerekçesini tek bir belgede toplar.",
    why: "Her kararın nedenini sonradan okuyabilmen için. Simülasyonda hiçbir şey kaydedilmez.",
  },
  filter_action: {
    what: "Haber işlem gerektirmiyorsa dosyayı burada kapatır.",
    why: "İşlem gerektirmeyen bir haber kurallara gönderilmez.",
  },
};

/** A step that did not finish: what to say instead of a finding. */
const NOT_DONE: Readonly<Record<Exclude<ExplainState, "done">, Finding>> = {
  failed: { did: "Tamamlanamadı.", why: "Bir hata oldu; bildirim sonraki adımlara geçmedi." },
  waiting: { did: "Onay aşamasına geldi.", why: "Gerçek sistemde burada senin onayın beklenirdi; simülasyonda sorulmaz." },
  skipped: { did: "Gerekmedi.", why: "Bu bildirim için bu adım atlandı; yol devam etti." },
  pending: { did: "Sırada.", why: "Önceki adımlar bitince çalışacak." },
  awaited: { did: "Şu an çalışıyor.", why: "Bitince sonucu burada görünecek." },
  notrun: { did: "Çalışmadı.", why: "Bildirim daha önce durdu ya da bu yola girmedi." },
};

/**
 * The hover note of one card. `finding` is what the run document says this step found (null before the result
 * arrives); `said` is the step's own short note, used until then. `stopsHere` marks the step the notice stopped at.
 */
export function explainAgent(
  node: NodeName,
  state: ExplainState,
  finding: Finding | null,
  said: string | null,
  stopsHere: boolean,
  handedTo: readonly string[] = [],
): AgentExplain {
  if (state !== "done") return { ...NOT_DONE[state], next: null };
  const did = finding?.did ?? (said === null ? null : plainNote(said)) ?? "Tamamlandı.";
  const why = finding?.why ?? ROLE[node].why;
  const next = stopsHere ? "Bildirim burada durdu; sonraki adımlar çalışmadı." : handedTo.length ? `→ ${joinTr(handedTo)}` : null;
  return { did, why, next };
}

/** A rule code the system writes ("R03_UNIVERSE: hisse evren dışında — sert veto") as the plain fact behind it. */
const CODE = /^([A-Z]\d{2})_[A-Z_]+:\s*/;

/** The system's own short notes, in words a first-time reader follows; null when nothing plain is left to say. */
export function plainNote(text: string): string | null {
  const code = CODE.exec(text.trim());
  if (code) return PRE_GATE[code[1] as string] ?? "Haber, ilk kontrollerden geçemedi.";
  if (/sert veto/i.test(text)) return "Haber ilk kontrolden geçemedi; hiçbir model çağrılmadı.";
  const cleaned = text.replace(/\s*—\s*LLM çağrısı \d+/gi, "").replace(/\bLLM\b/g, "yapay zekâ").trim();
  return cleaned.length > 0 ? cleaned : null;
}

/** "A", "A ve B", "A, B ve C". */
function joinTr(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`;
}
