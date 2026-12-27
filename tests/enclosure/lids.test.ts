import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid, buildLidLipExport } from "../../src/cad/enclosure/enclosureLid";
import {
  getLidScrewPositions,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSwivelMetrics,
  hasLid,
} from "../../src/cad/enclosure/enclosureMetrics";
import { manifoldToBinaryStl, setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { getLidClearance } from "../../src/cad/enclosure/lidMetrics";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const res = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return res;
}

describe("3D Enclosure CSG Engine — lids", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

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

    // 1b. No tall boss remains inside the box; the lid pillar spans down to the floor instead
    const boxInsideProbe = probeBox(0.5, 0.5, sx + 2.2, sy, base.floorThickness + 2, 2);
    const boxInsideHit = box.solid.intersect(boxInsideProbe);
    expect(boxInsideHit.volume()).toBeLessThan(0.01);
    boxInsideHit.delete();
    boxInsideProbe.delete();

    // 2. Lid top face (z=0..0.5) is completely smooth and solid (no through-hole)
    const lidTopProbe = probeBox(1, 1, sx, ly, 0, 0.5);
    const lidTopHit = lid.solid.intersect(lidTopProbe);
    expect(lidTopHit.volume()).toBeGreaterThan(0.45);
    lidTopHit.delete();
    lidTopProbe.delete();

    // 3. Lid has full-height downward pillar (tip at z = 2.4 + 23 = 25.4) with blind pilot hole at the tip
    const lidTipZ = 2.4 + (base.height - base.floorThickness) - 2;
    const lidPilotProbe = probeBox(0.8, 0.8, sx, ly, lidTipZ, 2);
    const lidPilotHit = lid.solid.intersect(lidPilotProbe);
    expect(lidPilotHit.volume()).toBeLessThan(0.01);
    lidPilotHit.delete();
    lidPilotProbe.delete();

    const lidBossProbe = probeBox(0.5, 0.5, sx + 2.2, ly, lidTipZ, 2);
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

  it("adds underside stiffening ribs without box collision when lidRibs is enabled", () => {
    const cases: Array<{ lidClosure: EnclosureModel["lidClosure"]; profileShape?: EnclosureModel["profileShape"] }> = [
      { lidClosure: "hinge" },
      { lidClosure: "snap" },
      { lidClosure: "screws" },
      { lidClosure: "clamshell" },
      { lidClosure: "swivel" },
      { lidClosure: "thread", profileShape: "cylinder" },
    ];
    for (const { lidClosure, profileShape } of cases) {
      const base: EnclosureModel = {
        width: 110,
        depth: 80,
        height: 30,
        wallThickness: 2,
        floorThickness: 2,
        cornerRadius: 4,
        profileShape: profileShape ?? "rounded",
        hollow: true,
        lidClosure,
        lidThickness: 2.4,
        features: [],
      };
      const box = buildEnclosure(base);
      const plain = buildLid(base);
      const ribbed = buildLid({ ...base, lidRibs: true });

      expect(ribbed.solid.status()).toBe("NoError");
      expect(ribbed.volume).toBeGreaterThan(plain.volume + 100);

      const flipped = ribbed.solid.rotate([180, 0, 0]);
      const closedZ = lidClosure === "clamshell" ? base.height : base.height + 2.4;
      const closed = flipped.translate([0, base.depth, closedZ]);
      const col = box.solid.intersect(closed);
      expect(col.volume()).toBeLessThan(0.01);

      col.delete();
      closed.delete();
      flipped.delete();
      ribbed.solid.delete();
      plain.solid.delete();
      box.solid.delete();
    }
  });

  it("splits stiffening ribs with alignment pins into buildLidLipExport when splitLid is enabled", () => {
    const hingeModel: EnclosureModel = {
      width: 110,
      depth: 80,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      hollow: true,
      lidClosure: "hinge",
      lidThickness: 2.4,
      lidRibs: true,
      splitLid: true,
      features: [],
    };
    const plainHinge = buildLid({ ...hingeModel, lidRibs: false, splitLid: false });
    const splitHinge = buildLid(hingeModel);
    const ribsExport = buildLidLipExport(hingeModel);

    expect(splitHinge.solid.status()).toBe("NoError");
    expect(splitHinge.volume).toBeLessThanOrEqual(plainHinge.volume);
    expect(ribsExport.solid.status()).toBe("NoError");
    expect(ribsExport.volume).toBeGreaterThan(200);

    // Pins on ribsExport (rotated 180 deg X + translated Y=depth, Z=lidT+2 as in sceneManager) must align into lid blind holes
    const assembledRibs = ribsExport.solid.rotate([180, 0, 0]).translate([0, hingeModel.depth, 2.4 + 2]);
    const pinCol = splitHinge.solid.intersect(assembledRibs);
    expect(pinCol.volume()).toBeLessThan(0.01);
    pinCol.delete();
    assembledRibs.delete();

    const snapBase: EnclosureModel = { ...hingeModel, lidClosure: "snap", lidRibs: false };
    const snapLipPlain = buildLidLipExport(snapBase);
    const snapLipWithRibs = buildLidLipExport({ ...snapBase, lidRibs: true });
    expect(snapLipWithRibs.volume).toBeGreaterThan(snapLipPlain.volume + 200);

    plainHinge.solid.delete();
    splitHinge.solid.delete();
    ribsExport.solid.delete();
    snapLipPlain.solid.delete();
    snapLipWithRibs.solid.delete();
  });

  it("keeps split snap-lid alignment pins attached on sloped chamfered corners without floating", () => {
    const chamferModel: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 8,
      profileShape: "octagon",
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      splitLid: true,
      slopeAngleDeg: 18,
      features: [],
    };
    const lid = buildLid(chamferModel);
    const lip = buildLidLipExport(chamferModel);
    expect(lid.solid.status()).toBe("NoError");
    expect(lip.solid.status()).toBe("NoError");
    // Single connected solid: pins must sit on the lip ring, not float outside the chamfer
    expect(lip.solid.decompose().length).toBe(1);

    const slopeLen = chamferModel.depth / Math.cos((18 * Math.PI) / 180);
    const assembledLip = lip.solid.rotate([180, 0, 0]).translate([0, slopeLen, 2.4 + 2]);
    const col = lid.solid.intersect(assembledLip);
    expect(col.volume()).toBeLessThan(0.01);

    col.delete();
    assembledLip.delete();
    lip.solid.delete();
    lid.solid.delete();
  });

  it("cuts 45-deg grooves and adds slotted snap-fit latches with zero closed-lid collision when snapLatches is enabled", () => {
    const base: EnclosureModel = {
      width: 80,
      depth: 60,
      height: 35,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "snap",
      lidThickness: 2.4,
      lidClearance: 0.2,
      features: [],
    };
    const latched: EnclosureModel = { ...base, snapLatches: true };

    const baseBox = buildEnclosure(base);
    const baseLid = buildLid(base);
    const latchBox = buildEnclosure(latched);
    const latchLid = buildLid(latched);

    expect(latchBox.solid.status()).toBe("NoError");
    expect(latchLid.solid.status()).toBe("NoError");
    expect(latchBox.volume).toBeLessThan(baseBox.volume);
    expect(latchLid.volume).not.toBeCloseTo(baseLid.volume, 1);

    // Flip lid onto box top (z = height + lidThickness) and check zero intersection
    const closedLid = latchLid.solid.rotate([180, 0, 0]).translate([0, latched.depth, latched.height + 2.4]);
    const col = latchBox.solid.intersect(closedLid);
    expect(col.volume()).toBeLessThan(0.01);

    // Also works with splitLid lip export as a single connected solid
    const splitLip = buildLidLipExport({ ...latched, splitLid: true });
    expect(splitLip.solid.status()).toBe("NoError");
    expect(splitLip.solid.decompose().length).toBe(1);

    splitLip.solid.delete();
    col.delete();
    closedLid.delete();
    latchLid.solid.delete();
    latchBox.solid.delete();
    baseLid.solid.delete();
    baseBox.solid.delete();
  });

  it("keeps snap-fit latches tucked inside flat sides on cylindrical enclosures with zero outer protrusion", () => {
    const model: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 40,
      hollow: true,
      wallThickness: 2.4,
      floorThickness: 2.4,
      cornerRadius: 0,
      profileShape: "cylinder",
      cylinderFlatSides: ["left", "right"],
      cylinderFlatDepth: 4,
      lidClosure: "snap",
      snapLatches: true,
      lidThickness: 2.4,
      lidClearance: 0.2,
      features: [],
    };
    const latchBox = buildEnclosure(model);
    const latchLid = buildLid(model);
    const closedLid = latchLid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const col = latchBox.solid.intersect(closedLid);
    // Flat left wall outer plane is at x = 4; nothing from the lid may protrude to x < 3.95
    const probe = manifoldApi.Manifold.cube([10, model.depth + 2, model.height + 10], true).translate([
      -1.05,
      model.depth / 2,
      model.height / 2,
    ]);
    const leftOutside = closedLid.intersect(probe);
    try {
      expect(latchBox.solid.status()).toBe("NoError");
      expect(latchLid.solid.status()).toBe("NoError");
      expect(leftOutside.volume()).toBeLessThan(0.01);
      expect(col.volume()).toBeLessThan(0.01);
    } finally {
      probe.delete();
      latchBox.solid.delete();
      latchLid.solid.delete();
      closedLid.delete();
      col.delete();
      leftOutside.delete();
    }
  });

  it("uses tighter 0.1 mm default fit clearance for cylindrical snap-fit lids", () => {
    const base: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 35,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "snap",
      features: [],
    };
    expect(getLidClearance({ ...base, profileShape: "cylinder" })).toBe(0.1);
    expect(getLidClearance({ ...base, profileShape: "cylinder", lidClearance: 0.25 })).toBe(0.25);
    expect(getLidClearance(base)).toBe(0.2);
  });

  it("supports configurable 1/2/3 hinge count with tighter tolerances and zero closed-lid collision", async () => {
    const { getHingeMetrics } = await import("../../src/cad/enclosure/hingeMetrics");
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "hinge",
      lidThickness: 2.4,
      lidClearance: 0.2,
      features: [],
    };
    const hm = getHingeMetrics(base);
    expect(hm.armGap).toBeCloseTo(0.2, 2);
    expect(hm.pinR).toBeCloseTo(hm.pegBaseR + 0.12, 2);
    expect(hm.pegTipR).toBeGreaterThanOrEqual(hm.pegBaseR * 0.75);

    const h1Box = buildEnclosure({ ...base, hingeCount: 1 });
    const h3Box = buildEnclosure({ ...base, hingeCount: 3 });
    const h3Lid = buildLid({ ...base, hingeCount: 3 });

    try {
      expect(h3Box.solid.status()).toBe("NoError");
      expect(h3Lid.solid.status()).toBe("NoError");
      expect(h3Lid.solid.boundingBox().max[2]).toBeLessThanOrEqual(2.41);
      expect(h3Box.volume).not.toBeCloseTo(h1Box.volume, 1);

      const closed = h3Lid.solid.rotate([180, 0, 0]).translate([0, base.depth, base.height + 2.4]);
      const col = h3Box.solid.intersect(closed);
      expect(col.volume()).toBeLessThan(0.01);
      col.delete();
      closed.delete();
    } finally {
      h1Box.solid.delete();
      h3Box.solid.delete();
      h3Lid.solid.delete();
    }
  });

  it("supports splitLid U-shaped guide lip with alignment pins for hinged lids", async () => {
    const { isSplitSnapLid } = await import("../../src/cad/enclosure/enclosureElements");
    const { getSplitLidPinPositions } = await import("../../src/cad/enclosure/lid/lidPockets");
    expect(getSplitLidPinPositions(80, 60, 2, 2, 0.2, "rounded").length).toBeGreaterThanOrEqual(4);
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
      lidClearance: 0.2,
      splitLid: true,
      features: [],
    };
    expect(isSplitSnapLid(model)).toBe(true);
    const lid = buildLid(model);
    const guide = buildLidLipExport(model);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(guide.solid.status()).toBe("NoError");
      expect(lid.solid.boundingBox().max[2]).toBeLessThanOrEqual(2.41);
      expect(guide.solid.decompose().length).toBe(1);
      // Rear hinge side (y_lip near depth, which maps to y_lid = 0) must be open; front (y_lip near 0) must be solid
      expect(guide.solid.boundingBox().min[1]).toBeLessThan(4);
      expect(guide.solid.boundingBox().max[1]).toBeLessThan(model.depth - 4);

      const assembledGuide = guide.solid.rotate([180, 0, 0]).translate([0, model.depth, 2.4 + 2]);
      const col = lid.solid.intersect(assembledGuide);
      expect(col.volume()).toBeLessThan(0.01);

      const box = buildEnclosure(model);
      const closedGuide = guide.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height]);
      const boxCol = box.solid.intersect(closedGuide);
      expect(boxCol.volume()).toBeLessThan(0.01);
      boxCol.delete();
      closedGuide.delete();
      box.solid.delete();
      col.delete();
      assembledGuide.delete();
    } finally {
      lid.solid.delete();
      guide.solid.delete();
    }
  });
});
