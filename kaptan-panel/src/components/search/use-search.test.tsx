import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import type { KaptanApi } from "@/lib/api/types";
import { searchStatus, useSearch } from "./use-search";
import { TYPING_PAUSE_MS } from "./search-logic";

afterEach(() => vi.useRealTimers());

describe("useSearch", () => {
  it("stops saying 'Arıyorum…' when the words get too short while an answer is still on its way", () => {
    vi.useFakeTimers();
    const never = () => new Promise<never>(() => {});
    const api = { search: vi.fn(never), marketsSearch: vi.fn(never) } as unknown as KaptanApi;
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result, rerender } = renderHook(({ q }) => useSearch(q), { wrapper, initialProps: { q: "thy" } });
    act(() => vi.advanceTimersByTime(TYPING_PAUSE_MS + 1));
    expect(result.current.pending).toBe(true);
    rerender({ q: "t" });
    expect(result.current.pending).toBe(false);
    rerender({ q: "th" });
    expect(searchStatus(result.current)).not.toBe("Arıyorum…");
  });
});
