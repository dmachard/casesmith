import { expect, test } from "@playwright/test";

test.describe("Viewport 3D tools", () => {
  test("switches lid view mode between exploded and closed without WebGL/console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    const quickLid = page.locator("#quick-lid");
    const menu = page.locator("#lid-view-menu");
    const closedBtn = menu.locator('[data-lid-view="closed"]');
    const explodedBtn = menu.locator('[data-lid-view="exploded"]');

    await quickLid.click();
    await expect(menu).toBeVisible();
    await expect(explodedBtn).toHaveClass(/active/);

    await closedBtn.click();
    await quickLid.click();
    await expect(closedBtn).toHaveClass(/active/);

    await explodedBtn.click();
    await quickLid.click();
    await expect(explodedBtn).toHaveClass(/active/);

    expect(errors).toEqual([]);
  });

  test("toggles rotate button by placing kind, rotates rect cutout label via R key, and cancels cleanly", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    const placeBar = page.locator("#place-bar");
    const placeLabel = page.locator("#place-bar-label");
    const rotateBtn = page.locator("#place-rotate-btn");

    await page.locator('button.tab-btn[data-tab="custom"]').click();

    // Round hole: open inline editor, click Place, rotate button must stay hidden
    await page.locator("#custom-hole-btn").click();
    await page.locator("#place-custom-diam").click();
    await expect(placeBar).toBeVisible();
    await expect(rotateBtn).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(placeBar).toBeHidden();

    // Rectangular cutout: open inline editor, click Place, rotate button visible and swaps W×H on R key
    await page.locator("#custom-rect-btn").click();
    await page.locator("#place-custom-rect").click();
    await expect(placeBar).toBeVisible();
    await expect(rotateBtn).toBeVisible();
    const before = (await placeLabel.textContent()) ?? "";
    await page.keyboard.press("r");
    await expect(placeLabel).not.toHaveText(before);
    await page.keyboard.press("r");
    await expect(placeLabel).toHaveText(before);

    await page.keyboard.press("Escape");
    await expect(placeBar).toBeHidden();
    expect(errors).toEqual([]);
  });
});
