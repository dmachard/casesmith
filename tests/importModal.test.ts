import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./helpers/fakeDom";

const mocks = vi.hoisted(() => ({
  parseEasyEdaJson: vi.fn(),
  parseEagleBrd: vi.fn(),
  parseKicadPcb: vi.fn(),
  parseAndBuildPcb3d: vi.fn(),
}));

vi.mock("../src/cad/importers/easyeda", () => ({ parseEasyEdaJson: mocks.parseEasyEdaJson }));
vi.mock("../src/cad/importers/eagle", () => ({ parseEagleBrd: mocks.parseEagleBrd }));
vi.mock("../src/cad/importers/kicad", () => ({ parseKicadPcb: mocks.parseKicadPcb }));
vi.mock("../src/cad/importers/photoPcb", () => ({
  buildPcbFromPhoto: vi.fn(),
  imagePointToCropUV: vi.fn(),
  normalizeCrop: vi.fn(),
}));
vi.mock("../src/ui/viewport/sceneHelpers", () => ({ parseAndBuildPcb3d: mocks.parseAndBuildPcb3d }));
vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
  localizeError: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  onLangChange: vi.fn(),
}));

const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf8");

describe("Inline PCB import panel", () => {
  beforeEach(() => {
    mocks.parseEasyEdaJson.mockReset();
    mocks.parseEagleBrd.mockReset();
    mocks.parseKicadPcb.mockReset();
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

    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: (prefix) => `${prefix}_7`,
      onImportComplete: vi.fn(),
    });
    expect(optionsSection.style.display).toBe("none");

    const pcbCard = importPills.querySelector('[data-import="pcb"]')!;
    const photoCard = importPills.querySelector('[data-import="photo"]')!;
    expect(pcbCard).not.toBeNull();
    expect(photoCard).not.toBeNull();

    pcbCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(pcbCard.classList.contains("selected")).toBe(true);
    expect(photoCard.classList.contains("selected")).toBe(false);
    expect(getElementById("import-pane-pcb")!.style.display).toBe("flex");
    expect(getElementById("import-pane-photo")!.style.display).toBe("none");
    expect(getElementById("import-append")!.checked).toBe(true);

    photoCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(photoCard.classList.contains("selected")).toBe(true);
    expect(pcbCard.classList.contains("selected")).toBe(false);
    expect(getElementById("import-pane-pcb")!.style.display).toBe("none");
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
      originMaxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: (prefix) => `${prefix}_7`,
      onImportComplete,
    });

    const pcbCard = getElementById("import-pills")!.querySelector('[data-import="pcb"]')!;
    pcbCard.click();
    expect(getElementById("import-append")!.checked).toBe(true);

    const input = getElementById("pcb-input")!;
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
      statusText: "import.statusPcb",
    });
    expect(getElementById("import-error")!.style.display).toBe("none");
    expect(getElementById("import-options-section")!.style.display).toBe("none");
    expect(pcbCard.classList.contains("selected")).toBe(false);
  });

  it("imports an EAGLE board through the inline PCB flow", async () => {
    const { getElementById } = installFakeDom({ html: indexHtml });
    mocks.parseEagleBrd.mockReturnValue({
      width: 30.5,
      depth: 19.1,
      holes: [{ x: 4, y: 5, diameter: 2.5 }],
      usbPorts: [{ wall: "back", pos: 15, label: "HDMI", width: 16, height: 5.5, centerAbovePcb: 2.5, shape: "slot" }],
      originMinX: 0,
      originMaxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => false,
      nextPcbId: (prefix) => `${prefix}_7`,
      onImportComplete,
    });

    getElementById("import-pills")!.querySelector('[data-import="pcb"]')!.click();
    const pcbPane = getElementById("tab-pane-circuits")!;
    expect(getElementById("pcb-input")!.getAttribute("accept")).toBe(".json,.brd,.kicad_pcb");
    pcbPane.dispatchEvent("drop", {
      dataTransfer: { files: [{ name: "DVI.brd", type: "application/xml", text: async () => "<eagle/>" }] },
    });
    await getElementById("run-import")!.dispatch("click");

    expect(mocks.parseEagleBrd).toHaveBeenCalledWith("<eagle/>");
    expect(onImportComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        pcb: expect.objectContaining({
          id: "eagle_7",
          name: "DVI",
          width: 30.5,
          depth: 19.1,
          holes: [{ x: 4, y: 5, diameter: 2.5 }],
          ports: [expect.objectContaining({ label: "HDMI", wall: "back" })],
        }),
        statusText: "import.statusPcb",
      }),
    );
  });

  it("imports a KiCad board through the inline PCB flow", async () => {
    const { getElementById } = installFakeDom({ html: indexHtml });
    mocks.parseKicadPcb.mockReturnValue({
      width: 52.1,
      depth: 46.4,
      holes: [{ x: 3.8, y: 42.5, diameter: 3.2 }],
      usbPorts: [],
      originMinX: 121.285,
      originMaxY: 136.525,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => false,
      nextPcbId: (prefix) => `${prefix}_7`,
      onImportComplete,
    });

    getElementById("import-pills")!.querySelector('[data-import="pcb"]')!.click();
    const pcbPane = getElementById("tab-pane-circuits")!;
    expect(getElementById("pcb-input")!.getAttribute("accept")).toBe(".json,.brd,.kicad_pcb");
    pcbPane.dispatchEvent("drop", {
      dataTransfer: {
        files: [{ name: "ecc83-pp.kicad_pcb", type: "application/octet-stream", text: async () => "(kicad_pcb)" }],
      },
    });
    await getElementById("run-import")!.dispatch("click");

    expect(mocks.parseKicadPcb).toHaveBeenCalledWith("(kicad_pcb)");
    expect(onImportComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        pcb: expect.objectContaining({
          id: "kicad_7",
          name: "ecc83-pp",
          width: 52.1,
          depth: 46.4,
          holes: [{ x: 3.8, y: 42.5, diameter: 3.2 }],
          ports: [],
        }),
        statusText: "import.statusPcb",
      }),
    );
  });
});
