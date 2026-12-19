import type { ReactNode } from "react";
import { RISK_RULES, type Explain } from "@/lib/domain";
import { fmtInt, fmtLatency, fmtPct, fmtTry } from "@/lib/format";
import { TYPE_LABEL, TYPES, type TypeFilter } from "@/components/disclosures/filters";
import { Disclosure } from "@/components/proposal/disclosure";
import { Block, Row, STEP_WORDS } from "@/components/proposal/details";
import { RuleChain } from "./rule-chain";
import { plainVerdict } from "./plain-verdict";
import { fmtElapsed, outcomeWords } from "./stages";

const DIRECTION: Readonly<Record<string, string>> = { positive: "olumlu", negative: "olumsuz", neutral: "nötr", unknown: "belirsiz" };
const SEVERITY: Readonly<Record<string, string>> = { info: "bilgi", reduce: "küçültür", veto: "veto" };
const STRENGTH: Readonly<Record<string, string>> = { strong: "güçlü", moderate: "orta", weak: "zayıf", insufficient: "yetersiz" };
const COMPLIANCE: Readonly<Record<string, string>> = { pass: "geçti", escalate: "dikkat istedi", veto: "veto etti" };

function typeWords(t: string): string {
  return (TYPES as readonly string[]).includes(t) ? TYPE_LABEL[t as TypeFilter] : "Para kararı gerektirmeyen bir haber";
}

/**
 * Step 3, "Sonuç": the decision and why, whether a person would be asked, then what each part of the system produced.
 * Every line is a field of the run's own document; a part that did not run is not shown.
 */
export function SimulationResult({ explain, doneAtMs }: { explain: Explain; doneAtMs: number | null }) {
  const e = explain;
  const words = outcomeWords(e);
  const plain = plainVerdict(e);
  const card = e.approval;
  const llm = e.trace.nodes.filter((n) => n.model_id);
  return (
    <div className="sim-result-body">
      <div className="sim-decision" data-tone={words.tone}>
        <p className="sim-decision-tag">
          <span className="sim-decision-dot" aria-hidden />
          {words.title}
        </p>
        <p className="sim-decision-say">{plain.headline}</p>
        <dl className="sim-plain">
          <div>
            <dt>Neden?</dt>
            <dd>{plain.why}</dd>
          </div>
          <div>
            <dt>Paran için ne demek?</dt>
            <dd>{plain.money}</dd>
          </div>
        </dl>
        <details className="sim-tech">
          <summary>Teknik gerekçe</summary>
          {words.why.length ? (
            <ul className="sim-decision-why">
              {words.why.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
          {e.rule_decision ? <RuleChain trace={e.rule_decision.trace} /> : null}
          <dl className="sim-decision-facts">
            <div>
              <dt>İnsan onayı</dt>
              <dd>{card ? `Gerekirdi${card.level === "escalate" ? " (ek dikkatle)" : ""}. Simülasyonda sorulmadı, hiçbir kuyruğa girmedi.` : "Gerekmedi: öneri çıkmadı."}</dd>
            </div>
            {card ? (
              <div>
                <dt>Önerilen tutar</dt>
                <dd className="tabular-nums">
                  {fmtTry(card.final_notional_try)} · {fmtInt(card.qty)} lot
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Model çağrısı</dt>
              <dd className="tabular-nums">
                {fmtInt(e.run.llm_calls)} çağrı · {fmtInt(e.run.tokens_in + e.run.tokens_out)} token
                {doneAtMs !== null ? ` · toplam ${fmtElapsed(doneAtMs)}` : ""}
              </dd>
            </div>
          </dl>
        </details>
      </div>

      <div className="sim-panels">
        <p className="sim-panels-note">Merak edenler için: sistemin her parçasının ne bulduğu, teknik dille.</p>
        <Disclosure id="sim-ozet" title="Bildirim özeti" meta={`${e.disclosure.primary_ticker ?? ""} · ${e.disclosure.subject}`}>
          <Facts>
            <Fact term="Şirket">{e.disclosure.company_name}</Fact>
            <Fact term="Başlık">{e.disclosure.summary}</Fact>
            <Fact term="Konu ve yol">
              {e.disclosure.subject} · <span className="code">{e.route?.route ?? e.disclosure.subject_route}</span>
            </Fact>
            {e.classifier ? <Fact term="KAPtan ne sandı?">{typeWords(e.classifier.event_type)}</Fact> : null}
          </Facts>
        </Disclosure>

        {e.classifier || e.reader || e.materiality || e.skeptic ? (
          <Disclosure id="sim-llm" title="LLM analizi" meta={llm.length ? llm.map((n) => `${STEP_WORDS[n.node]} ${n.latency_ms !== null ? fmtLatency(n.latency_ms) : ""}`).join(" · ") : undefined}>
            <Facts>
              {e.classifier ? (
                <Fact term="Sınıflandırıcı">
                  <span className="code">{e.classifier.event_type}</span> · {e.classifier.sub_type} · yön {DIRECTION[e.classifier.direction]} · güven {fmtPct(e.classifier.confidence, 0)}
                  <span className="block text-ink-soft">{e.classifier.rationale_tr}</span>
                </Fact>
              ) : null}
              {e.reader ? (
                <Fact term="Okuyucunun çıkardıkları">
                  <Quotes quotes={e.reader.quotes} />
                  {e.reader.notes_tr ? <span className="block text-ink-soft">{e.reader.notes_tr}</span> : null}
                  <span className="block text-muted">güven {fmtPct(e.reader.confidence, 0)}</span>
                </Fact>
              ) : null}
              {e.materiality ? (
                <Fact term="Önemlilik">
                  {e.materiality.notes_tr || "Not yok."}
                  {e.materiality.data_gaps.length ? <span className="block text-muted">Eksik veri: {e.materiality.data_gaps.join(", ")}</span> : null}
                </Fact>
              ) : null}
              {e.evidence_card ? (
                <Fact term="Benzer geçmiş olaylar">
                  {fmtInt(e.evidence_card.stats.n)} olay · kanıt {STRENGTH[e.evidence_card.strength]}
                  {e.evidence_card.stats.n > 0 ? ` · 5 günlük medyan fark ${fmtPct(e.evidence_card.stats.median_car_5d, 1)}` : ""}
                </Fact>
              ) : null}
              {e.skeptic ? (
                <Fact term="Şüpheci">
                  {e.skeptic.strongest_counterargument_tr}
                  {e.skeptic.flags.length ? (
                    <ul className="sim-list">
                      {e.skeptic.flags.map((f) => (
                        <li key={`${f.code}-${f.detail_tr}`}>
                          <span className="code">{f.code}</span> ({SEVERITY[f.severity]}) — {f.detail_tr}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Fact>
              ) : null}
            </Facts>
          </Disclosure>
        ) : null}

        {e.pre_gate || e.guard ? (
          <Disclosure id="sim-tarama" title="Ön eleme ve metin taraması" meta={e.pre_gate?.passed === false ? "Ön elemede durdu" : e.guard?.quarantined ? "Karantina" : "Geçti"}>
            {e.pre_gate ? (
              <Block title="Ön eleme">
                {e.pre_gate.reasons.map((r) => (
                  <Row key={r} ok={e.pre_gate?.passed ?? false} code={r.split(":")[0] ?? r} text={r.includes(":") ? r.slice(r.indexOf(":") + 1).trim() : ""} aside="" />
                ))}
              </Block>
            ) : null}
            {e.guard ? (
              <div className="mt-6">
                <Block title="Gizli talimat taraması">
                  <Row ok={!e.guard.quarantined} code="Prompt Guard" text={`puan ${fmtPct(e.guard.injection_score, 0)}`} aside={`${fmtInt(e.guard.masked_names_n)} kişi adı maskelendi`} />
                  {e.guard.regex_hits.map((h) => (
                    <Row key={h} ok={false} code="Kural eşleşmesi" text={h} aside="" />
                  ))}
                </Block>
              </div>
            ) : null}
          </Disclosure>
        ) : null}

        {e.rule_decision ? (
          <Disclosure id="sim-kurallar" title="Tetiklenen kurallar" meta={`${e.rule_decision.trace.length} kural · sonuç ${e.rule_decision.outcome}`}>
            <Block title="Kurallar">
              {e.rule_decision.trace.map((r) => (
                <Row key={r.rule} ok={r.passed} code={r.rule} text={r.detail_tr} aside={[r.observed, r.threshold].filter(Boolean).join(" · ")} />
              ))}
            </Block>
          </Disclosure>
        ) : null}

        {e.risk_checks.length || e.compliance ? (
          <Disclosure id="sim-risk" title="Risk değerlendirmesi" meta={[e.compliance ? `uyum ${COMPLIANCE[e.compliance.decision]}` : null, e.risk_checks.length ? `${e.risk_checks.length} para sınırı kontrolü` : null].filter(Boolean).join(" · ")}>
            {e.compliance ? (
              <Block title="Uyum">
                {e.compliance.checks.map((c) => (
                  <Row key={c.code} ok={c.result === "pass"} code={c.code} text={c.detail_tr} aside={c.result === "pass" ? "" : c.result} />
                ))}
              </Block>
            ) : null}
            {e.risk_checks.length ? (
              <div className="mt-6">
                <Block title="Para sınırları">
                  {e.risk_checks.map((c) => (
                    <Row key={`${c.phase}-${c.rule_code}`} ok={c.outcome !== "reject"} code={c.rule_code} text={`${RISK_RULES[c.rule_code].label_tr}: ${c.detail_tr}`} aside={c.outcome === "resize" ? "küçültüldü" : ""} />
                  ))}
                </Block>
              </div>
            ) : null}
          </Disclosure>
        ) : null}

        <Disclosure id="sim-kayit" title="İşlem logu (ham JSON)" meta="Sunucunun ürettiği belge, olduğu gibi. Hiçbir yere kaydedilmedi.">
          <pre className="sim-json code">{JSON.stringify(e, null, 2)}</pre>
        </Disclosure>
      </div>
    </div>
  );
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="sim-facts">{children}</dl>;
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Quotes({ quotes }: { quotes: ReadonlyArray<{ field: string; quote: string }> }) {
  return (
    <ul className="sim-list">
      {quotes.map((q) => (
        <li key={`${q.field}-${q.quote}`}>
          <span className="code">{q.field}</span>: “{q.quote}”
        </li>
      ))}
    </ul>
  );
}
