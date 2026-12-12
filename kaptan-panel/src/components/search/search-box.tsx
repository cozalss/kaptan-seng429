"use client";

import "./search.css";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { opensPalette, opensSearch, type SearchRow } from "./search-logic";
import { searchStatus, useSearch } from "./use-search";

const KIND_LABEL: Readonly<Record<SearchRow["kind"], string>> = { page: "Sayfa", company: "Şirket", market: "Fiyat", disclosure: "Duyuru" };

/** The Ctrl+K palette and cmdk come over the wire only the first time it opens. */
const CommandPalette = dynamic(() => import("./command-palette"), { ssr: false });

/**
 * One search for the whole app: a company by ticker or name (Turkish letters meet: "turk hava", "ISIK"), a price
 * page (a US share, a coin, a currency) and a disclosure by its words. Opens with the button or "/" (Ctrl+K opens the palette); Enter jumps to the first result, the arrows
 * move between results, Escape closes.
 */
export function SearchBox() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  // null until the first Ctrl+K: the palette is not even loaded before.
  const [palette, setPalette] = useState<boolean | null>(null);

  const open = useCallback(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    input.current?.focus();
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (opensPalette(e)) {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        setPalette(true);
        return;
      }
      if (!opensSearch({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, target: e.target instanceof HTMLElement ? e.target : null })) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const search = useSearch(q);
  const rows = search.rows;
  const go = (to: string) => {
    close();
    router.push(to);
  };
  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && rows[0]) go(rows[0].to);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      dialog.current?.querySelector<HTMLElement>(".sr-row")?.focus();
    }
  };
  const onRowKey = (e: React.KeyboardEvent<HTMLElement>) => {
    const sibling = e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.key === "ArrowUp" ? e.currentTarget.previousElementSibling : null;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (sibling instanceof HTMLElement) sibling.focus();
    else if (e.key === "ArrowUp") input.current?.focus();
  };

  return (
    <>
      <button type="button" className="sr-trigger" onClick={open} aria-label="Ara: şirket, fiyat ya da duyuru (/)" aria-keyshortcuts="/">
        <Icon name="search" />
        <span className="sr-trigger-text">Ara</span>
        <kbd aria-hidden className="sr-kbd">/</kbd>
      </button>
      <dialog ref={dialog} className="sr-dialog" aria-label="Ara" onClose={() => setQ("")}>
        <label className="sr-label">
          <span className="sr-only">Şirket adı, kısa kodu ya da duyurudan bir kelime</span>
          <input
            ref={input}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Şirket, fiyat ya da duyuru ara: THYAO, Apple, bitcoin…"
            className="sr-input"
            autoComplete="off"
            maxLength={60}
          />
        </label>
        <div role="status" aria-live="polite" className="sr-status">
          {searchStatus(search) ?? "En az iki harf yaz."}
        </div>
        {rows.length ? (
          <ul className="sr-list">
            {rows.map((r) => (
              <li key={r.key} className="contents">
                <a
                  href={r.to}
                  className="sr-row"
                  data-kind={r.kind}
                  onKeyDown={onRowKey}
                  onClick={(e) => {
                    e.preventDefault();
                    go(r.to);
                  }}
                >
                  <span className="sr-kind">{KIND_LABEL[r.kind]}</span>
                  <span className="sr-title">{r.title}</span>
                  <span className="sr-sub">{r.sub}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        <button type="button" className="sr-close" onClick={close}>
          Kapat (Esc)
        </button>
      </dialog>
      {palette !== null ? <CommandPalette open={palette} onOpenChange={setPalette} /> : null}
    </>
  );
}
