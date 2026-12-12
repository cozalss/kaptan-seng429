import type { Opinion } from "@/lib/domain/opinions";

/** One opinion for tests: Misal Yatırım raised its target on KRGCL; override what the test is about. */
export function op(over: Partial<Opinion> = {}): Opinion {
  return {
    segment: "bist",
    code: "KRGCL",
    name: "KORU ÇELİK A.Ş.",
    source: "isyatirim",
    institution: "Misal Yatırım",
    rating_raw: "AL",
    rating: "olumlu",
    target: 46.5,
    currency: "TRY",
    date: "2027-01-04",
    price_on_date: 33.1,
    prior_rating_raw: "AL",
    prior_target: 41.2,
    change: "up",
    url: "https://example.org/kaynak",
    old: false,
    summary_tr: "",
    ...over,
  };
}
