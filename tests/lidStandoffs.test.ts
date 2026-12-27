import { beforeAll, describe, it, expect } from "vitest";
import Module from "manifold-3d";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import type { EnclosureModel, EnclosureFeature } from "../src/cad/enclosure/enclosureTypes";
import { collectLidStandoffs } from "../src/cad/enclosure/lid/lidHelpers";
import { parseEnclosureFeature } from "../src/cad/project/projectFeatureCodec";

function baseModel(features: EnclosureFeature[] = [], overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 80,
    depth: 60,
    height: 28,
    hollow: true,
    wallThickness: 2.4,
    floorThickness: 2.4,
    lidThickness: 2.4,
    cornerRadius: 3,
    lidClosure: "screws",
    lidClearance: 0.25,
    features,
    ...overrides,
  };
}

describe("manual lid standoffs", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  });

  it("adds a standoff on the inside of a standard lid without adding it to the floor", () => {
    const standoff: EnclosureFeature = {
      id: "st_lid_1",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      onLid: true,
    };
    const baseLid = buildLid(baseModel([]));
    const withLid = buildLid(baseModel([standoff]));
    const baseBox = buildEnclosure(baseModel([]));
    const withBox = buildEnclosure(baseModel([standoff]));
    try {
      expect(withLid.solid.status()).toBe("NoError");
      expect(withLid.volume).toBeGreaterThan(baseLid.volume);
      expect(withBox.volume).toBeCloseTo(baseBox.volume, 2);
    } finally {
      baseLid.solid.delete();
      withLid.solid.delete();
      baseBox.solid.delete();
      withBox.solid.delete();
    }
  });

  it("keeps floor standoffs on the box only", () => {
    const floorStandoff: EnclosureFeature = {
      id: "st_floor_1",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
    };
    const baseLid = buildLid(baseModel([]));
    const withLid = buildLid(baseModel([floorStandoff]));
    const baseBox = buildEnclosure(baseModel([]));
    const withBox = buildEnclosure(baseModel([floorStandoff]));
    try {
      expect(withLid.volume).toBeCloseTo(baseLid.volume, 2);
      expect(withBox.volume).toBeGreaterThan(baseBox.volume);
    } finally {
      baseLid.solid.delete();
      withLid.solid.delete();
      baseBox.solid.delete();
      withBox.solid.delete();
    }
  });

  it("preserves lid standoffs on clamshell lids", () => {
    const standoff: EnclosureFeature = {
      id: "st_clam",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      onLid: true,
    };
    const base = buildLid(baseModel([], { lidClosure: "clamshell" }));
    const withSt = buildLid(baseModel([standoff], { lidClosure: "clamshell" }));
    try {
      expect(withSt.solid.status()).toBe("NoError");
      expect(withSt.volume).toBeGreaterThan(base.volume);
    } finally {
      base.solid.delete();
      withSt.solid.delete();
    }
  });

  it("supports non-mirrored slide lids", () => {
    const standoff: EnclosureFeature = {
      id: "st_slide",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      onLid: true,
    };
    const adds: ReturnType<typeof buildLid>["solid"][] = [];
    const cuts: ReturnType<typeof buildLid>["solid"][] = [];
    collectLidStandoffs(baseModel([standoff]), 2.4, false, adds, cuts);
    try {
      expect(adds.length).toBe(1);
      expect(cuts.length).toBe(1);
    } finally {
      for (const s of [...adds, ...cuts]) s.delete();
    }
  });

  it("round-trips optional onLid flag in project codec", () => {
    const feat: EnclosureFeature = {
      id: "st_1",
      kind: "standoff",
      x: 20,
      y: 25,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 3.5,
      onLid: true,
    };
    expect(parseEnclosureFeature(feat)).toEqual(feat);
    const { onLid: _drop, ...floorFeat } = feat;
    expect(parseEnclosureFeature(floorFeat)).toEqual(floorFeat);
  });

  it("supports wall standoffs inner and outer on all four walls", () => {
    const base = buildEnclosure(baseModel([]));
    const wallInner: EnclosureFeature = {
      id: "st_w_in",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      face: "front",
      side: "inner",
      pos: 40,
      z: 14,
    };
    const wallOuter: EnclosureFeature = {
      ...wallInner,
      id: "st_w_out",
      face: "right",
      side: "outer",
      pos: 30,
      z: 14,
    };
    const withBoth = buildEnclosure(baseModel([wallInner, wallOuter]));
    try {
      expect(withBoth.solid.status()).toBe("NoError");
      expect(withBoth.volume).toBeGreaterThan(base.volume);
    } finally {
      base.solid.delete();
      withBoth.solid.delete();
    }
  });

  it("supports outer standoffs on lid and floor", () => {
    const baseLid = buildLid(baseModel([]));
    const outerLid: EnclosureFeature = {
      id: "st_lid_out",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      face: "lid",
      side: "outer",
      onLid: true,
    };
    const withOuterLid = buildLid(baseModel([outerLid]));
    const baseBox = buildEnclosure(baseModel([]));
    const outerFloor: EnclosureFeature = {
      id: "st_fl_out",
      kind: "standoff",
      x: 40,
      y: 30,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      face: "floor",
      side: "outer",
    };
    const withOuterFloor = buildEnclosure(baseModel([outerFloor]));
    try {
      expect(withOuterLid.solid.status()).toBe("NoError");
      expect(withOuterLid.volume).toBeGreaterThan(baseLid.volume);
      expect(withOuterFloor.solid.status()).toBe("NoError");
      expect(withOuterFloor.volume).toBeGreaterThan(baseBox.volume);
    } finally {
      baseLid.solid.delete();
      withOuterLid.solid.delete();
      baseBox.solid.delete();
      withOuterFloor.solid.delete();
    }
  });

  it("round-trips wall face/side/pos/z in project codec", () => {
    const wallFeat: EnclosureFeature = {
      id: "st_wall",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
      face: "back",
      side: "outer",
      pos: 35,
      z: 12,
    };
    expect(parseEnclosureFeature(wallFeat)).toEqual(wallFeat);
  });

  it("carves blind lid cutouts from the inner face when side='inner'", () => {
    const outerPocket: EnclosureFeature = {
      id: "lc_out",
      kind: "lid-cutout",
      x: 40,
      y: 30,
      width: 20,
      height: 12,
      shape: "rect",
      depth: 1.0,
    };
    const innerPocket: EnclosureFeature = { ...outerPocket, id: "lc_in", side: "inner" };
    const lOut = buildLid(baseModel([outerPocket]));
    const lIn = buildLid(baseModel([innerPocket]));
    try {
      expect(lOut.solid.status()).toBe("NoError");
      expect(lIn.solid.status()).toBe("NoError");
      expect(lIn.volume).toBeCloseTo(lOut.volume, 1);
      const inter = lOut.solid.intersect(lIn.solid);
      try {
        expect(inter.volume()).toBeLessThan(lOut.volume - 100);
      } finally {
        inter.delete();
      }
      expect(parseEnclosureFeature(innerPocket)).toEqual(innerPocket);
    } finally {
      lOut.solid.delete();
      lIn.solid.delete();
    }
  });

  it("seats inner lid standoffs onto the floor of a blind inner pocket (no floating bosses)", () => {
    const pocket: EnclosureFeature = {
      id: "lc_screen_pocket",
      kind: "lid-cutout",
      x: 40,
      y: 30,
      width: 30,
      height: 20,
      shape: "rect",
      depth: 1.0,
      side: "inner",
    };
    const standoffInPocket: EnclosureFeature = {
      id: "st_in_pocket",
      kind: "standoff",
      x: 30,
      y: 25,
      outerDiameter: 5,
      holeDiameter: 2.0,
      height: 3.0,
      onLid: true,
      face: "lid",
      side: "inner",
    };
    const lidOnly = buildLid(baseModel([pocket]));
    const lidWithStandoff = buildLid(baseModel([pocket, standoffInPocket]));
    try {
      expect(lidWithStandoff.solid.status()).toBe("NoError");
      // Must be a single connected component (boss fused to pocket floor, not floating!)
      expect(lidWithStandoff.solid.decompose().length).toBe(1);
      expect(lidWithStandoff.volume).toBeGreaterThan(lidOnly.volume);
    } finally {
      lidOnly.solid.delete();
      lidWithStandoff.solid.delete();
    }
  });
});
