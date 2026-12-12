import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { IS_API } from "./backend";
import { loginApi, seedMock, trackErrors } from "./helpers";

/** "Kurumlar ne diyor?" (/piyasalar/kurumlar) on the test double: the feed, its filters, the states, axe. */

const SEED_KEY = "kaptan-mock-opinions";

/** Start the opinions' test double in a chosen state (src/lib/api/mock/opinions.ts). */
async function seedOpinions(page: Page, seed: { failing?: boolean; empty?: boolean }) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SEED_KEY, JSON.stringify(seed)] as const);
}

async function open(page: Page, path = "/piyasalar/kurumlar") {
  await seedMock(page, {});
  await loginApi(page);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const list = (page: Page) => page.getByRole("list", { name: /kurum görüşleri$/ });

async function expectAxeClean(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = result.violations.map((v) => `${v.impact ?? "?"} ${v.id} ×${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

test.describe("Kurumlar ne diyor?", () => {
  test.skip(IS_API, "the test double's institutions and seeds");

  test("the static page wins over /piyasalar/[segment]; rows, filters, the US, the address", async ({ page }) => {
    const errors = trackErrors(page);
    await open(page);
    await expect(page).toHaveTitle(/Kurumlar ne diyor\?/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Son 30 günde Borsa İstanbul hisseleri için \d+ kurum görüşü geldi/);
    await expect(list(page).getByRole("listitem").first()).toBeVisible();
    const source = list(page).getByRole("link", { name: /^Kaynağı aç/ }).first();
    await expect(source).toHaveAttribute("target", "_blank");
    await expect(source).toHaveAttribute("rel", "noopener noreferrer");
    await expect(list(page).getByText(/^Bugünkü fiyat hedefin %\d+ (altında|üstünde)\.$/).first()).toBeVisible();

    await page.getByRole("button", { name: /^Yükseltilenler/ }).click();
    await expect(list(page).getByText("Düşürdü")).toHaveCount(0);
    await page.getByLabel("Hisse süz").fill("koru");
    await expect(page).toHaveURL(/\?degisim=yukselen&ara=koru$/);
    await page.getByRole("button", { name: "ABD" }).click();
    await expect(page.getByRole("list", { name: "ABD hisseleri için kurum görüşleri" }).or(page.getByText("Bu süzgece uyan bir görüş yok."))).toBeVisible();
    await page.getByRole("button", { name: "Yazıyı sil" }).click();
    await expect(page.getByRole("list", { name: "ABD hisseleri için kurum görüşleri" })).toBeVisible();
    await expect(page).toHaveURL(/\?piyasa=abd&degisim=yukselen$/);
    await page.reload();
    await expect(page.getByRole("button", { name: "ABD" })).toHaveAttribute("aria-pressed", "true");

    // A row's code opens that share's price page.
    await page.getByRole("list", { name: /kurum görüşleri$/ }).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/piyasalar\/abd\/[A-Z]+$/);
    expect(errors).toEqual([]);
  });

  test("the crumbs lead back to Piyasalar", async ({ page }) => {
    await open(page);
    await page.getByRole("navigation", { name: "Konum" }).getByRole("link", { name: "Piyasalar" }).click();
    await expect(page).toHaveURL(/\/piyasalar$/);
  });

  test("nothing collected yet: the designed empty state, axe clean", async ({ page }) => {
    const errors = trackErrors(page);
    await seedOpinions(page, { empty: true });
    await open(page);
    await expect(page.getByText("İlk toplama bekleniyor.")).toBeVisible();
    await expectAxeClean(page);
    expect(errors).toEqual([]);
  });

  test("a failure: the error state with a retry, axe clean", async ({ page }) => {
    await seedOpinions(page, { failing: true });
    await open(page);
    const alert = page.getByRole("alert").filter({ hasText: "Kurum görüşlerini şu an getiremedim." });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("button", { name: "Yeniden dene" })).toBeVisible();
    await expectAxeClean(page);
  });

  for (const width of [320, 390]) {
    test(`a phone, ${width} px: no sideways scroll, axe clean`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, "/piyasalar/kurumlar?degisim=yukselen");
      await expect(list(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await expectAxeClean(page);
    });
  }
});
