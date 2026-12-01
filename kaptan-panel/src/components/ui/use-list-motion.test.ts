import { afterEach, describe, expect, it } from "vitest";
import { hideLeavingRows } from "./use-list-motion";

/** Lets the MutationObserver's callback run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function row(text: string, leaving: boolean): HTMLLIElement {
  const li = document.createElement("li");
  li.innerHTML = `<button type="button">${text}</button>`;
  if (leaving) Object.assign(li.style, { position: "absolute", pointerEvents: "none" });
  return li;
}

describe("hideLeavingRows", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    document.body.innerHTML = "";
  });

  it("takes a row put back for its fade-out out of the accessibility tree and the tab order", async () => {
    const list = document.body.appendChild(document.createElement("ol"));
    stop = hideLeavingRows(list);
    const leaving = list.appendChild(row("Öne al: AL ORNCM", true));
    await settle();
    expect(leaving.inert).toBe(true);
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
  });

  it("leaves the rows that are really in the list alone", async () => {
    const list = document.body.appendChild(document.createElement("ol"));
    stop = hideLeavingRows(list);
    const staying = list.appendChild(row("Öne al: AL TMSPZ", false));
    await settle();
    expect(staying.inert).toBeFalsy();
    expect(staying.hasAttribute("aria-hidden")).toBe(false);
  });

  it("stops watching once the list is gone", async () => {
    const list = document.body.appendChild(document.createElement("ol"));
    hideLeavingRows(list)();
    const late = list.appendChild(row("Öne al: AL KRGCL", true));
    await settle();
    expect(late.hasAttribute("aria-hidden")).toBe(false);
  });
});
