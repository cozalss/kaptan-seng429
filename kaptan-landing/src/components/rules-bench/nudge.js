// The bench's "drag me" invitation: the first time the instrument slot is seen, its handle (slider
// thumb, leak handle, switch face) pulses gently a few times (CSS, instruments.css). The first
// touch of the bench, or a few seconds, ends it for good. Reduced motion: no pulse at all.

export const NUDGE_CLASS = 'is-nudging';
export const NUDGE_SEEN_AT = 0.6;
export const NUDGE_MAX_MS = 5200;

const ENDERS = ['pointerdown', 'keydown', 'input', 'focusin'];

/**
 * @param {{ slot: HTMLElement | null, reduced?: boolean, IntersectionObserverImpl?: typeof IntersectionObserver,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} options
 * @returns {() => void} stops the nudge (idempotent)
 */
export function armNudge({
  slot,
  reduced = false,
  IntersectionObserverImpl = globalThis.IntersectionObserver,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  if (!slot || reduced || typeof IntersectionObserverImpl !== 'function') return () => {};
  let timer = 0;
  let observer = null;
  let live = true;

  const stop = () => {
    if (!live) return;
    live = false;
    clearTimer(timer);
    observer?.disconnect();
    slot.classList.remove(NUDGE_CLASS);
    ENDERS.forEach((name) => slot.removeEventListener(name, stop, true));
  };

  observer = new IntersectionObserverImpl((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    if (!live) return;
    slot.classList.add(NUDGE_CLASS);
    timer = setTimer(stop, NUDGE_MAX_MS);
  }, { threshold: NUDGE_SEEN_AT });
  observer.observe(slot);
  ENDERS.forEach((name) => slot.addEventListener(name, stop, true));
  return stop;
}
