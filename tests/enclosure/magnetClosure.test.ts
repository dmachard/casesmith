import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const moved = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return moved;
}

describe("Magnetic closure geometry", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("builds 4 corner magnet bosses and matching blind lid pockets for snap closure with zero collision", () => {
    const model: EnclosureModel & { magnetClosure?: boolean; magnetSize?: "6x2" | "8x3" } = {
      width: 90,
      depth: 70,
      height: 32,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      magnetClosure: true,
      magnetSize: "6x2",
      features: [],
    };

    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const placedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const overlap = box.solid.intersect(placedLid);

    // Corner boss center for 6x2 (bossR=4.8, inset=max(2+4.8-0.5, 4*0.4+4.8)=6.4)
    const mx = 6.4;
    const my = 6.4;
    const topPocketProbe = probeBox(2, 2, mx, my, model.height - 1.5, 1.2);
    const bossBodyProbe = probeBox(2, 2, mx, my, model.height - 6, 2);
    const lidTopSkinProbe = probeBox(2, 2, mx, model.depth - my, -0.35, 0.5);

    const hitPocket = box.solid.intersect(topPocketProbe);
    const hitBody = box.solid.intersect(bossBodyProbe);
    const hitSkin = lid.solid.intersect(lidTopSkinProbe);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(overlap.volume()).toBeLessThan(0.01);
      expect(hitPocket.volume()).toBeLessThan(0.01);
      expect(hitBody.volume()).toBeGreaterThan(6);
      expect(hitSkin.volume()).toBeGreaterThan(1.5);
    } finally {
      hitSkin.delete();
      hitBody.delete();
      hitPocket.delete();
      lidTopSkinProbe.delete();
      bossBodyProbe.delete();
      topPocketProbe.delete();
      overlap.delete();
      placedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("builds 2 front corner 8x3 magnet bosses and lid pockets for hinge closure with zero collision", () => {
    const model: EnclosureModel & { magnetClosure?: boolean; magnetSize?: "6x2" | "8x3" } = {
      width: 100,
      depth: 75,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "hinge",
      hingeCount: 2,
      magnetClosure: true,
      magnetSize: "8x3",
      features: [],
    };

    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const placedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const overlap = box.solid.intersect(placedLid);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      overlap.delete();
      placedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });
});
