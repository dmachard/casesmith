import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

describe("Stackable enclosure geometry", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("nests two open stackable boxes with zero 3D collision", () => {
    const model: EnclosureModel & { stackable?: boolean } = {
      width: 90,
      depth: 70,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "open",
      stackable: true,
      dividers: true,
      dividerDir: "vertical",
      dividerCount: 3,
      dividerThickness: 1.5,
      features: [],
    };

    const boxA = buildEnclosure(model);
    const boxB = buildEnclosure(model);
    const shiftedB = boxB.solid.translate([0, 0, model.height - 1.8]);
    const overlap = boxA.solid.intersect(shiftedB);
    try {
      expect(boxA.solid.status()).toBe("NoError");
      expect(boxA.volume).toBeGreaterThan(0);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      overlap.delete();
      shiftedB.delete();
      boxB.solid.delete();
      boxA.solid.delete();
    }
  });

  it("adds a raised stacking rim on closed lids that nests the upper box with zero collision", () => {
    const baseModel: EnclosureModel & { stackable?: boolean } = {
      width: 90,
      depth: 70,
      height: 36,
      hollow: true,
      wallThickness: 2.2,
      floorThickness: 2.4,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      stackable: false,
      features: [],
    };
    const stackModel = { ...baseModel, stackable: true };

    const plainLid = buildLid(baseModel);
    const stackLid = buildLid(stackModel);
    const upperBox = buildEnclosure(stackModel);
    // buildStandardLid builds with top face at local z = 0; flip & place at box top (z = height + lidThickness)
    const placedLid = stackLid.solid.rotate([180, 0, 0]).translate([0, baseModel.depth, baseModel.height + 2.4]);
    const shiftedUpper = upperBox.solid.translate([0, 0, baseModel.height + 2.4]);
    const overlap = placedLid.intersect(shiftedUpper);
    try {
      expect(stackLid.solid.status()).toBe("NoError");
      expect(upperBox.solid.status()).toBe("NoError");
      expect(stackLid.volume).toBeGreaterThan(plainLid.volume);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      overlap.delete();
      shiftedUpper.delete();
      placedLid.delete();
      upperBox.solid.delete();
      stackLid.solid.delete();
      plainLid.solid.delete();
    }
  });
});
