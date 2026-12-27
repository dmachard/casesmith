import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { computeMountAutoElements, getWallElementMoveBounds } from "../../src/cad/enclosure/enclosureElements";
import { type EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { getHandleMetrics } from "../../src/cad/enclosure/enclosureMetrics";
import { createDefaultProjectConfig, serializeProjectConfig } from "../../src/cad/project/project";
import { parseProject } from "../../src/cad/project/projectCodec";
import { patchBoxConfig, ProjectStore } from "../../src/cad/project/projectStore";

let manifoldApi: ManifoldToplevel;

function baseHandleModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 110,
    depth: 90,
    height: 45,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 4,
    profileShape: "rounded",
    lidClosure: "snap",
    handles: true,
    handleStyle: "side",
    features: [],
    ...overrides,
  };
}

describe("Movable handles (issue #4)", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("moves side handles along Y and Z via elementPositionOverrides and clamps safely", () => {
    const def = baseHandleModel();
    const mDef = getHandleMetrics(def);
    expect(mDef.handlePos).toBeCloseTo(def.depth / 2, 1);

    const moved = baseHandleModel({
      elementPositionOverrides: {
        __handles__: 26,
        __handles___z: 18,
      },
    });
    const mMoved = getHandleMetrics(moved);
    expect(mMoved.handlePos).toBeCloseTo(26, 1);
    expect(mMoved.handleZ).toBeCloseTo(18, 1);

    // Out-of-bounds overrides must clamp safely inside wall margins, floor, and top clearance
    const extreme = baseHandleModel({
      elementPositionOverrides: {
        __handles__: -50,
        __handles___z: -50,
      },
    });
    const mExt = getHandleMetrics(extreme);
    expect(mExt.handlePos).toBeGreaterThanOrEqual(extreme.wallThickness + 6 + mExt.handleW / 2 - 0.1);
    expect(mExt.handleZ).toBeGreaterThanOrEqual(extreme.floorThickness + 2 + mExt.handleH / 2 - 0.1);

    // CSG proof: new slot at (y=26, z=18) is open air, old center (y=45, z=18) is solid wall
    const box = buildEnclosure(moved);
    const probeNew = manifoldApi.Manifold.cube([6, 4, 4], true).translate([1, 26, 18]);
    const probeOld = manifoldApi.Manifold.cube([6, 4, 4], true).translate([1, 45, 18]);
    const hitNew = box.solid.intersect(probeNew);
    const hitOld = box.solid.intersect(probeOld);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hitNew.volume()).toBeLessThan(0.01);
      expect(hitOld.volume()).toBeGreaterThan(20);
    } finally {
      hitOld.delete();
      hitNew.delete();
      probeOld.delete();
      probeNew.delete();
      box.solid.delete();
    }

    // Selection/highlight element box reflects the overridden coordinates
    const el = computeMountAutoElements(moved).find((m) => m.id === "__handles__");
    expect(el).toBeDefined();
    expect(el!.box.cy).toBeCloseTo(26, 1);
    expect(el!.box.z0 + el!.box.h / 2).toBeCloseTo(18, 1);
  });

  it("moves frontNotch along X via elementPositionOverrides and clamps safely", () => {
    const moved = baseHandleModel({
      handleStyle: "frontNotch",
      elementPositionOverrides: {
        __handles__: 32,
      },
    });
    const mMoved = getHandleMetrics(moved);
    expect(mMoved.handlePos).toBeCloseTo(32, 1);

    const box = buildEnclosure(moved);
    const probeNew = manifoldApi.Manifold.cube([6, 6, 4], true).translate([32, 1, moved.height - 2]);
    const probeOld = manifoldApi.Manifold.cube([6, 6, 4], true).translate([85, 1, moved.height - 2]);
    const hitNew = box.solid.intersect(probeNew);
    const hitOld = box.solid.intersect(probeOld);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hitNew.volume()).toBeLessThan(0.01);
      expect(hitOld.volume()).toBeGreaterThan(20);
    } finally {
      hitOld.delete();
      hitNew.delete();
      probeOld.delete();
      probeNew.delete();
      box.solid.delete();
    }

    const el = computeMountAutoElements(moved).find((m) => m.id === "__handles__");
    expect(el).toBeDefined();
    expect(el!.box.cx).toBeCloseTo(32, 1);
  });

  it("places side slots on front/back walls when handlePlacement is 'frontBack'", () => {
    const model = baseHandleModel({
      handleStyle: "side",
      handlePlacement: "frontBack",
      elementPositionOverrides: { __handles__: 40, __handles___z: 20 },
    });
    const box = buildEnclosure(model);
    const probeFront = manifoldApi.Manifold.cube([4, 6, 4], true).translate([40, 1, 20]);
    const probeBack = manifoldApi.Manifold.cube([4, 6, 4], true).translate([40, model.depth - 1, 20]);
    const probeLeft = manifoldApi.Manifold.cube([6, 4, 4], true).translate([1, model.depth / 2, 20]);
    const hitFront = box.solid.intersect(probeFront);
    const hitBack = box.solid.intersect(probeBack);
    const hitLeft = box.solid.intersect(probeLeft);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hitFront.volume()).toBeLessThan(0.01);
      expect(hitBack.volume()).toBeLessThan(0.01);
      expect(hitLeft.volume()).toBeGreaterThan(20);
    } finally {
      hitLeft.delete();
      hitBack.delete();
      hitFront.delete();
      probeLeft.delete();
      probeBack.delete();
      probeFront.delete();
      box.solid.delete();
    }

    const el = computeMountAutoElements(model).find((m) => m.id === "__handles__");
    expect(el).toBeDefined();
    expect(el!.faceLabel).toBe("Front");
    expect(el!.box.cx).toBeCloseTo(40, 1);
  });

  it("places U-notch on back wall when handlePlacement is 'back' and coexists with front hingeLatch", () => {
    const model = baseHandleModel({
      lidClosure: "hinge",
      hingeLatch: true,
      handleStyle: "frontNotch",
      handlePlacement: "back",
      elementPositionOverrides: { __handles__: 36 },
    });
    const box = buildEnclosure(model);
    const parts = box.solid.decompose();
    const probeBack = manifoldApi.Manifold.cube([6, 4, 4], true).translate([36, model.depth - 1, model.height - 5]);
    const hitBack = box.solid.intersect(probeBack);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(parts.length).toBe(1);
      expect(hitBack.volume()).toBeLessThan(0.01);
    } finally {
      hitBack.delete();
      probeBack.delete();
      for (const p of parts) p.delete();
      box.solid.delete();
    }
  });

  it("supports undo/redo and JSON round-trip for handlePlacement", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Switch handle placement", { handles: true, handlePlacement: "frontBack" }));
    expect(store.getSnapshot().handlePlacement).toBe("frontBack");

    const parsed = parseProject(serializeProjectConfig(store.getSnapshot()));
    expect(parsed.handlePlacement).toBe("frontBack");

    store.undo();
    expect(store.getSnapshot().handlePlacement).toBeUndefined();
    store.redo();
    expect(store.getSnapshot().handlePlacement).toBe("frontBack");
  });

  it("moves left and right slots independently when handleLinked is false", () => {
    const model = baseHandleModel({
      handleStyle: "side",
      handleLinked: false,
      elementPositionOverrides: {
        __handle_left__: 26,
        __handle_left___z: 18,
        __handle_right__: 64,
        __handle_right___z: 30,
      },
    });
    const box = buildEnclosure(model);
    const probeLeftNew = manifoldApi.Manifold.cube([6, 4, 4], true).translate([1, 26, 18]);
    const probeLeftOld = manifoldApi.Manifold.cube([6, 4, 4], true).translate([1, 64, 30]);
    const probeRightNew = manifoldApi.Manifold.cube([6, 4, 4], true).translate([model.width - 1, 64, 30]);
    const probeRightOld = manifoldApi.Manifold.cube([6, 4, 4], true).translate([model.width - 1, 26, 18]);
    const hits = [
      box.solid.intersect(probeLeftNew),
      box.solid.intersect(probeLeftOld),
      box.solid.intersect(probeRightNew),
      box.solid.intersect(probeRightOld),
    ];
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hits[0]!.volume()).toBeLessThan(0.01);
      expect(hits[1]!.volume()).toBeGreaterThan(20);
      expect(hits[2]!.volume()).toBeLessThan(0.01);
      expect(hits[3]!.volume()).toBeGreaterThan(20);
    } finally {
      for (const h of hits) h.delete();
      probeRightOld.delete();
      probeRightNew.delete();
      probeLeftOld.delete();
      probeLeftNew.delete();
      box.solid.delete();
    }

    const els = computeMountAutoElements(model).filter((m) => m.id.startsWith("__handle"));
    expect(els.map((e) => e.id).sort()).toEqual(["__handle_left__", "__handle_right__"]);

    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Unlink handles", { handles: true, handleLinked: false }));
    expect(store.getSnapshot().handleLinked).toBe(false);
    expect(parseProject(serializeProjectConfig(store.getSnapshot())).handleLinked).toBe(false);
    store.undo();
    expect(store.getSnapshot().handleLinked).toBe(true);
    store.redo();
    expect(store.getSnapshot().handleLinked).toBe(false);
  });

  it("computes unified wall drag bounds for handles and vents across lid closures", () => {
    const snapModel = baseHandleModel({ lidClosure: "snap", handleStyle: "side" });
    const snapHandleEl = computeMountAutoElements(snapModel).find((m) => m.id === "__handles__")!;
    const snapBounds = getWallElementMoveBounds(snapModel, snapHandleEl, "yz");
    expect(snapBounds.topMargin).toBe(4.5);
    expect(snapBounds.sideMargin).toBe(snapModel.wallThickness + 6);
    expect(snapBounds.botMargin).toBe(snapModel.floorThickness + 2);
    expect(snapBounds.minCenterH).toBeCloseTo(snapBounds.sideMargin + Math.max(0, snapHandleEl.box.d - 3) / 2, 3);
    expect(snapBounds.maxCenterZ).toBeCloseTo(snapBounds.wallH - snapHandleEl.box.h / 2 - 4.5, 3);

    const slideInnerModel = baseHandleModel({ lidClosure: "slide", slideOuter: false, handleStyle: "side" });
    const slideInnerEl = computeMountAutoElements(slideInnerModel).find((m) => m.id === "__handles__")!;
    expect(getWallElementMoveBounds(slideInnerModel, slideInnerEl, "yz").topMargin).toBe(8.5);

    const slideOuterModel = baseHandleModel({ lidClosure: "slide", slideOuter: true, handleStyle: "side" });
    const slideOuterEl = computeMountAutoElements(slideOuterModel).find((m) => m.id === "__handles__")!;
    expect(getWallElementMoveBounds(slideOuterModel, slideOuterEl, "yz").topMargin).toBe(5.5);

    const ventEl = {
      id: "vent_front",
      kind: "vent" as const,
      label: "Wall vent",
      faceLabel: "Front",
      sizeText: "6 slots",
      box: { cx: 40, cy: 1, z0: 14, w: 30, d: 2, h: 8 },
    };
    const ventBounds = getWallElementMoveBounds(snapModel, ventEl, "xz");
    expect(ventBounds.wallSide).toBe("front");
    expect(ventBounds.topMargin).toBe(2);
    expect(ventBounds.sideMargin).toBe(snapModel.wallThickness + 4);
    expect(ventBounds.minCenterH).toBe(ventBounds.sideMargin);
    expect(ventBounds.maxCenterH).toBe(snapModel.width - ventBounds.sideMargin);
  });
});
