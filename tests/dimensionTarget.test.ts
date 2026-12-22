import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import type { BoxAutoElement, EnclosureModel } from "../src/cad/enclosure/enclosure";

const mocks = vi.hoisted(() => ({
  dispatchProject: vi.fn(),
  recomputeProposals: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: mocks.dispatchProject,
    recomputeProposals: mocks.recomputeProposals,
  },
}));
vi.mock("../src/ui/dom", () => {
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} });
  return {
    customDiamInput: el(),
    customDiamDepth: el(),
    customDiamRow: el(),
    customHoleBtn: el(),
    customRectBtn: el(),
    customRectH: el(),
    customRectDepth: el(),
    customRectRow: el(),
    customRectW: el(),
    customTextAlignBtns: [],
    customTextModeBtns: [],
    customTextFontSelect: el(),
    customTextBtn: el(),
    customTextInput: el(),
    customTextRow: el(),
    customTextSize: el(),
    customSvgBtn: el(),
    customSvgDepth: el(),
    customSvgModeBtns: [],
    customSvgRow: el(),
    customSvgSize: el(),
    dimBadge1: el(),
    dimBadge2: el(),
    dimBadge3: el(),
    dimBadge4: el(),
    pane3d: el(),
    placeBarEl: el(),
    placeBarLabelEl: el(),
    placeHintEl: el(),
    placeRotateBtn: el(),
  };
});
vi.mock("../src/ui/panels/elementsPanel", () => ({
  getRibMoveAxis: (id: string) =>
    id === "__handles__" ? "xz" : id === "lid_screw_0" || id === "__feet__" ? "xy" : "x",
}));

import { toggleAutoElementLock } from "../src/cad/project/projectStore";
import { projectStore } from "../src/ui/state";
import {
  buildAutoElementDimensionTarget,
  buildAutoPortDimensionTarget,
  buildCustomDimensionTarget,
  showDimensionTarget,
} from "../src/ui/viewport/dimensionTarget";

const MODEL: EnclosureModel = {
  width: 80,
  depth: 60,
  height: 35,
  wallThickness: 2.4,
  floorThickness: 2.4,
  hollow: true,
  features: [],
};

describe("unified dimensionTarget adapters", () => {
  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    mocks.dispatchProject.mockClear();
    mocks.recomputeProposals.mockClear();
  });

  it("marks feet and lid screws as round so diameter (Ø) badge is rendered, and blocks non-handle resize", () => {
    const foot: BoxAutoElement = {
      id: "__feet__",
      label: "Foot",
      faceLabel: "Floor",
      sizeText: "Ø8 mm",
      kind: "mount",
      box: { cx: 15, cy: 15, z0: -3, w: 8, d: 8, h: 3 },
    };
    const footTarget = buildAutoElementDimensionTarget(foot, MODEL, { x: 0, y: 0 }, 35, vi.fn());
    expect(footTarget.box.isRound).toBe(true);
    expect(footTarget.sizeEditable).toBe(true);
    expect(footTarget.onEditSize).toBeDefined();
    footTarget.onEditSize!("diameter", 12);
    expect(mocks.dispatchProject).toHaveBeenCalledTimes(1);
    mocks.dispatchProject.mockClear();

    const screw: BoxAutoElement = {
      id: "lid_screw_0",
      label: "Screw",
      faceLabel: "Lid",
      sizeText: "Ø6 mm",
      kind: "screw",
      onLid: true,
      box: { cx: 10, cy: 10, z0: 35, w: 6, d: 6, h: 3 },
    };
    const screwTarget = buildAutoElementDimensionTarget(screw, MODEL, { x: 0, y: 0 }, 38, vi.fn());
    expect(screwTarget.box.isRound).toBe(true);
    expect(screwTarget.sizeEditable).toBe(true);
  });

  it("routes custom, autoPort, and handle targets through showDimensionTarget with shared lock guards", () => {
    const guides = { showEditableFeatureDimensions: vi.fn() };
    const box = {
      center: new THREE.Vector3(40, 0, 17.5),
      normal: new THREE.Vector3(0, -1, 0),
      w: 10,
      h: 10,
      isRound: true,
      onLid: false,
    };
    const onLockChanged = vi.fn();
    const customTarget = buildCustomDimensionTarget(
      {
        id: "c1",
        label: "Plot",
        sizeText: "Ø10 mm",
        faceLabel: "Front",
        feature: {
          id: "c1",
          kind: "standoff",
          x: 0,
          y: 0,
          outerDiameter: 10,
          holeDiameter: 3,
          height: 6,
          face: "front",
          side: "outer",
          pos: 40,
          z: 17.5,
        },
        lockedDims: ["maxZ"],
      },
      box,
      MODEL,
      onLockChanged,
    );
    showDimensionTarget(guides, customTarget, { x: 0, y: 0 });
    expect(guides.showEditableFeatureDimensions).toHaveBeenCalledOnce();
    // Editing opposite edge (minZ) while maxZ is locked must be ignored
    customTarget.onEditEdge("minZ", 5);
    expect(mocks.dispatchProject).not.toHaveBeenCalled();

    // Auto port respects shared session lock too
    const portFeat = {
      id: "usb_0",
      kind: "wall-cutout" as const,
      wall: "front" as const,
      pos: 40,
      z: 17.5,
      width: 12,
      height: 6,
      shape: "rect" as const,
    };
    projectStore.dispatch(toggleAutoElementLock("usb_0", "maxX"));
    const portTarget = buildAutoPortDimensionTarget(portFeat, box, MODEL, onLockChanged);
    expect(portTarget.lockedDims).toEqual(["maxX"]);
    portTarget.onEditEdge("minX", 10);
    expect(mocks.dispatchProject).not.toHaveBeenCalled();
    projectStore.dispatch(toggleAutoElementLock("usb_0", "maxX"));
  });

  it("repositions text and svg features from edge distance edits using their rendered box size", () => {
    const textBox = {
      center: new THREE.Vector3(40, 0, 17.5),
      normal: new THREE.Vector3(0, -1, 0),
      w: 20,
      h: 8,
      isRound: false,
      onLid: false,
    };
    const textTarget = buildCustomDimensionTarget(
      {
        id: "txt_1",
        label: "Text",
        sizeText: "8 mm",
        faceLabel: "Front",
        feature: { id: "txt_1", kind: "text", face: "front", text: "HI", u: 40, v: 17.5, fontSize: 8, depth: 0.6 },
      },
      textBox,
      MODEL,
      vi.fn(),
    );
    textTarget.onEditEdge("minX", 5);
    expect(mocks.dispatchProject).toHaveBeenCalledTimes(1);
    const cmd = mocks.dispatchProject.mock.calls[0][0];
    const nextDoc = cmd.reduce(createDefaultProjectConfig());
    expect(nextDoc.customHoles[0].feature).toMatchObject({ u: 15, v: 17.5 }); // 5 + 20/2 = 15
    mocks.dispatchProject.mockClear();

    textTarget.onEditEdge("maxZ", 4);
    const cmdZ = mocks.dispatchProject.mock.calls[0][0];
    const nextDocZ = cmdZ.reduce(createDefaultProjectConfig());
    expect(nextDocZ.customHoles[0].feature).toMatchObject({ u: 40, v: 27 }); // 35 - 4 - 8/2 = 27
    mocks.dispatchProject.mockClear();

    textTarget.onEditSize!("height", 12);
    const cmdS = mocks.dispatchProject.mock.calls[0][0];
    const nextDocS = cmdS.reduce(createDefaultProjectConfig());
    expect(nextDocS.customHoles[0].feature).toMatchObject({ fontSize: 12 });
    expect(nextDocS.customHoles[0].sizeText).toBe("12 mm");
  });

  it("hides fixed wall-end gap edges on spanning floor ribs and dividers", () => {
    const divider: BoxAutoElement = {
      id: "div_x_0",
      label: "Divider",
      faceLabel: "Floor",
      sizeText: "1.5×56.6 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2.4, w: 1.5, d: 56.6, h: 25 },
    };
    const divTarget = buildAutoElementDimensionTarget(divider, MODEL, { x: 0, y: 0 }, 35, vi.fn());
    expect(divTarget.hiddenEdges).toEqual(["minY", "maxY"]);
    expect(divTarget.blockedSizes).toEqual([]);
    expect(divTarget.sizeOverride).toEqual({ width: 1.5, height: 25 });

    const wallRib: BoxAutoElement = {
      id: "rib_front_0",
      label: "Front rib",
      faceLabel: "Front",
      sizeText: "2×30.6 mm",
      kind: "rib",
      box: { cx: 40, cy: 3.4, z0: 2.0, w: 2, d: 2, h: 30.6 },
    };
    const ribTarget = buildAutoElementDimensionTarget(wallRib, MODEL, { x: 0, y: 0 }, 35, vi.fn());
    expect(ribTarget.hiddenEdges).toEqual(["minZ", "maxZ"]);
  });

  it("dispatches per-element size override for unlinked feet instead of changing global feetDiameter", () => {
    const unlinkedFoot: BoxAutoElement = {
      id: "__foot_0__",
      label: "Snap-in feet",
      faceLabel: "Floor",
      sizeText: "Ø10×4",
      kind: "mount",
      box: { cx: 15, cy: 15, z0: -4, w: 10, d: 10, h: 4 },
    };
    const target = buildAutoElementDimensionTarget(unlinkedFoot, MODEL, { x: 0, y: 0 }, 35, vi.fn());
    target.onEditSize!("diameter", 18);
    expect(mocks.dispatchProject).toHaveBeenCalledTimes(1);
    const cmd = mocks.dispatchProject.mock.calls[0][0];
    const nextDoc = cmd.reduce(createDefaultProjectConfig());
    expect(nextDoc.autoElementEdits.sizeOverrides).toEqual({ __foot_0__: 18 });
    expect(nextDoc.feetDiameter).toBe(10); // global untouched!
  });

  it("dispatches per-divider height and thickness overrides instead of mutating global divider settings", () => {
    const divider: BoxAutoElement = {
      id: "div_x_0",
      label: "Divider",
      faceLabel: "Floor",
      sizeText: "1.5×25 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2.4, w: 1.5, d: 56.6, h: 25 },
    };
    const target = buildAutoElementDimensionTarget(divider, MODEL, { x: 0, y: 0 }, 35, vi.fn());
    target.onEditSize!("height", 18);
    expect(mocks.dispatchProject).toHaveBeenCalledTimes(1);
    const nextDocH = mocks.dispatchProject.mock.calls[0][0].reduce(createDefaultProjectConfig());
    expect(nextDocH.autoElementEdits.sizeOverrides).toEqual({ div_x_0_h: 18 });
    expect(nextDocH.dividerHeight).toBeUndefined();

    mocks.dispatchProject.mockClear();
    target.onEditSize!("width", 2.5);
    const nextDocT = mocks.dispatchProject.mock.calls[0][0].reduce(createDefaultProjectConfig());
    expect(nextDocT.autoElementEdits.sizeOverrides).toEqual({ div_x_0_t: 2.5 });
    expect(nextDocT.dividerThickness).toBe(1.5);
  });
});
