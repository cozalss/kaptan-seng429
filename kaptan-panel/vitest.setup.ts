import "@testing-library/jest-dom/vitest";
import "@/lib/api/mock/register";
import { configure } from "@testing-library/react";

// The app's services may be running alongside jsdom; allow async UI updates time to settle.
configure({ asyncUtilTimeout: 5_000 });

// jsdom lacks these browser APIs; Radix and cmdk use them for layout only.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
}
// Sonner (toasts) captures the pointer on press; jsdom has no pointer capture.
if (typeof Element !== "undefined" && !Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = function setPointerCapture(): void {};
  Element.prototype.releasePointerCapture = function releasePointerCapture(): void {};
  Element.prototype.hasPointerCapture = function hasPointerCapture(): boolean {
    return false;
  };
}
