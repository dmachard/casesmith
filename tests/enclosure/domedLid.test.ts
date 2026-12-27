import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

describe("Domed chest lid geometry", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("builds a vaulted hollow chest lid for snap closure with zero box collision", () => {
    const base: EnclosureModel & { domedLid?: boolean } = {
      width: 100,
      depth: 70,
      height: 34,
      hollow: true,
      wallThickness: 2.2,
      floorThickness: 2.2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      domedLid: false,
      features: [],
    };
    const domedModel = { ...base, domedLid: true };

    const box = buildEnclosure(domedModel);
    const plainLid = buildLid(base);
    const domedLid = buildLid(domedModel);
    const placedLid = domedLid.solid.rotate([180, 0, 0]).translate([0, domedModel.depth, domedModel.height + 2.4]);
    const overlap = box.solid.intersect(placedLid);
    try {
      expect(domedLid.solid.status()).toBe("NoError");
      expect(domedLid.volume).toBeGreaterThan(plainLid.volume);
      expect(domedLid.solid.boundingBox().min[2]).toBeLessThan(-5);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      overlap.delete();
      placedLid.delete();
      domedLid.solid.delete();
      plainLid.solid.delete();
      box.solid.delete();
    }
  });

  it("builds a vaulted chest lid for hinge closure with zero box collision", () => {
    const model: EnclosureModel & { domedLid?: boolean } = {
      width: 100,
      depth: 70,
      height: 34,
      hollow: true,
      wallThickness: 2.2,
      floorThickness: 2.2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "hinge",
      hingeCount: 2,
      domedLid: true,
      features: [],
    };

    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const placedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const overlap = box.solid.intersect(placedLid);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(lid.solid.boundingBox().min[2]).toBeLessThan(-5);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      overlap.delete();
      placedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });
});
