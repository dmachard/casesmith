import { expect, test } from "@playwright/test";
import fs from "node:fs";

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

  test("toggles section cut plane slider and exports STL without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    const exportSelect = page.locator("#export-stl-select");
    await expect(exportSelect).toBeEnabled({ timeout: 20_000 });

    const sectionBar = page.locator("#section-bar");
    const sectionSlider = page.locator("#section-slider");
    await page.locator("#toggle-section").click();
    await expect(sectionBar).toBeVisible();
    await sectionSlider.fill("10");
    await sectionSlider.dispatchEvent("input");
    await page.locator("#section-close-btn").click();
    await expect(sectionBar).toBeHidden();

    const downloadPromise = page.waitForEvent("download");
    await exportSelect.selectOption("box");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.stl$/i);
    expect(errors).toEqual([]);
  });

  test("loads lazy sample project and supports undo/redo without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    await page.locator("#samples-btn").click();
    await expect(page.locator("#samples-popover")).toBeVisible();
    await page.locator('[data-sample-id="desk-organizer-jar"]').click();
    await expect(page.locator("#samples-popover")).toBeHidden();
    // Wait until the lazy sample actually finishes loading before toggling an option.
    await expect(page.locator('[data-form="round"]')).toHaveClass(/selected/);
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    // desk-organizer-jar starts with baseChamfer: true; toggle it off to exercise undo/redo.
    const baseChamferBtn = page.locator("#base-chamfer-btn");
    await expect(baseChamferBtn).toHaveClass(/selected/);
    await baseChamferBtn.click();
    await expect(baseChamferBtn).not.toHaveClass(/selected/);

    const undoBtn = page.locator("#undo-project");
    const redoBtn = page.locator("#redo-project");
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(baseChamferBtn).toHaveClass(/selected/);
    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect(baseChamferBtn).not.toHaveClass(/selected/);

    expect(errors).toEqual([]);
  });

  test("exports a valid multi-object 3MF archive without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    const export3mfBtn = page.locator("#export-3mf");
    await expect(export3mfBtn).toBeEnabled({ timeout: 20_000 });

    const downloadPromise = page.waitForEvent("download");
    await export3mfBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.3mf$/i);

    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const buf = fs.readFileSync(filePath!);
    expect(buf.byteLength).toBeGreaterThan(200);
    // 3MF is an OPC ZIP package starting with PK\x03\x04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);
    expect(errors).toEqual([]);
  });

  test("updates colors via swatches and supports color undo/redo without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    await page.locator("#settings-btn").click();
    const firstSwatch = page.locator("#swatches .swatch").nth(0);
    const secondSwatch = page.locator("#swatches .swatch").nth(1);
    await expect(firstSwatch).toHaveClass(/active/);

    await secondSwatch.click();
    await expect(secondSwatch).toHaveClass(/active/);
    await expect(firstSwatch).not.toHaveClass(/active/);

    const undoBtn = page.locator("#undo-project");
    const redoBtn = page.locator("#redo-project");
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(firstSwatch).toHaveClass(/active/);
    await expect(secondSwatch).not.toHaveClass(/active/);

    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect(secondSwatch).toHaveClass(/active/);
    expect(errors).toEqual([]);
  });

  test("preserves WebGL integrity when editing lid with stackable preview enabled", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    const metrics = page.locator("#metrics");
    const initialMetrics = (await metrics.textContent()) ?? "";

    await page.locator('summary[data-i18n="box.groupMounting"]').click();
    await page.locator("#stackable-btn").click();
    await expect(page.locator("#stackable-btn")).toHaveClass(/selected/);
    await expect(metrics).not.toHaveText(initialMetrics, { timeout: 15_000 });

    await page.locator('[data-stackpreview="1"]').click();
    await expect(page.locator('[data-stackpreview="1"]')).toHaveClass(/selected/);

    const beforeLidEditMetrics = (await metrics.textContent()) ?? "";

    await page.locator('button.tab-btn[data-tab="lid"]').click();
    await page.locator('summary[data-i18n="lid.groupFinish"]').click();
    await page.locator("#lid-flutes-btn").click();
    await expect(page.locator("#lid-flutes-btn")).toHaveClass(/selected/);
    await expect(metrics).not.toHaveText(beforeLidEditMetrics, { timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test("commits a rectangular cutout directly on the 3D canvas", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    await page.locator('button.tab-btn[data-tab="custom"]').click();
    await page.locator("#custom-rect-btn").click();
    await page.locator("#place-custom-rect").click();
    await expect(page.locator("#place-bar")).toBeVisible();

    const canvas = page.locator("#pane-3d canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.click(cx, cy);

    await expect(page.locator("#place-bar")).toBeHidden({ timeout: 10_000 });
    await expect(page.locator("#tab-count-custom")).toHaveText("1");
    expect(errors).toEqual([]);
  });
});
