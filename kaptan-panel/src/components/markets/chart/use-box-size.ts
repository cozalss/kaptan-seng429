"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

export interface BoxSize {
  w: number;
  h: number;
}

/**
 * The element's content size in CSS pixels, kept current with a ResizeObserver. Until it is measured (the server
 * render, jsdom) the fallback stands in, so the drawing always has a box; the element's own CSS reserves its height,
 * so the swap never shifts the page.
 */
export function useBoxSize(ref: RefObject<HTMLElement | null>, fallback: BoxSize): BoxSize {
  const [size, setSize] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}
