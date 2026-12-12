import { StrictMode, useState, type ReactNode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import type { KaptanApi } from "@/lib/api/types";
import { __clearSparklines, useSparklines } from "./use-sparklines";

/** A stand-in IntersectionObserver the test drives by hand. */
class FakeObserver {
  static last: FakeObserver | null = null;
  static all: FakeObserver[] = [];
  readonly seen = new Set<Element>();
  constructor(readonly cb: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
    FakeObserver.last = this;
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.seen.add(el);
  }
  unobserve(el: Element) {
    this.seen.delete(el);
  }
  disconnect() {
    this.seen.clear();
  }
  show(visible: boolean) {
    this.cb([...this.seen].map((target) => ({ target, isIntersecting: visible })));
  }
}

function Rows({ ids }: { ids: string[] }) {
  const { series, observe } = useSparklines(ids);
  return (
    <ul>
      {ids.map((id) => (
        <li key={id} data-spark-key={id} ref={observe}>
          {id}: {series.get(id)?.length ?? 0}
        </li>
      ))}
    </ul>
  );
}

function Frame({ children, ask }: { children: ReactNode; ask: KaptanApi["marketsSparklines"] }) {
  const [api] = useState(() => ({ marketsSparklines: ask }) as unknown as KaptanApi);
  return <ApiProvider api={api}>{children}</ApiProvider>;
}

function renderRows(ids: string[], marketsSparklines: KaptanApi["marketsSparklines"]) {
  return render(
    <Frame ask={marketsSparklines}>
      <Rows ids={ids} />
    </Frame>,
  );
}

const lines = async (chunk: readonly string[]) => ({ series: Object.fromEntries(chunk.map((id) => [id, [1, 2, 3]])) });

beforeEach(() => {
  FakeObserver.last = null;
  FakeObserver.all = [];
  __clearSparklines();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

describe("lazy sparklines", () => {
  it("asks only for rows on screen, in batches of at most 40, and draws what came", async () => {
    const ids = Array.from({ length: 45 }, (_, i) => `bist:K${i}`);
    const ask = vi.fn(async (chunk: readonly string[]) => ({ series: Object.fromEntries(chunk.map((id) => [id, [1, 2, 3]])) }));
    renderRows(ids, ask);
    expect(ask).not.toHaveBeenCalled();
    act(() => FakeObserver.last?.show(true));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(ask.mock.calls[0]?.[0]).toHaveLength(40);
    expect(ask.mock.calls[1]?.[0]).toHaveLength(5);
    await waitFor(() => expect(screen.getByText("bist:K0: 3")).toBeInTheDocument());
  });

  it("a failed request leaves the boxes empty and is not repeated at once", async () => {
    const ask = vi.fn(() => Promise.reject(new Error("yok")));
    renderRows(["kripto:BTC"], ask);
    act(() => FakeObserver.last?.show(true));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    act(() => FakeObserver.last?.show(false));
    act(() => FakeObserver.last?.show(true));
    await new Promise((r) => setTimeout(r, 250));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByText("kripto:BTC: 0")).toBeInTheDocument();
  });

  it("a line fetched by one list shows at once in another list that holds the same row", async () => {
    const ask = vi.fn(lines);
    render(
      <Frame ask={ask}>
        <section data-testid="one">
          <Rows ids={["bist:A"]} />
        </section>
        <section data-testid="two">
          <Rows ids={["bist:A"]} />
        </section>
      </Frame>,
    );
    // Only the first list's row comes on screen; the second list never asks.
    act(() => FakeObserver.all[0]?.show(true));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getAllByText("bist:A: 3")).toHaveLength(2));
  });

  it("a row that left the screen (unmounted) is no longer counted as on screen", async () => {
    const ask = vi.fn(lines);
    const view = renderRows(["bist:A", "bist:B"], ask);
    act(() => FakeObserver.last?.show(true));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    view.rerender(
      <Frame ask={ask}>
        <Rows ids={["bist:A"]} />
      </Frame>,
    );
    __clearSparklines();
    view.rerender(
      <Frame ask={ask}>
        <Rows ids={["bist:A", "bist:B"]} />
      </Frame>,
    );
    await new Promise((r) => setTimeout(r, 250));
    // A is still on screen (asked again after the memory was cleared); B came back but was never seen.
    const asked = ask.mock.calls.slice(1).flatMap((c) => [...c[0]]);
    expect(asked).toContain("bist:A");
    expect(asked).not.toContain("bist:B");
  });

  it("works under StrictMode (effects run twice): rows stay observed", async () => {
    const ask = vi.fn(lines);
    render(
      <StrictMode>
        <Frame ask={ask}>
          <Rows ids={["bist:A"]} />
        </Frame>
      </StrictMode>,
    );
    const live = FakeObserver.all.filter((o) => o.seen.size > 0);
    expect(live.length).toBeGreaterThan(0);
    act(() => live.forEach((o) => o.show(true)));
    await waitFor(() => expect(screen.getByText("bist:A: 3")).toBeInTheDocument());
  });

  it("a failed request is asked again after the short pause", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ask = vi.fn().mockRejectedValueOnce(new Error("yok")).mockImplementation(lines);
      renderRows(["kripto:BTC"], ask);
      act(() => FakeObserver.last?.show(true));
      await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
      vi.setSystemTime(Date.now() + 31_000);
      act(() => FakeObserver.last?.show(false));
      act(() => FakeObserver.last?.show(true));
      await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getByText("kripto:BTC: 3")).toBeInTheDocument());
    } finally {
      vi.useRealTimers();
    }
  });
});
