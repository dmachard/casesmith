import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { buildLid, buildLidLipExport } from "../src/cad/enclosure/enclosureLid";
import {
  computeDividerElements,
  computeKeyholePositions,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  getPrintWarnings,
} from "../src/cad/enclosure/enclosureElements";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

function baseModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 100,
    depth: 70,
    height: 36,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    cornerRadius: 4,
    lidClosure: "snap",
    features: [],
    ...overrides,
  };
}

const LID_CASES: Record<string, EnclosureModel> = {
  snap: baseModel(),
  snapGasket: baseModel({ wallThickness: 3, gasketGroove: true }),
  screwsM3: baseModel({ lidClosure: "screws", screwSize: "M3", screwCount: 4 }),
  slideWithLock: baseModel({ lidClosure: "slide", slideLockScrew: true, screwSize: "M3" }),
  clamshellWithWallCutout: baseModel({
    lidClosure: "clamshell",
    ventilation: "lid",
    features: [
      { id: "w1", kind: "wall-cutout", wall: "front", pos: 50, z: 26, width: 12, height: 6, shape: "slot" },
      { id: "l1", kind: "lid-cutout", x: 25, y: 25, width: 10, height: 10, shape: "round" },
    ],
  }),
  sloped: baseModel({ slopeAngleDeg: 20, ventilation: "lid" }),
  ventedSnapWithCutoutAndText: baseModel({
    ventilation: "both",
    features: [
      { id: "l1", kind: "lid-cutout", x: 50, y: 35, width: 14, height: 8, shape: "slot" },
      { id: "t1", kind: "text", face: "lid", u: 25, v: 55, text: "CASE", fontSize: 6, depth: 0.6 },
    ],
  }),
};

const ELEMENT_CASES: Record<string, EnclosureModel> = {
  reinforcedBox: baseModel({
    width: 130,
    depth: 80,
    reinforced: true,
    ventilation: "both",
    keyholeMounts: true,
    pcbZones: [{ x: 20, y: 15, width: 40, depth: 30 }],
    features: [
      { id: "p1", kind: "wall-cutout", wall: "front", pos: 65, z: 18, width: 12, height: 6, shape: "slot" },
      { id: "s1", kind: "standoff", x: 25, y: 20, outerDiameter: 6, holeDiameter: 2.5, height: 5 },
    ],
  }),
  reinforcedCylinder: baseModel({
    width: 70,
    depth: 70,
    profileShape: "cylinder",
    cornerRadius: 35,
    reinforced: true,
    keyholeMounts: true,
  }),
  slideVentedScrews: baseModel({
    lidClosure: "slide",
    slideLockScrew: true,
    reinforced: true,
    ventilation: "both",
    dinRailClip: true,
    keyholeMounts: true,
  }),
  screwedVented: baseModel({
    lidClosure: "screws",
    screwSize: "M4",
    screwCount: 4,
    reinforced: true,
    ventilation: "lid",
  }),
};

describe("enclosureElements & enclosureLid regression net", () => {
  beforeAll(async () => {
    const api = await Module();
    api.setup();
    setManifold(api);
  }, 30_000);

  it("keeps lid CSG geometry identical across lid modes", () => {
    const report: Record<string, { volume: number; area: number; tris: number }> = {};
    for (const [name, m] of Object.entries(LID_CASES)) {
      const res = buildLid(m);
      report[name] = {
        volume: Math.round(res.volume * 1000) / 1000,
        area: Math.round(res.solid.surfaceArea() * 1000) / 1000,
        tris: res.solid.numTri(),
      };
      res.solid.delete();
    }
    expect(report).toMatchSnapshot();
  });

  it("keeps auto-elements and keyhole positions identical", () => {
    const report: Record<string, unknown> = {};
    for (const [name, m] of Object.entries(ELEMENT_CASES)) {
      report[name] = {
        reinforcements: computeReinforcementElements(m),
        vents: computeVentElements(m),
        lidElements: computeLidElements(m),
        keyholes: computeKeyholePositions(m),
      };
    }
    expect(report).toMatchSnapshot();
  });

  it("shifts front/back/left/right wall vent grilles along wall span and Z when overridden", () => {
    const model = baseModel({
      width: 100,
      depth: 80,
      height: 36,
      ventilation: "sides",
      elementPositionOverrides: { vent_front: 70, vent_front_z: 14, vent_left: 48, vent_left_z: 15 },
    });
    const vents = computeVentElements(model);
    const front = vents.find((v) => v.id === "vent_front");
    const back = vents.find((v) => v.id === "vent_back");
    const left = vents.find((v) => v.id === "vent_left");
    expect(front?.box.cx).toBeCloseTo(70, 1);
    expect((front?.box.z0 ?? 0) + (front?.box.h ?? 0) / 2).toBeCloseTo(14, 1);
    expect(back?.box.cx).toBeCloseTo(50, 1);
    expect(left?.box.cy).toBeCloseTo(48, 1);
    expect((left?.box.z0 ?? 0) + (left?.box.h ?? 0) / 2).toBeCloseTo(15, 1);
  });

  it("respects configurable wall and lid ventilation slot counts and lengths", () => {
    const model = baseModel({
      width: 100,
      depth: 70,
      height: 40,
      ventilation: "both",
      wallVentCount: 4,
      wallVentHeight: 16,
      lidVentCount: 3,
      lidVentLength: 20,
    });
    const vents = computeVentElements(model);
    const front = vents.find((v) => v.id === "vent_front");
    const lid = vents.find((v) => v.id === "vent_lid");
    expect(front?.sizeText).toBe("4 slots");
    expect(front?.box.h).toBeCloseTo(16, 1);
    expect(lid?.sizeText).toBe("3 slots");
    expect(lid?.box.d).toBeCloseTo(20, 1);
  });

  it("detects 3D-printability incompatibilities via getPrintWarnings", () => {
    expect(getPrintWarnings(baseModel({ lidClosure: "snap" }))).toEqual([]);
    expect(getPrintWarnings(baseModel({ lidClosure: "screws", lidBorder: true }))).toEqual([]);
    expect(getPrintWarnings(baseModel({ lidClosure: "hinge", lidBorder: true }))).toEqual([]);
    expect(getPrintWarnings(baseModel({ lidClosure: "snap", lidBorder: true }))).toContain("lidEmbossOverhang");
    expect(getPrintWarnings(baseModel({ lidClosure: "snap", lidBorder: true, lidBorderMode: "engrave" }))).toEqual([]);
    expect(
      getPrintWarnings(
        baseModel({
          lidClosure: "snap",
          features: [
            {
              id: "t1",
              kind: "text",
              face: "lid",
              text: "LORA",
              u: 40,
              v: 30,
              fontSize: 6,
              depth: 0.6,
              mode: "emboss",
            },
          ],
        }),
      ),
    ).toContain("lidEmbossOverhang");
    expect(
      getPrintWarnings(
        baseModel({
          features: [
            {
              id: "t2",
              kind: "text",
              face: "lid",
              text: "LORA",
              u: 40,
              v: 30,
              fontSize: 6,
              depth: 0.6,
              mode: "cutout",
              font: "sans",
            },
          ],
        }),
      ),
    ).toContain("cutoutIslands");
    expect(
      getPrintWarnings(
        baseModel({
          features: [
            {
              id: "t3",
              kind: "text",
              face: "lid",
              text: "LORA",
              u: 40,
              v: 30,
              fontSize: 6,
              depth: 0.6,
              mode: "cutout",
              font: "stencil",
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("recomputes perpendicular grid divider segment bounds when a segment is moved", () => {
    const elems = computeDividerElements(
      baseModel({
        dividers: true,
        dividerDir: "both",
        dividerCount: 3,
        elementPositionOverrides: { div_x_0_s1: 18 },
      }),
    );
    const horz = elems.find((e) => e.id === "div_y_0_s1");
    expect(horz).toBeDefined();
    // div_x_0_s1 moved left to x=18 -> div_y_0_s1 must extend to x=18 (left edge <= 18)
    expect(horz!.box.cx - horz!.box.w / 2).toBeLessThanOrEqual(18);
  });

  it("supports splitLid on snap enclosures: flat lid plate, separate printable snap lip, and no lidEmbossOverhang warning", () => {
    const model = baseModel({
      lidClosure: "snap",
      lidThickness: 2.4,
      lidBorder: true,
      lidBorderMode: "emboss",
      splitLid: true,
    });
    expect(getPrintWarnings(model)).not.toContain("lidEmbossOverhang");

    const lid = buildLid(model);
    const lip = buildLidLipExport(model);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(lid.solid.boundingBox().max[2]).toBeLessThanOrEqual(2.41);

      expect(lip.solid.status()).toBe("NoError");
      expect(lip.volume).toBeGreaterThan(100);
      expect(lip.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
      // 2 mm lip + 0.8 mm alignment pins sticking up
      expect(lip.solid.boundingBox().max[2]).toBeCloseTo(2.8, 2);
    } finally {
      lid.solid.delete();
      lip.solid.delete();
    }
  });
});
