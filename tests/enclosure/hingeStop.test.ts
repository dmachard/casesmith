import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { getHingeMetrics } from "../../src/cad/enclosure/hingeMetrics";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

function openHingeLid(lid: ReturnType<typeof buildLid>["solid"], model: EnclosureModel, angleDeg: number) {
  const { yOffset, pivotZ } = getHingeMetrics(model);
  const lidT = model.lidThickness ?? 2.4;
  const py = model.depth + yOffset;
  const pz = model.height + pivotZ;
  const closed = lid.rotate([180, 0, 0]).translate([0, model.depth, model.height + lidT]);
  const toOrigin = closed.translate([0, -py, -pz]);
  const rotated = toOrigin.rotate([-angleDeg, 0, 0]);
  const opened = rotated.translate([0, py, pz]);
  closed.delete();
  toOrigin.delete();
  rotated.delete();
  return opened;
}

describe("Hinge travel stop (hingeStop)", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("allows closing (0°) and opening to 90° cleanly while blocking over-rotation past ~100°", () => {
    const model: EnclosureModel & { hingeStop?: boolean } = {
      width: 80,
      depth: 60,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "hinge",
      hingeCount: 1,
      hingeStop: true,
      features: [],
    };

    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const open90 = openHingeLid(lid.solid, model, 90);
    const open125 = openHingeLid(lid.solid, model, 125);

    const hitClosed = box.solid.intersect(closedLid);
    const hit90 = box.solid.intersect(open90);
    const hit125 = box.solid.intersect(open125);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(hitClosed.volume()).toBeLessThan(0.01);
      expect(hit90.volume()).toBeLessThan(0.01);
      expect(hit125.volume()).toBeGreaterThan(2);
    } finally {
      hit125.delete();
      hit90.delete();
      hitClosed.delete();
      open125.delete();
      open90.delete();
      closedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("respects configurable hingeStopAngle (e.g. 120° opens past 110° and blocks at 140°)", () => {
    const model: EnclosureModel & { hingeStop?: boolean; hingeStopAngle?: number } = {
      width: 80,
      depth: 60,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "hinge",
      hingeCount: 1,
      hingeStop: true,
      hingeStopAngle: 120,
      features: [],
    };

    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const open110 = openHingeLid(lid.solid, model, 110);
    const open140 = openHingeLid(lid.solid, model, 140);
    const hit110 = box.solid.intersect(open110);
    const hit140 = box.solid.intersect(open140);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hit110.volume()).toBeLessThan(0.01);
      expect(hit140.volume()).toBeGreaterThan(1.5);
    } finally {
      hit140.delete();
      hit110.delete();
      open140.delete();
      open110.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("keeps the travel stop fused to the enclosure (single solid, zero floating fin) across 85..145 deg", () => {
    for (const angle of [85, 95, 110, 120, 135, 145]) {
      const model: EnclosureModel = {
        width: 80,
        depth: 60,
        height: 30,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        lidThickness: 2.4,
        cornerRadius: 4,
        profileShape: "rounded",
        lidClosure: "hinge",
        hingeStyle: "pin",
        hingeCount: 2,
        hingeStop: true,
        hingeStopAngle: angle,
        features: [],
      };
      const box = buildEnclosure(model);
      const parts = box.solid.decompose();
      try {
        expect(box.solid.status()).toBe("NoError");
        expect(parts.length).toBe(1);
      } finally {
        for (const p of parts) p.delete();
        box.solid.delete();
      }
    }
  });
});
