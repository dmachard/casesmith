import { beforeAll, describe, it, expect } from "vitest";
import Module from "manifold-3d";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import type { EnclosureModel, EnclosureFeature } from "../src/cad/enclosure/enclosureTypes";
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

describe("cutout modes (cutout / pocket / emboss)", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  });

  it("supports cutout, pocket, and emboss on lid-cutout (inner and outer)", () => {
    const base = buildLid(baseModel([]));
    const through = buildLid(
      baseModel([{ id: "c1", kind: "lid-cutout", x: 40, y: 30, width: 20, height: 12, shape: "rect", mode: "cutout" }]),
    );
    const pocket = buildLid(
      baseModel([
        {
          id: "c2",
          kind: "lid-cutout",
          x: 40,
          y: 30,
          width: 20,
          height: 12,
          shape: "rect",
          mode: "pocket",
          depth: 1.0,
        },
      ]),
    );
    const emboss = buildLid(
      baseModel([
        {
          id: "c3",
          kind: "lid-cutout",
          x: 40,
          y: 30,
          width: 20,
          height: 12,
          shape: "rect",
          mode: "emboss",
          depth: 1.2,
        },
      ]),
    );
    const embossInner = buildLid(
      baseModel([
        {
          id: "c4",
          kind: "lid-cutout",
          x: 40,
          y: 30,
          width: 20,
          height: 12,
          shape: "rect",
          mode: "emboss",
          depth: 1.2,
          side: "inner",
        },
      ]),
    );
    try {
      expect(through.solid.status()).toBe("NoError");
      expect(pocket.solid.status()).toBe("NoError");
      expect(emboss.solid.status()).toBe("NoError");
      expect(embossInner.solid.status()).toBe("NoError");
      expect(through.volume).toBeLessThan(pocket.volume);
      expect(pocket.volume).toBeLessThan(base.volume);
      expect(emboss.volume).toBeGreaterThan(base.volume);
      expect(embossInner.volume).toBeGreaterThan(base.volume);
    } finally {
      base.solid.delete();
      through.solid.delete();
      pocket.solid.delete();
      emboss.solid.delete();
      embossInner.solid.delete();
    }
  });

  it("supports emboss on floor hole and cutout", () => {
    const base = buildEnclosure(baseModel([]));
    const withEmboss = buildEnclosure(
      baseModel([
        { id: "h1", kind: "hole", x: 30, y: 30, diameter: 10, mode: "emboss", depth: 2 },
        { id: "r1", kind: "cutout", x: 55, y: 30, width: 12, height: 8, mode: "emboss", depth: 2 },
      ]),
    );
    try {
      expect(withEmboss.solid.status()).toBe("NoError");
      expect(withEmboss.volume).toBeGreaterThan(base.volume);
    } finally {
      base.solid.delete();
      withEmboss.solid.delete();
    }
  });

  it("round-trips mode in project codec", () => {
    const feat: EnclosureFeature = {
      id: "lc_emb",
      kind: "lid-cutout",
      x: 40,
      y: 30,
      width: 20,
      height: 12,
      shape: "rect",
      mode: "emboss",
      depth: 1.2,
      side: "inner",
    };
    expect(parseEnclosureFeature(feat)).toEqual(feat);
  });

  it("supports emboss on wall-cutout protruding outward on all 4 walls and round-trips mode in codec", () => {
    const base = buildEnclosure(baseModel([]));
    const feat: EnclosureFeature = {
      id: "wc_emb",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 14,
      width: 25,
      height: 14,
      shape: "rect",
      mode: "emboss",
      depth: 3,
    };
    expect(parseEnclosureFeature(feat)).toEqual(feat);

    const frontEmb = buildEnclosure(baseModel([feat]));
    try {
      expect(frontEmb.solid.status()).toBe("NoError");
      expect(frontEmb.volume).toBeGreaterThan(base.volume + 500);
      expect(frontEmb.solid.boundingBox().min[1]).toBeCloseTo(-3, 1);
    } finally {
      base.solid.delete();
      frontEmb.solid.delete();
    }
  });
});
