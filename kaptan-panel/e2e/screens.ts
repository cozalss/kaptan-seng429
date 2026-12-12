import { expect, type Page } from "@playwright/test";

/** Piyasalar has answered: its sentence is up, no list is still loading and the heat map (when shown) is drawn. */
async function marketsReady(p: Page) {
  await expect(p.getByRole("heading", { level: 1, name: /^Piyasalar/ })).toBeVisible();
  await expect(p.getByRole("status", { name: "Fiyatlar geliyor…" })).toHaveCount(0);
  await expect(p.locator(".mkh-box[aria-busy='true']")).toHaveCount(0);
}

/** Every signed-in screen, and how to tell its data has loaded. */
export const SCREENS: ReadonlyArray<{ path: string; ready: (p: Page) => Promise<void> }> = [
  { path: "/benim", ready: (p) => expect(p.getByRole("region", { name: "Öneriler" })).toBeVisible() },
  { path: "/oneri/prop-day-e1-krgcl", ready: (p) => expect(p.getByRole("region", { name: "Kararın" })).toBeVisible() },
  { path: "/portfoy", ready: (p) => expect(p.getByRole("list", { name: "Elindekiler" })).toBeVisible() },
  { path: "/piyasalar/bist", ready: marketsReady },
  { path: "/piyasalar/izlediklerim", ready: marketsReady },
  { path: "/piyasalar/bist?gorunum=harita", ready: marketsReady },
  { path: "/piyasalar/kurumlar", ready: (p) => expect(p.locator(".op-count, .pf-state[data-kind='empty']").first()).toBeVisible() },
  { path: "/bildirimler", ready: (p) => expect(p.getByRole("group", { name: "Bildirim listesi" })).toBeVisible() },
  { path: "/gecmis", ready: (p) => expect(p.getByRole("list", { name: "Geçmiş kayıtları" })).toBeVisible() },
  { path: "/hisse/ORNEK", ready: (p) => expect(p.getByRole("figure")).toBeVisible() },
  { path: "/karsilastir?a=ORNEK&b=ORNCM", ready: (p) => expect(p.getByRole("table")).toBeVisible() },
  { path: "/ayarlar", ready: (p) => expect(p.getByRole("list", { name: "Geçerli sınırlar" })).toBeVisible() },
  { path: "/ogrendiklerim", ready: (p) => expect(p.getByRole("heading", { level: 2, name: "Nasıl ölçtüm" })).toBeVisible() },
  { path: "/yardim", ready: (p) => expect(p.getByRole("heading", { level: 2, name: "Sözlük" })).toBeVisible() },
];
