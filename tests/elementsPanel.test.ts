import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { upsertCustomFeature } from "../src/cad/project/projectStore";

const mocks = vi.hoisted(() => ({
  rebuild3D: vi.fn(),
  recomputeProposals: vi.fn(),
  setPlacingHole: vi.fn(),
  setMovingRib: vi.fn(),
  refreshCustomHighlight: vi.fn(),
  hoverActions: [] as { title: string; onClick: () => void; del?: boolean }[],
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: (cmd: Parameters<typeof projectStore.dispatch>[0]) => projectStore.dispatch(cmd),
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
import { cancelActiveTool, projectStore, state } from "../src/ui/state";

describe("elements panel model helpers", () => {
  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    state.model.features = [];
    state.model.mountingTabs = false;
    state.model.keyholeMounts = false;
    state.model.gasketGroove = false;
    state.model.dinRailClip = false;
    state.selectedBoxElemId = null;
    state.selectedCustomId = null;
    mocks.hoverActions = [];
    mocks.recomputeProposals.mockClear();
  });

  it("limits auto-port results to wall/lid cutouts and excludes custom items", () => {
    const customPort = {
      id: "custom_port",
      kind: "wall-cutout" as const,
      wall: "front" as const,
      pos: 10,
      z: 8,
      width: 6,
      height: 6,
      shape: "round" as const,
    };
    projectStore.dispatch(
      upsertCustomFeature({
        id: "custom_port",
        label: "Hole",
        sizeText: "Ø6 mm",
        faceLabel: "Front",
        feature: customPort,
      }),
    );
    state.model.features = [
      { ...customPort, id: "front_port" },
      { id: "lid_port", kind: "lid-cutout", x: 10, y: 10, width: 8, height: 8, shape: "round" },
      customPort,
      { id: "engraving", kind: "text", face: "lid", u: 20, v: 20, text: "HI", fontSize: 6, depth: 0.6 },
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

  it("deleting an automatic port records its suppression in ProjectStore", () => {
    state.model.features = [
      { id: "usb_front", kind: "wall-cutout", wall: "front", pos: 20, z: 10, width: 12, height: 6, shape: "slot" },
    ];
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

    expect(state.doc.autoElementEdits.suppressedIds).toEqual(["usb_front"]);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
  });
});
