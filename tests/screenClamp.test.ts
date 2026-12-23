import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import {
  buildEnclosure,
  buildLid,
  setManifold,
  type EnclosureFeature,
  type EnclosureModel,
} from "../src/cad/enclosure/enclosure";
import {
  buildScreenFramesExport,
  buildScreenFramesPreview,
  getScreenClampMetrics,
  SCREEN_CLAMP_PRESETS,
  type ScreenClampFeature,
} from "../src/cad/enclosure/screenClamp";
import { CadError } from "../src/cad/errors";
import { applyEdgeDistance, applyFeatureSize } from "../src/cad/enclosure/featureBounds";
import { getApi } from "../src/cad/enclosure/manifoldPrimitives";
import { parseEnclosureFeature } from "../src/cad/project/projectFeatureCodec";

function baseModel(features: EnclosureFeature[] = [], overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 100,
    depth: 70,
    height: 45,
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

function makeOledClamp(overrides: Partial<ScreenClampFeature> = {}): ScreenClampFeature {
  return {
    id: "scr_1",
    kind: "screen-clamp",
    face: "lid",
    u: 50,
    v: 35,
    windowWidth: 23,
    windowHeight: 13,
    pcbWidth: 27.3,
    pcbHeight: 27.3,
    pcbThickness: 1.6,
    clearance: 0.3,
    pocketDepth: 0.6,
    lipWidth: 2.5,
    clampThickness: 2.4,
    screwCount: 4,
    screwSize: "M2.5",
    heatSetInserts: false,
    rotation: 0,
    ...overrides,
  };
}

describe("screen-clamp feature (recessed screen + rear clamping frame)", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  });

  it("provides presets including OLED 0.96 I2C", () => {
    expect(SCREEN_CLAMP_PRESETS.some((p) => p.id === "oled-096")).toBe(true);
    expect(SCREEN_CLAMP_PRESETS.some((p) => p.id === "oled-130")).toBe(true);
    expect(SCREEN_CLAMP_PRESETS.some((p) => p.id === "lcd-1602")).toBe(true);
  });

  it("swaps effective dimensions when rotated by 90 degrees", () => {
    const m0 = getScreenClampMetrics(
      makeOledClamp({ windowWidth: 23, windowHeight: 13, pcbWidth: 30, pcbHeight: 20 }),
      2.4,
    );
    const m90 = getScreenClampMetrics(
      makeOledClamp({ windowWidth: 23, windowHeight: 13, pcbWidth: 30, pcbHeight: 20, rotation: 90 }),
      2.4,
    );
    expect(m90.winW).toBeCloseTo(m0.winH, 3);
    expect(m90.winH).toBeCloseTo(m0.winW, 3);
    expect(m90.pcbW).toBeCloseTo(m0.pcbH, 3);
    expect(m90.pcbH).toBeCloseTo(m0.pcbW, 3);
  });

  it("builds a printable lid clamp frame with zero collision against the lid", () => {
    const feat = makeOledClamp({ face: "lid", u: 50, v: 35 });
    const model = baseModel([feat]);
    const lid = buildLid(model, { thickness: 2.4, lipHeight: 2 });
    const exp = buildScreenFramesExport(model);
    const prev = buildScreenFramesPreview(model);
    expect(exp).not.toBeNull();
    expect(prev).not.toBeNull();
    // Translate preview into the same local frame as buildLid (mirrorY=true, outer face at Z=0, inner +Z)
    // Wait: preview is in world coordinates, while buildLid is mirrored at Z=0..lidThickness.
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const overlap = lidWorld.intersect(prev!.solid);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(exp!.solid.status()).toBe("NoError");
      expect(exp!.volume).toBeGreaterThan(200);
      expect(prev!.solid.status()).toBe("NoError");
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      lid.solid.delete();
      lidWorld.delete();
      exp!.solid.delete();
      prev!.solid.delete();
      overlap.delete();
    }
  });

  it("builds wall screen clamps on all four walls with zero collision against the box", () => {
    const walls = ["front", "back", "left", "right"] as const;
    for (const wall of walls) {
      const u = wall === "left" || wall === "right" ? 35 : 50;
      const feat = makeOledClamp({ face: wall, u, v: 22 });
      const model = baseModel([feat]);
      const box = buildEnclosure(model);
      const prev = buildScreenFramesPreview(model);
      expect(prev).not.toBeNull();
      const overlap = box.solid.intersect(prev!.solid);
      try {
        expect(box.solid.status()).toBe("NoError");
        expect(prev!.solid.status()).toBe("NoError");
        expect(overlap.volume()).toBeLessThan(0.01);
      } finally {
        box.solid.delete();
        prev!.solid.delete();
        overlap.delete();
      }
    }
  });

  it("supports 2 vs 4 screws and heat-set brass inserts with larger boss footprint", () => {
    const m2 = getScreenClampMetrics(makeOledClamp({ screwCount: 2, screwSize: "M2" }), 2.4);
    const m4Insert = getScreenClampMetrics(
      makeOledClamp({ screwCount: 4, screwSize: "M3", heatSetInserts: true }),
      2.4,
    );
    expect(m2.bossPositions.length).toBe(2);
    expect(m4Insert.bossPositions.length).toBe(4);
    expect(m4Insert.screwSpec.bossRadius).toBeGreaterThan(m2.screwSpec.bossRadius);
  });

  it("round-trips valid screen-clamp features and rejects invalid ones in project codec", () => {
    const valid = makeOledClamp();
    expect(parseEnclosureFeature(valid)).toEqual(valid);
    expect(() => parseEnclosureFeature({ ...valid, windowWidth: -5 })).toThrow(CadError);
    expect(() => parseEnclosureFeature({ ...valid, screwCount: 3 })).toThrow(CadError);
    expect(() => parseEnclosureFeature({ ...valid, face: "bottom" })).toThrow(CadError);
  });

  it("moves and resizes screen-clamp via editable 3D dimension bounds", () => {
    const box = { width: 100, depth: 70, height: 45 };
    const lidFeat = makeOledClamp({ face: "lid", u: 50, v: 35, pcbWidth: 27.3, pcbHeight: 27.3 });
    const moved = applyEdgeDistance(lidFeat, "minX", 10, box) as ScreenClampFeature;
    expect(moved.u).toBeCloseTo(29.8, 1);
    const resized = applyFeatureSize(lidFeat, "width", 40, box) as ScreenClampFeature;
    expect(resized.pcbWidth).toBeCloseTo(40, 1);
    const wallFeat = makeOledClamp({ face: "front", u: 50, v: 22, pcbWidth: 27.3, pcbHeight: 27.3 });
    const movedWall = applyEdgeDistance(wallFeat, "minZ", 5, box) as ScreenClampFeature;
    expect(movedWall.v).toBeCloseTo(18.7, 1);
  });

  it("recesses screen flush inside a round enclosure cylinder with zero protrusion and zero clamp collision", () => {
    const feat = makeOledClamp({ face: "front", u: 55, v: 22, angleDeg: -37 });
    const model = baseModel([feat], {
      width: 70,
      depth: 70,
      height: 45,
      profileShape: "cylinder",
      cornerRadius: 0,
      lidClosure: "snap",
    });
    const box = buildEnclosure(model);
    const prev = buildScreenFramesPreview(model);
    expect(prev).not.toBeNull();
    const outerCyl = getApi()
      .Manifold.cylinder(model.height + 2, 35.05, 35.05, 64)
      .translate([35, 35, -1]);
    const outside = box.solid.subtract(outerCyl);
    const overlap = box.solid.intersect(prev!.solid);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(prev!.solid.status()).toBe("NoError");
      expect(outside.volume()).toBeLessThan(0.01);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      box.solid.delete();
      prev!.solid.delete();
      outerCyl.delete();
      outside.delete();
      overlap.delete();
    }
  });

  it("applies window corner radius and outer chamfer cleanly on the lid and round-trips in codec", () => {
    const plain = makeOledClamp({ face: "lid", u: 50, v: 35 });
    const rounded = makeOledClamp({ face: "lid", u: 50, v: 35, windowRadius: 3, windowChamfer: 0 });
    const styled = makeOledClamp({ face: "lid", u: 50, v: 35, windowRadius: 1.5, windowChamfer: 0.8 });
    const lidPlain = buildLid(baseModel([plain]), { thickness: 2.4, lipHeight: 2 });
    const lidRounded = buildLid(baseModel([rounded]), { thickness: 2.4, lipHeight: 2 });
    const lidStyled = buildLid(baseModel([styled]), { thickness: 2.4, lipHeight: 2 });
    try {
      expect(lidRounded.solid.status()).toBe("NoError");
      expect(lidRounded.volume).toBeGreaterThan(lidPlain.volume + 5);
      expect(lidStyled.solid.status()).toBe("NoError");
      expect(lidStyled.volume).toBeLessThan(lidPlain.volume);
      expect(parseEnclosureFeature(styled)).toEqual(styled);
    } finally {
      lidPlain.solid.delete();
      lidRounded.solid.delete();
      lidStyled.solid.delete();
    }
  });
});
