// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { cancelActiveTool, projectStore } from "../src/ui/state";
import { mountIndexHtml } from "./helpers/domTestEnv";

const mocks = vi.hoisted(() => ({
  importPcbSpec: vi.fn(),
  recomputeProposals: vi.fn(),
  setPlacingHole: vi.fn(),
  refreshCustomHighlight: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: (cmd: Parameters<typeof projectStore.dispatch>[0]) => projectStore.dispatch(cmd),
    importPcbSpec: mocks.importPcbSpec,
    recomputeProposals: mocks.recomputeProposals,
    setPlacingHole: mocks.setPlacingHole,
    refreshCustomHighlight: mocks.refreshCustomHighlight,
  },
}));
vi.mock("../src/ui/i18n", () => ({ t: (key: string) => key }));

describe("Top-level built-in PCB presets button", () => {
  beforeAll(async () => {
    mountIndexHtml();
    const { initCustomPanel } = await import("../src/ui/panels/customPanel");
    initCustomPanel();
  });

  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    mocks.importPcbSpec.mockClear();
  });

  it("opens the preset list directly from the Add tab and imports on click", () => {
    const presetBtn = document.getElementById("custom-pcb-preset-btn") as HTMLButtonElement | null;
    expect(presetBtn).not.toBeNull();
    presetBtn!.click();

    const presetPanel = document.getElementById("pcb-preset-panel")!;
    expect(presetPanel.style.display).toBe("flex");

    const list = document.getElementById("pcb-preset-list")!;
    expect(list.style.display).toBe("grid");
    expect(list.children.length).toBeGreaterThanOrEqual(4);

    const espBtn = list.querySelector<HTMLButtonElement>('[data-preset-id="esp32-devkit"]')!;
    expect(espBtn.classList.contains("tool-card")).toBe(true);
    expect(espBtn.querySelector("svg.btn-ico")).not.toBeNull();
    espBtn.click();

    expect(mocks.importPcbSpec).toHaveBeenCalledOnce();
    const [pcb, appendMode] = mocks.importPcbSpec.mock.calls[0]!;
    expect(pcb.name).toContain("ESP32");
    expect(appendMode).toBe(false);
    expect(presetPanel.style.display).toBe("none");
  });
});
