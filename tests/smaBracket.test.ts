import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { setManifold, getApi } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { type SmaBracketFeature, getSmaBracketVerticalSpan } from "../src/cad/enclosure/smaBracket";
import { applyEdgeDistance } from "../src/cad/enclosure/featureBounds";
import { smaBracketFeatureFromSurfaceHit } from "../src/cad/enclosure/surfaceHit";
import { CadError } from "../src/cad/errors";
import { parseEnclosureFeature } from "../src/cad/project/projectFeatureCodec";

function baseModel(features: EnclosureModel["features"], overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 80,
    depth: 70,
    height: 45,
    wallThickness: 2.4,
    floorThickness: 2.4,
    cornerRadius: 4,
    hollow: true,
    lidClosure: "snap",
    lidThickness: 2.4,
    features,
    ...overrides,
  };
}

function makeBracket(overrides: Partial<SmaBracketFeature> = {}): SmaBracketFeature {
  return {
    id: "sma-1",
    kind: "sma-bracket",
    face: "back",
    u: 40,
    v: 28,
    width: 16,
    depth: 16,
    thickness: 3.5,
    holeDiameter: 6.5,
    cableHoleDiameter: 4,
    ...overrides,
  };
}

describe("sma-bracket feature (external SMA antenna shelf)", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  });

  it("builds a watertight shelf with open underside gussets on all four walls", () => {
    const bare = buildEnclosure(baseModel([]));
    try {
      for (const face of ["front", "back", "left", "right"] as const) {
        const u = face === "left" || face === "right" ? 35 : 40;
        const withBracket = buildEnclosure(baseModel([makeBracket({ face, u, v: 28 })]));
        try {
          expect(withBracket.solid.status()).toBe("NoError");
          expect(withBracket.volume).toBeGreaterThan(bare.volume);
        } finally {
          withBracket.solid.delete();
        }
      }
    } finally {
      bare.solid.delete();
    }
  });

  it("cuts a vertical SMA mounting hole through the shelf and a coax pass-through in the wall", () => {
    const model = baseModel([makeBracket({ face: "back", u: 40, v: 28 })]);
    const built = buildEnclosure(model);
    const { Manifold } = getApi();
    // SMA center: back face y=70, projects outward +Y by depth/2 = 8 -> y=78, shelf top at z=28
    const smaProbe = Manifold.cylinder(10, 2.2, 2.2, 16).translate([40, 78, 22]);
    // Coax hole center: wall at y=70, dropped 20 mm below shelf to clear rigid heat-shrink (v - thickness - 20 = 4.5)
    const coaxProbe = Manifold.cylinder(8, 1.2, 1.2, 16)
      .rotate([90, 0, 0])
      .translate([40, 74, 28 - 3.5 - 20]);
    // Outer lip beyond the SMA hole (y = 70 + 14 = 84) must be solid closed plastic
    const outerLipProbe = Manifold.cube([2, 1.5, 2], true).translate([40, 84, 26.25]);
    const smaHit = built.solid.intersect(smaProbe);
    const coaxHit = built.solid.intersect(coaxProbe);
    const outerLipHit = built.solid.intersect(outerLipProbe);
    try {
      expect(built.solid.status()).toBe("NoError");
      expect(smaHit.volume()).toBeLessThan(0.01);
      expect(coaxHit.volume()).toBeLessThan(0.01);
      expect(outerLipHit.volume()).toBeGreaterThan(4);
    } finally {
      built.solid.delete();
      smaProbe.delete();
      coaxProbe.delete();
      outerLipProbe.delete();
      smaHit.delete();
      coaxHit.delete();
      outerLipHit.delete();
    }
  });

  it("attaches cleanly onto a flat side of a cylindrical enclosure", () => {
    const cylFlat = baseModel([makeBracket({ face: "back", u: 35, v: 26 })], {
      width: 70,
      depth: 70,
      height: 45,
      profileShape: "cylinder",
      cornerRadius: 0,
      cylinderFlatSides: ["back"],
      cylinderFlatDepth: 4,
    });
    const built = buildEnclosure(cylFlat);
    try {
      expect(built.solid.status()).toBe("NoError");
      expect(built.volume).toBeGreaterThan(0);
    } finally {
      built.solid.delete();
    }
  });

  it("round-trips valid sma-bracket features and rejects invalid ones in project codec", () => {
    const valid = makeBracket();
    expect(parseEnclosureFeature(valid)).toEqual(valid);
    expect(() => parseEnclosureFeature({ ...valid, face: "lid" })).toThrow(CadError);
    expect(() => parseEnclosureFeature({ ...valid, holeDiameter: -1 })).toThrow(CadError);
  });

  it("is never notched by decorative wall flutes", () => {
    const bracket = makeBracket({ face: "back", u: 35, v: 26, width: 13, depth: 13, thickness: 2.8 });
    const fluted = baseModel([bracket], {
      width: 70,
      depth: 70,
      height: 45,
      profileShape: "cylinder",
      cornerRadius: 0,
      cylinderFlatSides: ["back"],
      cylinderFlatDepth: 4,
      wallFlutes: true,
    });
    const withoutFlutes = baseModel([bracket], {
      width: 70,
      depth: 70,
      height: 45,
      profileShape: "cylinder",
      cornerRadius: 0,
      cylinderFlatSides: ["back"],
      cylinderFlatDepth: 4,
      wallFlutes: false,
    });
    const builtFluted = buildEnclosure(fluted);
    const builtPlain = buildEnclosure(withoutFlutes);
    // Isolate just the external protruding shelf+gussets outside the flat back face (y > 66.2)
    const { Manifold } = getApi();
    const region = Manifold.cube([15, 20, 15], true).translate([35, 76.2, 20]);
    const extFluted = builtFluted.solid.intersect(region);
    const extPlain = builtPlain.solid.intersect(region);
    try {
      expect(builtFluted.solid.status()).toBe("NoError");
      expect(Math.abs(extFluted.volume() - extPlain.volume())).toBeLessThan(0.01);
    } finally {
      builtFluted.solid.delete();
      builtPlain.solid.delete();
      region.delete();
      extFluted.delete();
      extPlain.delete();
    }
  });

  it("computes the vertical span covering the full shelf + gussets with top flush at f.v", () => {
    const bracket = makeBracket({ face: "front", u: 40, v: 40, width: 13, depth: 13, thickness: 2.8 });
    const span = getSmaBracketVerticalSpan(bracket);
    // cornerR = min(6.4, 4.55, 4) = 4; gussetH = min(9, 9, 36.2) = 9; totalH = 2.8 + 9 = 11.8
    expect(span.width).toBeCloseTo(13, 2);
    expect(span.totalH).toBeCloseTo(11.8, 2);
    expect(span.centerV + span.totalH / 2).toBeCloseTo(40, 2);
    expect(span.centerV - span.totalH / 2).toBeCloseTo(28.2, 2);
  });

  it("allows placing an sma-bracket flush with the top edge (v = model.height)", () => {
    const model = baseModel([], { width: 80, depth: 70, height: 45 });
    const placed = smaBracketFeatureFromSurfaceHit(
      "sma_top",
      { width: 13, depth: 13, thickness: 2.8, holeDiameter: 6.5, cableHoleDiameter: 4 },
      { x: 40, y: 0, z: 45, nx: 0, ny: -1, nz: 0, onLid: false },
      model,
    );
    expect(placed).not.toBeNull();
    expect(placed!.feature.v).toBeCloseTo(45, 2);
  });

  it("moves an sma-bracket flush to the top rim when maxZ edge distance is set to 0", () => {
    const bracket = makeBracket({ face: "front", u: 40, v: 42.6, width: 13, depth: 13, thickness: 2.8 });
    const box = { width: 80, depth: 70, height: 45 };
    const movedTop = applyEdgeDistance(bracket, "maxZ", 0, box);
    expect(movedTop.kind === "sma-bracket" && movedTop.v).toBeCloseTo(45, 2);
    const movedLeft = applyEdgeDistance(bracket, "minX", 10, box);
    expect(movedLeft.kind === "sma-bracket" && movedLeft.u).toBeCloseTo(16.5, 2);
  });
});
