import { describe, expect, it } from "vitest";
import { listKeyAction, nextRowLink } from "./list-keys";

describe("the list page's keys", () => {
  const press = (key: string, extra: Partial<{ modified: boolean; typing: boolean }> = {}) => listKeyAction({ key, modified: false, typing: false, ...extra });

  it("maps j, k, i, f and the digits 1–5", () => {
    expect(press("j")).toEqual({ kind: "row", step: 1 });
    expect(press("k")).toEqual({ kind: "row", step: -1 });
    expect(press("i")).toEqual({ kind: "star" });
    expect(press("f")).toEqual({ kind: "filter" });
    expect(press("1")).toEqual({ kind: "tab", index: 0 });
    expect(press("5")).toEqual({ kind: "tab", index: 4 });
  });

  it("stays quiet for other keys, with a modifier, and while typing", () => {
    expect(press("6")).toBeNull();
    expect(press("x")).toBeNull();
    expect(press("j", { modified: true })).toBeNull();
    expect(press("j", { typing: true })).toBeNull();
  });

  it("walks the row links and stops at both ends", () => {
    const rows = [0, 1, 2].map(() => {
      const row = document.createElement("div");
      row.className = "mk-row";
      const link = document.createElement("a");
      const star = document.createElement("button");
      row.append(link, star);
      document.body.append(row);
      return { link, star };
    });
    const links = rows.map((r) => r.link);
    expect(nextRowLink([], null, 1)).toBeNull();
    expect(nextRowLink(links, null, 1)).toBe(links[0]);
    expect(nextRowLink(links, null, -1)).toBe(links[2]);
    expect(nextRowLink(links, links[0] ?? null, 1)).toBe(links[1]);
    expect(nextRowLink(links, links[2] ?? null, 1)).toBe(links[2]);
    expect(nextRowLink(links, links[0] ?? null, -1)).toBe(links[0]);
    // The focus on a row's star counts as that row.
    expect(nextRowLink(links, rows[1]?.star ?? null, 1)).toBe(links[2]);
  });
});
