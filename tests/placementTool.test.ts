import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

const mocks = vi.hoisted(() => ({
  state: {
    model: {
      width: 60,
      depth: 40,
      height: 20,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      lidClosure: "snap",
      features: [] as unknown[],
    },
    doc: { customHoles: [] as unknown[], lidThickness: 2.4 },
    measureActive: false,
    placingHole: null as unknown,
    editingAutoPortBackup: null as unknown,
    editingBackup: null as unknown,
    movingRib: null as unknown,
    movingPcbId: null as unknown,
    selectedCustomId: null as string | null,
    selectedBoxElemId: null as string | null,
    showLid: true,
    lidExploded: false,
  },
}));

vi.mock("../src/ui/state", () => ({ state: mocks.state }));
vi.mock("../src/ui/dom", () => {
  const element = () => ({
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    appendChild() {},
    clientWidth: 800,
    clientHeight: 600,
    textContent: "",
    value: "",
  });
  return {
    customDiamInput: element(),
    customDiamRow: element(),
    customHoleBtn: element(),
    customRectBtn: element(),
    customRectH: element(),
    customRectRow: element(),
    customRectW: element(),
    customTextAlignBtns: [],
    customTextBtn: element(),
    customTextInput: element(),
    customTextRow: element(),
    customTextSize: element(),
    dimBadge1: element(),
    dimBadge2: element(),
    pane3d: element(),
    placeBarEl: element(),
    placeBarLabelEl: element(),
    placeHintEl: element(),
    placeRotateBtn: element(),
  };
});
vi.mock("../src/ui/actions", () => ({
  actions: { setMeasureMode: vi.fn(), setPlacingHole: vi.fn(), setOrbitEnabled: vi.fn() },
}));
vi.mock("../src/ui/panels/customPanel", () => ({ renderCustomHoles: vi.fn() }));
vi.mock("../src/ui/panels/elementsPanel", () => ({ getRibMoveAxis: () => "x", renderBoxElements: vi.fn() }));
vi.mock("../src/ui/panels/pcbPanel", () => ({ setMovingPcb: vi.fn() }));
vi.mock("../src/ui/viewport/sceneHelpers", () => ({ disposeSceneObject: vi.fn() }));
vi.mock("../src/ui/i18n", () => ({
  localizeAutoElement: (element: { id: string }) => ({ label: element.id }),
  t: (key: string) => key,
}));

import { createPlacementTool } from "../src/ui/viewport/placementTool";
import { state } from "../src/ui/state";

describe("placement tool", () => {
  beforeEach(() => {
    state.measureActive = false;
    state.placingHole = null;
    state.editingAutoPortBackup = null;
    state.editingBackup = null;
    state.movingRib = null;
    state.movingPcbId = null;
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
  });

  it("rotates a rectangular placement by swapping its dimensions and restores the idle state on cancel", () => {
    const tool = createPlacementTool(
      {
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
      } as never,
      {
        setMeasureMode: vi.fn(),
        rebuild3D: vi.fn(),
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );

    tool.setPlacingHole({ kind: "hole", label: "USB", width: 12, height: 5, shape: "rect" });
    tool.rotateCurrentPlacement();

    expect(state.placingHole).toMatchObject({ kind: "hole", width: 5, height: 12, shape: "rect" });
    expect(tool.ghostGroup.children).toHaveLength(2);

    tool.setPlacingHole(null);
    expect(state.placingHole).toBeNull();
    expect(tool.ghostGroup.visible).toBe(false);
  });
});
