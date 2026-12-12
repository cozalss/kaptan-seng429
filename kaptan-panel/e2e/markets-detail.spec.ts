import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { IS_API } from "./backend";
import { loginApi, seedMock, trackErrors } from "./helpers";

/** One instrument's price page (/piyasalar/[segment]/[kod]) on the test double: BIST, US, crypto, FX; chart and pins. */

async function open(page: Page, path: string) {
  await seedMock(page, {});
  await loginApi(page);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** A coin outside the watch list: the double's made-up FRZN; the backend only knows its catalog's coins. */
const UNWATCHED_COIN = IS_API ? "ETH" : "FRZN";

const slider = (page: Page) => page.getByRole("slider", { name: /^Fiyat çizgisi/ });

async function expectAxeClean(page: Page) {
  await page.waitForTimeout(500);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = result.violations.map((v) => `${v.impact ?? "?"} ${v.id} ×${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

test.describe("Piyasalar · one instrument", () => {
  test("a BIST share: price, KAPtan's reading, the company page link, KAP pins with the reaction since", async ({ page }) => {
    const errors = trackErrors(page);
    await open(page, "/piyasalar/bist/KRGCL");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Koru Çelik");
    await expect(page.getByRole("navigation", { name: "Konum" }).getByRole("link", { name: "BIST" })).toHaveAttribute("href", "/piyasalar/bist");
    await expect(page.getByRole("heading", { level: 2, name: "KAPtan bu şirkette ne gördü?" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Şirket sayfası →" })).toHaveAttribute("href", "/hisse/KRGCL");
    await expect(slider(page)).toHaveAccessibleName("Fiyat çizgisi, 1 gün");
    const pins = page.getByRole("list", { name: "Çizgideki KAP duyuruları" }).getByRole("button");
    await expect(pins.first()).toBeVisible();
    await pins.last().focus();
    const note = page.getByRole("tooltip");
    await expect(note).toBeVisible();
    await expect(note).toContainText("KAPtan:");
    await expect(note).toContainText("Yayımlandığından beri");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("the range buttons switch the line and keep the focus", async ({ page }) => {
    await open(page, "/piyasalar/bist/KRGCL");
    await expect(slider(page)).toBeVisible();
    const week = page.getByRole("button", { name: "1H, 1 hafta" });
    await week.click();
    await expect(week).toHaveAttribute("aria-pressed", "true");
    await expect(week).toBeFocused();
    await expect(slider(page)).toHaveAccessibleName("Fiyat çizgisi, 1 hafta");
    await expect(page.getByText(/^Son 1 haftada$/)).toBeVisible();
    await page.getByRole("button", { name: "5Y, 5 yıl" }).click();
    await expect(slider(page)).toHaveAccessibleName("Fiyat çizgisi, 5 yıl");
  });

  test("the line scrubs with the keyboard and lets go with Escape", async ({ page }) => {
    await open(page, "/piyasalar/abd/FRZR");
    const line = slider(page);
    await expect(line).toBeVisible();
    const last = Number(await line.getAttribute("aria-valuemax"));
    await expect(line).toHaveAttribute("aria-valuenow", String(last));
    await line.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(line).toHaveAttribute("aria-valuenow", String(last - 2));
    await expect(line).toHaveAttribute("aria-valuetext", /· .*\$ · başa göre/);
    await page.keyboard.press("Home");
    await expect(line).toHaveAttribute("aria-valuenow", "0");
    await page.keyboard.press("Escape");
    await expect(line).toHaveAttribute("aria-valuenow", String(last));
  });

  test("a US share, a coin and a currency each read in their own words", async ({ page }) => {
    const errors = trackErrors(page);
    await open(page, "/piyasalar/abd/FRZR");
    await expect(page.getByRole("heading", { level: 2, name: "Hakkında" })).toBeVisible();
    await expect(page.getByText("ABD borsasında işlem gören bir şirket; fiyatını dolarla yazıyorum.")).toBeVisible();
    await page.goto("/piyasalar/kripto/BTC");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Bitcoin son 24 saatte");
    await expect(page.getByText("Her gün, 24 saat")).toBeVisible();
    await page.goto("/piyasalar/doviz/USDTRY");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Dolar");
    await expect(page.getByRole("link", { name: "Döviz & altın" })).toHaveAttribute("href", "/piyasalar/doviz");
    await expect(page.locator(".md-big")).toContainText(/^\d+,\d{4}\s₺/);
    await page.goto("/piyasalar/doviz/ALTIN");
    await expect(page.getByText("Ons fiyatı ve dolar kurundan hesaplandı.")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the star adds to and takes off the watch list, and the page remembers", async ({ page }) => {
    await open(page, `/piyasalar/kripto/${UNWATCHED_COIN}`);
    const star = page.getByRole("button", { name: /^(İzlemeye al|İzliyorsun)$/ });
    const before = await star.getAttribute("aria-pressed");
    await star.click();
    const after = before === "true" ? "false" : "true";
    await expect(star).toHaveAttribute("aria-pressed", after);
    await expect(page.getByRole("status").filter({ hasText: /İzleme listene ekledin|İzlemeyi bıraktın/ })).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole("button", { name: /^(İzlemeye al|İzliyorsun)$/ })).toHaveAttribute("aria-pressed", after);
  });

  test("an unknown symbol says so and leads back", async ({ page }) => {
    await seedMock(page, {});
    await loginApi(page);
    await page.goto("/piyasalar/bist/YOKBU");
    await expect(page.getByText("Bu sembolü bulamadım.")).toBeVisible();
    await page.getByRole("link", { name: "Piyasalar’a dön" }).click();
    await expect(page).toHaveURL(/\/piyasalar$/);
  });

  for (const width of [320, 1440]) {
    test(`axe @${width}: a BIST share with a pin open, and the not-found place`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await open(page, "/piyasalar/bist/KRGCL");
      await expect(slider(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.getByRole("list", { name: "Çizgideki KAP duyuruları" }).getByRole("button").first().focus();
      await expectAxeClean(page);
      await page.goto("/piyasalar/izlediklerim/KRGCL");
      await expect(page.getByText("Bu sembolü bulamadım.")).toBeVisible();
      await expectAxeClean(page);
    });
  }
});
