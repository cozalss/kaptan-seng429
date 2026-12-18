import { afterEach, describe, expect, it } from "vitest";
import { insideWallet, prepareWalletOpening } from "./wallet-opening";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the wallet opening into Param", () => {
  it("starts Param exactly on the wallet's edges", () => {
    const w = { left: 900, top: 120, width: 360, height: 400 };
    const s = insideWallet(w, { width: 1440, height: 900 });
    expect(s.x + s.cutX * s.scale).toBeCloseTo(w.left);
    expect((1440 - 2 * s.cutX) * s.scale).toBeCloseTo(w.width);
    expect((900 - s.cutBottom) * s.scale).toBeCloseTo(w.height);
    expect(Math.min(s.cutX, s.cutBottom)).toBeGreaterThanOrEqual(-1e-9);
  });

  it("dresses only the wallet's own link, and leaves nothing behind", () => {
    document.body.innerHTML = '<div class="hm-money"><span class="hm-wallet-strap"></span><a id="open" data-opens-wallet></a><a id="other"></a></div>';
    const root = document.documentElement;
    expect(prepareWalletOpening(document.getElementById("other") as Element)).toBeNull();
    const undo = prepareWalletOpening(document.getElementById("open") as Element);
    expect(root.classList.contains("wallet-opening")).toBe(true);
    undo?.();
    expect(root.classList.contains("wallet-opening")).toBe(false);
    expect(root.style.getPropertyValue("--wallet-x")).toBe("");
  });
});
