import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: {
    doc: { pcbs: [{ id: "pcb_1" }], customHoles: [], boxForm: "box" },
    activePlacements: [{ pcbId: "pcb_1" }],
    pcbDrag: null as {
      pcbId: string;
      startHitX: number;
      startHitY: number;
      startPlX: number;
      startPlY: number;
      zPlane: number;
      curDx: number;
      curDy: number;
    } | null,
    movingPcbId: "pcb_1" as string | null,
    movingRib: null as unknown,
    placingHole: null as unknown,
    measureActive: false,
    pointerDownXY: null as [number, number] | null,
  },
  dispatchProject: vi.fn(),
  recomputeProposals: vi.fn(),
  action: vi.fn(),
}));

vi.mock("../src/ui/state", () => ({ state: mocks.state }));
vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: mocks.dispatchProject,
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
import { actions } from "../src/ui/actions";
import { state } from "../src/ui/state";

describe("viewport interactions", () => {
  beforeEach(() => {
    state.pcbDrag = {
      pcbId: "pcb_1",
      startHitX: 0,
      startHitY: 0,
      startPlX: 10,
      startPlY: 20,
      zPlane: 3,
      curDx: 1.26,
      curDy: -0.46,
    };
    mocks.dispatchProject.mockClear();
    mocks.recomputeProposals.mockClear();
  });

  it("commits one rounded PCB position when the drag ends", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: { addEventListener() {} },
    });
    const canvas = {
      style: {},
      addEventListener: (event: string, listener: (event: unknown) => void) => listeners.set(event, listener),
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

    listeners.get("pointerup")?.({ button: 0 });

    expect(state.pcbDrag).toBeNull();
    expect(placement.hidePlacementGuides).toHaveBeenCalledOnce();
    expect(actions.dispatchProject).toHaveBeenCalledOnce();
    const command = mocks.dispatchProject.mock.calls[0][0];
    expect(command.label).toBe("Move PCB");
    expect(command.reduce(state.doc).pcbs).toEqual([{ id: "pcb_1", manualPos: { x: 11.3, y: 19.5 } }]);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
  });
});
