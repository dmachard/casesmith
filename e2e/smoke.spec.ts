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

    const exportStlSelect = page.locator("#export-stl-select");
    await expect(exportStlSelect).toBeEnabled({ timeout: 20_000 });

    const metrics = page.locator("#metrics");
    const initialMetrics = await metrics.textContent();

    const wallInput = page.locator("#wall-thick-input");
    await wallInput.fill("3.5");
    await wallInput.dispatchEvent("change");

    await expect(metrics).not.toHaveText(initialMetrics ?? "", { timeout: 15_000 });
    await expect(exportStlSelect).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test("imports a KiCad PCB and exports a valid binary STL", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    await page.locator('button.tab-btn[data-tab="custom"]').click();
    await page.locator("#custom-pcb-btn").click();

    const fixturePath = path.resolve("tests/fixtures/pcb/kicad/microwave.kicad_pcb");
    await page.locator("#pcb-input").setInputFiles(fixturePath);

    const runImportBtn = page.locator("#run-import");
    await expect(runImportBtn).toBeEnabled();
    await runImportBtn.click();

    await expect(page.locator("#pcb-list")).toContainText("microwave");
    const exportStlSelect = page.locator("#export-stl-select");
    await expect(exportStlSelect).toBeEnabled({ timeout: 20_000 });

    const downloadPromise = page.waitForEvent("download");
    await exportStlSelect.selectOption("box");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.stl$/i);

    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const buf = fs.readFileSync(filePath!);
    expect(buf.byteLength).toBeGreaterThan(84);
    expect((buf.byteLength - 84) % 50).toBe(0);
    expect(errors).toEqual([]);
  });

  test("saves a project, reloads, reopens it, and verifies dimensions and undo/redo", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.addInitScript(() => {
      delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
      delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    const wallInput = page.locator("#wall-thick-input");
    const undoBtn = page.locator("#undo-project");
    const redoBtn = page.locator("#redo-project");

    await wallInput.fill("3.2");
    await wallInput.dispatchEvent("change");
    await expect(undoBtn).toBeEnabled();

    await page.locator("#save-project").click();
    await expect(page.locator("#save-modal")).toHaveClass(/open/);

    const downloadPromise = page.waitForEvent("download");
    await page.locator("#confirm-save").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.casesmith\.json$/);
    const savedPath = await download.path();
    expect(savedPath).not.toBeNull();

    await page.reload();
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });
    await expect(wallInput).toHaveValue("2");
    await expect(undoBtn).toBeDisabled();

    await page.locator("#project-input").setInputFiles(savedPath!);
    await expect(wallInput).toHaveValue("3.2", { timeout: 15_000 });
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });
    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeDisabled();

    await wallInput.fill("2.5");
    await wallInput.dispatchEvent("change");
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(wallInput).toHaveValue("3.2");
    await expect(redoBtn).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test("switches PCB enclosure between box and round forms and updates volume for clamshell/screws", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("#export-stl-select")).toBeEnabled({ timeout: 20_000 });

    await page.locator('button.tab-btn[data-tab="custom"]').click();
    await page.locator("#custom-pcb-btn").click();
    await page.locator("#pcb-input").setInputFiles(path.resolve("tests/fixtures/pcb/kicad/microwave.kicad_pcb"));
    await expect(page.locator("#run-import")).toBeEnabled();
    await page.locator("#run-import").click();
    await expect(page.locator("#pcb-list")).toContainText("microwave");

    const metrics = page.locator("#metrics");
    const boxFormBtn = page.locator('button[data-form="box"]');
    const roundFormBtn = page.locator('button[data-form="round"]');
    const snapBtn = page.locator('button[data-lid="snap"]');
    const clamshellBtn = page.locator('button[data-lid="clamshell"]');
    const screwsBtn = page.locator('button[data-lid="screws"]');

    await page.locator('button.tab-btn[data-tab="lid"]').click();
    await snapBtn.click();
    await expect(snapBtn).toHaveClass(/selected/);
    const boxSnapMetrics = (await metrics.textContent()) ?? "";

    await clamshellBtn.click();
    await expect(clamshellBtn).toHaveClass(/selected/);
    await expect(metrics).not.toHaveText(boxSnapMetrics, { timeout: 15_000 });

    await page.locator('button.tab-btn[data-tab="box"]').click();
    await roundFormBtn.click();
    await expect(roundFormBtn).toHaveClass(/selected/);

    await page.locator('button.tab-btn[data-tab="lid"]').click();
    await snapBtn.click();
    await expect(snapBtn).toHaveClass(/selected/);
    const roundSnapMetrics = (await metrics.textContent()) ?? "";

    await clamshellBtn.click();
    await expect(clamshellBtn).toHaveClass(/selected/);
    await expect(metrics).not.toHaveText(roundSnapMetrics, { timeout: 15_000 });
    const roundClamshellMetrics = (await metrics.textContent()) ?? "";

    await screwsBtn.click();
    await expect(screwsBtn).toHaveClass(/selected/);
    await expect(metrics).not.toHaveText(roundClamshellMetrics, { timeout: 15_000 });

    await page.locator('button.tab-btn[data-tab="box"]').click();
    await boxFormBtn.click();
    await expect(boxFormBtn).toHaveClass(/selected/);
    expect(errors).toEqual([]);
  });
});
