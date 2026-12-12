import { expect, type Page } from "@playwright/test";
import { STATE_VERSION } from "../src/lib/api/mock/state";
import { freshBackendOnce, IS_API, resetBackendDemo } from "./backend";

/** The test double's passphrase; never shown anywhere. */
export const PASSPHRASE = "kaptan2026";

/**
 * The browser's own line for an answered request with a 4xx status. On the real backend a refusal the screen shows
 * in words (422 "the server's sentence", 404 "no morning brief yet", 409) is logged like this by the browser, not by
 * the app; the test double makes no request, so it never appears there. 5xx and every other console error count.
 */
const ANSWERED_4XX = /^Failed to load resource: the server responded with a status of 4\d\d /;

/** Collect console errors and uncaught page errors for a "no console errors" assertion. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (IS_API && ANSWERED_4XX.test(m.text())) return;
    errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** "KAPtan nasıl çalışır" has been seen: it opens by itself only on a first visit, tested on its own in screens.spec.ts. */
export async function skipFirstVisit(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("kaptan_howto_seen", "1"));
}

/** Sign in on /login: one password field, "Giriş yap". Lands on the home. */
export async function login(page: Page) {
  await freshBackendOnce();
  await skipFirstVisit(page);
  await page.goto("/login");
  await page.getByLabel("Parola").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Giriş yap", exact: true }).click();
  await expect(page).toHaveURL(/\/benim$/);
}

/**
 * Sign in without the form (sets the session cookie on the page's context): the test double's
 * session route, or on the real panel POST /api/v1/auth/login through the Next rewrite (the refresh cookie
 * lands on the app's origin, as for a browser).
 */
export async function loginApi(page: Page) {
  await freshBackendOnce();
  await skipFirstVisit(page);
  const r = IS_API
    ? await page.request.post("/api/v1/auth/login", { data: { passphrase: PASSPHRASE } })
    : await page.request.post("/api/mock/session", { data: { passphrase: PASSPHRASE } });
  expect(r.ok()).toBe(true);
}

/** The top bar's navigation. */
export function mainNav(page: Page) {
  return page.getByRole("navigation", { name: "Ana gezinme" });
}

/** Navigate with the top bar (client-side, so the in-tab mock state and its timers keep running). */
export async function go(page: Page, label: "Ana sayfa" | "Param" | "Piyasalar" | "Okunanlar" | "Geçmiş", url: RegExp) {
  await mainNav(page).getByRole("link", { name: new RegExp(`^${label}( \\d+ okunmamış duyuru)?$`) }).click();
  await expect(page).toHaveURL(url);
}

/** Open Ayarlar from the account menu (client-side). */
export async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Hesabım" }).click();
  await page.getByRole("menuitem", { name: "Ayarlar" }).click();
  await expect(page).toHaveURL(/\/ayarlar$/);
  await openFolds(page);
}

/**
 * Ayarlar keeps its four groups (and each group's "Gelişmiş" part) folded behind a button. Open every fold that is
 * on screen, as the person would, until none is left (a fold can appear only once its group is open and loaded).
 */
export async function openFolds(page: Page) {
  const groups = page.locator('[data-fold="group"]');
  await groups.first().waitFor();
  for (let pass = 0; pass < 4; pass++) {
    const closed = page.locator('[data-fold]:visible[aria-expanded="false"]');
    const n = await closed.count();
    if (n === 0) {
      if (pass > 0) break;
      await page.waitForTimeout(400);
      continue;
    }
    for (let i = 0; i < n; i++) await closed.first().click();
    await page.waitForTimeout(500);
  }
}

/** Go to /ayarlar with every fold open. */
export async function gotoAyarlar(page: Page) {
  await page.goto("/ayarlar");
  await openFolds(page);
}

/** `page.goto`, and on Ayarlar the folds open. */
export async function visit(page: Page, path: string) {
  await page.goto(path);
  if (path.startsWith("/ayarlar")) await openFolds(page);
}

/** What a browser test may put into the test double before the first load (status.ts, state.ts). */
export interface MockSeed {
  /** Problem codes the system reports, most important first. */
  problems?: string[];
  /** Disclosures that got no turn today, and the sentence the API gives for why. */
  deferred?: number;
  deferredReason?: string | null;
  /** Phone / e-mail channels set up on "this computer"; `failing`: the next test message fails. */
  alerts?: { ntfy?: boolean; email?: boolean; failing?: boolean };
  /** A new install with no starting money yet. */
  fresh?: boolean;
}

/**
 * Start the test double in a chosen state (kept for the whole page, written once per context). In http mode the
 * backend's harness starts the day in the same state instead (POST /demo/reset with the scenario).
 */
export async function seedMock(page: Page, seed: MockSeed) {
  const { fresh, ...status } = seed;
  if (IS_API) {
    await resetBackendDemo({
      fresh: Boolean(fresh),
      problems: status.problems ?? [],
      deferred: status.deferred ?? 0,
      deferred_reason: status.deferredReason ?? null,
      ntfy: Boolean(status.alerts?.ntfy),
      failing: Boolean(status.alerts?.failing),
    });
    return;
  }
  await page.addInitScript(
    ([stateKey, freshKey, slice, isFresh, version]) => {
      try {
        if (!window.localStorage.getItem(stateKey)) {
          window.localStorage.setItem(stateKey, JSON.stringify({ v: version, startedAtReal: Date.now(), status: slice }));
        }
        if (isFresh) window.localStorage.setItem(freshKey, "1");
      } catch {
        // Storage blocked: the double starts in its default state.
      }
    },
    ["kaptan-mock-state", "kaptan-mock-fresh", status, Boolean(fresh), STATE_VERSION] as const,
  );
}

/** What a browser test may put into Piyasalar's test double before the first load (src/lib/api/mock/markets.ts). */
export interface MarketsSeed {
  /** Old prices (40 minutes behind) marked as not refreshed. */
  stale?: boolean;
  /** The lists, the strip and the heat map fail. */
  failing?: boolean;
  /** The non-BIST stars (BIST stars are the companies you watch). */
  watch?: { segment: "abd" | "kripto" | "doviz" | "endeks"; code: string }[];
  /** Watch no company either: İzlediklerim starts empty. */
  noCompanies?: boolean;
  /** Move the test double's clock forward (6 h: the evening after the close; 6 days: the next Sunday). */
  aheadMs?: number;
}

/** Start Piyasalar's test double in a chosen state. Test double only: the real backend reads real markets. */
export async function seedMarkets(page: Page, seed: MarketsSeed) {
  const { noCompanies, aheadMs, ...markets } = seed;
  await page.addInitScript(
    ([marketsKey, stateKey, slice, empty, ahead, version]) => {
      try {
        window.localStorage.setItem(marketsKey, JSON.stringify(slice));
        if ((empty || ahead) && !window.localStorage.getItem(stateKey)) {
          const state = { v: version, startedAtReal: Date.now() - ahead };
          window.localStorage.setItem(stateKey, JSON.stringify(empty ? { ...state, watchlist: [] } : state));
        }
      } catch {
        // Storage blocked: the double starts in its default state.
      }
    },
    ["kaptan-mock-markets", "kaptan-mock-state", markets, Boolean(noCompanies), aheadMs ?? 0, STATE_VERSION] as const,
  );
}
