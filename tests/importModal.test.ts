import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./helpers/fakeDom";

const mocks = vi.hoisted(() => ({
  parseEasyEdaJson: vi.fn(),
  parseAndBuildPcb3d: vi.fn(),
}));

vi.mock("../src/cad/easyeda", () => ({ parseEasyEdaJson: mocks.parseEasyEdaJson }));
vi.mock("../src/cad/photoPcb", () => ({
  buildPcbFromPhoto: vi.fn(),
  imagePointToCropUV: vi.fn(),
  normalizeCrop: vi.fn(),
}));
vi.mock("../src/ui/sceneHelpers", () => ({ parseAndBuildPcb3d: mocks.parseAndBuildPcb3d }));
vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
  localizeError: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  onLangChange: vi.fn(),
}));

const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf8");

describe("Inline PCB import panel", () => {
  beforeEach(() => {
    mocks.parseEasyEdaJson.mockReset();
    mocks.parseAndBuildPcb3d.mockReset();
  });

  it("removes the popup import modal and toggles inline import options directly inside the PCB tab", async () => {
    const { getElementById } = installFakeDom({ html: indexHtml });

    expect(document.getElementById("import-modal")).toBeNull();
    expect(document.getElementById("open-import")).toBeNull();

    const pcbPane = getElementById("tab-pane-circuits")!;
    const importPills = getElementById("import-pills")!;
    const optionsSection = getElementById("import-options-section")!;
    const pcbList = getElementById("pcb-list")!;
    expect(pcbPane.querySelector("#import-pills")?.id).toBe(importPills.id);
    expect(pcbPane.querySelector("#import-options-section")?.id).toBe(optionsSection.id);
    expect(pcbPane.querySelector("#pcb-list")?.id).toBe(pcbList.id);

    const { initImportModal } = await import("../src/ui/importModal");
    initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: () => "eda_7",
      onImportComplete: vi.fn(),
    });
    expect(optionsSection.style.display).toBe("none");

    const easyedaCard = importPills.querySelector('[data-import="easyeda"]')!;
    const photoCard = importPills.querySelector('[data-import="photo"]')!;
    expect(easyedaCard).not.toBeNull();
    expect(photoCard).not.toBeNull();

    easyedaCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(easyedaCard.classList.contains("selected")).toBe(true);
    expect(photoCard.classList.contains("selected")).toBe(false);
    expect(getElementById("import-pane-easyeda")!.style.display).toBe("flex");
    expect(getElementById("import-pane-photo")!.style.display).toBe("none");
    expect(getElementById("import-append")!.checked).toBe(true);

    photoCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(photoCard.classList.contains("selected")).toBe(true);
    expect(easyedaCard.classList.contains("selected")).toBe(false);
    expect(getElementById("import-pane-easyeda")!.style.display).toBe("none");
    expect(getElementById("import-pane-photo")!.style.display).toBe("flex");

    photoCard.click();
    expect(optionsSection.style.display).toBe("none");
    expect(photoCard.classList.contains("selected")).toBe(false);
  });

  it("reports invalid JSON and collapses inline options after importing a valid file", async () => {
    const { getElementById } = installFakeDom({ html: indexHtml });

    mocks.parseEasyEdaJson.mockReturnValue({
      width: 42,
      depth: 30,
      holes: [],
      usbPorts: [],
      originMinX: 0,
      maxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/importModal");
    initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: () => "eda_7",
      onImportComplete,
    });

    const easyedaCard = getElementById("import-pills")!.querySelector('[data-import="easyeda"]')!;
    easyedaCard.click();
    expect(getElementById("import-append")!.checked).toBe(true);

    const input = getElementById("easyeda-input")!;
    input.files = [{ name: "board.json", text: async () => "{" }];
    await input.dispatch("change");
    await getElementById("run-import")!.dispatch("click");

    expect(getElementById("import-error")!.style.display).toBe("block");
    expect(onImportComplete).not.toHaveBeenCalled();
    expect(getElementById("run-import")!.disabled).toBe(false);
    expect(getElementById("import-options-section")!.style.display).toBe("flex");

    input.files = [{ name: "board.json", text: async () => "{}" }];
    await input.dispatch("change");
    await getElementById("run-import")!.dispatch("click");

    expect(onImportComplete).toHaveBeenCalledOnce();
    expect(onImportComplete.mock.calls[0][0]).toMatchObject({
      appendMode: true,
      pcb: {
        id: "eda_7",
        name: "board",
        width: 42,
        depth: 30,
        height: 18,
        holes: [],
        ports: [],
      },
      statusText: "import.statusEda",
    });
    expect(getElementById("import-error")!.style.display).toBe("none");
    expect(getElementById("import-options-section")!.style.display).toBe("none");
    expect(easyedaCard.classList.contains("selected")).toBe(false);
  });
});
