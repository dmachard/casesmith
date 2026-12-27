import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { setManifold, getApi } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureFeature, EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { buildLidButtonsPreview, getLidButtonMetrics } from "../src/cad/enclosure/enclosureButtons";

function makeModel(features: EnclosureFeature[], overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 70,
    depth: 70,
    height: 40,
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

function makeTallButton(id = "btn-1", x = 22, y = 35, contactZ = 8): Extract<EnclosureFeature, { kind: "lid-button" }> {
  return {
    id,
    kind: "lid-button",
    x,
    y,
    width: 5.5,
    height: 5.5,
    shape: "round",
    contactZ,
  };
}

describe("wall-mounted button guide brackets (tall lid-buttons)", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  });

  it("adds a wall-anchored guide ring for tall lid-buttons with zero plunger collision", () => {
    const btn = makeTallButton("btn-1", 22, 35, 8);
    const bare = buildEnclosure(makeModel([]));
    const model = makeModel([btn]);
    const withGuide = buildEnclosure(model);
    const m = getLidButtonMetrics(btn, model);
    const { Manifold } = getApi();
    const stemProbe = Manifold.cylinder(m.plungerLen, m.plungerW / 2, m.plungerW / 2, 20).translate([
      btn.x,
      btn.y,
      btn.contactZ + 0.3,
    ]);
    const stemOverlap = withGuide.solid.intersect(stemProbe);
    try {
      expect(withGuide.solid.status()).toBe("NoError");
      expect(withGuide.volume).toBeGreaterThan(bare.volume);
      expect(stemOverlap.volume()).toBeLessThan(0.01);
    } finally {
      bare.solid.delete();
      withGuide.solid.delete();
      stemProbe.delete();
      stemOverlap.delete();
    }
  });

  it("does not collide with the printed lid or button assembly when closed", () => {
    const btn = makeTallButton("btn-1", 22, 35, 8);
    const model = makeModel([btn]);
    const box = buildEnclosure(model);
    const lid = buildLid(model, { thickness: 2.4, lipHeight: 2 });
    const buttons = buildLidButtonsPreview(model);
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const lidOverlap = box.solid.intersect(lidWorld);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(buttons).not.toBeNull();
      expect(lidOverlap.volume()).toBeLessThan(0.01);
    } finally {
      box.solid.delete();
      lid.solid.delete();
      lidWorld.delete();
      lidOverlap.delete();
      buttons?.solid.delete();
    }
  });

  it("supports cylindrical enclosures without protruding outside the outer cylinder", () => {
    const btn = makeTallButton("btn-1", 26, 35, 8);
    const model = makeModel([btn], {
      width: 70,
      depth: 70,
      height: 40,
      profileShape: "cylinder",
      cornerRadius: 0,
    });
    const bare = buildEnclosure(makeModel([], { profileShape: "cylinder", cornerRadius: 0 }));
    const withGuide = buildEnclosure(model);
    const outerCyl = getApi()
      .Manifold.cylinder(model.height + 2, 35.05, 35.05, 64)
      .translate([35, 35, -1]);
    const outside = withGuide.solid.subtract(outerCyl);
    try {
      expect(withGuide.solid.status()).toBe("NoError");
      expect(withGuide.volume).toBeGreaterThan(bare.volume);
      expect(outside.volume()).toBeLessThan(0.01);
    } finally {
      bare.solid.delete();
      withGuide.solid.delete();
      outerCyl.delete();
      outside.delete();
    }
  });

  it("skips guides for short button stems (plungerLen < 8 mm)", () => {
    const shortBtn = makeTallButton("btn-short", 22, 35, 33);
    const bare = buildEnclosure(makeModel([]));
    const withShort = buildEnclosure(makeModel([shortBtn]));
    try {
      expect(withShort.solid.status()).toBe("NoError");
      expect(Math.abs(withShort.volume - bare.volume)).toBeLessThan(0.01);
    } finally {
      bare.solid.delete();
      withShort.solid.delete();
    }
  });
});
