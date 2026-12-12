"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * The list page's keys, never while typing or with a dialog open: j / k next and previous row (the focus moves to the
 * row's link), i stars or un-stars the focused row, f goes to the filter, 1–5 switch the tab.
 */
export interface ListKeyInput {
  key: string;
  modified: boolean;
  typing: boolean;
}

export type ListKeyAction = { kind: "row"; step: 1 | -1 } | { kind: "star" } | { kind: "filter" } | { kind: "tab"; index: number } | null;

/** One key press → what to do. Pure. */
export function listKeyAction(e: ListKeyInput): ListKeyAction {
  if (e.modified || e.typing) return null;
  if (e.key === "j") return { kind: "row", step: 1 };
  if (e.key === "k") return { kind: "row", step: -1 };
  if (e.key === "i") return { kind: "star" };
  if (e.key === "f") return { kind: "filter" };
  if (/^[1-5]$/.test(e.key)) return { kind: "tab", index: Number(e.key) - 1 };
  return null;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** The next row link after (or before) the focused one; the first (or last) when the focus is elsewhere. */
export function nextRowLink(links: readonly HTMLElement[], active: Element | null, step: 1 | -1): HTMLElement | null {
  if (links.length === 0) return null;
  const at = active ? links.findIndex((l) => l === active || l.closest(".mk-row")?.contains(active)) : -1;
  if (at === -1) return step === 1 ? (links[0] ?? null) : (links[links.length - 1] ?? null);
  return links[Math.min(links.length - 1, Math.max(0, at + step))] ?? null;
}

export function useListKeys(root: RefObject<HTMLElement | null>, filter: RefObject<HTMLInputElement | null>, onTab: (index: number) => void) {
  const tabRef = useRef(onTab);
  useEffect(() => {
    tabRef.current = onTab;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = document.querySelector('[role="dialog"]') !== null;
      const action = listKeyAction({ key: e.key, modified: e.ctrlKey || e.altKey || e.metaKey, typing: isTyping(e.target) || dialogOpen });
      if (!action) return;
      if (action.kind === "tab") return tabRef.current(action.index);
      if (action.kind === "filter") {
        if (!filter.current) return;
        e.preventDefault();
        filter.current.focus();
        return;
      }
      const host = root.current;
      if (!host) return;
      if (action.kind === "star") {
        const row = document.activeElement?.closest(".mk-row");
        if (row && host.contains(row)) row.querySelector<HTMLButtonElement>("[data-star]")?.click();
        return;
      }
      const link = nextRowLink([...host.querySelectorAll<HTMLElement>(".mk-row .mk-name")], document.activeElement, action.step);
      if (!link) return;
      e.preventDefault();
      link.focus();
      link.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, filter]);
}
