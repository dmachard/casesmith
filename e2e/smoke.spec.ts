import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

test.describe("Casesmith E2E", () => {
  test("boots Web Worker + WebGL, updates mesh when a setting changes", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");

    const exportBoxBtn = page.locator("#export-box");
    await expect(exportBoxBtn).toBeEnabled({ timeout: 20_000 });

    const metrics = page.locator("#metrics");
    const initialMetrics = await metrics.textContent();

    const wallInput = page.locator("#wall-thick-input");
    await wallInput.fill("3.5");
    await wallInput.dispatchEvent("change");

    await expect(metrics).not.toHaveText(initialMetrics ?? "", { timeout: 15_000 });
    await expect(exportBoxBtn).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test("imports a KiCad PCB and exports a valid binary STL", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.locator("#export-box")).toBeEnabled({ timeout: 20_000 });

    await page.locator('button.tab-btn[data-tab="custom"]').click();
    await page.locator("#custom-pcb-btn").click();
    await page.locator('button[data-import="pcb"]').click();

    const fixturePath = path.resolve("tests/fixtures/pcb/kicad/microwave.kicad_pcb");
    await page.locator("#pcb-input").setInputFiles(fixturePath);

    const runImportBtn = page.locator("#run-import");
    await expect(runImportBtn).toBeEnabled();
    await runImportBtn.click();

    await expect(page.locator("#pcb-list")).toContainText("microwave");
    const exportBoxBtn = page.locator("#export-box");
    await expect(exportBoxBtn).toBeEnabled({ timeout: 20_000 });

    const downloadPromise = page.waitForEvent("download");
    await exportBoxBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.stl$/i);

    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const buf = fs.readFileSync(filePath!);
    expect(buf.byteLength).toBeGreaterThan(84);
    expect((buf.byteLength - 84) % 50).toBe(0);
    expect(errors).toEqual([]);
  });
});
