"use client";

import autoAnimate from "@formkit/auto-animate";
import { useCallback, type RefCallback } from "react";

/** Inside the 150–250 ms band the rest of the panel moves in. */
const LIST_MOTION_MS = 200;

/** Where it cannot run (no matchMedia: jsdom, very old browsers), the list simply does not move. */
function canAnimate(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && typeof Element.prototype.animate === "function";
}

/**
 * A removed row is put back by auto-animate for its fade-out (absolutely placed, pointer-events off). It has
 * already left the list, so it leaves the accessibility tree and the tab order at once too: a screen reader
 * or a keyboard must never reach a row (and its button) that is no longer there.
 */
export function hideLeavingRows(list: HTMLElement): () => void {
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || node.style.pointerEvents !== "none") continue;
        node.inert = true;
        node.setAttribute("aria-hidden", "true");
      }
    }
  });
  observer.observe(list, { childList: true });
  return () => observer.disconnect();
}

/**
 * A list whose rows slide into place when one is added, answered or removed, instead of jumping. Put the
 * returned ref on the <ul>/<ol>. Honours prefers-reduced-motion (auto-animate turns itself off), and only
 * moves transform and opacity.
 */
export function useListMotion<T extends HTMLElement>(): RefCallback<T> {
  return useCallback((el: T | null) => {
    if (!el || !canAnimate()) return;
    const stopHiding = hideLeavingRows(el);
    const controller = autoAnimate(el, { duration: LIST_MOTION_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", disrespectUserMotionPreference: false });
    return () => {
      controller.destroy?.();
      stopHiding();
    };
  }, []);
}
