import { useState, type ReactNode } from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import { ApiError, type KaptanApi } from "@/lib/api/types";
import { SessionProvider } from "@/lib/auth/session-context";
import { forgetMarketsUnlessOwner, useMarketsOwner } from "./market-memory";
import { __clearMarketMemory, FEED_KEEP, keepMarketAnswer, readMarketAnswer, useMarketFeed } from "./use-market-feed";

const api = {} as KaptanApi;
function wrapper({ children }: { children: ReactNode }) {
  return <ApiProvider api={api}>{children}</ApiProvider>;
}

beforeEach(() => __clearMarketMemory());

describe("kept market answers", () => {
  it("are bounded: the least recently used answer goes first", () => {
    for (let i = 0; i <= FEED_KEEP; i++) keepMarketAnswer(`k${i}`, i);
    expect(readMarketAnswer("k0")).toBeUndefined();
    expect(readMarketAnswer(`k${FEED_KEEP}`)).toBe(FEED_KEEP);
    expect(FEED_KEEP).toBeLessThanOrEqual(60);
  });

  it("are forgotten when another person signs in on this tab", () => {
    forgetMarketsUnlessOwner("u-1");
    keepMarketAnswer("list:bist", { items: [] });
    function Owner({ uid }: { uid: string }) {
      useMarketsOwner();
      return <span>{uid}</span>;
    }
    const view = render(
      <SessionProvider user={{ uid: "u-1", name: "Bir" }}>
        <Owner uid="u-1" />
      </SessionProvider>,
    );
    expect(readMarketAnswer("list:bist")).toBeDefined();
    view.rerender(
      <SessionProvider user={{ uid: "u-2", name: "İki" }}>
        <Owner uid="u-2" />
      </SessionProvider>,
    );
    expect(readMarketAnswer("list:bist")).toBeUndefined();
  });
});

describe("useMarketFeed", () => {
  it("update() changes what is shown and what is kept, at once", async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    const { result } = renderHook(() => useMarketFeed("k", load, () => 60_000), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ n: 1 }));
    act(() => result.current.update((d) => ({ n: d.n + 1 })));
    expect(result.current.data).toEqual({ n: 2 });
    expect(readMarketAnswer("k")).toEqual({ n: 2 });
  });

  it("records the failure's machine code (provider_unavailable) beside its sentence", async () => {
    const load = vi.fn(() => Promise.reject(new ApiError(503, "provider_unavailable", "Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene.")));
    const { result } = renderHook(() => useMarketFeed("k", load, () => 60_000), { wrapper });
    await waitFor(() => expect(result.current.errorCode).toBe("provider_unavailable"));
    expect(result.current.error).toMatch(/Fiyat kaynağına/);
  });

  it("asks again when the tab comes back after a while, even if the slow poll is not due yet", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const load = vi.fn(async () => ({ n: 1 }));
      const { result } = renderHook(() => useMarketFeed("k", load, () => 5 * 60_000), { wrapper });
      await waitFor(() => expect(result.current.data).toEqual({ n: 1 }));
      expect(load).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 45_000);
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      // Coming back again at once does not ask again.
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      await new Promise((r) => setTimeout(r, 20));
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a session wrapper for the owner hook", () => {
  it("does not throw with a stable person", () => {
    function Probe() {
      useMarketsOwner();
      const [n] = useState(1);
      return <i>{n}</i>;
    }
    expect(() =>
      render(
        <SessionProvider user={{ uid: "u-9", name: "X" }}>
          <Probe />
        </SessionProvider>,
      ),
    ).not.toThrow();
  });
});
