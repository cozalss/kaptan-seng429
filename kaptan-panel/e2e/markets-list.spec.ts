import { expect, test, type Page } from "@playwright/test";
import { IS_API } from "./backend";
import { go, loginApi, mainNav, seedMarkets, trackErrors } from "./helpers";

/**
 * Piyasalar's lists on the test double: the third tab, the six gauges, the tabs as links, order and filter in the
 * address, the star, the BIST heat map (keys and its table), and the honest states: closed, stale, failing, empty.
 */
test.skip(IS_API, "The states below are seeded into the test double; the real backend reads real markets.");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The data rows of the market table (the header row has column headers, not cells). */
const dataRows = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("cell") });

test("Piyasalar is the third tab: six gauges, the tabs are links, BIST lists every share with its market time", async ({ page }) => {
  const errors = trackErrors(page);
  await loginApi(page);
  await page.goto("/benim");
  await expect(mainNav(page).getByRole("link")).toHaveText(["Ana sayfa", "Param", "Piyasalar", /^Okunanlar/, "Geçmiş"]);
  await go(page, "Piyasalar", /\/piyasalar$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Borsa açık; BIST\s100 bugün/);

  const gauges = page.getByRole("list", { name: "Önemli göstergeler" }).getByRole("link");
  await expect(gauges).toHaveCount(6);
  await expect(gauges.first()).toContainText("BIST 100");
  await expect(gauges.nth(5)).toContainText("≈");

  // The seeded İzlediklerim has stars: /piyasalar opens on it, one group per market.
  const tabs = page.getByRole("navigation", { name: "Piyasa türü" });
  await expect(tabs.getByRole("link", { name: "İzlediklerim" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2, name: "Borsa İstanbul" })).toBeVisible();

  await tabs.getByRole("link", { name: "BIST" }).click();
  await expect(page).toHaveURL(/\/piyasalar\/bist$/);
  const table = page.getByRole("table", { name: /^BIST hisseleri, en çok işlem görene göre sıralı/ });
  await expect(table).toBeVisible();
  expect(await dataRows(page).count()).toBeGreaterThan(600);
  await expect(page.locator(".mk-bar__status")).toContainText(/Açık · \d\d:\d\d/);
  await expect(page.getByText(/629 hisse ve 2 endeks/)).toBeVisible();

  // A row's name is its link to the price page.
  const first = dataRows(page).nth(2).getByRole("link");
  const code = await dataRows(page).nth(2).getAttribute("data-code");
  await first.click();
  await expect(page).toHaveURL(new RegExp(`/piyasalar/bist/${code}$`));
  expect(errors).toEqual([]);
});

test("order and filter live in the address; a filter that leaves nothing says so and undoes", async ({ page }) => {
  const errors = trackErrors(page);
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await expect(page.getByRole("table", { name: /^BIST hisseleri/ })).toBeVisible();

  await page.getByLabel("Sırala", { exact: true }).selectOption("yukselen");
  await expect(page).toHaveURL(/sira=yukselen/);
  await expect(page.getByRole("table", { name: /en çok yükselene göre sıralı/ })).toBeVisible();
  const pcts = await dataRows(page).locator(".mk-c-chg .sr-only").allTextContents();
  expect(pcts.length).toBeGreaterThan(10);

  const filter = page.getByRole("searchbox", { name: "Bu listede ara" });
  await filter.fill("frz");
  await expect(page.getByText(/^Aramana uyan \d+ hisse/)).toBeVisible();
  await expect(page).toHaveURL(/ara=frz/);
  await filter.fill("zzzz");
  await expect(page.getByText("“zzzz” ile eşleşen bir şey yok.")).toBeVisible();
  await page.getByRole("button", { name: "Aramayı temizle" }).last().click();
  await expect(page.getByRole("table", { name: /^BIST hisseleri/ })).toBeVisible();

  // The order survives a reload; Escape in the field clears it.
  await page.reload();
  await expect(page.getByLabel("Sırala", { exact: true })).toHaveValue("yukselen");
  await filter.fill("misal");
  await filter.press("Escape");
  await expect(filter).toHaveValue("");
  expect(errors).toEqual([]);
});

test("a star puts a US share in İzlediklerim and takes it out again", async ({ page }) => {
  const errors = trackErrors(page);
  await loginApi(page);
  await page.goto("/piyasalar/abd");
  const code = (await dataRows(page).filter({ hasNot: page.locator("[aria-pressed='true']") }).nth(3).getAttribute("data-code")) ?? "";
  const star = page.locator(`[role="row"][data-code="${code}"]`).getByRole("button", { name: `İzle: ${code}` });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("navigation", { name: "Piyasa türü" }).getByRole("link", { name: "İzlediklerim" }).click();
  await expect(page).toHaveURL(/\/piyasalar\/izlediklerim$/);
  const watched = page.locator(`[role="row"][data-code="${code}"]`);
  await expect(watched).toBeVisible();
  await watched.getByRole("button", { name: `İzle: ${code}` }).click();
  // İzlediklerim lets an un-starred row go at once, and it stays gone once the server has answered.
  await expect(watched).toHaveCount(0);
  await page.getByRole("navigation", { name: "Piyasa türü" }).getByRole("link", { name: "ABD" }).click();
  await expect(page.locator(`[role="row"][data-code="${code}"]`).getByRole("button", { name: `İzle: ${code}` })).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("the BIST heat map: one tab stop, arrows walk the tiles, Enter opens one; the same numbers as a table", async ({ page }) => {
  const errors = trackErrors(page);
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await page.getByRole("button", { name: "Isı haritası" }).click();
  await expect(page).toHaveURL(/gorunum=harita/);
  const map = page.getByRole("group", { name: /^Şirketler, sektör sektör/ });
  const tiles = map.getByRole("link");
  await expect(tiles.first()).toBeVisible();
  expect(await tiles.count()).toBeGreaterThan(500);
  await expect(map.locator("[tabindex='0']")).toHaveCount(1);

  await tiles.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tiles.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(tiles.last()).toBeFocused();
  await page.keyboard.press("Home");
  const label = (await tiles.first().getAttribute("aria-label")) ?? "";
  expect(label).toMatch(/^[A-Z0-9]+, .+, /);

  await page.getByText("Isı haritasını tablo olarak gör").click();
  await expect(page.getByRole("table", { name: /BIST şirketleri, sektör sektör/ })).toBeVisible();

  await tiles.first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/piyasalar/bist/${label.split(",")[0]}$`));
  expect(errors).toEqual([]);
});

test("a Sunday: BIST and the dollar say since Friday, Bitcoin keeps trading", async ({ page }) => {
  await seedMarkets(page, { aheadMs: 6 * DAY });
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Borsa kapalı; BIST\s100 cuma gününü/);
  await expect(page.locator(".mk-bar__status")).toContainText("Kapalı · Cuma 18:10");
  const gauges = page.getByRole("list", { name: "Önemli göstergeler" });
  await expect(gauges.getByRole("link", { name: /^Dolar/ })).toContainText("cuma");
  await expect(gauges.getByRole("link", { name: /^Bitcoin/ })).toContainText(/\d\d:\d\d/);
});

test("the evening after the close reads as today's close", async ({ page }) => {
  await seedMarkets(page, { aheadMs: 6 * HOUR });
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Borsa kapandı; BIST\s100 bugünü/);
});

test("old prices stay on screen with one quiet line and a way to ask again", async ({ page }) => {
  const errors = trackErrors(page);
  await seedMarkets(page, { stale: true });
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  const note = page.getByTestId("stale-note");
  await expect(note).toContainText(/^Fiyatlar \d\d:\d\d’[dt][ae]n beri yenilenmedi\./);
  await expect(page.getByRole("table", { name: /^BIST hisseleri/ })).toBeVisible();
  await note.getByRole("button", { name: "Yeniden dene" }).click();
  await expect(note).toBeVisible();
  expect(errors).toEqual([]);
});

test("no prices at all: the gauges keep their names, the list says what happened", async ({ page }) => {
  await seedMarkets(page, { failing: true });
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await expect(page.getByRole("alert").filter({ hasText: "Fiyatları şu an getiremedim." })).toBeVisible();
  await expect(page.getByRole("list", { name: "Önemli göstergeler" })).toContainText("Gram altın");
  await expect(page.getByRole("button", { name: "Yeniden dene" })).toBeVisible();
});

test("watching nothing: the bare address opens BIST, İzlediklerim says how to fill it", async ({ page }) => {
  await seedMarkets(page, { watch: [], noCompanies: true });
  await loginApi(page);
  await page.goto("/piyasalar");
  const tabs = page.getByRole("navigation", { name: "Piyasa türü" });
  await expect(tabs.getByRole("link", { name: "BIST" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: /^BIST hisseleri/ })).toBeVisible();
  await tabs.getByRole("link", { name: "İzlediklerim" }).click();
  await expect(page.getByText("Henüz bir şey izlemiyorsun.")).toBeVisible();
  await page.getByRole("link", { name: "BIST listesine bak" }).click();
  await expect(page).toHaveURL(/\/piyasalar\/bist$/);
});

test("keys: f goes to the filter, j to the first row, 3 to ABD", async ({ page }) => {
  await loginApi(page);
  await page.goto("/piyasalar/bist");
  await expect(page.getByRole("table", { name: /^BIST hisseleri/ })).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("j");
  await expect(dataRows(page).first().getByRole("link")).toBeFocused();
  await page.keyboard.press("f");
  await expect(page.getByRole("searchbox", { name: "Bu listede ara" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("3");
  await expect(page).toHaveURL(/\/piyasalar\/abd$/);
});

for (const width of [320, 360]) {
  test(`a ${width} px phone: no sideways scroll, five tabs in the bottom bar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await loginApi(page);
    for (const path of ["/piyasalar/bist", "/piyasalar/doviz", "/piyasalar/bist?gorunum=harita"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: /^Piyasalar/ })).toBeVisible();
      await expect(page.getByRole("status", { name: "Fiyatlar geliyor…" })).toHaveCount(0);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, path).toBeLessThanOrEqual(0);
    }
    await expect(mainNav(page).getByRole("link")).toHaveCount(5);
  });
}
