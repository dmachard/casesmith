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
}));

describe("PCB import modal", () => {
  beforeEach(() => {
    mocks.parseEasyEdaJson.mockReset();
    mocks.parseAndBuildPcb3d.mockReset();
  });

  it("reports invalid JSON and can still import the next valid file", async () => {
    const { getElementById } = installFakeDom();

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
    const modal = initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: () => "eda_7",
      onImportComplete,
    });
    modal.open();
    expect(getElementById("import-append").checked).toBe(true);

    const input = getElementById("easyeda-input");
    input.files = [{ name: "board.json", text: async () => "{" }];
    await input.dispatch("change");
    await getElementById("run-import").dispatch("click");

    expect(getElementById("import-error").style.display).toBe("block");
    expect(onImportComplete).not.toHaveBeenCalled();
    expect(getElementById("run-import").disabled).toBe(false);

    input.files = [{ name: "board.json", text: async () => "{}" }];
    await input.dispatch("change");
    await getElementById("run-import").dispatch("click");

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
    expect(getElementById("import-error").style.display).toBe("none");
    expect(getElementById("import-modal").classList.contains("open")).toBe(false);
  });
});
