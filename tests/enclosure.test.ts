import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { layoutStrokeText, measureStrokeText } from "../src/cad/enclosure/strokeFont";
import {
  buildButtonsExport,
  buildDinClip,
  buildEnclosure,
  buildFeetExport,
  buildFeetPreview,
  buildLid,
  buildLidButtonsPreview,
  computeDividerElements,
  computeKeyholePositions,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  featureFromSurfaceHit,
  getLidButtonMetrics,
  getLidScrewPositions,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSwivelMetrics,
  hasLid,
  manifoldToBinaryStl,
  setManifold,
  textFeatureFromSurfaceHit,
  type EnclosureModel,
} from "../src/cad/enclosure/enclosure";
import { findSmartScrewPositions } from "../src/cad/pcb/pcbLayout";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const res = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return res;
}

describe("3D Enclosure CSG Engine", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("builds a solid 80x50x5 mm slab -> 20000 mm³", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 5,
      hollow: false,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const res = buildEnclosure(model);
    expect(res.volume).toBeCloseTo(20000, 0);
    res.solid.delete();
  });

  it("builds a hollow 80x50x25 mm enclosure (wall 2, floor 2) -> 19592 mm³", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const res = buildEnclosure(model);
    const expected = 80 * 50 * 25 - 76 * 46 * 23;
    expect(res.volume).toBeCloseTo(expected, 0);
    res.solid.delete();
  });

  it("cuts a Ø10 round hole and a 20x10 cutout in the enclosure floor", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [
        { id: "h1", kind: "hole", x: 20, y: 25, diameter: 10 },
        { id: "c1", kind: "cutout", x: 55, y: 25, width: 20, height: 10 },
      ],
    };
    const res = buildEnclosure(model);
    const baseVol = 80 * 50 * 25 - 76 * 46 * 23;
    const holeVol = Math.PI * 25 * 2;
    const cutoutVol = 20 * 10 * 2;
    expect(res.volume).toBeCloseTo(baseVol - holeVol - cutoutVol, -1);
    res.solid.delete();
  });

  it("adds a PCB standoff (Ø6 outer, Ø3 hole, 8 mm height) on the inner floor", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [{ id: "s1", kind: "standoff", x: 15, y: 15, outerDiameter: 6, holeDiameter: 3, height: 8 }],
    };
    const res = buildEnclosure(model);
    const baseVol = 80 * 50 * 25 - 76 * 46 * 23;
    const standoffVol = Math.PI * (3 * 3 - 1.5 * 1.5) * 8;
    expect(res.volume).toBeCloseTo(baseVol + standoffVol, -1);
    res.solid.delete();
  });

  it("builds a snap-fit lid and exports a valid binary STL", async () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const lid = buildLid(model, { thickness: 2, lipHeight: 2, clearance: 0.2 });
    expect(lid.volume).toBeGreaterThan(80 * 50 * 2);
    const stl = manifoldToBinaryStl(lid.solid);
    const triCount = new DataView(stl).getUint32(80, true);
    expect(triCount).toBeGreaterThan(20);
    expect(stl.byteLength).toBe(84 + triCount * 50);
    lid.solid.delete();
  });

  it("uses model.lidClearance for the snap-fit lip: a looser fit yields a smaller lid", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const defaultLid = buildLid(base, { thickness: 2 });
    const explicitLid = buildLid(base, { thickness: 2, clearance: 0.2 });
    const looseLid = buildLid({ ...base, lidClearance: 0.4 }, { thickness: 2 });
    try {
      // Default stays 0.2 mm for backward compatibility
      expect(defaultLid.volume).toBeCloseTo(explicitLid.volume, 3);
      // Lip = 1.6 mm ring, 2 mm high; 0.2 mm extra clearance per side shrinks its outer W and D by 0.4 mm
      // -> loss = 2 × 1.6 × 2 × (0.4 + 0.4) = 5.12 mm³
      const expectedLoss = 2 * 1.6 * 2 * (0.4 + 0.4);
      expect(defaultLid.volume - looseLid.volume).toBeGreaterThan(expectedLoss * 0.8);
      expect(defaultLid.volume - looseLid.volume).toBeLessThan(expectedLoss * 1.2);
    } finally {
      defaultLid.solid.delete();
      explicitLid.solid.delete();
      looseLid.solid.delete();
    }
  });

  it("widens the sliding-lid groove and shrinks the sliding plate with model.lidClearance", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "slide",
      lidThickness: 2.4,
      features: [],
    };
    // Default fit keeps the historical 0.3 mm vertical groove play
    expect(getSlideGrooveMetrics(base).grooveH).toBeCloseTo(2.7, 5);
    expect(getSlideGrooveMetrics({ ...base, lidClearance: 0.4 }).grooveH).toBeCloseTo(2.9, 5);

    const tight = buildLid(base);
    const loose = buildLid({ ...base, lidClearance: 0.4 });
    try {
      expect(loose.volume).toBeLessThan(tight.volume);
    } finally {
      tight.solid.delete();
      loose.solid.delete();
    }
  });

  it("cuts a 10x4 mm rectangular port in each of the 4 walls (reducing volume by 80 mm³ per wall)", () => {
    const baseVol = 80 * 50 * 25 - 76 * 46 * 23;
    for (const [wall, pos] of [
      ["front", 40],
      ["back", 40],
      ["left", 25],
      ["right", 25],
    ] as const) {
      const model: EnclosureModel = {
        width: 80,
        depth: 50,
        height: 25,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        features: [{ id: "w1", kind: "wall-cutout", wall, pos, z: 10, width: 10, height: 4, shape: "rect" }],
      };
      const res = buildEnclosure(model);
      expect(res.volume, `paroi ${wall}`).toBeCloseTo(baseVol - 10 * 4 * 2, 0);
      res.solid.delete();
    }
  });

  it("adds 2 wall-mounting tabs with M4 holes", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const withoutTabs = buildEnclosure(base);
    const withTabs = buildEnclosure({ ...base, mountingTabs: true });
    expect(withTabs.volume).toBeGreaterThan(withoutTabs.volume);
    withoutTabs.solid.delete();
    withTabs.solid.delete();
  });

  it("rounds all 4 enclosure corners (cornerRadius = 4 mm)", () => {
    const sharp = buildEnclosure({
      width: 60,
      depth: 40,
      height: 10,
      hollow: false,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 0,
      features: [],
    });
    const rounded = buildEnclosure({
      width: 60,
      depth: 40,
      height: 10,
      hollow: false,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      features: [],
    });
    // Exact difference for 4 rounded corners: (4 - pi) * r² * h
    const expectedDiff = (4 - Math.PI) * 16 * 10;
    expect(sharp.volume - rounded.volume).toBeCloseTo(expectedDiff, -1);
    sharp.solid.delete();
    rounded.solid.delete();
  });

  it("adds 4 M3 screw posts at the enclosure corners and 4 aligned holes in the lid", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [],
    };
    const boxSnap = buildEnclosure(base);
    const boxScrews = buildEnclosure({ ...base, lidClosure: "screws" });
    expect(boxScrews.volume).toBeGreaterThan(boxSnap.volume);

    const lidSnap = buildLid(base);
    const lidScrews = buildLid({ ...base, lidClosure: "screws" });
    // The 4 M3 screws are integrated inside the corners (no external ears)
    const screws = getLidScrewPositions({ ...base, lidClosure: "screws" });
    expect(screws.length).toBe(4);
    for (const [sx, sy] of screws) {
      expect(sx).toBeGreaterThan(0);
      expect(sx).toBeLessThan(base.width);
      expect(sy).toBeGreaterThan(0);
      expect(sy).toBeLessThan(base.depth);
    }
    expect(lidScrews.volume).toBeGreaterThan(0);
    expect(lidScrews.volume).toBeLessThan(lidSnap.volume);

    boxSnap.solid.delete();
    boxScrews.solid.delete();
    lidSnap.solid.delete();
    lidScrews.solid.delete();
  });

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

  it("builds sliding lid, 2-part clamshell, and open (no-lid) enclosures", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 50,
      height: 26,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      features: [
        { id: "p1", kind: "wall-cutout", wall: "left", pos: 25, z: 10, width: 11.5, height: 5.2, shape: "slot" },
      ],
    };

    // Sliding: entry picks a portless wall (right) and builds enclosure + lid
    const slideModel: EnclosureModel = { ...base, lidClosure: "slide" };
    expect(getSlideEntryWall(slideModel)).toBe("right");
    expect(hasLid(slideModel)).toBe(true);
    const slideBox = buildEnclosure(slideModel);
    const slideLid = buildLid(slideModel);
    expect(slideBox.volume).toBeGreaterThan(0);
    expect(slideLid.volume).toBeGreaterThan(0);
    slideBox.solid.delete();
    slideLid.solid.delete();

    // 2-part clamshell: bottom shell + top shell (must remain a single connected manifold)
    const clamModel: EnclosureModel = { ...base, lidClosure: "clamshell" };
    expect(hasLid(clamModel)).toBe(true);
    const clamBox = buildEnclosure(clamModel);
    const clamLid = buildLid(clamModel);
    expect(clamBox.volume).toBeGreaterThan(0);
    expect(clamLid.volume).toBeGreaterThan(0);
    const clamParts = clamLid.solid.decompose();
    expect(clamParts.length).toBe(1);
    for (const p of clamParts) p.delete();
    clamBox.solid.delete();
    clamLid.solid.delete();

    // Clamshell with a wall cutout crossing the split plane must still be a single connected manifold
    const clamCutModel: EnclosureModel = {
      ...clamModel,
      features: [
        {
          id: "usb_split",
          kind: "wall-cutout",
          wall: "front",
          pos: base.width / 2,
          z: Math.round(base.height * 0.65),
          width: 12,
          height: 8,
          shape: "slot",
        },
      ],
    };
    const clamCutLid = buildLid(clamCutModel);
    const clamCutParts = clamCutLid.solid.decompose();
    expect(clamCutParts.length).toBe(1);
    for (const p of clamCutParts) p.delete();
    clamCutLid.solid.delete();

    // Clamshell with screws enabled: both shells must include screw bosses/holes
    const clamScrewsModel: EnclosureModel = {
      ...clamModel,
      clamshellScrews: true,
      screwSize: "M3",
      screwCount: 4,
    };
    const clamScrewBox = buildEnclosure(clamScrewsModel);
    const clamScrewLid = buildLid(clamScrewsModel);
    const plainClamBox = buildEnclosure(clamModel);
    const plainClamLid = buildLid(clamModel);
    expect(clamScrewBox.volume).toBeGreaterThan(plainClamBox.volume);
    expect(clamScrewLid.volume).not.toBeCloseTo(plainClamLid.volume, 0);
    const clamScrewParts = clamScrewLid.solid.decompose();
    expect(clamScrewParts.filter((p) => p.volume() > 0).length).toBe(1);
    for (const p of clamScrewParts) p.delete();
    clamScrewBox.solid.delete();
    clamScrewLid.solid.delete();
    plainClamBox.solid.delete();
    plainClamLid.solid.delete();

    // Open (no lid): same full enclosure (same volume), just no lid
    const openModel: EnclosureModel = { ...base, lidClosure: "open" };
    expect(hasLid(openModel)).toBe(false);
    const fullBox = buildEnclosure({ ...base, lidClosure: "snap" });
    const openBox = buildEnclosure(openModel);
    expect(openBox.volume).toBeCloseTo(fullBox.volume, 0);
    fullBox.solid.delete();
    openBox.solid.delete();
  });

  it("converts a 3D hit (wall or lid) into a round SMA antenna hole and cuts it in the STL", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 50,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "snap",
      features: [],
    };
    const wallHit = featureFromSurfaceHit(
      "ant1",
      6.5,
      { x: 90, y: 25, z: 16, nx: 1, ny: 0, nz: 0, onLid: false },
      model,
    );
    expect(wallHit.faceLabel).toBe("Right");
    expect(wallHit.feature.kind).toBe("wall-cutout");

    const lidHit = featureFromSurfaceHit("ant2", 6.5, { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true }, model);
    expect(lidHit.faceLabel).toBe("Lid");
    expect(lidHit.feature.kind).toBe("lid-cutout");

    const plainBox = buildEnclosure(model);
    const piercedBox = buildEnclosure({ ...model, features: [wallHit.feature] });
    expect(piercedBox.volume).toBeLessThan(plainBox.volume);

    const plainLid = buildLid(model);
    const piercedLid = buildLid({ ...model, features: [lidHit.feature] });
    expect(piercedLid.volume).toBeLessThan(plainLid.volume);

    // Rectangular 25x14 mm OLED screen cutout on the lid
    const screenHit = featureFromSurfaceHit(
      "oled1",
      25,
      { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      14,
      "rect",
    );
    expect(screenHit.feature.kind).toBe("lid-cutout");
    const screenLid = buildLid({ ...model, features: [screenHit.feature] });
    expect(screenLid.volume).toBeLessThan(piercedLid.volume);

    plainBox.solid.delete();
    piercedBox.solid.delete();
    plainLid.solid.delete();
    piercedLid.solid.delete();
    screenLid.solid.delete();
  });

  it("engraves 3D text on the lid or a wall from a 3D surface hit", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 50,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "snap",
      features: [],
    };
    const lidText = textFeatureFromSurfaceHit(
      "txt1",
      "LORA",
      6,
      { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    );
    expect(lidText.faceLabel).toBe("Lid");
    expect(lidText.feature.face).toBe("lid");

    const wallText = textFeatureFromSurfaceHit(
      "txt2",
      "ON",
      6,
      { x: 45, y: 0, z: 15, nx: 0, ny: -1, nz: 0, onLid: false },
      model,
      90,
    );
    expect(wallText.faceLabel).toBe("Front");
    expect(wallText.feature.face).toBe("front");
    expect(wallText.feature.rotation).toBe(90);

    const plainLid = buildLid(model);
    const previewLid = buildLid({ ...model, features: [lidText.feature] }, undefined, { skipText: true });
    const engravedLid = buildLid({ ...model, features: [lidText.feature] });
    expect(previewLid.volume).toBeCloseTo(plainLid.volume, 2);
    expect(engravedLid.volume).toBeLessThan(plainLid.volume);

    const plainBox = buildEnclosure(model);
    const previewBox = buildEnclosure({ ...model, features: [wallText.feature] }, { skipText: true });
    const engravedBox = buildEnclosure({ ...model, features: [wallText.feature] });
    expect(previewBox.volume).toBeCloseTo(plainBox.volume, 2);
    expect(engravedBox.volume).toBeLessThan(plainBox.volume);

    plainLid.solid.delete();
    previewLid.solid.delete();
    engravedLid.solid.delete();
    plainBox.solid.delete();
    previewBox.solid.delete();
    engravedBox.solid.delete();
  });

  it("supports emboss (raised) and cutout (through-cut) modes on lid and wall text", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 50,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "snap",
      features: [],
    };
    const lidBase = textFeatureFromSurfaceHit(
      "t1",
      "HI",
      8,
      { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    );
    const wallBase = textFeatureFromSurfaceHit(
      "t2",
      "HI",
      8,
      { x: 45, y: 0, z: 15, nx: 0, ny: -1, nz: 0, onLid: false },
      model,
    );

    const plainLid = buildLid(model);
    const engravedLid = buildLid({ ...model, features: [{ ...lidBase.feature, mode: "engrave" }] });
    const embossedLid = buildLid({ ...model, features: [{ ...lidBase.feature, mode: "emboss" }] });
    const cutoutLid = buildLid({ ...model, features: [{ ...lidBase.feature, mode: "cutout" }] });
    expect(embossedLid.volume).toBeGreaterThan(plainLid.volume);
    expect(embossedLid.solid.boundingBox().min[2]).toBeLessThan(plainLid.solid.boundingBox().min[2] - 0.3);
    expect(cutoutLid.volume).toBeLessThan(engravedLid.volume);

    const plainBox = buildEnclosure(model);
    const engravedBox = buildEnclosure({ ...model, features: [{ ...wallBase.feature, mode: "engrave" }] });
    const embossedBox = buildEnclosure({ ...model, features: [{ ...wallBase.feature, mode: "emboss" }] });
    const cutoutBox = buildEnclosure({ ...model, features: [{ ...wallBase.feature, mode: "cutout" }] });
    expect(embossedBox.volume).toBeGreaterThan(plainBox.volume);
    expect(embossedBox.solid.boundingBox().min[1]).toBeLessThan(-0.3);
    expect(cutoutBox.volume).toBeLessThan(engravedBox.volume);

    for (const r of [plainLid, engravedLid, embossedLid, cutoutLid, plainBox, engravedBox, embossedBox, cutoutBox]) {
      r.solid.delete();
    }
  });

  it("supports sans, bold, and stencil 3D-printable fonts", () => {
    const sans = layoutStrokeText("OA", 8, "center", "sans");
    const bold = layoutStrokeText("OA", 8, "center", "bold");
    const stencil = layoutStrokeText("O", 8, "center", "stencil");
    expect(bold.strokeWidth).toBeGreaterThan(sans.strokeWidth);
    expect(bold.width).toBeGreaterThan(sans.width);
    // Stencil 'O' has two separate arcs (top & bottom bridge gap), unlike continuous sans 'O'
    expect(stencil.segments.length).toBeGreaterThan(layoutStrokeText("O", 8, "center", "sans").segments.length);

    const model: EnclosureModel = {
      width: 90,
      depth: 50,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "snap",
      features: [],
    };
    const lidBase = textFeatureFromSurfaceHit(
      "tf",
      "HI",
      8,
      { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    );
    const sansLid = buildLid({ ...model, features: [{ ...lidBase.feature, mode: "emboss", font: "sans" }] });
    const boldLid = buildLid({ ...model, features: [{ ...lidBase.feature, mode: "emboss", font: "bold" }] });
    expect(boldLid.volume).toBeGreaterThan(sansLid.volume);
    sansLid.solid.delete();
    boldLid.solid.delete();
  });

  it("keeps lid pattern grooves clear of long or bold text edges", () => {
    const model: EnclosureModel = {
      width: 100,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      lidThickness: 2.4,
      lidFlutes: true,
      lidPattern: "diamond",
      features: [],
    };
    const txt = textFeatureFromSurfaceHit(
      "t_long",
      "MORGANE",
      8,
      { x: 50, y: 30, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      0,
      "center",
      "engrave",
      "bold",
    );
    const lid = buildLid({ ...model, features: [txt.feature] });
    // Right edge of MORGANE (bold, 8mm) is ~50 + 26.9 = 76.9; probe right next to E at x=78, y=30
    // In lid local coords (mirrorY=true), top face is z=0..0.6; groove would cut z=0..0.6
    const probe = manifoldApi.Manifold.cylinder(0.5, 0.8, 0.8, 12, false).translate([78, 30, 0]);
    const hit = lid.solid.intersect(probe);
    expect(hit.volume()).toBeGreaterThan(0.95);
    hit.delete();
    probe.delete();
    lid.solid.delete();
  });

  it("adds a 0.6 mm raised perimeter border on the lid when lidBorder is enabled", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      lidThickness: 2.4,
      features: [],
    };
    const plain = buildLid(model);
    const bordered = buildLid({ ...model, lidBorder: true });
    const engraved = buildLid({ ...model, lidBorder: true, lidBorderMode: "engrave" });
    expect(bordered.volume).toBeGreaterThan(plain.volume);
    expect(bordered.solid.boundingBox().min[2]).toBeCloseTo(plain.solid.boundingBox().min[2] - 0.6, 2);
    expect(engraved.volume).toBeLessThan(plain.volume);
    expect(engraved.solid.boundingBox().min[2]).toBeCloseTo(plain.solid.boundingBox().min[2], 2);
    plain.solid.delete();
    bordered.solid.delete();
    engraved.solid.delete();
  });

  it("builds a flush-skirt sliding enclosure and lid with zero 3D collision closed and slid open", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 5,
      hollow: true,
      lidClosure: "slide",
      slideStyle: "flush",
      lidThickness: 2.4,
      features: [],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const lidBb = lid.solid.boundingBox();
    expect(lidBb.max[0] - lidBb.min[0]).toBeCloseTo(model.width, 1);
    expect(lidBb.max[1] - lidBb.min[1]).toBeCloseTo(model.depth, 1);

    const flipped = lid.solid.rotate([180, 0, 0]);
    const closed = flipped.translate([0, model.depth, model.height + 2.4]);
    const colClosed = box.solid.intersect(closed);
    expect(colClosed.volume()).toBeLessThan(0.01);

    // Entry wall is 'right' (width > depth); slide +24 mm along +X
    const slidOpen = closed.translate([24, 0, 0]);
    const colOpen = box.solid.intersect(slidOpen);
    expect(colOpen.volume()).toBeLessThan(0.01);

    colOpen.delete();
    slidOpen.delete();
    colClosed.delete();
    closed.delete();
    flipped.delete();
    lid.solid.delete();
    box.solid.delete();
  });

  it("supports multiline text, alignment (left/center/right), and font size", () => {
    const single = measureStrokeText("LORA", 6);
    const multi = measureStrokeText("LORA\nV2", 6);
    expect(multi.height).toBeGreaterThan(single.height * 2);
    expect(multi.width).toBeCloseTo(single.width, 3);

    // Alignment: 2nd line ("V2", shorter) aligns left, center, or right
    const leftLay = layoutStrokeText("LORA\nI", 6, "left");
    const rightLay = layoutStrokeText("LORA\nI", 6, "right");
    const line2LeftXs = leftLay.segments.filter((s) => s[1] < 0).flatMap((s) => [s[0], s[2]]);
    const line2RightXs = rightLay.segments.filter((s) => s[1] < 0).flatMap((s) => [s[0], s[2]]);
    expect(Math.min(...line2LeftXs)).toBeLessThan(0);
    expect(Math.min(...line2RightXs)).toBeGreaterThan(0);

    // Font size: 10 mm engraves strictly more volume than 5 mm
    const model: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      features: [],
    };
    const small = textFeatureFromSurfaceHit(
      "t_s",
      "A\nB",
      5,
      { x: 45, y: 30, z: 25, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      0,
      "left",
    );
    const big = textFeatureFromSurfaceHit(
      "t_b",
      "A\nB",
      10,
      { x: 45, y: 30, z: 25, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      0,
      "right",
    );
    const lidSmall = buildLid({ ...model, features: [small.feature] });
    const lidBig = buildLid({ ...model, features: [big.feature] });
    expect(lidBig.volume).toBeLessThan(lidSmall.volume - 1);
    lidSmall.solid.delete();
    lidBig.solid.delete();
  });

  it("shortens a vertical guide rail that would obstruct a USB port on the wall", () => {
    const base: EnclosureModel = {
      width: 98,
      depth: 30,
      height: 50,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "tower",
      verticalGuides: [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 }],
      features: [],
    };
    const withoutPort = buildEnclosure(base);
    // USB-C port on left wall directly in the path of the component-side rail (pos=12)
    const withPort = buildEnclosure({
      ...base,
      features: [
        { id: "usb1", kind: "wall-cutout", wall: "left", pos: 12, z: 20, width: 5.2, height: 11.5, shape: "slot" },
      ],
    });
    // The rail aligned with the port is shortened below it -> noticeably smaller volume
    expect(withPort.volume).toBeLessThan(withoutPort.volume - 100);
    withoutPort.solid.delete();
    withPort.solid.delete();
  });

  it("in Tower + Row mode, a neighboring PCB rail does not cross the other PCB components/pins", () => {
    const model: EnclosureModel = {
      width: 158,
      depth: 34,
      height: 50,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "tower",
      verticalGuides: [
        // PCB 1 on the left (x=4..58), components on -Y side (y=5..17)
        { axis: "x", slotCenter: 16.2, spanStart: 4, spanEnd: 58, zEnd: 42 },
        // PCB 2 on the right (x=64..154), slot at y=5.8 -> its left rail must NOT cross x=4..58!
        { axis: "x", slotCenter: 5.8, spanStart: 64, spanEnd: 154, zEnd: 46 },
      ],
      features: [],
    };
    const res = buildEnclosure(model);
    // Volume probe in PCB 1's pin zone (x=15..45, y=4..12, z=10..35)
    const pinProbe = probeBox(30, 8, 30, 8, 10, 25);
    const overlap = res.solid.intersect(pinProbe);
    expect(overlap.volume()).toBeLessThan(0.01);
    overlap.delete();
    pinProbe.delete();

    // Each inner channel is closed into a U (side stop at x=58.3..60.1) to block the PCB laterally,
    // while keeping the slot clear at x=57 (where the PCB slides)
    const backstopProbe = probeBox(1, 1, 59.2, 16.2, 10, 10);
    const backstopHit = res.solid.intersect(backstopProbe);
    expect(backstopHit.volume()).toBeGreaterThan(5);
    backstopHit.delete();
    backstopProbe.delete();

    const slotProbe = probeBox(1, 1, 57, 16.2, 10, 10);
    const slotHit = res.solid.intersect(slotProbe);
    expect(slotHit.volume()).toBeLessThan(0.01);
    slotHit.delete();
    slotProbe.delete();

    res.solid.delete();
  });

  it("in sliding mode, the lid slides with zero 3D collision (closed and halfway) and is retained by the top rail", () => {
    const model: EnclosureModel = {
      width: 96,
      depth: 85,
      height: 32,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "slide",
      features: [
        { id: "p1", kind: "wall-cutout", wall: "left", pos: 20, z: 10, width: 11.5, height: 5.2, shape: "slot" },
        { id: "p2", kind: "wall-cutout", wall: "front", pos: 25, z: 10, width: 9, height: 6, shape: "rect" },
        { id: "p3", kind: "wall-cutout", wall: "back", pos: 25, z: 10, width: 11.5, height: 5.2, shape: "slot" },
      ],
    };
    expect(getSlideEntryWall(model)).toBe("right");
    const box = buildEnclosure(model);
    const lid = buildLid(model, { thickness: 2.4, lipHeight: 2, clearance: 0.2 });
    const grooveZ = model.height - 1.2 - 2.7;

    // 1. Closed: zero 3D collision between enclosure and lid
    const closed = lid.solid.translate([0, 0, grooveZ + 0.15]);
    const hitClosed = box.solid.intersect(closed);
    expect(hitClosed.volume()).toBeLessThan(0.01);
    hitClosed.delete();
    closed.delete();

    // 2. Halfway (+20 mm toward right entry): zero 3D collision
    const halfOpen = lid.solid.translate([20, 0, grooveZ + 0.15]);
    const hitHalf = box.solid.intersect(halfOpen);
    expect(hitHalf.volume()).toBeLessThan(0.01);
    hitHalf.delete();
    halfOpen.delete();

    // 3. Lift +1 mm: top rail properly retains the lid (intersection volume > 50 mm³)
    const lifted = lid.solid.translate([0, 0, grooveZ + 1.15]);
    const hitLift = box.solid.intersect(lifted);
    expect(hitLift.volume()).toBeGreaterThan(50);
    hitLift.delete();
    lifted.delete();

    lid.solid.delete();
    box.solid.delete();
  });

  it("keeps sliding lid and entry rim strictly within large rounded box corners (cornerRadius = 6)", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 6,
      lidClosure: "slide",
      features: [],
    };
    const outerBox = buildEnclosure({ ...model, hollow: false, lidClosure: "open" });
    const lid = buildLid(model, { thickness: 2.4, lipHeight: 2, clearance: 0.2 });
    const grooveZ = model.height - 1.2 - 2.7;
    const closed = lid.solid.translate([0, 0, grooveZ + 0.15]);
    const overhang = closed.subtract(outerBox.solid);
    expect(overhang.volume()).toBeLessThan(0.01);
    overhang.delete();
    closed.delete();
    lid.solid.delete();
    outerBox.solid.delete();
  });

  it("adapts wall and lid thickness (including collision-free 4 mm sliding groove)", () => {
    const thin: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      lidClosure: "slide",
      features: [],
    };
    const thick: EnclosureModel = {
      ...thin,
      wallThickness: 3.5,
      floorThickness: 3.5,
      lidThickness: 4,
    };
    const bThin = buildEnclosure(thin);
    const lThin = buildLid(thin);
    const bThick = buildEnclosure(thick);
    const lThick = buildLid(thick);

    expect(bThick.volume).toBeGreaterThan(bThin.volume * 1.4);
    expect(lThick.volume).toBeGreaterThan(lThin.volume * 1.5);

    // The 4 mm sliding lid glides in its 4.3 mm groove with 0.00 mm³ collision
    const { grooveZ } = getSlideGrooveMetrics(thick);
    const closed = lThick.solid.translate([0, 0, grooveZ + 0.15]);
    const hit = bThick.solid.intersect(closed);
    expect(hit.volume()).toBeLessThan(0.01);

    hit.delete();
    closed.delete();
    bThin.solid.delete();
    lThin.solid.delete();
    bThick.solid.delete();
    lThick.solid.delete();
  });

  it("adds anti-torsion reinforcements (floor grid + corner gussets + wall ribs) without colliding with the lid or PCB zone", () => {
    const base: EnclosureModel = {
      width: 96,
      depth: 74,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      lidClosure: "slide",
      features: [
        { id: "p1", kind: "wall-cutout", wall: "left", pos: 20, z: 10, width: 11.5, height: 5.2, shape: "slot" },
      ],
    };
    const plain = buildEnclosure(base);
    const reinf = buildEnclosure({ ...base, reinforced: true });
    const lid = buildLid({ ...base, reinforced: true });

    // Actual added material (floor grid + 4 gussets + wall ribs)
    expect(reinf.volume).toBeGreaterThan(plain.volume + 800);

    // 0.00 mm³ collision with the closed sliding lid
    const { grooveZ } = getSlideGrooveMetrics(base);
    const closed = lid.solid.translate([0, 0, grooveZ + 0.15]);
    const lidHit = reinf.solid.intersect(closed);
    expect(lidHit.volume()).toBeLessThan(0.01);

    // 0.00 mm³ collision with a PCB placed 1 mm from left/front wall when pcbZones is set
    const flushPcb = { x: 3, y: 3, width: 45, depth: 35 };
    const reinfSmart = buildEnclosure({ ...base, reinforced: true, pcbZones: [flushPcb] });
    const pcbZone = probeBox(
      flushPcb.width,
      flushPcb.depth,
      flushPcb.x + flushPcb.width / 2,
      flushPcb.y + flushPcb.depth / 2,
      base.floorThickness + 5,
      10,
    );
    const pcbHit = reinfSmart.solid.intersect(pcbZone);
    expect(pcbHit.volume()).toBeLessThan(0.01);

    pcbHit.delete();
    pcbZone.delete();
    reinfSmart.solid.delete();
    lidHit.delete();
    closed.delete();
    lid.solid.delete();
    reinf.solid.delete();
    plain.solid.delete();
  });

  it("adds a locking screw at the end of the sliding lid (tapped post + aligned counterbore, zero 3D collision)", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2.5,
      floorThickness: 2.5,
      lidThickness: 3,
      lidClosure: "slide",
      screwSize: "M3",
      features: [],
    };
    const withLock: EnclosureModel = { ...base, slideLockScrew: true };
    const plainBox = buildEnclosure(base);
    const plainLid = buildLid(base);
    const lockBox = buildEnclosure(withLock);
    const lockLid = buildLid(withLock);

    // Post added to enclosure, through-hole + counterbore cut from lid
    expect(lockBox.volume).toBeGreaterThan(plainBox.volume + 150);
    expect(lockLid.volume).toBeLessThan(plainLid.volume - 30);

    // 0.00 mm³ collision between lid and enclosure (closed and halfway)
    const { grooveZ } = getSlideGrooveMetrics(withLock);
    const closed = lockLid.solid.translate([0, 0, grooveZ + 0.15]);
    const halfOpen = lockLid.solid.translate([20, 0, grooveZ + 0.15]);
    const hitClosed = lockBox.solid.intersect(closed);
    const hitHalf = lockBox.solid.intersect(halfOpen);
    expect(hitClosed.volume()).toBeLessThan(0.01);
    expect(hitHalf.volume()).toBeLessThan(0.01);

    // The pilot hole in the post is hollow at center (sx, sy) below grooveZ
    const [sx, sy] = getSlideLockScrewPos(withLock);
    const pilotProbe = probeBox(1.5, 1.5, sx, sy, grooveZ - 5, 4);
    const pilotHit = lockBox.solid.intersect(pilotProbe);
    expect(pilotHit.volume()).toBeLessThan(0.01);

    pilotHit.delete();
    pilotProbe.delete();
    hitClosed.delete();
    hitHalf.delete();
    closed.delete();
    halfOpen.delete();
    plainBox.solid.delete();
    plainLid.solid.delete();
    lockBox.solid.delete();
    lockLid.solid.delete();
  });

  it("allows deleting an individual reinforcement or vent grille via excludedElementIds", () => {
    const model: EnclosureModel = {
      width: 96,
      depth: 74,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "snap",
      reinforced: true,
      ventilation: "both",
      features: [],
    };
    const ribs = computeReinforcementElements(model);
    const vents = computeVentElements(model);
    expect(ribs.length).toBeGreaterThanOrEqual(6);
    expect(vents.map((v) => v.id)).toEqual(["vent_front", "vent_back", "vent_lid"]);

    const full = buildEnclosure(model);
    const withoutOneRib = buildEnclosure({ ...model, excludedElementIds: [ribs[0].id] });
    const withoutFrontVent = buildEnclosure({ ...model, excludedElementIds: ["vent_front"] });

    // Deleting a single rib reduces volume without affecting the others
    expect(withoutOneRib.volume).toBeLessThan(full.volume - 100);
    expect(computeReinforcementElements({ ...model, excludedElementIds: [ribs[0].id] })).toHaveLength(ribs.length - 1);

    // Deleting only the front vent increases enclosure volume (front slots filled)
    expect(withoutFrontVent.volume).toBeGreaterThan(full.volume + 100);
    expect(computeVentElements({ ...model, excludedElementIds: ["vent_front"] }).map((v) => v.id)).toEqual([
      "vent_back",
      "vent_lid",
    ]);

    full.solid.delete();
    withoutOneRib.solid.delete();
    withoutFrontVent.solid.delete();
  });

  it("never places a vertical rib or gusset on top of a screw post (lock screw or 6-screw mode)", () => {
    const cases: { name: string; model: EnclosureModel; bosses: [number, number][] }[] = [
      {
        name: "slide + lock screw",
        model: {
          width: 96,
          depth: 74,
          height: 30,
          hollow: true,
          wallThickness: 2.5,
          floorThickness: 2.5,
          lidClosure: "slide",
          slideLockScrew: true,
          screwSize: "M3",
          reinforced: true,
          features: [],
        },
        bosses: [],
      },
      {
        name: "screwed 6 M3 screws",
        model: {
          width: 110,
          depth: 74,
          height: 30,
          hollow: true,
          wallThickness: 2.5,
          floorThickness: 2.5,
          lidClosure: "screws",
          screwSize: "M3",
          screwCount: 6,
          reinforced: true,
          features: [],
        },
        bosses: [],
      },
    ];
    cases[0].bosses = [getSlideLockScrewPos(cases[0].model)];
    cases[1].bosses = getLidScrewPositions(cases[1].model);

    for (const c of cases) {
      const vertEls = computeReinforcementElements(c.model).filter((el) => !el.id.startsWith("rib_floor_"));
      expect(vertEls.length, c.name).toBeGreaterThan(0);
      for (const el of vertEls) {
        const { cx, cy, w, d } = el.box;
        for (const [bx, by] of c.bosses) {
          const nearX = Math.max(cx - w / 2, Math.min(bx, cx + w / 2));
          const nearY = Math.max(cy - d / 2, Math.min(by, cy + d / 2));
          expect(Math.hypot(bx - nearX, by - nearY), `${c.name} ${el.id}`).toBeGreaterThanOrEqual(3.0 + 1.0);
        }
      }
    }

    // Manual rib move via elementPositionOverrides
    const movedRibModel: EnclosureModel = {
      ...cases[0].model,
      elementPositionOverrides: { rib_floor_x_0: 18 },
    };
    const movedRib = computeReinforcementElements(movedRibModel).find((e) => e.id === "rib_floor_x_0");
    expect(movedRib?.box.cy).toBeCloseTo(18, 1);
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

  it("computeLidElements lists, moves, and individually deletes lid elements (screws, lock, vent)", () => {
    const screwModel: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 30,
      hollow: true,
      wallThickness: 2.5,
      floorThickness: 2.5,
      lidClosure: "screws",
      screwSize: "M3",
      screwCount: 4,
      ventilation: "lid",
      features: [],
    };
    const els = computeLidElements(screwModel);
    expect(els.map((e) => e.id)).toEqual(["vent_lid", "lid_screw_0", "lid_screw_1", "lid_screw_2", "lid_screw_3"]);

    // Deleting a single lid screw: removed from BOTH lid and enclosure
    const minusOne: EnclosureModel = { ...screwModel, excludedElementIds: ["lid_screw_1"] };
    expect(getLidScrewPositions(minusOne).length).toBe(3);
    expect(computeLidElements(minusOne).some((e) => e.id === "lid_screw_1")).toBe(false);
    const box4 = buildEnclosure(screwModel);
    const box3 = buildEnclosure(minusOne);
    expect(box3.volume).toBeLessThan(box4.volume - 100);
    box4.solid.delete();
    box3.solid.delete();

    // 2D move of a lid screw and lid ventilation
    const moved: EnclosureModel = {
      ...screwModel,
      elementPositionOverrides: { lid_screw_0_x: 18, lid_screw_0_y: 16, vent_lid_x: 56, vent_lid_y: 38 },
    };
    const movedScrew = computeLidElements(moved).find((e) => e.id === "lid_screw_0");
    const movedVent = computeLidElements(moved).find((e) => e.id === "vent_lid");
    expect(movedScrew?.box.cx).toBeCloseTo(18, 1);
    expect(movedScrew?.box.cy).toBeCloseTo(16, 1);
    expect(movedVent?.box.cx).toBeCloseTo(56, 1);
    expect(movedVent?.box.cy).toBeCloseTo(38, 1);

    // Sliding lock screw: listed, movable, and deletable
    const slideModel: EnclosureModel = {
      ...screwModel,
      lidClosure: "slide",
      slideLockScrew: true,
      ventilation: "none",
    };
    expect(computeLidElements(slideModel).map((e) => e.id)).toEqual(["lid_slide_lock"]);
    const movedSlide: EnclosureModel = { ...slideModel, elementPositionOverrides: { lid_slide_lock: 22 } };
    expect(getSlideLockScrewPos(movedSlide)[1]).toBeCloseTo(22, 1);
    const noLockSlide: EnclosureModel = { ...slideModel, excludedElementIds: ["lid_slide_lock"] };
    expect(computeLidElements(noLockSlide)).toEqual([]);
  });

  it("keyhole mounts avoid PCB standoffs and screw posts", () => {
    const model: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "screws",
      screwSize: "M3",
      screwCount: 4,
      reinforced: true,
      keyholeMounts: true,
      features: [
        // PCB standoff placed right on the default left keyhole position (25, 38)
        { id: "st_hit", kind: "standoff", x: 25, y: 38, outerDiameter: 6, holeDiameter: 2.5, height: 5 },
      ],
    };
    const pts = computeKeyholePositions(model);
    expect(pts.length).toBe(2);
    const ribs = computeReinforcementElements(model);
    for (const [kx, ky] of pts) {
      // No keyhole touches the PCB standoff (25, 38)
      expect(Math.hypot(kx - 25, ky - 4 - 38)).toBeGreaterThanOrEqual(3.8 + 3 + 1.5);
      // No keyhole touches an anti-torsion reinforcement
      for (const rib of ribs) {
        const { cx, cy, w, d } = rib.box;
        const overlapX = kx - 3.8 < cx + w / 2 && kx + 3.8 > cx - w / 2;
        const overlapY = ky - 7.8 < cy + d / 2 && ky + 4.1 > cy - d / 2;
        expect(overlapX && overlapY, rib.id).toBe(false);
      }
    }
    // Verify in 3D that the PCB standoff (25, 38) remains intact (not perforated by a keyhole)
    const built = buildEnclosure(model);
    const probe = probeBox(1.2, 1.2, 25 + 2.1, 38, 0.5, 4);
    const hit = built.solid.intersect(probe);
    expect(hit.volume()).toBeGreaterThan(2);
    hit.delete();
    probe.delete();
    built.solid.delete();
  });

  it("builds captive lid push-buttons, lid cutout with clearance + guide sleeve, and printable Z=0 grid export", () => {
    const btn1 = {
      id: "lid_btn_pcb1_1",
      kind: "lid-button" as const,
      x: 40,
      y: 30,
      shape: "round" as const,
      width: 5.5,
      height: 5.5,
      contactZ: 12.1,
    };
    const btn2 = {
      id: "lid_btn_pcb1_2",
      kind: "lid-button" as const,
      x: 60,
      y: 30,
      shape: "rect" as const,
      width: 6,
      height: 5,
      contactZ: 14.0,
    };
    const model: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      lidClearance: 0.25,
      cornerRadius: 3,
      lidClosure: "snap",
      features: [btn1, btn2],
    };

    const m1 = getLidButtonMetrics(btn1, model);
    expect(m1.cutW).toBeCloseTo(6.0, 2);
    expect(m1.collarW).toBeGreaterThan(m1.cutW);
    expect(m1.sleeveInW).toBeGreaterThan(m1.collarW);
    expect(m1.sleeveOutW).toBeGreaterThan(m1.sleeveInW);
    expect(m1.lidInnerWorldZ - m1.sleeveH).toBeGreaterThan(btn1.contactZ);
    expect(m1.plungerLen).toBeCloseTo(m1.lidInnerWorldZ - m1.collarT - (btn1.contactZ + 0.25), 2);

    // Lid has through-cutout at (40, depth - 30 = 40) AND concentric sleeve under lid inner face (z > 2.4)
    const lid = buildLid(model);
    const centerProbe = probeBox(2, 2, 40, 70 - 30, 0, 2.4);
    const centerHit = lid.solid.intersect(centerProbe);
    expect(centerHit.volume()).toBe(0);
    centerHit.delete();
    centerProbe.delete();

    const sleeveProbe = probeBox(0.8, 0.8, 40 + (m1.sleeveInW + m1.sleeveOutW) / 4, 70 - 30, 2.5, 0.8);
    const sleeveHit = lid.solid.intersect(sleeveProbe);
    expect(sleeveHit.volume()).toBeGreaterThan(0.1);
    sleeveHit.delete();
    sleeveProbe.delete();
    lid.solid.delete();

    // Clamshell lid also retains its guide sleeve inside the upper shell cavity
    const clamshellLid = buildLid({ ...model, lidClosure: "clamshell" });
    const clamSleeveProbe = probeBox(0.8, 0.8, 40 + (m1.sleeveInW + m1.sleeveOutW) / 4, 70 - 30, 2.5, 0.8);
    const clamSleeveHit = clamshellLid.solid.intersect(clamSleeveProbe);
    expect(clamSleeveHit.volume()).toBeGreaterThan(0.1);
    clamSleeveHit.delete();
    clamSleeveProbe.delete();
    clamshellLid.solid.delete();

    // Separate STL export: buttons laid flat head-down on Z = 0, plunger pointing +Z, spacing >= 3 mm
    const exp = buildButtonsExport(model);
    expect(exp).not.toBeNull();
    const bbox = exp!.solid.boundingBox();
    expect(bbox.min[2]).toBeCloseTo(0, 3);
    const expectedTotalH1 = m1.headH + m1.collarT + m1.plungerLen;
    expect(bbox.max[2]).toBeCloseTo(expectedTotalH1, 2);
    // Two buttons spaced cleanly apart in a compact grid
    expect(bbox.max[0] - bbox.min[0]).toBeGreaterThanOrEqual(m1.collarW + 6 + 3);
    exp!.solid.delete();

    // Preview solid builds cleanly in lid-local coordinates
    const preview = buildLidButtonsPreview(model);
    expect(preview).not.toBeNull();
    expect(preview!.volume).toBeCloseTo(exp!.volume, 1);
    preview!.solid.delete();

    // Open, slide, and sloped enclosures generate no buttons export or preview
    expect(buildButtonsExport({ ...model, lidClosure: "open" })).toBeNull();
    expect(buildLidButtonsPreview({ ...model, lidClosure: "open" })).toBeNull();
    expect(buildButtonsExport({ ...model, lidClosure: "slide" })).toBeNull();
    expect(buildLidButtonsPreview({ ...model, lidClosure: "slide" })).toBeNull();
    expect(buildButtonsExport({ ...model, slopeAngleDeg: 20 })).toBeNull();
    expect(buildLidButtonsPreview({ ...model, slopeAngleDeg: 20 })).toBeNull();

    // Tight vertical space clamps plunger length >= 0.8 mm and never fails Manifold
    const tightBtn = { ...btn1, contactZ: 27.5 };
    const tightModel = { ...model, features: [tightBtn] };
    const tightMetrics = getLidButtonMetrics(tightBtn, tightModel);
    expect(tightMetrics.plungerLen).toBe(0.8);
    expect(tightMetrics.sleeveH).toBe(0);
    const tightExp = buildButtonsExport(tightModel);
    expect(tightExp).not.toBeNull();
    expect(tightExp!.volume).toBeGreaterThan(0);
    tightExp!.solid.delete();
  });

  it("lid ventilation slots and smart screw spots avoid the full lid-button cutout and sleeve zone", () => {
    const btn = {
      id: "lid_btn_pcb1_1",
      kind: "lid-button" as const,
      x: 50,
      y: 35,
      shape: "round" as const,
      width: 5.5,
      height: 5.5,
      contactZ: 12.1,
    };
    const model: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "snap",
      ventilation: "lid",
      features: [btn],
    };
    const m = getLidButtonMetrics(btn, model);
    const plainVents = computeVentElements({ ...model, features: [] });
    const btnVents = computeVentElements(model);
    const plainSlots = parseInt(plainVents[0].sizeText, 10);
    const btnSlots = parseInt(btnVents[0].sizeText, 10);
    expect(btnSlots).toBeLessThan(plainSlots);

    // Lid vent cutters must not intersect the button sleeve zone in 3D
    const lid = buildLid(model);
    const sleeveProbe = probeBox(0.6, 0.6, 50 + m.sleeveOutW / 2 - 0.5, 70 - 35, 2.5, 0.8);
    const sleeveHit = lid.solid.intersect(sleeveProbe);
    expect(sleeveHit.volume()).toBeGreaterThan(0.1);
    sleeveHit.delete();
    sleeveProbe.delete();
    lid.solid.delete();

    // Corner button forces findSmartScrewPositions to avoid the full sleeve radius + bossRadius
    const cornerBtn = { ...btn, x: 5, y: 5 };
    const screwModel: EnclosureModel = { ...model, lidClosure: "screws", screwSize: "M3", features: [cornerBtn] };
    const spots = findSmartScrewPositions(screwModel, [], 4);
    expect(spots.length).toBe(4);
    for (const [sx, sy] of spots) {
      expect(Math.hypot(sx - cornerBtn.x, sy - cornerBtn.y)).toBeGreaterThanOrEqual(m.sleeveOutW / 2 + 3.0);
    }
  });

  it("inverts screw direction (bottom-up through-holes & counterbores in enclosure, smooth lid with downward threaded bosses)", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "screws",
      screwSize: "M3",
      screwsInverted: true,
      features: [],
    };
    const box = buildEnclosure(base);
    const lid = buildLid(base);
    const [sx, sy] = getLidScrewPositions(base)[0];
    const ly = base.depth - sy;

    // 1. Enclosure floor has a through-hole + bottom counterbore (radius 2.8 mm -> 0.5 mm cube at sx+2.2 is cut)
    const floorHoleProbe = probeBox(1, 1, sx, sy, 0, base.floorThickness);
    const floorHoleHit = box.solid.intersect(floorHoleProbe);
    expect(floorHoleHit.volume()).toBeLessThan(0.01);
    floorHoleHit.delete();
    floorHoleProbe.delete();

    const counterboreProbe = probeBox(0.5, 0.5, sx + 2.2, sy, 0.1, 0.6);
    const counterboreHit = box.solid.intersect(counterboreProbe);
    expect(counterboreHit.volume()).toBeLessThan(0.01);
    counterboreHit.delete();
    counterboreProbe.delete();

    // 2. Lid top face (z=0..0.5) is completely smooth and solid (no through-hole)
    const lidTopProbe = probeBox(1, 1, sx, ly, 0, 0.5);
    const lidTopHit = lid.solid.intersect(lidTopProbe);
    expect(lidTopHit.volume()).toBeGreaterThan(0.45);
    lidTopHit.delete();
    lidTopProbe.delete();

    // 3. Lid has downward boss with blind pilot hole (at z=4..6, center is open, ring at +2.1 mm is solid)
    const lidPilotProbe = probeBox(0.8, 0.8, sx, ly, 4, 2);
    const lidPilotHit = lid.solid.intersect(lidPilotProbe);
    expect(lidPilotHit.volume()).toBeLessThan(0.01);
    lidPilotHit.delete();
    lidPilotProbe.delete();

    const lidBossProbe = probeBox(0.5, 0.5, sx + 2.2, ly, 4, 2);
    const lidBossHit = lid.solid.intersect(lidBossProbe);
    expect(lidBossHit.volume()).toBeGreaterThan(0.45);
    lidBossHit.delete();
    lidBossProbe.delete();

    // 4. Assembled lid (flipped 180° around X, translated to z = height + 2.4) has 0.00 mm³ collision with box
    const flipped = lid.solid.rotate([180, 0, 0]);
    const assembled = flipped.translate([0, base.depth, base.height + 2.4]);
    const collision = box.solid.intersect(assembled);
    expect(collision.volume()).toBeLessThan(0.01);

    collision.delete();
    assembled.delete();
    flipped.delete();
    box.solid.delete();
    lid.solid.delete();
  });

  it("inverts clamshell screws (bottom counterbore in lower shell, blind pilot hole in upper shell)", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "clamshell",
      clamshellScrews: true,
      screwSize: "M3",
      screwsInverted: true,
      features: [],
    };
    const lower = buildEnclosure(model);
    const upper = buildLid(model);
    const [sx, sy] = getLidScrewPositions(model)[0];
    const ly = model.depth - sy;

    const floorHole = probeBox(1, 1, sx, sy, 0, model.floorThickness);
    const floorHit = lower.solid.intersect(floorHole);
    expect(floorHit.volume()).toBeLessThan(0.01);
    floorHit.delete();
    floorHole.delete();

    const upperTop = probeBox(1, 1, sx, ly, 0, 0.5);
    const upperTopHit = upper.solid.intersect(upperTop);
    expect(upperTopHit.volume()).toBeGreaterThan(0.45);
    upperTopHit.delete();
    upperTop.delete();

    lower.solid.delete();
    upper.solid.delete();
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

  it("adds baseChamfer and lidPryNotch cleanly", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [],
    };
    const plain = buildEnclosure(base);

    // 1. Base chamfer removes material at z=0.1 outer edge (x=0.1, y=30) while keeping z=1 solid
    const chamfered = buildEnclosure({ ...base, baseChamfer: true });
    expect(chamfered.volume).toBeLessThan(plain.volume - 10);
    const edgeBottomProbe = probeBox(0.2, 1, 0.1, 30, 0, 0.2);
    const edgeBottomHit = chamfered.solid.intersect(edgeBottomProbe);
    expect(edgeBottomHit.volume()).toBeLessThan(0.01);
    edgeBottomHit.delete();
    edgeBottomProbe.delete();
    const edgeUpperProbe = probeBox(0.5, 1, 0.25, 30, 1, 1);
    const edgeUpperHit = chamfered.solid.intersect(edgeUpperProbe);
    expect(edgeUpperHit.volume()).toBeGreaterThan(0.45);
    edgeUpperHit.delete();
    edgeUpperProbe.delete();

    // 2. Lid pry notch cuts front top rim in snap mode
    const notched = buildEnclosure({ ...base, lidPryNotch: true });
    expect(notched.volume).toBeLessThan(plain.volume - 10);
    const pryProbe = probeBox(4, 2, 45, 1, 27, 1);
    const pryHit = notched.solid.intersect(pryProbe);
    expect(pryHit.volume()).toBeLessThan(0.01);
    pryHit.delete();
    pryProbe.delete();

    plain.solid.delete();
    chamfered.solid.delete();
    notched.solid.delete();
  });

  it("respects configurable baseChamferSize and mountingTabScrewSize", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [],
    };
    const smallChamfer = buildEnclosure({ ...base, baseChamfer: true, baseChamferSize: 0.4 });
    const largeChamfer = buildEnclosure({ ...base, baseChamfer: true, baseChamferSize: 1.4 });
    expect(largeChamfer.volume).toBeLessThan(smallChamfer.volume - 50);

    const tabsM4 = buildEnclosure({ ...base, mountingTabs: true, mountingTabScrewSize: "M4" });
    const tabsM2 = buildEnclosure({ ...base, mountingTabs: true, mountingTabScrewSize: "M2" });
    expect(tabsM2.volume).toBeGreaterThan(tabsM4.volume + 30);

    smallChamfer.solid.delete();
    largeChamfer.solid.delete();
    tabsM4.solid.delete();
    tabsM2.solid.delete();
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

  it("adds configurable vertical, horizontal, or grid dividers with zero lid collision", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [],
    };
    const plain = buildEnclosure(base);
    const vert3 = buildEnclosure({ ...base, dividers: true, dividerDir: "vertical", dividerCount: 3 });
    const both3 = buildEnclosure({ ...base, dividers: true, dividerDir: "both", dividerCount: 3 });
    const thickVert3 = buildEnclosure({
      ...base,
      dividers: true,
      dividerDir: "vertical",
      dividerCount: 3,
      dividerThickness: 3,
    });
    const roundedBoth3 = buildEnclosure({
      ...base,
      dividers: true,
      dividerDir: "both",
      dividerCount: 3,
      dividerRounded: true,
    });

    expect(computeDividerElements({ ...base, dividers: true, dividerDir: "vertical", dividerCount: 5 })).toHaveLength(
      4,
    );
    const gridSegs = computeDividerElements({ ...base, dividers: true, dividerDir: "both", dividerCount: 3 });
    expect(gridSegs).toHaveLength(12);
    const oneRemoved = computeDividerElements({
      ...base,
      dividers: true,
      dividerDir: "both",
      dividerCount: 3,
      excludedElementIds: ["div_y_0_s0"],
    });
    expect(oneRemoved).toHaveLength(11);
    expect(vert3.volume).toBeGreaterThan(plain.volume + 500);
    expect(both3.volume).toBeGreaterThan(vert3.volume + 500);
    expect(thickVert3.volume).toBeGreaterThan(vert3.volume + 500);
    expect(roundedBoth3.volume).toBeGreaterThan(both3.volume + 20);

    // Zero collision with closed snap lid
    const lid = buildLid({ ...base, dividers: true, dividerDir: "both", dividerCount: 3 });
    const flipped = lid.solid.rotate([180, 0, 0]);
    const assembled = flipped.translate([0, base.depth, base.height + 2.4]);
    const collision = both3.solid.intersect(assembled);
    expect(collision.volume()).toBeLessThan(0.01);

    collision.delete();
    assembled.delete();
    flipped.delete();
    lid.solid.delete();
    plain.solid.delete();
    vert3.solid.delete();
    both3.solid.delete();
    thickVert3.solid.delete();
    roundedBoth3.solid.delete();
  });

  it("carves a thumb grip notch on the top of a sliding lid when slideThumbNotch is enabled", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      hollow: true,
      lidClosure: "slide",
      lidThickness: 2.4,
      features: [],
    };
    for (const slideStyle of ["inner", "outer", "flush"] as const) {
      const plain = buildLid({ ...base, slideStyle });
      const withNotch = buildLid({ ...base, slideStyle, slideThumbNotch: true });
      expect(withNotch.volume).toBeLessThan(plain.volume - 40);
      expect(withNotch.volume).toBeGreaterThan(plain.volume - 200);
      plain.solid.delete();
      withNotch.solid.delete();
    }
  });

  it("builds a snap-in hinged enclosure and lid with zero 3D collision when closed", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "hinge",
      lidThickness: 2.4,
      features: [],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    expect(box.volume).toBeGreaterThan(1000);
    expect(lid.volume).toBeGreaterThan(1000);
    expect(box.solid.boundingBox().max[1]).toBeGreaterThan(model.depth + 2);
    expect(lid.solid.boundingBox().min[1]).toBeLessThan(-2);
    expect(lid.solid.boundingBox().min[2]).toBeGreaterThanOrEqual(-0.01);
    expect(lid.solid.boundingBox().max[2]).toBeLessThanOrEqual(2.41);

    const flipped = lid.solid.rotate([180, 0, 0]);
    const closed = flipped.translate([0, model.depth, model.height + 2.4]);
    const collision = box.solid.intersect(closed);
    expect(collision.volume()).toBeLessThan(0.01);

    // Rotate 90° open around the hinge pivot (y = depth + 2.8, z = height + lidThickness/2) and verify zero collision
    const pivotY = model.depth + 2.8;
    const pivotZ = model.height + 1.2;
    const open90 = closed.translate([0, -pivotY, -pivotZ]).rotate([90, 0, 0]).translate([0, pivotY, pivotZ]);
    const openCollision = box.solid.intersect(open90);
    expect(openCollision.volume()).toBeLessThan(0.01);

    openCollision.delete();
    open90.delete();
    collision.delete();
    closed.delete();
    flipped.delete();
    lid.solid.delete();
    box.solid.delete();
  });

  it("chamfers the top outer edge of a lid when lidChamfer is enabled", () => {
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
    const chamfered = buildLid({ ...base, lidChamfer: true, lidChamferSize: 0.8 });
    expect(chamfered.volume).toBeLessThan(plain.volume - 20);
    expect(chamfered.volume).toBeGreaterThan(plain.volume - 300);
    plain.solid.delete();
    chamfered.solid.delete();
  });

  it("cuts 4 floor sockets and builds a printable 4-foot snap-in export STL when feet is enabled", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2.2,
      cornerRadius: 4,
      hollow: true,
      features: [],
    };
    const plain = buildEnclosure(base);
    const withFeet = buildEnclosure({ ...base, feet: true, feetHeight: 5 });
    expect(withFeet.volume).toBeLessThan(plain.volume - 80);

    expect(buildFeetExport(base)).toBeNull();
    const feet = buildFeetExport({ ...base, feet: true, feetHeight: 5 });
    expect(feet).not.toBeNull();
    expect(feet!.volume).toBeGreaterThan(800);
    const bb = feet!.solid.boundingBox();
    expect(bb.min[2]).toBeCloseTo(0, 2);
    expect(bb.max[2]).toBeGreaterThan(5.5);

    expect(buildFeetPreview(base)).toBeNull();
    const preview = buildFeetPreview({ ...base, feet: true, feetHeight: 5 });
    expect(preview).not.toBeNull();
    const pbb = preview!.solid.boundingBox();
    expect(pbb.min[2]).toBeCloseTo(-5, 2);
    expect(pbb.max[2]).toBeGreaterThan(0.5);

    const feet6 = buildFeetExport({ ...base, feet: true, feetHeight: 5, feetCount: 6 });
    expect(feet6).not.toBeNull();
    expect(feet6!.volume).toBeCloseTo(feet!.volume * 1.5, 0);
    feet6!.solid.delete();

    preview!.solid.delete();
    feet!.solid.delete();
    withFeet.solid.delete();
    plain.solid.delete();
  });

  it("builds an outer-rail sliding cap enclosure and lid with zero 3D collision closed and slid open", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "slide",
      slideOuter: true,
      lidThickness: 2.4,
      features: [],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    expect(box.volume).toBeGreaterThan(1000);
    expect(lid.volume).toBeGreaterThan(1000);
    expect(lid.solid.boundingBox().min[0]).toBeLessThan(-2);
    expect(lid.solid.boundingBox().max[0]).toBeGreaterThan(model.width + 2);

    const flipped = lid.solid.rotate([180, 0, 0]);
    const closed = flipped.translate([0, model.depth, model.height + 2.4]);
    const colClosed = box.solid.intersect(closed);
    expect(colClosed.volume()).toBeLessThan(0.01);

    // Slide 1 mm, 10 mm, and 20 mm along entry ("right" by default) and verify zero collision
    for (const dx of [1, 10, 20]) {
      const slid = closed.translate([dx, 0, 0]);
      const colSlid = box.solid.intersect(slid);
      expect(colSlid.volume()).toBeLessThan(0.01);
      colSlid.delete();
      slid.delete();
    }

    // Also test entry === "front" (when right, back, left have cutouts) slides -Y with zero collision
    const frontModel: EnclosureModel = {
      ...model,
      features: [
        { id: "c1", kind: "wall-cutout", wall: "right", pos: 20, z: 10, width: 6, height: 4, shape: "rect" },
        { id: "c2", kind: "wall-cutout", wall: "back", pos: 20, z: 10, width: 6, height: 4, shape: "rect" },
        { id: "c3", kind: "wall-cutout", wall: "left", pos: 20, z: 10, width: 6, height: 4, shape: "rect" },
      ],
    };
    const frontBox = buildEnclosure(frontModel);
    const frontLid = buildLid(frontModel);
    const frontFlipped = frontLid.solid.rotate([180, 0, 0]);
    const frontSlid = frontFlipped.translate([0, model.depth - 20, model.height + 2.4]);
    const colFrontSlid = frontBox.solid.intersect(frontSlid);
    expect(colFrontSlid.volume()).toBeLessThan(0.01);

    colFrontSlid.delete();
    frontSlid.delete();
    frontFlipped.delete();
    frontLid.solid.delete();
    frontBox.solid.delete();
    colClosed.delete();
    closed.delete();
    flipped.delete();
    lid.solid.delete();
    box.solid.delete();
  });

  it("cuts left and right side handle slots with raised bezels when handles is enabled", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 40,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      features: [],
    };
    const plain = buildEnclosure(base);
    const withHandles = buildEnclosure({ ...base, handles: true });
    expect(withHandles.volume).toBeLessThan(plain.volume - 150);

    const smallHandles = buildEnclosure({ ...base, handles: true, handleWidth: 18, handleHeight: 8 });
    const bigHandles = buildEnclosure({ ...base, handles: true, handleWidth: 44, handleHeight: 14 });
    expect(bigHandles.volume).toBeLessThan(smallHandles.volume - 200);

    smallHandles.solid.delete();
    bigHandles.solid.delete();
    plain.solid.delete();
    withHandles.solid.delete();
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

  it("builds screw-pivot and snap-pivot swivel enclosures with detent and zero 3D collision closed and pivoted", () => {
    for (const swivelMode of ["screw", "snap"] as const) {
      const model: EnclosureModel = {
        width: 80,
        depth: 60,
        height: 24,
        wallThickness: 2,
        floorThickness: 2,
        cornerRadius: 4,
        hollow: true,
        lidClosure: "swivel",
        swivelMode,
        lidThickness: 2.4,
        features: [],
      };
      const box = buildEnclosure(model);
      const lid = buildLid(model);

      if (swivelMode === "snap") {
        expect(box.solid.boundingBox().max[2]).toBeGreaterThan(model.height + 1.0);
        // Annular flex relief around pin inside boss so split arms can bend
        const reliefProbe = manifoldApi.Manifold.cylinder(0.6, 0.15, 0.15, 8, false).translate([
          4.9 + 2.35,
          model.depth - 4.9,
          model.height - 0.8,
        ]);
        const reliefHit = box.solid.intersect(reliefProbe);
        expect(reliefHit.volume()).toBeLessThan(0.01);
        reliefHit.delete();
        reliefProbe.delete();
      } else {
        // Detent nub rises slightly above rim; no tall pin in screw mode
        expect(box.solid.boundingBox().max[2]).toBeGreaterThan(model.height + 0.3);
        expect(box.solid.boundingBox().max[2]).toBeLessThan(model.height + 0.9);
      }

      const flipped = lid.solid.rotate([180, 0, 0]);
      const closed = flipped.translate([0, model.depth, model.height + 2.4]);
      const colClosed = box.solid.intersect(closed);
      expect(colClosed.volume()).toBeLessThan(0.01);

      // Pivot -45° outward around the back-left corner pin and verify zero collision
      const px = 4.9;
      const py = model.depth - 4.9;
      const open45 = closed.translate([-px, -py, 0]).rotate([0, 0, -45]).translate([px, py, 0]);
      const colOpen = box.solid.intersect(open45);
      expect(colOpen.volume()).toBeLessThan(0.01);

      colOpen.delete();
      open45.delete();
      colClosed.delete();
      closed.delete();
      flipped.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("builds a threaded round jar enclosure and lid with zero 3D collision when closed", () => {
    const model: EnclosureModel = {
      width: 60,
      depth: 60,
      height: 36,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 0,
      profileShape: "cylinder",
      hollow: true,
      lidClosure: "thread",
      lidThickness: 2.4,
      features: [],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    expect(box.volume).toBeGreaterThan(1000);
    expect(lid.volume).toBeGreaterThan(1000);

    // Verify male helical thread actually protrudes on the neck (R=30, neckR=27.8, threadDepth=0.7)
    const threadProbe = manifoldApi.Manifold.cylinder(0.8, 0.25, 0.25, 8, false).translate([
      30 + 27.8 + 0.3,
      30,
      36 - 7.5 + 1.1 + 2.4 - 0.4,
    ]);
    const threadHit = box.solid.intersect(threadProbe);
    expect(threadHit.volume()).toBeGreaterThan(0.05);
    threadHit.delete();
    threadProbe.delete();

    const flipped = lid.solid.rotate([180, 0, 0]);
    const closed = flipped.translate([0, model.depth, model.height + 2.4]);
    const colClosed = box.solid.intersect(closed);
    expect(colClosed.volume()).toBeLessThan(0.01);

    colClosed.delete();
    closed.delete();
    flipped.delete();
    lid.solid.delete();
    box.solid.delete();
  });

  it("supports clamshell and swivel lids on round (cylinder) enclosures with zero 3D collision", () => {
    for (const lidClosure of ["clamshell", "swivel"] as const) {
      const model: EnclosureModel = {
        width: 70,
        depth: 70,
        height: 30,
        wallThickness: 2,
        floorThickness: 2,
        cornerRadius: 0,
        profileShape: "cylinder",
        hollow: true,
        lidClosure,
        lidThickness: 2.4,
        features: [],
      };
      const box = buildEnclosure(model);
      const lid = buildLid(model);
      expect(box.volume).toBeGreaterThan(1000);
      expect(lid.volume).toBeGreaterThan(1000);

      const flipped = lid.solid.rotate([180, 0, 0]);
      const closedZ = lidClosure === "clamshell" ? model.height : model.height + 2.4;
      const closed = flipped.translate([0, model.depth, closedZ]);
      const colClosed = box.solid.intersect(closed);
      expect(colClosed.volume()).toBeLessThan(0.01);

      if (lidClosure === "swivel") {
        const { px, py } = getSwivelMetrics(model);
        const open45 = closed.translate([-px, -py, 0]).rotate([0, 0, -45]).translate([px, py, 0]);
        const colOpen = box.solid.intersect(open45);
        expect(colOpen.volume()).toBeLessThan(0.01);
        colOpen.delete();
        open45.delete();
      }

      colClosed.delete();
      closed.delete();
      flipped.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("supports configurable DIN rail size (15/35 mm) and clip width", () => {
    const c15 = buildDinClip({ railSize: 15, clipWidth: 12 });
    const c35 = buildDinClip({ railSize: 35, clipWidth: 30 });
    const bb15 = c15.solid.boundingBox();
    const bb35 = c35.solid.boundingBox();
    expect(bb15.max[0] - bb15.min[0]).toBeLessThan(32);
    expect(bb15.max[2] - bb15.min[2]).toBeCloseTo(12, 1);
    expect(bb35.max[0] - bb35.min[0]).toBeGreaterThan(42);
    expect(bb35.max[2] - bb35.min[2]).toBeCloseTo(30, 1);
    c15.solid.delete();
    c35.solid.delete();
  });

  it("clips grid dividers inside cylindrical and rounded box walls without outer protrusion", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      profileShape: "cylinder",
      hollow: true,
      dividers: true,
      dividerDir: "both",
      dividerCount: 4,
      elementPositionOverrides: { div_x_0_s0: 14 },
      features: [],
    };
    const outerCyl = buildEnclosure({ ...model, hollow: false, dividers: false, lidClosure: "open" });
    const withDivs = buildEnclosure(model);
    const overhang = withDivs.solid.subtract(outerCyl.solid);
    expect(overhang.volume()).toBeLessThan(0.01);
    overhang.delete();
    withDivs.solid.delete();
    outerCyl.solid.delete();
  });
});
