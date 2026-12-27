import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { buildEnclosureConfig, suggestCylinderFlatDepth } from "../../src/cad/pcb/pcbLayout";
import { createDefaultProjectConfig } from "../../src/cad/project/project";
import { importPcb, ProjectStore } from "../../src/cad/project/projectStore";
import { parseProject } from "../../src/cad/project/projectCodec";

let api: ManifoldToplevel;

beforeAll(async () => {
  api = await Module();
  api.setup();
  setManifold(api);
});

describe("Round enclosure flat wall (méplat)", () => {
  const base: EnclosureModel = {
    width: 80,
    depth: 80,
    height: 34,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    cornerRadius: 40,
    profileShape: "cylinder",
    lidClosure: "snap",
    features: [],
  };

  it("flattens the requested side(s) of a round enclosure and lid with zero collision", () => {
    const plain = buildEnclosure(base);
    const flatModel: EnclosureModel = {
      ...base,
      cylinderFlatSides: ["front"],
      cylinderFlatDepth: 5,
      features: [
        {
          id: "usb-front",
          kind: "wall-cutout",
          wall: "front",
          pos: 40,
          z: 14,
          width: 12,
          height: 7,
          shape: "slot",
        },
      ],
    };
    const flatBox = buildEnclosure(flatModel);
    const flatLid = buildLid(flatModel);

    expect(flatBox.solid.status()).toBe("NoError");
    expect(flatLid.solid.status()).toBe("NoError");
    expect(flatBox.volume).toBeLessThan(plain.volume);

    const boxBbox = flatBox.solid.boundingBox();
    expect(boxBbox.min[1]).toBeCloseTo(5, 1);
    expect(boxBbox.max[1]).toBeCloseTo(80, 1);
    expect(boxBbox.min[0]).toBeCloseTo(0, 1);
    expect(boxBbox.max[0]).toBeCloseTo(80, 1);

    // Closed lid matches the front flat (min Y = 5) and has zero collision with box
    const closedLid = flatLid.solid.rotate([180, 0, 0]).translate([0, base.depth, base.height + 2.4]);
    const lidBbox = closedLid.boundingBox();
    expect(lidBbox.min[1]).toBeCloseTo(5, 1);
    const col = flatBox.solid.intersect(closedLid);
    expect(col.volume()).toBeLessThan(0.01);

    col.delete();
    closedLid.delete();
    flatLid.solid.delete();
    flatBox.solid.delete();
    plain.solid.delete();
  });

  it("round-trips cylinderFlatSides and cylinderFlatDepth through projectCodec", () => {
    const parsed = parseProject(
      JSON.stringify({
        app: "casesmith",
        version: 1,
        pcbs: [],
        cylinderFlatSides: ["front", "right"],
        cylinderFlatDepth: 6,
      }),
    );
    expect(parsed.cylinderFlatSides).toEqual(["front", "right"]);
    expect(parsed.cylinderFlatDepth).toBe(6);
  });

  it("slides a round-enclosure PCB flush against the flat wall and supports deeper flat cuts up to 0.75*R", () => {
    const pcb = {
      id: "p1",
      name: "Board",
      width: 40,
      depth: 30,
      height: 1.6,
      holeInset: 3,
      ports: [
        {
          id: "u1",
          label: "USB-C",
          wall: "left" as const,
          pos: 15,
          width: 9,
          height: 4,
          centerAbovePcb: 2,
          shape: "slot" as const,
        },
      ],
    };
    const prop = buildEnclosureConfig([pcb], "round", "row", "snap", undefined, {
      wall: 2,
      cylinderFlatSides: ["left"],
      cylinderFlatDepth: 4,
    });
    const pl = prop.placements[0]!;
    expect(pl.x).toBeLessThanOrEqual(7.0);
    const R = prop.model.width / 2;
    const innerR = R - prop.model.wallThickness;
    expect(Math.hypot(pl.x - R, pl.y - R)).toBeLessThanOrEqual(innerR + 0.05);
    expect(Math.hypot(pl.x - R, pl.y + pl.depth - R)).toBeLessThanOrEqual(innerR + 0.05);

    const deepBox = buildEnclosure({ ...base, cylinderFlatSides: ["left"], cylinderFlatDepth: 20 });
    expect(deepBox.solid.status()).toBe("NoError");
    expect(deepBox.solid.boundingBox().min[0]).toBeCloseTo(20, 1);
    deepBox.solid.delete();
  });

  it("suggestCylinderFlatDepth proposes the exact flat depth matching the PCB chord on a round enclosure", () => {
    const dLeft = suggestCylinderFlatDepth(
      { width: 80, depth: 80, wallThickness: 2 },
      { x: 20, y: 25, width: 40, depth: 30 },
      "left",
    );
    expect(dLeft).toBeGreaterThanOrEqual(2);
    expect(dLeft).toBeLessThanOrEqual(10);

    const dManual = suggestCylinderFlatDepth(
      { width: 80, depth: 80, wallThickness: 2 },
      { x: 18, y: 25, width: 40, depth: 30 },
      "left",
      true,
    );
    expect(dManual).toBeCloseTo(15.6, 1);
  });

  it("enables cylinderFlatSides and computes cylinderFlatDepth automatically when importing a tall PCB with ports into a round enclosure", () => {
    const store = new ProjectStore({ ...createDefaultProjectConfig(), boxForm: "round", lidStyle: "snap" });
    store.dispatch(
      importPcb(
        {
          id: "p1",
          name: "Board",
          width: 40,
          depth: 60,
          height: 1.6,
          holeInset: 3,
          ports: [
            {
              label: "USB-C",
              wall: "left",
              pos: 30,
              width: 9,
              height: 4,
              centerAbovePcb: 2,
              shape: "slot",
            },
          ],
        },
        false,
      ),
    );
    expect(store.getSnapshot().cylinderFlatSides).toEqual(["left"]);
    expect(store.getSnapshot().cylinderFlatDepth).toBeGreaterThan(10);
  });

  it("builds a valid flat-sided cylindrical clamshell enclosure and upper shell with zero collision", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 30,
      hollow: true,
      wallThickness: 2.4,
      floorThickness: 2.4,
      lidThickness: 2.4,
      profileShape: "cylinder",
      cylinderFlatSides: ["back"],
      cylinderFlatDepth: 10,
      lidClosure: "clamshell",
      features: [
        { id: "btn1", kind: "lid-button", x: 35, y: 35, shape: "round", width: 5.5, height: 5.5, contactZ: 12 },
      ],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model, { thickness: 2.4 });
    const lidWorld = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height]);
    const overlap = box.solid.intersect(lidWorld);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      const lidBb = lidWorld.boundingBox();
      // Back flat is at y = depth - 10 = 70
      expect(lidBb.max[1]).toBeCloseTo(70, 0.5);
      // Upper shell must be a real half-shell (taller than just the flat lid plate)
      expect(lidBb.max[2] - lidBb.min[2]).toBeGreaterThan(10);
      expect(overlap.volume()).toBeLessThan(0.01);
    } finally {
      box.solid.delete();
      lid.solid.delete();
      lidWorld.delete();
      overlap.delete();
    }
  });
});
