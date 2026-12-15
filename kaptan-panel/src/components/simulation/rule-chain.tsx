import type { Explain } from "@/lib/domain";

type Trace = NonNullable<Explain["rule_decision"]>["trace"];

/**
 * The rules in the order the engine ran them, as one chain: each passed link is ticked, and the link that decided is
 * opened up with what was seen against what the rule looks for. The engine stops at the first failing rule, so a chain
 * that ends on a failed link ends where the decision was made.
 */
export function RuleChain({ trace }: { trace: Trace }) {
  if (!trace.length) return null;
  const stop = trace.find((t) => !t.passed);
  return (
    <div className="sim-chain">
      <p className="sim-chain-title">
        Kural zinciri <span className="sim-chain-sub tabular-nums">{trace.filter((t) => t.passed).length} / {trace.length} geçti</span>
      </p>
      <ol className="sim-chain-links" aria-label="Kural zinciri">
        {trace.map((t) => (
          <li key={t.rule} className="sim-chain-link" data-passed={t.passed} title={t.detail_tr}>
            <span aria-hidden className="sim-chain-glyph">
              {t.passed ? "✓" : "✗"}
            </span>
            <span className="code">{t.rule}</span>
            <span className="sr-only">{t.passed ? " geçti" : " geçmedi"}: {t.detail_tr}</span>
          </li>
        ))}
      </ol>
      {stop ? (
        <div className="sim-chain-stop">
          <p className="sim-chain-stop-rule">
            <span className="code">{stop.rule}</span> kararı verdi
          </p>
          {stop.observed || stop.threshold ? (
            <dl className="sim-chain-vs">
              {stop.observed ? (
                <div>
                  <dt>Görülen</dt>
                  <dd className="tabular-nums">{stop.observed}</dd>
                </div>
              ) : null}
              {stop.threshold ? (
                <div>
                  <dt>Kuralın aradığı</dt>
                  <dd className="tabular-nums">{stop.threshold}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
