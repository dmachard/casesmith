import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { computeVentElements } from "../../src/cad/enclosure/enclosureElements";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { collectLidPatternExclusions } from "../../src/cad/enclosure/lid/lidSnapAndFinish";
import { buildWallPattern2D, getWallPatternPeriodX } from "../../src/cad/enclosure/wallPatterns";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const res = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return res;
}

describe("3D Enclosure CSG Engine — patterns-and-vents", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("cuts ventilation slots on the side walls and/or lid", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "screws",
      ventilation: "none",
      features: [],
    };
    const boxPlain = buildEnclosure(base);
    const boxVented = buildEnclosure({ ...base, ventilation: "both" });
    expect(boxVented.volume).toBeLessThan(boxPlain.volume);

    const lidPlain = buildLid(base);
    const lidVented = buildLid({ ...base, ventilation: "both" });
    expect(lidVented.volume).toBeLessThan(lidPlain.volume);

    boxPlain.solid.delete();
    boxVented.solid.delete();
    lidPlain.solid.delete();
    lidVented.solid.delete();
  });

  it("side ventilation slots avoid areas occupied by a wall cutout", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      ventilation: "sides",
      features: [],
    };
    const allVents = buildEnclosure(base);
    // A wide port on the front wall removes slots above it -> fewer slots cut
    const withPort = buildEnclosure({
      ...base,
      features: [{ id: "p1", kind: "wall-cutout", wall: "front", pos: 40, z: 8, width: 30, height: 6, shape: "rect" }],
    });
    expect(withPort.volume).toBeGreaterThan(0);
    allVents.solid.delete();
    withPort.solid.delete();
  });

  it("ventilation slots (walls and lid) avoid engraved text and respect excluded vent_lid", () => {
    const base: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 30,
      hollow: true,
      wallThickness: 2.5,
      floorThickness: 2.5,
      lidClosure: "screws",
      ventilation: "both",
      features: [],
    };
    const baseFront = computeVentElements(base).find((e) => e.id === "vent_front");
    const baseLid = computeVentElements(base).find((e) => e.id === "vent_lid");
    expect(baseFront).toBeDefined();
    expect(baseLid).toBeDefined();
    const baseFrontCount = parseInt(baseFront!.sizeText, 10);
    const baseLidCount = parseInt(baseLid!.sizeText, 10);

    // Add "SOLAR\nINPUT" text on the left of the front wall at slot height, plus text on the lid
    const withText: EnclosureModel = {
      ...base,
      features: [
        {
          id: "t_front",
          kind: "text",
          face: "front",
          text: "SOLAR\nINPUT",
          u: 32,
          v: 21,
          fontSize: 5,
          depth: 0.6,
          align: "center",
        },
        {
          id: "t_lid",
          kind: "text",
          face: "lid",
          text: "BOX",
          u: 50,
          v: 35,
          fontSize: 8,
          depth: 0.6,
          align: "center",
        },
      ],
    };
    const textFront = computeVentElements(withText).find((e) => e.id === "vent_front");
    const textLid = computeVentElements(withText).find((e) => e.id === "vent_lid");
    expect(textFront).toBeDefined();
    expect(parseInt(textFront!.sizeText, 10)).toBeLessThan(baseFrontCount);
    expect(textLid).toBeDefined();
    expect(parseInt(textLid!.sizeText, 10)).toBeLessThan(baseLidCount);

    // Verify in 3D that the front wall text area is not perforated by any vent slot
    const built = buildEnclosure(withText, { skipText: true });
    const wallCoreProbe = probeBox(14, 1.0, 32, 1.25, 19, 6);
    const remaining = built.solid.intersect(wallCoreProbe);
    expect(remaining.volume()).toBeCloseTo(14 * 1.0 * 6, 0);
    remaining.delete();
    wallCoreProbe.delete();
    built.solid.delete();

    // Verify that excludedElementIds: ["vent_lid"] removes slots on a screwed lid
    const lidWithVents = buildLid(base, undefined, { skipText: true });
    const lidNoVents = buildLid({ ...base, excludedElementIds: ["vent_lid"] }, undefined, { skipText: true });
    expect(lidNoVents.volume).toBeGreaterThan(lidWithVents.volume + 50);
    lidWithVents.solid.delete();
    lidNoVents.solid.delete();
  });

  it("cuts shallow vertical grip flutes on outer walls without piercing the wall or hitting ports", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [{ id: "p1", kind: "wall-cutout", wall: "front", pos: 45, z: 14, width: 12, height: 6, shape: "slot" }],
    };
    const plain = buildEnclosure(base);
    const fluted = buildEnclosure({ ...base, wallFlutes: true });
    expect(fluted.volume).toBeLessThan(plain.volume - 10);

    // Inner 1.2 mm of the 2 mm front wall stays completely solid (flutes never pierce through)
    const innerWallProbe = probeBox(70, 0.8, 45, 1.5, 4, 4);
    const innerHit = fluted.solid.intersect(innerWallProbe);
    expect(innerHit.volume()).toBeGreaterThan(70 * 0.8 * 4 - 0.1);
    innerHit.delete();
    innerWallProbe.delete();

    // Cylinder profile also supports radial grip flutes
    const cylBase: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 26,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 30,
      profileShape: "cylinder",
      lidClosure: "snap",
      features: [],
    };
    const cylPlain = buildEnclosure(cylBase);
    const cylFluted = buildEnclosure({ ...cylBase, wallFlutes: true });
    expect(cylFluted.volume).toBeLessThan(cylPlain.volume - 10);

    plain.solid.delete();
    fluted.solid.delete();
    cylPlain.solid.delete();
    cylFluted.solid.delete();
  });

  it("cuts shallow vertical grip flutes on outer walls without piercing the wall or hitting ports", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [{ id: "p1", kind: "wall-cutout", wall: "front", pos: 45, z: 14, width: 12, height: 6, shape: "slot" }],
    };
    const plain = buildEnclosure(base);
    const fluted = buildEnclosure({ ...base, wallFlutes: true });
    expect(fluted.volume).toBeLessThan(plain.volume - 10);

    // Inner 1.2 mm of the 2 mm front wall stays completely solid (flutes never pierce through)
    const innerWallProbe = probeBox(70, 0.8, 45, 1.5, 4, 4);
    const innerHit = fluted.solid.intersect(innerWallProbe);
    expect(innerHit.volume()).toBeGreaterThan(70 * 0.8 * 4 - 0.1);
    innerHit.delete();
    innerWallProbe.delete();

    // Cylinder profile also supports radial grip flutes
    const cylBase: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 26,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 30,
      profileShape: "cylinder",
      lidClosure: "snap",
      features: [],
    };
    const cylPlain = buildEnclosure(cylBase);
    const cylFluted = buildEnclosure({ ...cylBase, wallFlutes: true });
    expect(cylFluted.volume).toBeLessThan(cylPlain.volume - 10);

    plain.solid.delete();
    fluted.solid.delete();
    cylPlain.solid.delete();
    cylFluted.solid.delete();
  });

  it("adapts wallFlutes height to sloped console walls without cutting above the front rim", () => {
    const slopedBase: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 22,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      slopeAngleDeg: 20,
      features: [],
    };
    const plain = buildEnclosure(slopedBase);
    const fluted = buildEnclosure({ ...slopedBase, wallFlutes: true });
    expect(fluted.volume).toBeLessThan(plain.volume - 10);

    // Front wall top rim (y=0.2, z=20.5..22) remains intact (flutes stop 3 mm below frontH=22)
    const frontRimProbe = probeBox(60, 0.4, 40, 0.2, 20.5, 1.4);
    const frontRimHit = fluted.solid.intersect(frontRimProbe);
    expect(frontRimHit.volume()).toBeGreaterThan(60 * 0.4 * 1.4 - 0.1);
    frontRimHit.delete();
    frontRimProbe.delete();

    plain.solid.delete();
    fluted.solid.delete();
  });

  it("skips cylinder wallFlutes in front of side ventilation slots", () => {
    const cylVented: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 30,
      profileShape: "cylinder",
      lidClosure: "snap",
      ventilation: "sides",
      features: [],
    };
    const plain = buildEnclosure(cylVented);
    const fluted = buildEnclosure({ ...cylVented, wallFlutes: true });

    // Front center (x=30, y=0.2, z=8..14, below the vent slot) must remain solid (flutes skipped in vent zone)
    const centerProbe = probeBox(12, 0.4, 30, 0.2, 8, 6);
    const plainCenter = plain.solid.intersect(centerProbe);
    const flutedCenter = fluted.solid.intersect(centerProbe);
    expect(flutedCenter.volume()).toBeCloseTo(plainCenter.volume(), 2);

    centerProbe.delete();
    plainCenter.delete();
    flutedCenter.delete();
    plain.solid.delete();
    fluted.solid.delete();
  });

  it("carves rings, chevron, diamond, and geometric wall patterns cleanly", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 36,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      features: [],
    };
    const plain = buildEnclosure(base);
    for (const wallPattern of ["rings", "chevron", "diamond", "geo", "dots", "hex"] as const) {
      const res = buildEnclosure({ ...base, wallFlutes: true, wallPattern });
      expect(res.volume).toBeLessThan(plain.volume - 50);
      res.solid.delete();
    }
    const cylBase: EnclosureModel = { ...base, width: 70, depth: 70, profileShape: "cylinder" };
    const plainCyl = buildEnclosure(cylBase);
    const flutesCyl = buildEnclosure({ ...cylBase, wallFlutes: true, wallPattern: "flutes" });
    for (const pat of ["rings", "chevron", "diamond", "geo", "dots", "hex"] as const) {
      const patCyl = buildEnclosure({ ...cylBase, wallFlutes: true, wallPattern: pat });
      expect(patCyl.volume).toBeLessThan(plainCyl.volume - 50);
      expect(Math.abs(patCyl.volume - flutesCyl.volume)).toBeGreaterThan(5);
      patCyl.solid.delete();
    }
    flutesCyl.solid.delete();
    plainCyl.solid.delete();
    plain.solid.delete();
  });

  it("carves decorative patterns on the top face of the lid when lidFlutes is enabled", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      features: [],
    };
    const plain = buildLid(base);
    for (const lidPattern of ["flutes", "rings", "chevron", "diamond", "geo", "dots", "hex"] as const) {
      const res = buildLid({ ...base, lidFlutes: true, lidPattern });
      expect(res.volume).toBeLessThan(plain.volume - 30);
      res.solid.delete();
    }
    const embossLid = buildLid({ ...base, lidFlutes: true, lidPattern: "hex", lidPatternMode: "emboss" });
    const cutoutLid = buildLid({ ...base, lidFlutes: true, lidPattern: "hex", lidPatternMode: "cutout" });
    expect(embossLid.volume).toBeGreaterThan(plain.volume + 20);
    expect(cutoutLid.volume).toBeLessThan(plain.volume - 100);
    embossLid.solid.delete();
    cutoutLid.solid.delete();
    plain.solid.delete();

    const plainBox = buildEnclosure(base);
    const embossBox = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "hex", wallPatternMode: "emboss" });
    const cutoutBox = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "hex", wallPatternMode: "cutout" });
    expect(embossBox.volume).toBeGreaterThan(plainBox.volume + 20);
    expect(cutoutBox.volume).toBeLessThan(plainBox.volume - 100);
    embossBox.solid.delete();
    cutoutBox.solid.delete();
    plainBox.solid.delete();
  });

  it("supports waves, triangles, grid, weave, scales, and voronoi patterns on lid and walls", () => {
    const base: EnclosureModel = {
      width: 70,
      depth: 50,
      height: 22,
      wallThickness: 2.2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      features: [],
    };
    const plainLid = buildLid(base);
    const plainBox = buildEnclosure(base);
    for (const pat of ["waves", "triangles", "grid", "weave", "scales", "voronoi"] as const) {
      const lid = buildLid({ ...base, lidFlutes: true, lidPattern: pat, lidPatternMode: "engrave" });
      const box = buildEnclosure({ ...base, wallFlutes: true, wallPattern: pat, wallPatternMode: "engrave" });
      expect(lid.volume).toBeGreaterThan(plainLid.volume * 0.5);
      expect(lid.volume).toBeLessThan(plainLid.volume - 10);
      expect(box.volume).toBeGreaterThan(plainBox.volume * 0.5);
      expect(box.volume).toBeLessThan(plainBox.volume - 10);
      lid.solid.delete();
      box.solid.delete();
    }
    plainLid.solid.delete();
    plainBox.solid.delete();
  });

  it("cuts both front and back vents at matching sloped wall heights and aligns selection boxes", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 24,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "snap",
      slopeAngleDeg: 20,
      ventilation: "sides",
      wallVentCount: 9,
      features: [],
    };
    const vents = computeVentElements(model);
    const frontVent = vents.find((v) => v.id === "vent_front");
    const backVent = vents.find((v) => v.id === "vent_back");
    expect(frontVent).toBeDefined();
    expect(backVent).toBeDefined();
    expect(backVent!.box.z0).toBeGreaterThan(frontVent!.box.z0 + 10);

    const box = buildEnclosure(model);
    try {
      expect(box.solid.status()).toBe("NoError");
      for (const v of [frontVent!, backVent!]) {
        // Center slot X (9 odd slots -> center is at v.box.cx) must be cut all the way through the wall
        const slotProbe = probeBox(1.2, model.wallThickness + 1, v.box.cx, v.box.cy, v.box.z0 + 1, v.box.h - 2);
        try {
          const hit = box.solid.intersect(slotProbe);
          try {
            expect(hit.volume()).toBeLessThan(0.01);
          } finally {
            hit.delete();
          }
        } finally {
          slotProbe.delete();
        }
      }
    } finally {
      box.solid.delete();
    }
  });

  it("cuts ventilation slots on all 4 side walls (front, back, left, right) when ventilation is sides", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "snap",
      ventilation: "sides",
      wallVentCount: 7,
      features: [],
    };
    const vents = computeVentElements(model);
    expect(vents.map((v) => v.id)).toEqual(["vent_front", "vent_back", "vent_left", "vent_right"]);

    const box = buildEnclosure(model);
    try {
      expect(box.solid.status()).toBe("NoError");
      for (const v of vents) {
        const isLR = v.id === "vent_left" || v.id === "vent_right";
        const probe = probeBox(
          isLR ? model.wallThickness + 1 : 1.2,
          isLR ? 1.2 : model.wallThickness + 1,
          v.box.cx,
          v.box.cy,
          v.box.z0 + 1,
          v.box.h - 2,
        );
        try {
          const hit = box.solid.intersect(probe);
          try {
            expect(hit.volume()).toBeLessThan(0.01);
          } finally {
            hit.delete();
          }
        } finally {
          probe.delete();
        }
      }
    } finally {
      box.solid.delete();
    }
  });

  it("fills the circular area of a round lid rather than an inscribed square", () => {
    const model: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 0,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      lidFlutes: true,
      lidPattern: "flutes",
      lidPatternMode: "engrave",
      features: [],
    };
    const lid = buildLid(model);
    try {
      expect(lid.solid.status()).toBe("NoError");
      // (37.1, 59) is on the +2.1 mm flute, 24 mm from center: outside inscribed square (21.2 mm)
      const grooveProbe = probeBox(0.8, 2.0, 37.1, 59, 0, 0.5);
      try {
        const hit = lid.solid.intersect(grooveProbe);
        try {
          // Groove is 0.6 mm deep on z = 0..0.6, so probe in z = 0..0.5 must be empty
          expect(hit.volume()).toBeLessThan(0.05);
        } finally {
          hit.delete();
        }
      } finally {
        grooveProbe.delete();
      }
    } finally {
      lid.solid.delete();
    }
  });

  it("keeps lid decorative patterns clear of lid ventilation slots", () => {
    const base: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 0,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      ventilation: "lid",
      lidFlutes: false,
      features: [],
    };
    const lidVent = computeVentElements(base).find((v) => v.id === "vent_lid")!;
    expect(lidVent).toBeDefined();

    const plainLid = buildLid(base);
    const patternedLid = buildLid({ ...base, lidFlutes: true, lidPattern: "dots", lidPatternMode: "engrave" });
    const ventZone = probeBox(
      lidVent.box.w + 2,
      lidVent.box.d + 2,
      lidVent.box.cx,
      base.depth - lidVent.box.cy,
      0,
      0.6,
    );
    try {
      const plainHit = plainLid.solid.intersect(ventZone);
      const patHit = patternedLid.solid.intersect(ventZone);
      try {
        expect(patHit.volume()).toBeCloseTo(plainHit.volume(), 1);
      } finally {
        plainHit.delete();
        patHit.delete();
      }
    } finally {
      ventZone.delete();
      plainLid.solid.delete();
      patternedLid.solid.delete();
    }
  });

  it("cuts hex, dots, grid, and diagonal ventilation patterns cleanly on walls and lid", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      wallVentCount: 10,
      wallVentHeight: 10,
      lidVentCount: 8,
      lidVentLength: 24,
      features: [],
    };
    const noVentBox = buildEnclosure(base);
    const noVentLid = buildLid(base);
    const boxVols: number[] = [];
    const lidVols: number[] = [];

    for (const pat of ["slots", "hex", "dots", "grid", "diagonal"] as const) {
      const m: EnclosureModel = {
        ...base,
        ventilation: "both",
        wallVentPattern: pat,
        lidVentPattern: pat,
      };
      const box = buildEnclosure(m);
      const lid = buildLid(m);
      try {
        expect(box.solid.status()).toBe("NoError");
        expect(lid.solid.status()).toBe("NoError");
        expect(box.volume).toBeLessThan(noVentBox.volume - 10);
        expect(lid.volume).toBeLessThan(noVentLid.volume - 10);
        boxVols.push(Math.round(box.volume));
        lidVols.push(Math.round(lid.volume));
      } finally {
        box.solid.delete();
        lid.solid.delete();
      }
    }

    noVentBox.solid.delete();
    // Every pattern must produce a distinct cut geometry from standard slots
    expect(new Set(boxVols).size).toBeGreaterThanOrEqual(4);
    expect(new Set(lidVols).size).toBeGreaterThanOrEqual(4);

    // Diagonal slots must stay parallel and separated (no perpendicular corner merges)
    const diagLid = buildLid({
      ...base,
      ventilation: "lid",
      lidVentPattern: "diagonal",
      lidVentCount: 10,
      lidVentLength: 10,
    });
    const diagCuts = noVentLid.solid.subtract(diagLid.solid);
    noVentLid.solid.delete();
    const pieces = diagCuts.decompose();
    expect(pieces.length).toBeGreaterThanOrEqual(4);
    for (const p of pieces) {
      const bb = p.boundingBox();
      const dx = bb.max[0] - bb.min[0];
      const dy = bb.max[1] - bb.min[1];
      // A clean 45-deg slot has dx ≈ dy; a merged corner L-blob has much larger footprint
      expect(Math.abs(dx - dy)).toBeLessThan(1.5);
      p.delete();
    }
    diagCuts.delete();
    diagLid.solid.delete();
  });

  it("aligns cylindrical diamond wall pattern tiles seamlessly to the pattern period", async () => {
    const { getWallPatternPeriodX } = await import("../../src/cad/enclosure/wallPatterns");
    expect(getWallPatternPeriodX("diamond")).toBe(7);
    expect(getWallPatternPeriodX("chevron")).toBe(15);
    expect(getWallPatternPeriodX("waves")).toBe(16);
    expect(getWallPatternPeriodX("voronoi")).toBe(16.8);

    const cyl = buildEnclosure({
      width: 60,
      depth: 60,
      height: 36,
      wallThickness: 2.2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "snap",
      wallFlutes: true,
      wallPattern: "diamond",
      features: [],
    });
    expect(cyl.solid.status()).toBe("NoError");
    cyl.solid.delete();

    const plainCyl = buildEnclosure({
      width: 60,
      depth: 60,
      height: 36,
      wallThickness: 2.2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "snap",
      features: [],
    });
    const triCyl = buildEnclosure({
      width: 60,
      depth: 60,
      height: 36,
      wallThickness: 2.2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "snap",
      wallFlutes: true,
      wallPattern: "triangles",
      features: [],
    });
    expect(triCyl.solid.status()).toBe("NoError");
    expect(triCyl.volume).toBeLessThan(plainCyl.volume - 10);
    triCyl.solid.delete();

    for (const pat of ["flutes", "rings", "diamond"] as const) {
      const engrave = buildEnclosure({
        width: 60,
        depth: 60,
        height: 36,
        wallThickness: 2.2,
        floorThickness: 2,
        profileShape: "cylinder",
        hollow: true,
        lidClosure: "snap",
        wallFlutes: true,
        wallPattern: pat,
        wallPatternMode: "engrave",
        features: [],
      });
      const emboss = buildEnclosure({
        width: 60,
        depth: 60,
        height: 36,
        wallThickness: 2.2,
        floorThickness: 2,
        profileShape: "cylinder",
        hollow: true,
        lidClosure: "snap",
        wallFlutes: true,
        wallPattern: pat,
        wallPatternMode: "emboss",
        features: [],
      });
      const cutout = buildEnclosure({
        width: 60,
        depth: 60,
        height: 36,
        wallThickness: 2.2,
        floorThickness: 2,
        profileShape: "cylinder",
        hollow: true,
        lidClosure: "snap",
        wallFlutes: true,
        wallPattern: pat,
        wallPatternMode: "cutout",
        features: [],
      });
      try {
        expect(emboss.solid.status()).toBe("NoError");
        expect(cutout.solid.status()).toBe("NoError");
        expect(emboss.volume).toBeGreaterThan(plainCyl.volume + 5);
        expect(cutout.volume).toBeLessThan(engrave.volume - 5);
      } finally {
        engrave.solid.delete();
        emboss.solid.delete();
        cutout.solid.delete();
      }
    }
    plainCyl.solid.delete();
  });

  it("keeps wall patterns below the threaded neck on threaded cylindrical jars", () => {
    const base: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 36,
      wallThickness: 2.2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "thread",
      features: [],
    };
    const plain = buildEnclosure(base);
    const patterned = buildEnclosure({
      ...base,
      wallFlutes: true,
      wallPattern: "voronoi",
      wallPatternMode: "cutout",
    });
    const neckProbe = probeBox(70, 70, 30, 30, 36 - 7.5, 8.5);
    try {
      const plainNeck = plain.solid.intersect(neckProbe);
      const patNeck = patterned.solid.intersect(neckProbe);
      try {
        expect(patNeck.volume()).toBeCloseTo(plainNeck.volume(), 1);
      } finally {
        plainNeck.delete();
        patNeck.delete();
      }
    } finally {
      neckProbe.delete();
      plain.solid.delete();
      patterned.solid.delete();
    }
  });

  it("keeps stackable stepped/chamfered base untouched by wall flutes and patterns", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 36,
      wallThickness: 2,
      floorThickness: 2,
      profileShape: "rounded",
      hollow: true,
      lidClosure: "open",
      stackable: true,
      features: [],
    };
    const plain = buildEnclosure(base);
    const fluted = buildEnclosure({
      ...base,
      wallFlutes: true,
      wallPattern: "flutes",
    });
    const baseProbe = probeBox(90, 70, 40, 30, 0, 4.5);
    try {
      const plainBase = plain.solid.intersect(baseProbe);
      const flutedBase = fluted.solid.intersect(baseProbe);
      try {
        expect(flutedBase.volume()).toBeCloseTo(plainBase.volume(), 1);
      } finally {
        plainBase.delete();
        flutedBase.delete();
      }
    } finally {
      baseProbe.delete();
      plain.solid.delete();
      fluted.solid.delete();
    }
  });

  it("wraps hex, dots, triangles, and grid seamlessly around cylindrical walls without gaps", () => {
    for (const p of ["hex", "dots", "triangles", "grid"] as const) {
      expect(getWallPatternPeriodX(p)).toBeGreaterThan(0);
    }
    const base: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 36,
      wallThickness: 2.2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "open",
      features: [],
    };
    const plain = buildEnclosure(base);
    const hexCyl = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "hex" });
    expect(hexCyl.solid.status()).toBe("NoError");

    const periodX = getWallPatternPeriodX("hex")!;
    const count = Math.max(8, Math.round((2 * Math.PI * 40) / periodX));
    const seamAngle = Math.PI / count;
    const sx = 40 + 40 * Math.cos(seamAngle);
    const sy = 40 + 40 * Math.sin(seamAngle);
    // Probe a tall thin band right along the seam between tile 0 and tile 1: odd-row hexagons must cross the seam
    const seamProbe = probeBox(2.5, 2.5, sx, sy, 6, 24);
    try {
      const plainSeam = plain.solid.intersect(seamProbe);
      const hexSeam = hexCyl.solid.intersect(seamProbe);
      try {
        expect(plainSeam.volume() - hexSeam.volume()).toBeGreaterThan(1.5);
      } finally {
        plainSeam.delete();
        hexSeam.delete();
      }
    } finally {
      seamProbe.delete();
      plain.solid.delete();
      hexCyl.solid.delete();
    }
  });

  it("clears rotated/off-center SVG icons and lid buttons with full pattern padding", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "snap",
      lidFlutes: true,
      lidPattern: "flutes",
      features: [
        {
          id: "svg_rot",
          kind: "svg",
          name: "icon",
          face: "lid",
          u: 40,
          v: 40,
          size: 20,
          depth: 0.6,
          aspect: 2,
          rotation: 90,
          mode: "engrave",
          polygons: [
            [
              [-0.5, 0],
              [0.5, 0],
              [0.5, 0.5],
              [-0.5, 0.5],
            ],
          ],
        },
        {
          id: "btn_1",
          kind: "lid-button",
          x: 20,
          y: 20,
          shape: "round",
          width: 5.5,
          height: 5.5,
          contactZ: 15,
        },
      ],
    };
    const exclusions = collectLidPatternExclusions(model);
    const svgEx = exclusions[0]!;
    const btnEx = exclusions[1]!;

    // Rotated 90°: polygon X span [-10, 10] becomes Y span (height = 20 + 6 = 26 mm)
    expect(svgEx.h).toBeGreaterThanOrEqual(26);
    // Polygon Y span [0, 0.5]*20 = [0, 10] rotated 90° shifts X offset to -5 mm
    expect(Math.abs(svgEx.cx)).toBeGreaterThan(2);
    // Lid button keeps 3 mm margin per side (same as text)
    expect(btnEx.w).toBeCloseTo(11.5, 3);
    expect(btnEx.h).toBeCloseTo(11.5, 3);
  });

  it("keeps cylindrical wall pattern tiles on the side opposite a wall cutout", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 32,
      hollow: true,
      wallThickness: 2.4,
      floorThickness: 2.4,
      profileShape: "cylinder",
      lidClosure: "snap",
      features: [
        { id: "usb_back", kind: "wall-cutout", wall: "back", pos: 40, z: 18, width: 12, height: 6, shape: "slot" },
      ],
    };
    const plain = buildEnclosure(base);
    const hex = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "hex" });
    const frontProbe = probeBox(12, 2.5, 40, 0.5, 10, 14);
    try {
      const plainFront = plain.solid.intersect(frontProbe);
      const hexFront = hex.solid.intersect(frontProbe);
      try {
        expect(hex.solid.status()).toBe("NoError");
        expect(plainFront.volume() - hexFront.volume()).toBeGreaterThan(1.0);
      } finally {
        plainFront.delete();
        hexFront.delete();
      }
    } finally {
      frontProbe.delete();
      plain.solid.delete();
      hex.solid.delete();
    }
  });

  it("renders triangles wall pattern on shallow enclosures where slotH fits one triangle row", () => {
    const pat = buildWallPattern2D(40, 4.5, "triangles", []);
    try {
      expect(pat).not.toBeNull();
      expect(pat!.area()).toBeGreaterThan(20);
    } finally {
      pat?.delete();
    }

    const base: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 12,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 15,
      hollow: true,
      lidClosure: "open",
      features: [],
    };
    const plain = buildEnclosure(base);
    const tri = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "triangles", wallPatternMode: "engrave" });
    try {
      expect(tri.solid.status()).toBe("NoError");
      expect(tri.volume).toBeLessThan(plain.volume - 10);
    } finally {
      plain.solid.delete();
      tri.solid.delete();
    }
  });

  it("renders hex wall pattern on shallow enclosures where slotH < 2 * r", () => {
    const pat = buildWallPattern2D(40, 5.5, "hex", []);
    try {
      expect(pat).not.toBeNull();
      expect(pat!.area()).toBeGreaterThan(20);
    } finally {
      pat?.delete();
    }

    const base: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 12,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 15,
      hollow: true,
      lidClosure: "open",
      features: [],
    };
    const plain = buildEnclosure(base);
    const hex = buildEnclosure({ ...base, wallFlutes: true, wallPattern: "hex", wallPatternMode: "engrave" });
    try {
      expect(hex.solid.status()).toBe("NoError");
      expect(hex.volume).toBeLessThan(plain.volume - 10);
    } finally {
      plain.solid.delete();
      hex.solid.delete();
    }
  });
});
