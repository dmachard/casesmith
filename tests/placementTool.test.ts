import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createDefaultProjectConfig, type SavedCustomItem } from "../src/cad/project/project";
import { importPcb, patchBoxConfig } from "../src/cad/project/projectStore";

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
    customDiamDepth: element(),
    customDiamRow: element(),
    customHoleBtn: element(),
    customRectBtn: element(),
    customRectH: element(),
    customRectDepth: element(),
    customRectRow: element(),
    customRectW: element(),
    customTextAlignBtns: [],
    customTextModeBtns: [],
    customTextFontSelect: element(),
    customTextBtn: element(),
    customTextInput: element(),
    customTextRow: element(),
    customTextSize: element(),
    customSvgBtn: element(),
    customSvgDepth: element(),
    customSvgModeBtns: [],
    customSvgRow: element(),
    customSvgSize: element(),
    dimBadge1: element(),
    dimBadge2: element(),
    dimBadge3: element(),
    dimBadge4: element(),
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
import {
  cancelActiveTool,
  enterMeasureTool,
  enterMovingPcbTool,
  enterMovingRibTool,
  enterPlacingTool,
  projectStore,
  recordMeasurePoint,
  rotateToolPlacement,
  state,
} from "../src/ui/state";

function makeTool() {
  return createPlacementTool(
    {
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
    } as never,
    {
      rebuild3D: vi.fn(),
      getLidVisualOffset: () => ({ x: 0, y: 0 }),
    },
  );
}

describe("3D tool state machine & placement tool", () => {
  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    state.model.features = [];
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.selectedPcbId = null;
  });

  it("places a rectangular hole, rotates it, then returns to idle on cancel", () => {
    const tool = makeTool();

    tool.setPlacingHole({ kind: "hole", label: "USB", width: 12, height: 5, shape: "rect" });
    tool.rotateCurrentPlacement();

    expect(state.tool).toMatchObject({
      mode: "placing",
      item: { kind: "hole", width: 5, height: 12, shape: "rect" },
      editing: null,
    });
    expect(tool.ghostGroup.children).toHaveLength(2);

    tool.setPlacingHole(null);
    expect(state.tool).toEqual({ mode: "idle" });
    expect(tool.ghostGroup.visible).toBe(false);
  });

  it("detaches a custom cutout while moving it, preserves backup across rotation, and restores it on cancel", () => {
    const customItem: SavedCustomItem = {
      id: "user_hole_1",
      label: "USB",
      sizeText: "12×6 mm",
      faceLabel: "Front",
      feature: {
        id: "user_hole_1",
        kind: "wall-cutout",
        wall: "front",
        pos: 20,
        z: 10,
        width: 12,
        height: 6,
        shape: "rect",
      },
    };
    state.model.features = [customItem.feature];
    const tool = makeTool();

    tool.startEditingItem(customItem);
    expect(state.model.features).toHaveLength(0);
    expect(state.tool.mode).toBe("placing");
    expect(tool.ghostGroup.visible).toBe(true);
    expect(tool.ghostGroup.position.x).toBeCloseTo(20, 1);

    rotateToolPlacement();
    expect(state.tool).toMatchObject({
      mode: "placing",
      item: { width: 6, height: 12 },
      editing: { kind: "custom", backup: { id: "user_hole_1" } },
    });

    cancelActiveTool();
    expect(state.tool).toEqual({ mode: "idle" });
    expect(state.model.features.map((f) => f.id)).toEqual(["user_hole_1"]);
  });

  it("restores a detached automatic port when switching directly to the 3D ruler tool", () => {
    const autoPort = {
      id: "auto_usb",
      kind: "wall-cutout" as const,
      wall: "front" as const,
      pos: 30,
      z: 8,
      width: 10,
      height: 5,
      shape: "slot" as const,
    };
    state.model.features = [autoPort];

    enterPlacingTool(
      { kind: "hole", label: "USB", width: 10, height: 5, shape: "slot" },
      { kind: "autoPort", backup: autoPort },
    );
    expect(state.model.features).toHaveLength(0);

    // Switching straight to ruler must restore the detached auto-port and leave only measuring active
    enterMeasureTool(true);
    expect(state.model.features.map((f) => f.id)).toEqual(["auto_usb"]);
    expect(state.tool).toEqual({ mode: "measuring", ptA: null, ptB: null });

    const ptA = new THREE.Vector3(0, 0, 0);
    const ptB = new THREE.Vector3(10, 0, 0);
    recordMeasurePoint(ptA);
    expect(state.tool).toEqual({ mode: "measuring", ptA, ptB: null });
    recordMeasurePoint(ptB);
    expect(state.tool).toEqual({ mode: "measuring", ptA, ptB });
  });

  it("enforces mutual exclusion across rib move and PCB move, and exits PCB move when switching to vertical mount", () => {
    const pcb = { id: "pcb_1", name: "Main", width: 50, depth: 30, height: 10, holeInset: 2 };
    projectStore.dispatch(importPcb(pcb, false));
    const rib = {
      id: "rib_floor_x_0",
      kind: "rib" as const,
      label: "Rib",
      faceLabel: "Floor",
      sizeText: "2×30 mm",
      box: { cx: 20, cy: 15, z0: 2, w: 2, d: 30, h: 4 },
    };

    enterMovingRibTool(rib, "y");
    expect(state.tool.mode).toBe("movingRib");

    enterMovingPcbTool("pcb_1");
    expect(state.tool).toEqual({ mode: "movingPcb", pcbId: "pcb_1", drag: null });
    expect(state.selectedPcbId).toBe("pcb_1");

    // Switching enclosure to vertical PCB mounting invalidates 2D PCB dragging automatically
    projectStore.dispatch(patchBoxConfig("Set vertical PCB mounting", { verticalMount: true }));
    expect(state.tool).toEqual({ mode: "idle" });
  });

  it("computes lid-aligned 3D highlight boxes for lid-button features", () => {
    const tool = makeTool();
    const box = tool.getCustomFeatureBox3D({
      id: "lid_btn_p1_1",
      kind: "lid-button",
      x: 25,
      y: 18,
      shape: "round",
      width: 5.5,
      height: 5.5,
      contactZ: 12.1,
    });
    expect(box).not.toBeNull();
    expect(box).toMatchObject({
      w: 5.5,
      h: 5.5,
      isRound: true,
      onLid: true,
    });
    expect(box!.center.x).toBe(25);
    expect(box!.center.y).toBe(18);
    expect(box!.center.z).toBeCloseTo(tool.getLidTopWorldZ(), 4);
  });

  it("highlights selected divider auto-elements in orange", () => {
    const scene = new THREE.Scene();
    const tool = createPlacementTool(
      {
        scene,
        camera: new THREE.PerspectiveCamera(),
        renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
      } as never,
      {
        rebuild3D: vi.fn(),
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );
    state.model.dividers = true;
    state.model.dividerDir = "vertical";
    state.model.dividerCount = 3;
    state.selectedBoxElemId = "div_x_0";
    tool.refreshCustomHighlight();
    const highlightGroup = scene.children.find(
      (c) => c instanceof THREE.Group && c !== tool.ghostGroup && c.children.length > 0,
    );
    expect(highlightGroup).toBeDefined();
    state.model.dividers = false;
  });

  it("resizes buffer and updates drawRange when setDimGuideLines grows (26 -> 52) or shrinks (52 -> 26)", () => {
    const scene = new THREE.Scene();
    const tool = createPlacementTool(
      {
        scene,
        camera: new THREE.PerspectiveCamera(),
        renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
      } as never,
      {
        rebuild3D: vi.fn(),
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );
    const pts26 = Array.from({ length: 26 }, (_, i) => new THREE.Vector3(i, 1, 0));
    const pts52 = Array.from({ length: 52 }, (_, i) => new THREE.Vector3(i, 0, 0));
    const dimLines = scene.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments;
    expect(dimLines).toBeDefined();

    tool.setDimGuideLines(pts26);
    tool.setDimGuideLines(pts52);
    expect(dimLines.geometry.getAttribute("position").count).toBeGreaterThanOrEqual(52);
    expect(dimLines.geometry.drawRange.count).toBe(52);

    tool.setDimGuideLines(pts26);
    expect(dimLines.geometry.drawRange.count).toBe(26);
  });

  it("places getCustomFeatureBox3D on the tangent surface of a cylindrical wall (and flat side)", () => {
    const scene = new THREE.Scene();
    const tool = createPlacementTool(
      {
        scene,
        camera: new THREE.PerspectiveCamera(),
        renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
      } as never,
      {
        rebuild3D: vi.fn(),
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );
    const prevShape = state.model.profileShape;
    const prevW = state.model.width;
    const prevD = state.model.depth;
    const prevFlats = state.model.cylinderFlatSides;
    const prevFlatD = state.model.cylinderFlatDepth;
    try {
      state.model.profileShape = "cylinder";
      state.model.width = 80;
      state.model.depth = 80;
      state.model.cylinderFlatSides = ["left"];
      state.model.cylinderFlatDepth = 4;

      const curvedBox = tool.getCustomFeatureBox3D({
        id: "svg-cyl",
        kind: "svg",
        face: "front",
        name: "wifi",
        polygons: [],
        aspect: 1,
        u: 20,
        v: 18,
        size: 14,
        depth: 0.6,
        mode: "engrave",
      });
      expect(curvedBox).not.toBeNull();
      expect(curvedBox!.center.x).toBeCloseTo(20, 2);
      expect(curvedBox!.center.y).toBeCloseTo(40 - Math.sqrt(1200), 2);
      expect(curvedBox!.normal.x).toBeCloseTo(-0.5, 3);
      expect(curvedBox!.normal.y).toBeCloseTo(-Math.sqrt(0.75), 3);

      const flatBox = tool.getCustomFeatureBox3D({
        id: "svg-flat",
        kind: "svg",
        face: "left",
        name: "usb",
        polygons: [],
        aspect: 1,
        u: 40,
        v: 18,
        size: 12,
        depth: 0.6,
        mode: "engrave",
      });
      expect(flatBox).not.toBeNull();
      expect(flatBox!.center.x).toBeCloseTo(4, 2);
      expect(flatBox!.normal.x).toBeCloseTo(-1, 3);
    } finally {
      state.model.profileShape = prevShape;
      state.model.width = prevW;
      state.model.depth = prevD;
      state.model.cylinderFlatSides = prevFlats;
      state.model.cylinderFlatDepth = prevFlatD;
    }
  });

  it("clamps out-of-bounds features in getCustomFeatureBox3D so hover/selection highlights stay inside the box", () => {
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      features: [],
    };
    const tool = makeTool();
    const box = tool.getCustomFeatureBox3D({
      id: "wc_hover_overflow",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 20.5,
      width: 10,
      height: 35,
      shape: "rect",
    });
    expect(box).not.toBeNull();
    expect(box!.center.z).toBeCloseTo(17.5, 1);
    expect(box!.h).toBeCloseTo(35, 1);
  });

  it("does not trigger shadow map re-render on camera orbit change when an auto element is selected", () => {
    const scene = new THREE.Scene();
    let onChange: (() => void) | undefined;
    const shadowMap = { needsUpdate: false };
    createPlacementTool(
      {
        scene,
        camera: new THREE.PerspectiveCamera(),
        controls: {
          addEventListener: (event: string, fn: () => void) => {
            if (event === "change") onChange = fn;
          },
        },
        renderer: { domElement: { style: {} }, shadowMap },
      } as never,
      {
        rebuild3D: vi.fn(),
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );
    state.model.dividers = true;
    state.model.dividerDir = "vertical";
    state.model.dividerCount = 3;
    state.selectedCustomId = null;
    state.selectedBoxElemId = "div_x_0";
    shadowMap.needsUpdate = false;
    onChange?.();
    expect(shadowMap.needsUpdate).toBe(false);
    state.model.dividers = false;
  });

  it("places standoff selection/hover highlight on the top face of the standoff", () => {
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      features: [],
    };
    const tool = makeTool();

    const outerWallBox = tool.getCustomFeatureBox3D({
      id: "st_outer_front",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 8,
      holeDiameter: 3,
      height: 6,
      face: "front",
      side: "outer",
      pos: 40,
      z: 15,
    });
    expect(outerWallBox).not.toBeNull();
    // Front outer wall is at y=0, normal=(0,-1,0) => outer standoff top is at y=-6
    expect(outerWallBox!.center.y).toBeCloseTo(-6, 2);

    const innerFloorBox = tool.getCustomFeatureBox3D({
      id: "st_inner_floor",
      kind: "standoff",
      x: 30,
      y: 25,
      outerDiameter: 8,
      holeDiameter: 3,
      height: 5,
      face: "floor",
      side: "inner",
    });
    expect(innerFloorBox).not.toBeNull();
    // Floor top is z=2.4 => inner standoff top is at z=7.4
    expect(innerFloorBox!.center.z).toBeCloseTo(7.4, 2);
  });

  it("rotates screen-clamp placing item by 90° and preserves windowRadius/windowChamfer", () => {
    enterPlacingTool(
      {
        kind: "screen-clamp",
        windowWidth: 23,
        windowHeight: 13,
        pcbWidth: 30,
        pcbHeight: 20,
        pcbThickness: 1.6,
        pocketDepth: 0.6,
        lipWidth: 2.5,
        screwCount: 4,
        screwSize: "M2.5",
        windowRadius: 1.5,
        windowChamfer: 0.8,
        rotation: 0,
        width: 30,
        height: 20,
      },
      null,
    );
    const r1 = rotateToolPlacement();
    expect(r1).toMatchObject({
      kind: "screen-clamp",
      width: 20,
      height: 30,
      rotation: 90,
      windowRadius: 1.5,
      windowChamfer: 0.8,
    });
    const r2 = rotateToolPlacement();
    expect(r2).toMatchObject({ width: 30, height: 20, rotation: 180 });
  });

  it("rebuilds 3D automatically via onToolChange when detaching an autoPort or custom item for editing", () => {
    const rebuild3D = vi.fn();
    createPlacementTool(
      {
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        renderer: { domElement: { style: {} }, shadowMap: { needsUpdate: false } },
      } as never,
      {
        rebuild3D,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
      },
    );

    enterPlacingTool(
      { kind: "hole", label: "USB", width: 10, height: 6, shape: "slot" },
      {
        kind: "autoPort",
        backup: {
          id: "usb_1",
          kind: "wall-cutout",
          wall: "front",
          pos: 20,
          z: 10,
          width: 10,
          height: 6,
          shape: "slot",
        },
      },
    );
    expect(rebuild3D).toHaveBeenCalledTimes(1);

    rebuild3D.mockClear();
    enterPlacingTool(
      { kind: "hole", label: "Hole", width: 6, height: 6, shape: "round" },
      {
        kind: "custom",
        backup: {
          id: "hole_1",
          label: "Hole",
          faceLabel: "Floor",
          sizeText: "Ø6 mm",
          feature: { id: "hole_1", kind: "cutout", x: 10, y: 10, width: 6, height: 6 },
        },
      },
    );
    expect(rebuild3D).toHaveBeenCalledTimes(1);
    cancelActiveTool({ restoreBackup: false });
  });
});
