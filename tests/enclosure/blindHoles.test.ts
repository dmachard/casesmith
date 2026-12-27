import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { projectDataToConfig } from "../../src/cad/project/project";
import { parseProject } from "../../src/cad/project/projectCodec";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const moved = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return moved;
}

describe("Blind holes / pockets (depth option)", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("cuts a blind lid-cutout to the requested depth without perforating the underside", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 30,
      hollow: true,
      wallThickness: 2.4,
      floorThickness: 2.4,
      lidThickness: 2.4,
      cornerRadius: 3,
      profileShape: "rounded",
      lidClosure: "snap",
      features: [
        { id: "h1", kind: "lid-cutout", x: 40, y: 30, width: 10, height: 10, shape: "round", depth: 1.0 } as never,
      ],
    };

    const lid = buildLid(model);
    const ly = model.depth - 30;
    const topProbe = probeBox(2, 2, 40, ly, 0.1, 0.6);
    const bottomProbe = probeBox(2, 2, 40, ly, 1.6, 0.6);
    const hitTop = lid.solid.intersect(topProbe);
    const hitBottom = lid.solid.intersect(bottomProbe);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(hitTop.volume()).toBeLessThan(0.01);
      expect(hitBottom.volume()).toBeGreaterThan(2.0);
    } finally {
      hitBottom.delete();
      hitTop.delete();
      bottomProbe.delete();
      topProbe.delete();
      lid.solid.delete();
    }
  });

  it("cuts a blind wall-cutout and blind floor hole without perforating through", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 30,
      hollow: true,
      wallThickness: 2.4,
      floorThickness: 3.0,
      cornerRadius: 3,
      profileShape: "rounded",
      lidClosure: "open",
      features: [
        {
          id: "w1",
          kind: "wall-cutout",
          wall: "front",
          pos: 40,
          z: 15,
          width: 10,
          height: 10,
          shape: "round",
          depth: 1.0,
        } as never,
        { id: "f1", kind: "hole", x: 40, y: 30, diameter: 10, depth: 1.2 } as never,
      ],
    };

    const box = buildEnclosure(model);
    const wallOuter = probeBox(2, 0.6, 40, 0.4, 14, 2);
    const wallInner = probeBox(2, 0.6, 40, 1.9, 14, 2);
    const floorTop = probeBox(2, 2, 40, 30, 2.2, 0.6);
    const floorBottom = probeBox(2, 2, 40, 30, 0.4, 0.6);

    const hitWallOuter = box.solid.intersect(wallOuter);
    const hitWallInner = box.solid.intersect(wallInner);
    const hitFloorTop = box.solid.intersect(floorTop);
    const hitFloorBottom = box.solid.intersect(floorBottom);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hitWallOuter.volume()).toBeLessThan(0.01);
      expect(hitWallInner.volume()).toBeGreaterThan(2.0);
      expect(hitFloorTop.volume()).toBeLessThan(0.01);
      expect(hitFloorBottom.volume()).toBeGreaterThan(2.0);
    } finally {
      hitFloorBottom.delete();
      hitFloorTop.delete();
      hitWallInner.delete();
      hitWallOuter.delete();
      floorBottom.delete();
      floorTop.delete();
      wallInner.delete();
      wallOuter.delete();
      box.solid.delete();
    }
  });

  it("round-trips optional hole depth through project codec", () => {
    const parsed = projectDataToConfig(
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          customHoles: [
            {
              id: "c1",
              label: "Hole",
              sizeText: "Ø8 mm",
              faceLabel: "Lid",
              feature: { id: "c1", kind: "lid-cutout", x: 30, y: 20, width: 8, height: 8, shape: "round", depth: 1.5 },
            },
          ],
        }),
      ),
    );
    expect((parsed.customHoles[0].feature as { depth?: number }).depth).toBe(1.5);
  });
});
