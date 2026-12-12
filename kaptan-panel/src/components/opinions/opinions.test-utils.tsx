import { useState, type ReactNode } from "react";
import { render } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import type { KaptanApi } from "@/lib/api/types";
import { createMockApi } from "@/lib/api/mock/mock-api";
import { __setMockDb, MockDb } from "@/lib/api/mock/db";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { SessionProvider } from "@/lib/auth/session-context";

export type Patch = (api: KaptanApi) => Partial<KaptanApi>;

/** The test double behind a screen, with some answers replaced. */
export function renderWithApi(ui: ReactNode, patch: Patch = () => ({})) {
  const db = new MockDb(null);
  __setMockDb(db);
  function Frame({ children }: { children: ReactNode }) {
    const [api] = useState(() => {
      const base = createMockApi({ db, latencyMs: 0, live: false });
      return { ...base, ...patch(base) };
    });
    return (
      <SessionProvider user={MOCK_USER}>
        <ApiProvider api={api}>{children}</ApiProvider>
      </SessionProvider>
    );
  }
  return render(<Frame>{ui}</Frame>);
}
