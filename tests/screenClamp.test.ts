import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { setManifold, getApi } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureFeature, EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import {
  buildLidScreenFramesPreview,
  buildScreenFramesExport,
  buildScreenFramesPreview,
  buildWallScreenFramesPreview,
  doesScreenClampFitFace,
  getScreenClampMetrics,
  type ScreenClampFeature,
} from "../src/cad/enclosure/screenClamp";
import { CadError } from "../src/cad/errors";
import { applyEdgeDistance, applyFeatureSize } from "../src/cad/enclosure/featureBounds";
import { createDefaultProjectConfig, serializeProject } from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";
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

  it("splits lid and wall clamp frame previews when both coexist", () => {
    const lidClamp = makeOledClamp({ id: "scr_lid", face: "lid", u: 50, v: 35 });
    const wallClamp = makeOledClamp({ id: "scr_wall", face: "front", u: 50, v: 22 });
    const model = baseModel([lidClamp, wallClamp]);
    const lidPrev = buildLidScreenFramesPreview(model);
    const wallPrev = buildWallScreenFramesPreview(model);
    expect(lidPrev).not.toBeNull();
    expect(wallPrev).not.toBeNull();
    try {
      expect(lidPrev!.solid.status()).toBe("NoError");
      expect(wallPrev!.solid.status()).toBe("NoError");
      // Lid preview lives in lid-local coords (z >= 2.4); wall preview lives near front wall (y <= 10)
      expect(lidPrev!.solid.boundingBox().min[2]).toBeGreaterThan(2);
      expect(wallPrev!.solid.boundingBox().max[1]).toBeLessThan(12);
    } finally {
      lidPrev!.solid.delete();
      wallPrev!.solid.delete();
    }
  });

  it("cuts sharp mitered chamfer (radius=0) and round-wall chamfer with zero protrusion", () => {
    const mitered = makeOledClamp({ face: "lid", u: 50, v: 35, windowRadius: 0, windowChamfer: 1 });
    const rounded = makeOledClamp({ face: "lid", u: 50, v: 35, windowRadius: 1, windowChamfer: 1 });
    const lidMitered = buildLid(baseModel([mitered]), { thickness: 2.4, lipHeight: 2 });
    const lidRounded = buildLid(baseModel([rounded]), { thickness: 2.4, lipHeight: 2 });

    const roundFeat = makeOledClamp({ face: "front", u: 35, v: 22, angleDeg: -37, windowChamfer: 0.8 });
    const roundModel = baseModel([roundFeat], {
      width: 70,
      depth: 70,
      height: 45,
      profileShape: "cylinder",
      cornerRadius: 0,
      lidClosure: "snap",
    });
    const roundBox = buildEnclosure(roundModel);
    const outerCyl = getApi()
      .Manifold.cylinder(roundModel.height + 2, 35.05, 35.05, 64)
      .translate([35, 35, -1]);
    const outside = roundBox.solid.subtract(outerCyl);
    try {
      expect(lidMitered.solid.status()).toBe("NoError");
      expect(lidRounded.solid.status()).toBe("NoError");
      // Sharp mitered chamfer cuts strictly more corner material than rounded chamfer
      expect(lidMitered.volume).toBeLessThan(lidRounded.volume);
      expect(roundBox.solid.status()).toBe("NoError");
      expect(outside.volume()).toBeLessThan(0.01);
    } finally {
      lidMitered.solid.delete();
      lidRounded.solid.delete();
      roundBox.solid.delete();
      outerCyl.delete();
      outside.delete();
    }
  });

  it("round-trips screen-clamp through full .casesmith.json project serialize/parse", () => {
    const feat = makeOledClamp({ angleDeg: 42.5, windowRadius: 1.2, windowChamfer: 0.6 });
    const base = createDefaultProjectConfig();
    const doc = {
      ...base,
      pcbs: [],
      pcb3dSources: {},
      customHoles: [
        {
          id: feat.id,
          label: "Écran",
          sizeText: "23×13 mm",
          faceLabel: "Front",
          feature: feat,
        },
      ],
    };
    const json = serializeProject(doc);
    const loaded = parseProject(json);
    expect(loaded.customHoles[0]?.feature).toEqual(feat);
  });

  it("supports open 2-bar sides frameStyle with less volume and zero collision", () => {
    const full = makeOledClamp({ frameStyle: "full" });
    const sides = makeOledClamp({ frameStyle: "sides" });
    const modelSides = baseModel([sides]);
    const expFull = buildScreenFramesExport(baseModel([full]));
    const expSides = buildScreenFramesExport(modelSides);
    const prevSides = buildScreenFramesPreview(modelSides);
    const lid = buildLid(modelSides, { thickness: 2.4, lipHeight: 2 });
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, modelSides.depth, modelSides.height + 2.4]);
    const overlap = lidWorld.intersect(prevSides!.solid);
    try {
      expect(expSides!.solid.status()).toBe("NoError");
      expect(expSides!.volume).toBeLessThan(expFull!.volume);
      expect(overlap.volume()).toBeLessThan(0.01);
      expect(parseEnclosureFeature(sides)).toEqual(sides);
      expect(() => parseEnclosureFeature({ ...sides, frameStyle: "invalid" })).toThrow(CadError);
    } finally {
      expFull!.solid.delete();
      expSides!.solid.delete();
      prevSides!.solid.delete();
      lid.solid.delete();
      lidWorld.delete();
      overlap.delete();
    }
  });

  it("supports 4 corner tabs frameStyle clearing all 4 edges with zero collision", () => {
    const sides = makeOledClamp({ frameStyle: "sides" });
    const corners = makeOledClamp({ frameStyle: "corners" });
    const modelCorners = baseModel([corners]);
    const expSides = buildScreenFramesExport(baseModel([sides]));
    const expCorners = buildScreenFramesExport(modelCorners);
    const prevCorners = buildScreenFramesPreview(modelCorners);
    const lid = buildLid(modelCorners, { thickness: 2.4, lipHeight: 2 });
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, modelCorners.depth, modelCorners.height + 2.4]);
    const overlap = lidWorld.intersect(prevCorners!.solid);
    try {
      expect(expCorners!.solid.status()).toBe("NoError");
      expect(expCorners!.volume).toBeLessThan(expSides!.volume);
      expect(overlap.volume()).toBeLessThan(0.01);
      expect(parseEnclosureFeature(corners)).toEqual(corners);
    } finally {
      expSides!.solid.delete();
      expCorners!.solid.delete();
      prevCorners!.solid.delete();
      lid.solid.delete();
      lidWorld.delete();
      overlap.delete();
    }
  });

  it("offsets the window cutout from PCB left/top margins and round-trips in codec", () => {
    const centered = makeOledClamp({ face: "lid", u: 50, v: 35 });
    const shifted = makeOledClamp({
      face: "lid",
      u: 50,
      v: 35,
      windowMarginLeft: 1,
      windowMarginTop: 3,
      windowChamfer: 0.5,
    });
    const mCentered = getScreenClampMetrics(centered, 2.4);
    const mShifted = getScreenClampMetrics(shifted, 2.4);
    expect(mCentered.winOffsetX).toBeCloseTo(0, 3);
    expect(mCentered.winOffsetY).toBeCloseTo(0, 3);
    // 1 + 23/2 - 27.3/2 = -1.15 ; 27.3/2 - 3 - 13/2 = +4.15
    expect(mShifted.winOffsetX).toBeCloseTo(-1.15, 3);
    expect(mShifted.winOffsetY).toBeCloseTo(4.15, 3);

    const lid = buildLid(baseModel([shifted]), { thickness: 2.4, lipHeight: 2 });
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, 70, 40 + 2.4]);
    // Probe at the shifted window center (should be empty hole)
    const probeHole = getApi()
      .Manifold.cylinder(10, 1, 1, 12)
      .translate([50 + mShifted.winOffsetX, 35 + mShifted.winOffsetY, 38]);
    // Probe near bottom of PCB where the glass moved away from (should still be solid lid)
    const probeSolid = getApi()
      .Manifold.cylinder(10, 1, 1, 12)
      .translate([50, 35 - 5.5, 38]);
    const inHole = lidWorld.intersect(probeHole);
    const inSolid = lidWorld.intersect(probeSolid);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(inHole.volume()).toBeLessThan(0.01);
      expect(inSolid.volume()).toBeGreaterThan(2);
      expect(parseEnclosureFeature(shifted)).toEqual(shifted);
      expect(() => parseEnclosureFeature({ ...shifted, windowMarginTop: -1 })).toThrow(CadError);
    } finally {
      lid.solid.delete();
      lidWorld.delete();
      probeHole.delete();
      probeSolid.delete();
      inHole.delete();
      inSolid.delete();
    }
  });

  it("never lets the rear clamping frame intrude into the visible window opening", () => {
    const shifted = makeOledClamp({
      face: "lid",
      u: 50,
      v: 35,
      lipWidth: 3.5,
      windowMarginLeft: 1,
      windowMarginTop: 3,
    });
    const m = getScreenClampMetrics(shifted, 2.4);
    const model = baseModel([shifted]);
    const prev = buildScreenFramesPreview(model);
    const winPrism = getApi()
      .Manifold.cube([m.winW - 0.02, m.winH - 0.02, 40], true)
      .translate([50 + m.winOffsetX, 35 + m.winOffsetY, 35]);
    const intrusion = prev!.solid.intersect(winPrism);
    try {
      expect(prev!.solid.status()).toBe("NoError");
      expect(intrusion.volume()).toBeLessThan(0.01);
    } finally {
      prev!.solid.delete();
      winPrism.delete();
      intrusion.delete();
    }
  });

  it("extends screen-clamp pilot holes into the wall while preserving the outer skin", () => {
    const feat = makeOledClamp({ face: "front", u: 50, v: 20, screwSize: "M2", pocketDepth: 0 });
    const m = getScreenClampMetrics(feat, 2.4);
    const model = baseModel([feat]);
    const box = buildEnclosure(model);
    const [bx, by] = m.bossPositions[0];
    // On front wall: outer face at y = 0, inner face at y = wallThickness (2.4). Local x -> u + bx, local y -> v - by.
    const holeProbe = getApi()
      .Manifold.cylinder(0.4, 0.3, 0.3, 16)
      .rotate([-90, 0, 0])
      .translate([feat.u - bx, 1.3, feat.v + by]);
    const skinProbe = getApi()
      .Manifold.cylinder(0.4, 0.3, 0.3, 16)
      .rotate([-90, 0, 0])
      .translate([feat.u - bx, 0.2, feat.v + by]);
    const inHole = box.solid.intersect(holeProbe);
    const inSkin = box.solid.intersect(skinProbe);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(inHole.volume()).toBeLessThan(0.01);
      expect(inSkin.volume()).toBeGreaterThan(0.08);
    } finally {
      box.solid.delete();
      holeProbe.delete();
      skinProbe.delete();
      inHole.delete();
      inSkin.delete();
    }
  });

  it("bridges corner clamp tabs to the full width of M1.7 screw ears without a pinched neck", () => {
    const feat = makeOledClamp({ face: "lid", u: 50, v: 35, screwSize: "M1.7", frameStyle: "corners" });
    const m = getScreenClampMetrics(feat, 2.4);
    const model = baseModel([feat]);
    const exp = buildScreenFramesExport(model);
    expect(exp).not.toBeNull();
    const [bx, by] = m.bossPositions[0];
    // Probe the corner between the inner edge of the round ear and the bridge at y = by + 0.75 * bossR
    const bossR = m.screwSpec.bossRadius;
    const spanX = m.pcbW + 2 * m.clearance + 4 * bossR + 1;
    const earInnerX = spanX / 2 + bx + bossR; // bx < 0 for bossPositions[0]
    const neckProbe = getApi()
      .Manifold.cube([0.4, 0.4, m.clampThickness], true)
      .translate([earInnerX - 0.15, by + bossR * 0.75, m.clampThickness / 2]);
    const neckHit = exp!.solid.intersect(neckProbe);
    try {
      expect(exp!.solid.status()).toBe("NoError");
      expect(neckHit.volume()).toBeGreaterThan(0.1);
    } finally {
      exp!.solid.delete();
      neckProbe.delete();
      neckHit.delete();
    }
  });

  it("never punches screen-clamp pilot holes through a fluted cylinder wall while keeping screw depth", () => {
    const feat = makeOledClamp({
      face: "front",
      u: 35,
      v: 25,
      pcbWidth: 27.3,
      pcbHeight: 27.3,
      pcbThickness: 3.3,
      screwSize: "M1.7",
      pocketDepth: 0,
    });
    const cylModel: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 55,
      hollow: true,
      wallThickness: 2.0,
      floorThickness: 2.4,
      cornerRadius: 0,
      profileShape: "cylinder",
      wallFlutes: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      features: [feat],
    };
    const m = getScreenClampMetrics(feat, 2.0);
    const box = buildEnclosure(cylModel);
    // Probe the outer cylinder surface directly at each boss's (x, z) radial angle
    const R = 35;
    const [bx, by] = m.bossPositions[0];
    const outerY = R - Math.sqrt(R * R - bx * bx) + 0.35;
    const skinProbe = getApi()
      .Manifold.cylinder(0.35, 0.35, 0.35, 16)
      .rotate([-90, 0, 0])
      .translate([feat.u - bx, outerY, feat.v + by]);
    const inSkin = box.solid.intersect(skinProbe);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(inSkin.volume()).toBeGreaterThan(0.08);
    } finally {
      box.solid.delete();
      skinProbe.delete();
      inSkin.delete();
    }
  });

  it("rejects screen-clamp placements larger than the target wall or lid face", () => {
    const model = baseModel([]); // 100 x 70 x 45, floor 2.4 -> wall availH = 42.6
    expect(doesScreenClampFitFace(makeOledClamp({ face: "front", pcbWidth: 28, pcbHeight: 28 }), model)).toBe(true);
    expect(doesScreenClampFitFace(makeOledClamp({ face: "front", pcbWidth: 28, pcbHeight: 44 }), model)).toBe(false);
    expect(doesScreenClampFitFace(makeOledClamp({ face: "left", pcbWidth: 66, pcbHeight: 20 }), model)).toBe(false);
    expect(doesScreenClampFitFace(makeOledClamp({ face: "lid", pcbWidth: 28, pcbHeight: 72 }), model)).toBe(false);
    expect(doesScreenClampFitFace(makeOledClamp({ face: "lid", pcbWidth: 28, pcbHeight: 28 }), model)).toBe(true);
  });
});
