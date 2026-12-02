import { expect, test } from "@playwright/test";
import { loginApi, seedMock, trackErrors } from "./helpers";

/** "Bu ayın 10 hissesi" on the home (test double): ten names, new / kept / left, the honest note, a company link. */
test.describe("Bu ayın 10 hissesi", () => {
  test("the home shows the monthly list and a name opens its company", async ({ page }) => {
    const errors = trackErrors(page);
    await seedMock(page, {});
    await loginApi(page);
    await page.goto("/benim");
    const block = page.getByRole("region", { name: "Bu ayın 10 hissesi" });
    const list = block.getByRole("list", { name: "Bu ayın hisseleri" });
    await expect(list.getByRole("listitem")).toHaveCount(10);
    await expect(list.getByText("Yeni")).toHaveCount(3);
    await expect(block.getByRole("list", { name: "Geçen aydan çıkanlar" }).getByText("Çıktı")).toHaveCount(3);
    await expect(block.getByTestId("sepet-notu")).toContainText("Kanıtlanmış değil");
    const first = list.getByRole("link").first();
    const href = await first.getAttribute("href");
    expect(href).toMatch(/^\/hisse\/[A-Z0-9]+$/);
    await first.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    expect(errors).toEqual([]);
  });
});
