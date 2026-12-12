import { describe, expect, it, vi } from "vitest";
import { SPARK_KEEP, SPARK_RETRY_MS, sparkStore } from "./spark-store";

const T0 = 1_000_000_000;
const ids = (...xs: string[]) => new Set(xs);

beforeEach(() => sparkStore.clear());

describe("the sparkline store", () => {
  it("tells every subscriber when lines arrive, with a new snapshot", () => {
    const heard = vi.fn();
    const stop = sparkStore.subscribe(heard);
    const before = sparkStore.getSnapshot();
    sparkStore.done(["bist:A"], { "bist:A": [1, 2] }, T0);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(sparkStore.getSnapshot()).not.toBe(before);
    expect(sparkStore.getSnapshot().get("bist:A")).toEqual([1, 2]);
    stop();
  });

  it("never asks twice for a line already on its way", () => {
    sparkStore.begin(["bist:A"]);
    expect(sparkStore.due(ids("bist:A", "bist:B"), ids("bist:A", "bist:B"), T0)).toEqual(["bist:B"]);
    sparkStore.end(["bist:A"]);
    expect(sparkStore.due(ids("bist:A"), ids("bist:A"), T0)).toEqual(["bist:A"]);
  });

  it("stamps only a success: a failure is asked again after a short pause, not five minutes", () => {
    sparkStore.fail(["bist:A"], T0);
    expect(sparkStore.due(ids("bist:A"), ids("bist:A"), T0 + 1_000)).toEqual([]);
    expect(sparkStore.due(ids("bist:A"), ids("bist:A"), T0 + SPARK_RETRY_MS)).toEqual(["bist:A"]);
    expect(SPARK_RETRY_MS).toBeLessThan(5 * 60_000);
  });

  it("a fetched line is fresh for five minutes, then due again", () => {
    sparkStore.done(["bist:A"], { "bist:A": [1] }, T0);
    expect(sparkStore.due(ids("bist:A"), ids("bist:A"), T0 + 60_000)).toEqual([]);
    expect(sparkStore.due(ids("bist:A"), ids("bist:A"), T0 + 5 * 60_000)).toEqual(["bist:A"]);
  });

  it("an id the answer left out is kept as an empty line (asked again only when it is old)", () => {
    sparkStore.done(["bist:A", "bist:B"], { "bist:A": [1] }, T0);
    expect(sparkStore.getSnapshot().get("bist:B")).toEqual([]);
    expect(sparkStore.due(ids("bist:B"), ids("bist:B"), T0 + 1_000)).toEqual([]);
  });

  it("holds a bounded number of lines, the oldest going first", () => {
    const all = Array.from({ length: SPARK_KEEP + 5 }, (_, i) => `bist:K${i}`);
    sparkStore.done(all, Object.fromEntries(all.map((id) => [id, [1]])), T0);
    expect(sparkStore.getSnapshot().size).toBe(SPARK_KEEP);
    expect(sparkStore.getSnapshot().has("bist:K0")).toBe(false);
  });
});
