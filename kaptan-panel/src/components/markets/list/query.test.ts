import { describe, expect, it } from "vitest";
import { listQueryString, parseListQuery } from "./query";

describe("a tab's view in the address", () => {
  it("reads the order, the filter, the heat map and the chips; ignores what does not belong", () => {
    expect(parseListQuery(new URLSearchParams("sira=yukselen&ara=koru&gorunum=harita&kap=1&sende=1"), "bist")).toEqual({
      sort: "yukselen",
      text: "koru",
      view: "harita",
      chips: { kap: true, held: true },
    });
    expect(parseListQuery(new URLSearchParams("sira=eklenis&gorunum=harita&kap=1"), "kripto")).toEqual({ sort: "islem", text: "", view: "liste", chips: { kap: false, held: false } });
    expect(parseListQuery(new URLSearchParams("sira=eklenis"), "izlediklerim").sort).toBe("eklenis");
    expect(parseListQuery(new URLSearchParams(""), "doviz").sort).toBe("ad");
    expect(parseListQuery(new URLSearchParams(`ara=${"x".repeat(60)}`), "abd").text).toHaveLength(40);
  });

  it("writes only what differs from the tab's defaults", () => {
    expect(listQueryString({ sort: "islem", text: " ", view: "liste", chips: { kap: false, held: false } }, "bist")).toBe("");
    expect(listQueryString({ sort: "dusen", text: "koru", view: "harita", chips: { kap: true, held: true } }, "bist")).toBe("?sira=dusen&ara=koru&gorunum=harita&kap=1&sende=1");
    expect(listQueryString({ sort: "ad", text: "", view: "harita", chips: { kap: true, held: false } }, "doviz")).toBe("");
  });
});
