import { expect, test } from "@playwright/test";

test.describe("Mobile viewport menu", () => {
  test.use({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    locale: "fr-FR",
  });

  test("fits all view-bar buttons within the mobile viewport without clipping", async ({ page }) => {
    await page.goto("/");

    const viewBar = page.locator("#view-bar");
    await expect(viewBar).toBeVisible({ timeout: 20_000 });

    const viewBarBox = await viewBar.boundingBox();
    expect(viewBarBox).not.toBeNull();
    expect(viewBarBox!.x).toBeGreaterThanOrEqual(0);
    expect(viewBarBox!.x + viewBarBox!.width).toBeLessThanOrEqual(375);

    const pills = viewBar.locator(".view-pill:visible");
    const count = await pills.count();
    expect(count).toBeGreaterThanOrEqual(6);

    const firstBox = await pills.first().boundingBox();
    expect(firstBox).not.toBeNull();
    expect(firstBox!.x).toBeGreaterThanOrEqual(0);
    expect(firstBox!.x + firstBox!.width).toBeLessThanOrEqual(375);

    const lastPill = pills.last();
    await lastPill.scrollIntoViewIfNeeded();
    const lastBox = await lastPill.boundingBox();
    expect(lastBox).not.toBeNull();
    expect(lastBox!.x).toBeGreaterThanOrEqual(0);
    expect(lastBox!.x + lastBox!.width).toBeLessThanOrEqual(375);
  });
});
