import { request, test } from "@playwright/test";

/**
 * The http-mode suite (`npm run e2e:api`, E2E_API=1) talks to the FastAPI backend on its test harness
 * (backend/tests/harness/serve.py). Mock-mode specs keep their in-tab mock; these helpers are no-ops there.
 */
export const IS_API = process.env.E2E_API === "1";

const API_ORIGIN = process.env.KAPTAN_API_ORIGIN ?? "http://127.0.0.1:8000";

/** The state a test starts in, as the harness's POST /demo/reset takes it (e2e_state.Scenario). */
export interface BackendScenario {
  fresh?: boolean;
  problems?: string[];
  deferred?: number;
  deferred_reason?: string | null;
  ntfy?: boolean;
  failing?: boolean;
}

/** Tests that already started from a fresh backend day (so a second sign-in in the same test keeps its state). */
const freshFor = new Set<string>();

function currentTest(): string | null {
  try {
    const info = test.info();
    return `${info.testId}#${info.retry}`;
  } catch {
    return null; // global setup: no test is running
  }
}

/**
 * POST /demo/reset straight to the backend: the recorded day seeded again, the clock back to 13:40, the
 * scenario applied. The mock suite starts each test on a fresh day by clearing localStorage; this is the
 * backend's equivalent. The harness route needs no sign-in, so a test that changed the password does not
 * lock the next one out (the reset puts the suite's password back).
 */
export async function resetBackendDemo(scenario: BackendScenario = {}): Promise<void> {
  if (!IS_API) return;
  const ctx = await request.newContext({ baseURL: `${API_ORIGIN}/api/v1/` });
  try {
    const reset = await ctx.post("demo/reset", { data: scenario });
    if (reset.status() !== 204) throw new Error(`demo reset: ${reset.status()} ${await reset.text()}`);
  } finally {
    await ctx.dispose();
  }
  const id = currentTest();
  if (id) freshFor.add(id);
}

/** Once per test, before its first sign-in: the fresh day (unless the test already asked for a scenario). */
export async function freshBackendOnce(): Promise<void> {
  if (!IS_API) return;
  const id = currentTest();
  if (id && freshFor.has(id)) return;
  await resetBackendDemo();
}
