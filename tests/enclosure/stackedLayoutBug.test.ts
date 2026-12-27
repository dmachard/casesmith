import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { computeMountAutoElements } from "../../src/cad/enclosure/enclosureElements";
import { getHingeMetrics, getHingePositions } from "../../src/cad/enclosure/hingeMetrics";
import { buildEnclosureConfig, type PcbSpec } from "../../src/cad/pcb/pcbLayout";

let manifoldApi: ManifoldToplevel;

const loraPcbs: PcbSpec[] = [
  {
    id: "eda_1",
    name: "Power_Board",
    width: 90,
    depth: 40,
    height: 19,
    holeInset: 0,
    rotationDeg: 0,
    holes: [
      { x: 87.9, y: 37.6, diameter: 2 },
      { x: 2.1, y: 37.9, diameter: 2 },
      { x: 2.4, y: 1.9, diameter: 2 },
      { x: 88.1, y: 1.9, diameter: 2 },
    ],
    ports: [
      { wall: "front", pos: 19.4, label: "JST", width: 9, height: 6, centerAbovePcb: 2.8, shape: "rect" },
      { wall: "front", pos: 28.1, label: "JST", width: 9, height: 6, centerAbovePcb: 2.8, shape: "rect" },
      { wall: "left", pos: 8.7, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
    ],
  },
  {
    id: "eda_2",
    name: "SensorLora_ESP32",
    width: 34.6,
    depth: 54.1,
    height: 12,
    holeInset: 0,
    rotationDeg: 90,
    holes: [
      { x: 2, y: 52.3, diameter: 2 },
      { x: 2, y: 2, diameter: 2 },
      { x: 32.8, y: 1.9, diameter: 2 },
      { x: 32.8, y: 52.3, diameter: 2 },
      { x: 9.1, y: 3.9, diameter: 6 },
    ],
    ports: [{ wall: "left", pos: 16.4, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" }],
  },
  {
    id: "photo_4",
    name: "Capteur AHT20",
    width: 10,
    depth: 15,
    height: 1.6,
    holeInset: 0,
    rotationDeg: 0,
    flippedFace: true,
    holes: [{ x: 7.5, y: 4.1, diameter: 2 }],
    ports: [],
    manualPos: { x: 69.7, y: 55.7 },
  },
];

describe("Stacked layout with customHeight & multi-PCB standoffs (lora_sensor-v1)", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("never lets customHeight shrink enclosure below stacked PCB heights or leave floating standoffs", () => {
    const prop = buildEnclosureConfig(
      loraPcbs,
      "box",
      "stack",
      "slide",
      { size: "M2", count: 4 },
      {
        wall: 3,
        floor: 2,
        lid: 3,
        customHeight: 40,
        slideLockScrew: true,
        reinforced: true,
      },
    );
    const box = buildEnclosure(prop.model);
    const parts = box.solid.decompose();
    try {
      const byId = new Map(loraPcbs.map((p) => [p.id, p]));
      const maxPcbTopZ = Math.max(...prop.placements.map((pl) => (pl.z ?? 7) + (byId.get(pl.pcbId)?.height ?? 1.6)));
      expect(box.solid.status()).toBe("NoError");
      // Enclosure must be a single connected solid (no floating split standoff pillar or floating shelf ledge)
      expect(parts.length).toBe(1);
      // Box inner height must clear the topmost stacked PCB
      expect(prop.model.height).toBeGreaterThanOrEqual(maxPcbTopZ + (prop.model.lidThickness ?? 3));
    } finally {
      for (const p of parts) p.delete();
      box.solid.delete();
    }
  });

  it("clamps shelfLedges below effectiveHeight - lidThickness and sizes __hinges__ to full outer span", () => {
    const model = {
      width: 80,
      depth: 60,
      height: 24,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded" as const,
      lidClosure: "hinge" as const,
      hingeStyle: "pin" as const,
      hingeCount: 2 as const,
      shelfLedges: [{ wall: "left" as const, spanStart: 10, spanEnd: 30, zTop: 40, depth: 3.2 }],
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

    const { armGap, pinKnuckleW } = getHingeMetrics(model);
    const [{ barrelSpan }] = getHingePositions(model);
    const hingeEl = computeMountAutoElements(model).find((m) => m.id === "__hinges__");
    expect(hingeEl).toBeDefined();
    expect(hingeEl!.box.w).toBeCloseTo(barrelSpan + 2 * (armGap + pinKnuckleW), 2);
  });
});
