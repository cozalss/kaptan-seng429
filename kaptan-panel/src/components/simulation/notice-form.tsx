"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { SimulationInput, SimulationSubject } from "@/lib/domain/simulation";
import { Button } from "@/components/ui/button";
import { Hint, Input, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { SAMPLES } from "./samples";

const TICKER = /^[A-Z0-9]{3,6}$/;
/** The backend's own limits (api/routers/simulation.py SimulationIn). */
const LIMITS = { company: [2, 120], title: [3, 200], text: [20, 12_000] } as const;

export const EMPTY_INPUT: SimulationInput = { ticker: "", company_name: "", subject: "", title: "", text: "" };

/** The backend's front door (kaptan.simulation.check.looks_like_a_notice): enough different words and a figure. */
const MIN_WORDS = 12;
const MIN_DISTINCT_WORDS = 8;
export function looksLikeANotice(text: string): boolean {
  const words = (text.match(/[\p{L}]{2,}/gu) ?? []).map((w) => w.toLocaleLowerCase("tr-TR"));
  return words.length >= MIN_WORDS && new Set(words).size >= MIN_DISTINCT_WORDS && /\d/.test(text);
}

/** What is wrong with the notice, field by field, in the words the backend uses; empty = ready to send. */
export function problems(v: SimulationInput, subjects: readonly SimulationSubject[]): Partial<Record<keyof SimulationInput, string>> {
  const out: Partial<Record<keyof SimulationInput, string>> = {};
  if (!TICKER.test(v.ticker.trim().toLocaleUpperCase("tr-TR"))) out.ticker = "3–6 harf ya da rakam: THYAO, ASELS…";
  const len = (s: string) => s.trim().length;
  if (len(v.company_name) < LIMITS.company[0] || len(v.company_name) > LIMITS.company[1]) out.company_name = "Şirketin adını yaz.";
  if (!subjects.some((s) => s.subject === v.subject)) out.subject = "Bir kategori seç.";
  if (len(v.title) < LIMITS.title[0] || len(v.title) > LIMITS.title[1]) out.title = "Kısa bir başlık yaz.";
  if (len(v.text) < LIMITS.text[0]) out.text = "Metin en az 20 harf olmalı.";
  else if (len(v.text) > LIMITS.text[1]) out.text = "Metin en çok 12.000 harf olabilir.";
  else if (!looksLikeANotice(v.text)) out.text = "Bu bir KAP bildirimine benzemiyor: birkaç cümle yaz ve bir tutar, tarih ya da oran ekle.";
  return out;
}

const ROUTE_WORDS: Readonly<Record<string, string>> = {
  E1: "geri alım yolu",
  E2: "içeriden alım-satım yolu",
  E3: "yeni iş / ihale yolu",
  E4: "finansal rapor yolu",
  llm: "türünü model tanır",
};

/**
 * Step 1, the notice: the fields of a KAP notice as KAPtan stores one (core.disclosures: ticker, company, subject,
 * summary, Turkish text), and the ready samples. Sends only when every field is valid.
 */
export function NoticeForm({
  value,
  onChange,
  subjects,
  onStart,
  busy,
}: {
  value: SimulationInput;
  onChange: (next: SimulationInput) => void;
  subjects: readonly SimulationSubject[];
  onStart: (input: SimulationInput) => void;
  busy: boolean;
}) {
  const id = useId();
  const [tried, setTried] = useState(false);
  const issues = problems(value, subjects);
  const show = (k: keyof SimulationInput) => (tried ? issues[k] : undefined);
  const set = (k: keyof SimulationInput) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const route = subjects.find((s) => s.subject === value.subject)?.route;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(issues).length) return;
    onStart({ ...value, ticker: value.ticker.trim().toLocaleUpperCase("tr-TR"), company_name: value.company_name.trim(), title: value.title.trim(), text: value.text.trim() });
  };

  return (
    <form onSubmit={submit} noValidate className="sim-form" aria-describedby={`${id}-samples-note`}>
      <fieldset className="sim-samples">
        <legend className="u-caption">Hazır örnekler</legend>
        <div className="sim-sample-list">
          {SAMPLES.map((s) => (
            <Button key={s.id} type="button" variant="secondary" size="sm" title={s.shows} onClick={() => { setTried(false); onChange(s.input); }}>
              {s.label}
            </Button>
          ))}
        </div>
        <Hint id={`${id}-samples-note`} className="text-muted">
          Örnek metinler bu sayfa için yazıldı; gerçek KAP bildirimi değildir.
        </Hint>
      </fieldset>

      <div className="sim-fields">
        <Field id={`${id}-ticker`} label="Hisse kodu" className="sim-field-ticker" error={show("ticker")}>
          <Input id={`${id}-ticker`} value={value.ticker} onChange={set("ticker")} placeholder="THYAO" autoCapitalize="characters" spellCheck={false} maxLength={6} aria-invalid={Boolean(show("ticker"))} aria-describedby={show("ticker") ? `${id}-ticker-hint` : undefined} />
        </Field>
        <Field id={`${id}-company`} label="Şirket adı" className="sim-field-company" error={show("company_name")}>
          <Input id={`${id}-company`} value={value.company_name} onChange={set("company_name")} placeholder="Türk Hava Yolları A.O." aria-invalid={Boolean(show("company_name"))} aria-describedby={show("company_name") ? `${id}-company-hint` : undefined} />
        </Field>
        <Field id={`${id}-subject`} label="Bildirim kategorisi (KAP konusu)" error={show("subject")} hint={route ? `KAPtan bunu ${ROUTE_WORDS[route] ?? route} ile okur.` : "Gerçek sistemde ajanlara giden konular."}>
          <select id={`${id}-subject`} className="ok-select" value={value.subject} onChange={set("subject")} aria-invalid={Boolean(show("subject"))} aria-describedby={`${id}-subject-hint`}>
            <option value="">Seç…</option>
            {subjects.map((s) => (
              <option key={s.subject} value={s.subject}>
                {s.subject}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-title`} label="Bildirim başlığı" error={show("title")}>
          <Input id={`${id}-title`} value={value.title} onChange={set("title")} placeholder="Yeni iş ilişkisi" aria-invalid={Boolean(show("title"))} aria-describedby={show("title") ? `${id}-title-hint` : undefined} />
        </Field>
        <Field id={`${id}-text`} label="Bildirim metni" error={show("text")} hint={`${value.text.trim().length.toLocaleString("tr-TR")} / 12.000 harf`}>
          <Textarea id={`${id}-text`} value={value.text} onChange={set("text")} rows={7} placeholder="Şirketimiz ile … arasında … tutarında sözleşme imzalanmıştır." aria-invalid={Boolean(show("text"))} aria-describedby={`${id}-text-hint`} />
        </Field>
      </div>

      <div className="sim-form-actions">
        <Button type="submit" variant="primary" size="lg" pending={busy} disabled={busy}>
          Simülasyonu başlat
        </Button>
        {value !== EMPTY_INPUT ? (
          <Button type="button" variant="link" onClick={() => { setTried(false); onChange(EMPTY_INPUT); }}>
            Formu temizle
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** A label, its control, then the hint or the error outside the label (components/ui/field.tsx). */
function Field({ id, label, hint, error, className, children }: { id: string; label: string; hint?: string; error?: string; className?: string; children: ReactNode }) {
  const line = error ?? hint;
  return (
    <div className={cn("sim-field", className)}>
      <label htmlFor={id}>{label}</label>
      {children}
      {line ? (
        <Hint id={`${id}-hint`} className={error ? "sim-error" : undefined}>
          {line}
        </Hint>
      ) : null}
    </div>
  );
}
