import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: {
    doc: {
      customHoles: [] as { id: string }[],
      autoElementEdits: { suppressedIds: [] as string[], featureOverrides: {}, ribPositionOverrides: {} },
    },
    model: {
      features: [] as { id: string; kind: string }[],
      mountingTabs: false,
      keyholeMounts: false,
      gasketGroove: false,
      dinRailClip: false,
    },
    suppressedAutoIds: new Set<string>(),
    autoFeatureOverrides: new Map<string, unknown>(),
    autoRibPosOverrides: new Map<string, number>(),
    selectedBoxElemId: null as string | null,
    selectedCustomId: null as string | null,
    movingRib: null as unknown,
  },
  dispatchProject: vi.fn(),
  rebuild3D: vi.fn(),
  recomputeProposals: vi.fn(),
  setPlacingHole: vi.fn(),
  setMovingRib: vi.fn(),
  refreshCustomHighlight: vi.fn(),
  hoverActions: [] as { title: string; onClick: () => void; del?: boolean }[],
}));

vi.mock("../src/ui/state", () => ({ state: mocks.state, hasActiveEnclosure: () => true }));
vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: mocks.dispatchProject,
    rebuild3D: mocks.rebuild3D,
    recomputeProposals: mocks.recomputeProposals,
    setPlacingHole: mocks.setPlacingHole,
    setMovingRib: mocks.setMovingRib,
    refreshCustomHighlight: mocks.refreshCustomHighlight,
  },
}));
vi.mock("../src/ui/dom", () => {
  const element = () => ({
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    appendChild() {},
    innerHTML: "",
    textContent: "",
    className: "",
  });
  return {
    tabCountBox: element(),
    tabCountLid: element(),
    boxElementsSection: element(),
    boxElementsListEl: element(),
    boxElemInspectorSection: element(),
    boxElemInspectorEl: element(),
    resetAutoPortsBtn: element(),
    lidElementsSection: element(),
    lidElementsListEl: element(),
    lidElemInspectorSection: element(),
    lidElemInspectorEl: element(),
    resetLidElementsBtn: element(),
  };
});
vi.mock("../src/ui/viewport/sceneHelpers", () => ({
  attachRowHoverActions: (_row: unknown, actions: typeof mocks.hoverActions) => {
    mocks.hoverActions = actions;
  },
}));
vi.mock("../src/cad/enclosure/enclosure", () => ({
  computeLidElements: () => [],
  computeReinforcementElements: () => [],
  computeVentElements: () => [],
  getSlideEntryWall: () => "front",
  hasLid: () => false,
}));
vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
  localizeAutoElement: (element: { id: string }) => ({ label: element.id, sizeText: "", faceLabel: "" }),
}));

import { getAutoPortFeatures, getRibMoveAxis, renderBoxElements } from "../src/ui/panels/elementsPanel";

describe("elements panel model helpers", () => {
  beforeEach(() => {
    mocks.state.doc.customHoles = [];
    mocks.state.model.features = [];
    mocks.state.doc.autoElementEdits = { suppressedIds: [], featureOverrides: {}, ribPositionOverrides: {} };
    mocks.state.suppressedAutoIds = new Set();
    mocks.state.autoFeatureOverrides = new Map();
    mocks.state.autoRibPosOverrides = new Map();
    mocks.state.selectedBoxElemId = null;
    mocks.state.selectedCustomId = null;
    mocks.hoverActions = [];
  });

  it("limits auto-port results to wall/lid cutouts and excludes custom items", () => {
    mocks.state.doc.customHoles = [{ id: "custom_port" }];
    mocks.state.model.features = [
      { id: "front_port", kind: "wall-cutout" },
      { id: "lid_port", kind: "lid-cutout" },
      { id: "custom_port", kind: "wall-cutout" },
      { id: "engraving", kind: "text" },
    ];

    expect(getAutoPortFeatures().map((feature) => feature.id)).toEqual(["front_port", "lid_port"]);
  });

  it("routes movable element IDs to the correct drag axis", () => {
    expect(getRibMoveAxis("lid_screw_0")).toBe("xy");
    expect(getRibMoveAxis("vent_lid")).toBe("xy");
    expect(getRibMoveAxis("rib_floor_x_0")).toBe("y");
    expect(getRibMoveAxis("rib_floor_y_0")).toBe("x");
    expect(getRibMoveAxis("wall_gusset_0")).toBe("x");
  });

  it("deleting an automatic port records its suppression in the project command", () => {
    const port = { id: "usb_front", kind: "wall-cutout" };
    mocks.state.model.features = [port];
    Object.assign(globalThis, {
      document: {
        createElement: () => ({
          style: {},
          classList: { add() {}, toggle() {} },
          addEventListener() {},
          appendChild() {},
        }),
      },
    });

    renderBoxElements();
    mocks.hoverActions.find((action) => action.del)?.onClick();

    expect(mocks.dispatchProject).toHaveBeenCalledOnce();
    const command = mocks.dispatchProject.mock.calls[0][0];
    expect(command.label).toBe("Delete automatic port");
    expect(command.reduce(mocks.state.doc).autoElementEdits.suppressedIds).toEqual(["usb_front"]);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
  });
});
