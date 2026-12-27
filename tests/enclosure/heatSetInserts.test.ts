import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { computeLidElements } from "../../src/cad/enclosure/enclosureElements";
import { getLidScrewPositions } from "../../src/cad/enclosure/enclosureMetrics";
import { getScrewSpec, type EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { parseProject } from "../../src/cad/project/projectCodec";

let api: ManifoldToplevel;

beforeAll(async () => {
  api = await Module();
  api.setup();
  setManifold(api);
});

/** Returns solid volume (mm³) of `solid` inside a probe cube centered at (x, y, z). */
function solidInProbe(
  solid: { intersect: (o: never) => { volume: () => number; delete: () => void } },
  x: number,
  y: number,
  z: number,
): number {
  const probe = api.Manifold.cube([0.4, 0.4, 0.4], true).translate([x, y, z]);
  const hit = solid.intersect(probe as never);
  const v = hit.volume();
  hit.delete();
  probe.delete();
  return v;
}

const base: EnclosureModel = {
  width: 80,
  depth: 60,
  height: 30,
  hollow: true,
  wallThickness: 2,
  floorThickness: 2,
  cornerRadius: 4,
  profileShape: "rounded",
  lidClosure: "screws",
  screwSize: "M3",
  features: [],
};

describe("heat-set brass inserts", () => {
  it("getScrewSpec keeps screw defaults and enlarges bore + boss only when heatSet is requested", () => {
    const plain = getScrewSpec("M3");
    const insert = getScrewSpec("M3", true);
    expect(plain.pilotRadius).toBe(1.4);
    expect(insert.pilotRadius).toBeCloseTo(2.0, 2);
    expect(insert.bossRadius - insert.pilotRadius).toBeGreaterThanOrEqual(1.2);
    for (const size of ["M2", "M2.5", "M3", "M4", "M5"] as const) {
      const s = getScrewSpec(size, true);
      expect(s.pilotRadius).toBeGreaterThan(getScrewSpec(size).pilotRadius);
      expect(s.bossRadius - s.pilotRadius).toBeGreaterThanOrEqual(1.2);
    }
  });

  it("drills an M3 insert bore with entry chamfer in box columns and keeps 0 collision with the lid", () => {
    const [sx, sy] = getLidScrewPositions(base)[0]!;
    const topZ = base.height;
    const plain = buildEnclosure(base);
    const insert = buildEnclosure({ ...base, heatSetInserts: true });
    expect(insert.solid.status()).toBe("NoError");

    // r = 1.7 mm from the axis: inside an M3 insert bore (r 2.0), inside plastic for a plain M3 pilot (r 1.4)
    expect(solidInProbe(plain.solid as never, sx + 1.7, sy, topZ - 3)).toBeGreaterThan(0.01);
    expect(solidInProbe(insert.solid as never, sx + 1.7, sy, topZ - 3)).toBeLessThan(0.001);
    // entry chamfer widens the mouth: r = 2.1 mm (> boreR 2.0), 0.15 mm below the rim is open
    expect(solidInProbe(insert.solid as never, sx + 2.1, sy, topZ - 0.15)).toBeLessThan(0.001);
    // wall left around the bore is still solid (r = 3.1 < boss r)
    expect(solidInProbe(insert.solid as never, sx + 3.0, sy, topZ - 3)).toBeGreaterThan(0.01);

    const lid = buildLid({ ...base, heatSetInserts: true });
    const closed = lid.solid.rotate([180, 0, 0]).translate([0, base.depth, base.height + 2.4]);
    const col = insert.solid.intersect(closed);
    expect(col.volume()).toBeLessThan(0.01);
    col.delete();
    closed.delete();
    lid.solid.delete();
    insert.solid.delete();
    plain.solid.delete();
  });

  it("bores a calibrated insert hole at the top of PCB standoffs and widens thin standoffs", () => {
    const model: EnclosureModel = {
      ...base,
      lidClosure: "snap",
      features: [{ id: "st1", kind: "standoff", x: 40, y: 30, outerDiameter: 5.5, holeDiameter: 3, height: 8 }],
    };
    const plain = buildEnclosure(model);
    const insert = buildEnclosure({ ...model, heatSetInserts: true });
    expect(insert.solid.status()).toBe("NoError");
    const topZ = model.floorThickness + 8;

    // outer wall grows: r = 3.0 is open air for a 5.5 mm standoff, plastic once widened for the insert
    expect(solidInProbe(plain.solid as never, 43.0, 30, topZ - 6)).toBeLessThan(0.001);
    expect(solidInProbe(insert.solid as never, 43.0, 30, topZ - 6)).toBeGreaterThan(0.01);
    // insert bore (r 2.0) near the top, plastic floor of bore below it
    expect(solidInProbe(insert.solid as never, 41.7, 30, topZ - 2)).toBeLessThan(0.001);
    expect(solidInProbe(insert.solid as never, 40, 30, model.floorThickness + 0.4)).toBeGreaterThan(0.01);

    insert.solid.delete();
    plain.solid.delete();
  });

  it("round-trips heatSetInserts through the project file codec", () => {
    const on = parseProject(JSON.stringify({ app: "casesmith", version: 1, pcbs: [], heatSetInserts: true }));
    const off = parseProject(JSON.stringify({ app: "casesmith", version: 1, pcbs: [] }));
    expect(on.heatSetInserts).toBe(true);
    expect(off.heatSetInserts).toBe(false);
  });

  it("formats lid screw coordinates without floating-point precision artifacts", () => {
    const elems = computeLidElements({ ...base, heatSetInserts: true });
    const screws = elems.filter((e) => e.kind === "screw");
    expect(screws.length).toBe(4);
    for (const s of screws) {
      expect(s.sizeText).not.toMatch(/\d+\.\d{3,}/);
    }
  });
});
