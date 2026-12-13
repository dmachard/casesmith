// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountIndexHtml } from "./helpers/domTestEnv";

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

function setInputFiles(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change"));
}

function dispatchFileDrop(target: HTMLElement, files: File[]): void {
  const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, "dataTransfer", { value: { files } });
  target.dispatchEvent(dropEvent);
}

describe("Inline PCB import panel", () => {
  beforeEach(() => {
    mocks.parseEasyEdaJson.mockReset();
    mocks.parseEagleBrd.mockReset();
    mocks.parseKicadPcb.mockReset();
    mocks.parseAndBuildPcb3d.mockReset();
  });

  it("removes the popup import modal and toggles inline import options directly inside the PCB tab", async () => {
    const { getById } = mountIndexHtml();

    expect(document.getElementById("import-modal")).toBeNull();
    expect(document.getElementById("open-import")).toBeNull();

    const pcbPane = getById("tab-pane-circuits");
    const importPills = getById("import-pills");
    const optionsSection = getById("import-options-section");
    const pcbList = getById("pcb-list");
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

    const pcbCard = importPills.querySelector<HTMLButtonElement>('[data-import="pcb"]')!;
    const photoCard = importPills.querySelector<HTMLButtonElement>('[data-import="photo"]')!;
    expect(pcbCard).not.toBeNull();
    expect(photoCard).not.toBeNull();

    pcbCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(pcbCard.classList.contains("selected")).toBe(true);
    expect(photoCard.classList.contains("selected")).toBe(false);
    expect(getById("import-pane-pcb").style.display).toBe("flex");
    expect(getById("import-pane-photo").style.display).toBe("none");
    expect(getById<HTMLInputElement>("import-append").checked).toBe(true);

    photoCard.click();
    expect(optionsSection.style.display).toBe("flex");
    expect(photoCard.classList.contains("selected")).toBe(true);
    expect(pcbCard.classList.contains("selected")).toBe(false);
    expect(getById("import-pane-pcb").style.display).toBe("none");
    expect(getById("import-pane-photo").style.display).toBe("flex");

    photoCard.click();
    expect(optionsSection.style.display).toBe("none");
    expect(photoCard.classList.contains("selected")).toBe(false);
  });

  it("reports invalid JSON and collapses inline options after importing a valid file", async () => {
    const { getById } = mountIndexHtml();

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

    const pcbCard = getById("import-pills").querySelector<HTMLButtonElement>('[data-import="pcb"]')!;
    pcbCard.click();
    expect(getById<HTMLInputElement>("import-append").checked).toBe(true);

    const input = getById<HTMLInputElement>("pcb-input");
    const runBtn = getById<HTMLButtonElement>("run-import");
    setInputFiles(input, [new File(["{"], "board.json", { type: "application/json" })]);
    runBtn.click();

    await vi.waitFor(() => {
      expect(getById("import-error").style.display).toBe("block");
    });
    expect(onImportComplete).not.toHaveBeenCalled();
    expect(runBtn.disabled).toBe(false);
    expect(getById("import-options-section").style.display).toBe("flex");

    setInputFiles(input, [new File(["{}"], "board.json", { type: "application/json" })]);
    runBtn.click();

    await vi.waitFor(() => {
      expect(onImportComplete).toHaveBeenCalledOnce();
    });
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
    expect(getById("import-error").style.display).toBe("none");
    expect(getById("import-options-section").style.display).toBe("none");
    expect(pcbCard.classList.contains("selected")).toBe(false);
  });

  it("imports an EAGLE board through the inline PCB flow", async () => {
    const { getById } = mountIndexHtml();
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

    getById("import-pills").querySelector<HTMLButtonElement>('[data-import="pcb"]')!.click();
    const pcbPane = getById("tab-pane-circuits");
    expect(getById("pcb-input").getAttribute("accept")).toBe(".json,.brd,.kicad_pcb");
    dispatchFileDrop(pcbPane, [new File(["<eagle/>"], "DVI.brd", { type: "application/xml" })]);
    getById<HTMLButtonElement>("run-import").click();

    await vi.waitFor(() => {
      expect(mocks.parseEagleBrd).toHaveBeenCalledWith("<eagle/>");
    });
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
    const { getById } = mountIndexHtml();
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

    getById("import-pills").querySelector<HTMLButtonElement>('[data-import="pcb"]')!.click();
    const pcbPane = getById("tab-pane-circuits");
    expect(getById("pcb-input").getAttribute("accept")).toBe(".json,.brd,.kicad_pcb");
    dispatchFileDrop(pcbPane, [new File(["(kicad_pcb)"], "ecc83-pp.kicad_pcb", { type: "application/octet-stream" })]);
    getById<HTMLButtonElement>("run-import").click();

    await vi.waitFor(() => {
      expect(mocks.parseKicadPcb).toHaveBeenCalledWith("(kicad_pcb)");
    });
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

  it("shows an inline port preview before importing so false positives can be unchecked and dimensions adjusted", async () => {
    const { getById } = mountIndexHtml();
    mocks.parseEasyEdaJson.mockReturnValue({
      width: 60,
      depth: 40,
      holes: [{ x: 4, y: 4, diameter: 3 }],
      usbPorts: [
        { wall: "left", pos: 20, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        { wall: "back", pos: 30, label: "USB-A", width: 15, height: 7.5, centerAbovePcb: 3.5, shape: "rect" },
      ],
      originMinX: 0,
      originMaxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => false,
      nextPcbId: (prefix) => `${prefix}_1`,
      onImportComplete,
    });

    getById("import-pills").querySelector<HTMLButtonElement>('[data-import="pcb"]')!.click();
    const previewSection = getById("import-preview-section");
    expect(previewSection.style.display).toBe("none");

    const input = getById<HTMLInputElement>("pcb-input");
    setInputFiles(input, [new File(["{}"], "board.json", { type: "application/json" })]);

    const portsList = getById("import-preview-ports");
    await vi.waitFor(() => {
      expect(previewSection.style.display).toBe("flex");
      expect(portsList.children).toHaveLength(2);
    });

    const rows = Array.from(portsList.children);
    const firstNums = rows[0].querySelectorAll<HTMLInputElement>('input[type="number"]');
    firstNums[0].value = "12.5";
    firstNums[0].dispatchEvent(new Event("change"));
    firstNums[1].value = "6";
    firstNums[1].dispatchEvent(new Event("change"));

    const secondCheckbox = rows[1].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    secondCheckbox.checked = false;
    secondCheckbox.dispatchEvent(new Event("change"));

    getById<HTMLButtonElement>("run-import").click();

    await vi.waitFor(() => {
      expect(onImportComplete).toHaveBeenCalledOnce();
    });
    expect(onImportComplete.mock.calls[0][0].pcb.ports).toEqual([
      expect.objectContaining({ label: "USB-C", width: 12.5, height: 6 }),
    ]);
    expect(previewSection.style.display).toBe("none");
    expect(portsList.children).toHaveLength(0);
  });

  it("shows an inline push-button preview with enable toggle, cap diameter, and editable actuatorHeight", async () => {
    const { getById } = mountIndexHtml();
    mocks.parseEasyEdaJson.mockReturnValue({
      width: 60,
      depth: 40,
      holes: [],
      usbPorts: [],
      buttons: [
        { x: 20, y: 15, label: "SW1", shape: "round", capDiameter: 5.5, actuatorHeight: 3.5 },
        { x: 40, y: 25, label: "SW2", shape: "round", capDiameter: 5.5, actuatorHeight: 5 },
      ],
      originMinX: 0,
      originMaxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/io/importModal");
    initImportModal({
      hasExistingPcbs: () => false,
      nextPcbId: (prefix) => `${prefix}_1`,
      onImportComplete,
    });

    getById("import-pills").querySelector<HTMLButtonElement>('[data-import="pcb"]')!.click();
    setInputFiles(getById<HTMLInputElement>("pcb-input"), [
      new File(["{}"], "board.json", { type: "application/json" }),
    ]);

    const btnList = getById("import-preview-buttons");
    await vi.waitFor(() => {
      expect(btnList.children).toHaveLength(2);
    });

    const rows = Array.from(btnList.children);
    const nums = rows[0].querySelectorAll<HTMLInputElement>('input[type="number"]');
    expect(nums.length).toBe(2);
    nums[0].value = "6.5";
    nums[0].dispatchEvent(new Event("change"));
    nums[1].value = "4.5";
    nums[1].dispatchEvent(new Event("change"));

    const secondCheckbox = rows[1].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    secondCheckbox.checked = false;
    secondCheckbox.dispatchEvent(new Event("change"));

    getById<HTMLButtonElement>("run-import").click();

    await vi.waitFor(() => {
      expect(onImportComplete).toHaveBeenCalledOnce();
    });
    expect(onImportComplete.mock.calls[0][0].pcb.buttons).toEqual([
      expect.objectContaining({ label: "SW1", capDiameter: 6.5, actuatorHeight: 4.5 }),
    ]);
    expect(btnList.children).toHaveLength(0);
  });
});
