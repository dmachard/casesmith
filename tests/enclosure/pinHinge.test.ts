import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildHingePinExport, buildLid } from "../../src/cad/enclosure/enclosureLid";
import { getHingeMetrics, getHingePositions } from "../../src/cad/enclosure/hingeMetrics";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { type EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { createDefaultProjectConfig, serializeProjectConfig } from "../../src/cad/project/project";
import { patchBoxConfig, ProjectStore } from "../../src/cad/project/projectStore";
import { parseProject } from "../../src/cad/project/projectCodec";

let manifoldApi: ManifoldToplevel;

function basePinModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 90,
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
    hingePinDiameter: 1.75,
    features: [],
    ...overrides,
  };
}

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

describe("Pin knuckle hinge (hingeStyle: 'pin')", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("builds 2-knuckle base and 1-knuckle lid with zero collision closed (0°) and open (90°)", () => {
    const model = basePinModel({ hingeCount: 2 });
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const open90 = openHingeLid(lid.solid, model, 90);
    const hitClosed = box.solid.intersect(closedLid);
    const hit90 = box.solid.intersect(open90);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(hitClosed.volume()).toBeLessThan(0.01);
      expect(hit90.volume()).toBeLessThan(0.01);
    } finally {
      hit90.delete();
      hitClosed.delete();
      open90.delete();
      closedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("cuts a clear through-hole across all base and lid knuckles for the hinge pin", () => {
    const model = basePinModel({ hingeCount: 2, hingePinDiameter: 2.0 });
    const { yOffset, pivotZ, pinR, pinKnuckleW, armGap } = getHingeMetrics(model);
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const cy = model.depth + yOffset;
    const pz = model.height + pivotZ;

    try {
      for (const { cx, barrelSpan } of getHingePositions(model)) {
        const totalLen = barrelSpan + 2 * (armGap + pinKnuckleW) + 2.0;
        const x0 = cx - totalLen / 2;
        const rawPin = manifoldApi.Manifold.cylinder(totalLen, pinR, pinR, 24, false);
        const testPin = rawPin.rotate([0, 90, 0]).translate([x0, cy, pz]);
        const hitBox = box.solid.intersect(testPin);
        const hitLid = closedLid.intersect(testPin);
        try {
          expect(hitBox.volume()).toBeLessThan(0.01);
          expect(hitLid.volume()).toBeLessThan(0.01);
        } finally {
          hitLid.delete();
          hitBox.delete();
          testPin.delete();
          rawPin.delete();
        }
      }
    } finally {
      closedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("generates separate flat-on-bed hinge pins only for pin hinge style", () => {
    expect(buildHingePinExport(basePinModel({ hingeStyle: "snap" }))).toBeNull();
    expect(buildHingePinExport(basePinModel({ lidClosure: "snap" }))).toBeNull();

    const m1 = basePinModel({ hingeCount: 1, hingePinDiameter: 1.75 });
    const m2 = basePinModel({ hingeCount: 2, hingePinDiameter: 1.75 });
    const pin1 = buildHingePinExport(m1);
    const pin2 = buildHingePinExport(m2);
    expect(pin1).not.toBeNull();
    expect(pin2).not.toBeNull();
    try {
      expect(pin1!.solid.status()).toBe("NoError");
      expect(pin2!.solid.status()).toBe("NoError");
      expect(pin1!.volume).toBeGreaterThan(20);
      expect(pin2!.volume).toBeGreaterThan(pin1!.volume);
      const bb1 = pin1!.solid.boundingBox();
      expect(bb1.min[2]).toBeCloseTo(0, 2);
      expect(bb1.max[2]).toBeGreaterThan(1.5);
    } finally {
      pin1!.solid.delete();
      pin2!.solid.delete();
    }
  });

  it("supports undo/redo for hingeStyle and hingePinDiameter and round-trips JSON", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Enable hinge", { lidStyle: "hinge" }));
    store.dispatch(patchBoxConfig("Pin hinge style", { hingeStyle: "pin", hingePinDiameter: 2.0 }));

    expect(store.getSnapshot().hingeStyle).toBe("pin");
    expect(store.getSnapshot().hingePinDiameter).toBe(2.0);

    const json = serializeProjectConfig(store.getSnapshot());
    const parsed = parseProject(json);
    expect(parsed.hingeStyle).toBe("pin");
    expect(parsed.hingePinDiameter).toBe(2.0);

    store.undo();
    expect(store.getSnapshot().hingeStyle).toBe("snap");
    expect(store.getSnapshot().hingePinDiameter).toBe(1.75);

    store.redo();
    expect(store.getSnapshot().hingeStyle).toBe("pin");
    expect(store.getSnapshot().hingePinDiameter).toBe(2.0);
  });
});
