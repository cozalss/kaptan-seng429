/**
 * The wallet's three links ("Para Ekle", "İşlem Geçmişi", "Param’da Gör") open it: the clasp lets go, the cover swings on its left edge and Param, small inside,
 * grows to the whole screen (wallet-opening.css). The shell still runs the page change (solo-shell's
 * useRouteTransition); this only dresses its view transition, so browsers without one, and reduced motion, get
 * the plain link.
 */
const OPENING = "wallet-opening";

/** Where Param starts: scaled to fill the wallet, centred on it, and cut to its edges. Pure. */
export function insideWallet(wallet: { left: number; top: number; width: number; height: number }, view: { width: number; height: number }) {
  const scale = Math.max(wallet.width / view.width, wallet.height / view.height);
  const cutX = (view.width - wallet.width / scale) / 2;
  const cutBottom = view.height - wallet.height / scale;
  return { scale, x: wallet.left - cutX * scale, y: wallet.top, cutX, cutBottom };
}

/** True while the cover is turning: what Param does now happens inside the wallet, so it may be instant. */
export function walletIsOpening(): boolean {
  return document.documentElement.classList.contains(OPENING);
}

/** Readies the opening when `link` is the wallet's. Returns what undoes it, or null for any other link. */
export function prepareWalletOpening(link: Element): (() => void) | null {
  if (!link.hasAttribute("data-opens-wallet")) return null;
  const wallet = link.closest<HTMLElement>(".hm-money");
  if (!wallet) return null;
  const root = document.documentElement;
  const start = insideWallet(wallet.getBoundingClientRect(), { width: root.clientWidth, height: window.innerHeight });
  const vars: Record<string, string> = {
    "--wallet-x": `${start.x}px`,
    "--wallet-y": `${start.y}px`,
    "--wallet-scale": String(start.scale),
    "--wallet-cut-x": `${start.cutX}px`,
    "--wallet-cut-bottom": `${start.cutBottom}px`,
    "--wallet-round": `${18 / start.scale}px`,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.classList.add(OPENING);
  // Named for this move only: any other page change keeps the wallet as part of the page.
  wallet.style.setProperty("view-transition-name", "wallet-cover");
  const clasp = wallet.querySelector<HTMLElement>(".hm-wallet-strap");
  clasp?.style.setProperty("view-transition-name", "wallet-clasp");
  return () => {
    root.classList.remove(OPENING);
    for (const k of Object.keys(vars)) root.style.removeProperty(k);
    wallet.style.removeProperty("view-transition-name");
    clasp?.style.removeProperty("view-transition-name");
  };
}
