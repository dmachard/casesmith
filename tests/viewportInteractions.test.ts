import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { importPcb } from "../src/cad/project/projectStore";

const mocks = vi.hoisted(() => ({
  recomputeProposals: vi.fn(),
  action: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: (cmd: Parameters<typeof projectStore.dispatch>[0]) => projectStore.dispatch(cmd),
    setMeasureMode: mocks.action,
    setPlacingHole: mocks.action,
    hidePlacementGuides: mocks.action,
  },
}));
vi.mock("../src/ui/dom", () => {
  const element = () => ({ style: {}, addEventListener() {}, classList: { toggle() {} } });
  return {
    customDiamRow: element(),
    customRectRow: element(),
    customTextRow: element(),
    dimBadge1: element(),
    dimBadge2: element(),
    placeBarLabelEl: element(),
    placeCancelBtn: element(),
    placeRotateBtn: element(),
  };
});
vi.mock("../src/ui/panels/customPanel", () => ({ renderCustomHoles: vi.fn() }));
vi.mock("../src/ui/panels/elementsPanel", () => ({
  getAutoPortFeatures: () => [],
  renderBoxElements: vi.fn(),
  startEditingAutoPort: vi.fn(),
}));
vi.mock("../src/ui/panels/pcbPanel", () => ({ rotateMovingPcb: vi.fn(), setMovingPcb: vi.fn() }));
vi.mock("../src/ui/i18n", () => ({ t: (key: string) => key }));

import { initViewportInteractions } from "../src/ui/viewport/viewportInteractions";
import { cancelActiveTool, enterMovingPcbTool, projectStore, startPcbDrag, state } from "../src/ui/state";

describe("viewport interactions", () => {
  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      importPcb({ id: "pcb_1", name: "Main", width: 50, depth: 30, height: 10, holeInset: 2 }, false),
    );
    state.activePlacements = [{ pcbId: "pcb_1", name: "Main", x: 10, y: 20, width: 50, depth: 30 }];
    enterMovingPcbTool("pcb_1");
    startPcbDrag({
      startHitX: 0,
      startHitY: 0,
      startPlX: 10,
      startPlY: 20,
      zPlane: 3,
      curDx: 1.26,
      curDy: -0.46,
    });
    mocks.recomputeProposals.mockClear();
  });

  it("commits one rounded PCB position to ProjectStore when drag ends and returns to idle on Escape", () => {
    const canvasListeners = new Map<string, (event: unknown) => void>();
    const windowListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: {
        addEventListener: (event: string, listener: (event: unknown) => void) => windowListeners.set(event, listener),
      },
    });
    const canvas = {
      style: {},
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const placement = { hidePlacementGuides: vi.fn() };
    const viewport = { camera: {}, renderer: { domElement: canvas }, controls: { enabled: false } };

    initViewportInteractions(viewport as never, {
      placement: placement as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("pointerup")?.({ button: 0 });

    expect(state.tool).toEqual({ mode: "movingPcb", pcbId: "pcb_1", drag: null });
    expect(placement.hidePlacementGuides).toHaveBeenCalledOnce();
    expect(state.doc.pcbs[0].manualPos).toEqual({ x: 11.3, y: 19.5 });
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);

    windowListeners.get("keydown")?.({ key: "Escape" });
    expect(state.tool).toEqual({ mode: "idle" });
  });
});
