import type { SimulationReadiness } from "@/lib/domain/simulation";
import { fmtInt, fmtShortDate } from "@/lib/format";

type Tone = "ok" | "warn";

interface Fact {
  label: string;
  value: string;
  tone: Tone;
}

/** The three facts that decide how far a simulation can get today, in words. Facts only; nothing here decides. */
export function readinessFacts(r: SimulationReadiness): Fact[] {
  const universe: Fact =
    r.eligible > 0 && r.universe_day
      ? { label: "Hisse listesi", value: `${fmtInt(r.eligible)} uygun hisse · ${fmtShortDate(r.universe_day)}`, tone: "ok" }
      : {
          label: "Hisse listesi",
          value: r.warming_up ? "Henüz oluşmadı: ilk hazırlık sürüyor" : "Henüz oluşmadı: yeni iş, ihale ve finansal rapor bildirimleri ön elemede (R03) durur",
          tone: "warn",
        };
  const archive: Fact = {
    label: "Geçmiş arşiv",
    value: `${fmtInt(r.past_disclosures)} bildirim · ${fmtInt(r.event_returns)} hesaplanmış getiri`,
    tone: r.past_disclosures > 0 ? "ok" : "warn",
  };
  return [{ label: "Model", value: r.model ? "Anahtar tanımlı" : "Anahtar yok", tone: r.model ? "ok" : "warn" }, universe, archive];
}

/**
 * One compact line under the simulation banner: can a run reach the models and the rules right now. An empty
 * universe or archive is said plainly, so a pre-gate stop or a thin evidence card is not a surprise on stage.
 */
export function ReadinessLine({ readiness }: { readiness: SimulationReadiness }) {
  return (
    <section className="sim-ready" aria-label="Hazırlık durumu" data-ready={readiness.ready}>
      <span className="sim-ready-what">{readiness.ready ? "Hazır" : "Eksik var"}</span>
      <dl className="sim-ready-facts">
        {readinessFacts(readiness).map((f) => (
          <div key={f.label} className="sim-ready-fact" data-tone={f.tone}>
            <dt>{f.label}</dt>
            <dd className="tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
