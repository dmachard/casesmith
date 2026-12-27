import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildDinClip } from "../../src/cad/enclosure/dinClip";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildFeetExport, buildFeetPreview } from "../../src/cad/enclosure/box/boxMounts";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import {
  computeDividerElements,
  computeKeyholePositions,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
} from "../../src/cad/enclosure/enclosureElements";
import {
  getLidScrewPositions,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getFeetMetrics,
} from "../../src/cad/enclosure/enclosureMetrics";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { type EnclosureModel, getScrewSpec } from "../../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const res = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return res;
}

describe("3D Enclosure CSG Engine — structure-and-mounts", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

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
    expect(vents.map((v) => v.id)).toEqual(["vent_front", "vent_back", "vent_left", "vent_right", "vent_lid"]);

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
      "vent_left",
      "vent_right",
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
    const tabsM25 = buildEnclosure({ ...base, mountingTabs: true, mountingTabScrewSize: "M2.5" });
    const tabsM2 = buildEnclosure({ ...base, mountingTabs: true, mountingTabScrewSize: "M2" });
    const tabsM5 = buildEnclosure({ ...base, mountingTabs: true, mountingTabScrewSize: "M5" });
    expect(tabsM2.volume).toBeGreaterThan(tabsM25.volume + 10);
    expect(tabsM25.volume).toBeGreaterThan(tabsM4.volume + 15);
    expect(tabsM4.volume).toBeGreaterThan(tabsM5.volume + 15);

    smallChamfer.solid.delete();
    largeChamfer.solid.delete();
    tabsM5.solid.delete();
    tabsM4.solid.delete();
    tabsM25.solid.delete();
    tabsM2.solid.delete();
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

  it("applies per-divider height and thickness overrides independently in computeDividerElements and CSG", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 2,
      hollow: true,
      dividers: true,
      dividerDir: "vertical",
      dividerCount: 3,
      dividerThickness: 1.5,
      features: [],
    };
    const full = buildEnclosure(base);
    const shortenedOne = buildEnclosure({
      ...base,
      elementSizeOverrides: { div_x_0_h: 12, div_x_0_t: 2.5 },
    });
    const bothShort = buildEnclosure({
      ...base,
      elementSizeOverrides: { div_x_0_h: 12, div_x_1_h: 12 },
    });
    expect(full.solid.status()).toBe("NoError");
    expect(shortenedOne.solid.status()).toBe("NoError");
    expect(bothShort.solid.status()).toBe("NoError");
    // Shortening only one divider removes less volume than shortening both
    expect(shortenedOne.volume).toBeGreaterThan(bothShort.volume + 500);
    // And shortening one still leaves it distinct from full height
    expect(shortenedOne.volume).not.toBeCloseTo(full.volume, 0);

    full.solid.delete();
    shortenedOne.solid.delete();
    bothShort.solid.delete();
  });

  it("uses overridden cross-divider thickness at grid segment junctions", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 60,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 2,
      hollow: true,
      dividers: true,
      dividerDir: "both",
      dividerCount: 2,
      dividerThickness: 1.4,
      features: [],
    };
    const defaultSegs = computeDividerElements(base);
    const customSegs = computeDividerElements({
      ...base,
      elementSizeOverrides: { div_y_0_s0_t: 3.6, div_y_0_s1_t: 3.6 },
    });
    const defSeg0 = defaultSegs.find((e) => e.id === "div_x_0_s0")!;
    const cusSeg0 = customSegs.find((e) => e.id === "div_x_0_s0")!;
    expect(cusSeg0.box.d - defSeg0.box.d).toBeCloseTo((3.6 - 1.4) / 2, 3);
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

    const feetSmall = buildFeetExport({ ...base, feet: true, feetHeight: 5, feetDiameter: 8 });
    const feetLarge = buildFeetExport({ ...base, feet: true, feetHeight: 5, feetDiameter: 16 });
    expect(feetSmall).not.toBeNull();
    expect(feetLarge).not.toBeNull();
    expect(feetLarge!.volume).toBeGreaterThan(feetSmall!.volume * 2);
    feetSmall!.solid.delete();
    feetLarge!.solid.delete();

    preview!.solid.delete();
    feet!.solid.delete();
    withFeet.solid.delete();
    plain.solid.delete();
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

  it("supports frontBack placement and 4-tab count for wall mounting tabs", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      lidClosure: "snap",
      features: [],
    };
    const plain = buildEnclosure(base);
    const sides2 = buildEnclosure({ ...base, mountingTabs: true, mountingTabPlacement: "sides", mountingTabCount: 2 });
    const sides4 = buildEnclosure({ ...base, mountingTabs: true, mountingTabPlacement: "sides", mountingTabCount: 4 });
    const fb2 = buildEnclosure({
      ...base,
      mountingTabs: true,
      mountingTabPlacement: "frontBack",
      mountingTabCount: 2,
    });
    const fb4 = buildEnclosure({
      ...base,
      mountingTabs: true,
      mountingTabPlacement: "frontBack",
      mountingTabCount: 4,
    });

    try {
      for (const s of [sides2, sides4, fb2, fb4]) {
        expect(s.solid.status()).toBe("NoError");
      }
      const delta2 = sides2.volume - plain.volume;
      const delta4 = sides4.volume - plain.volume;
      expect(delta4).toBeGreaterThan(delta2 * 1.8);
      expect(fb4.volume - plain.volume).toBeGreaterThan((fb2.volume - plain.volume) * 1.8);

      // frontBack tabs extend along Y (< 0 and > depth), not X (< 0)
      const leftProbe = probeBox(12, 40, -6, 35, 0, 5);
      const frontProbe = probeBox(40, 12, 45, -6, 0, 5);
      const hitLeft = fb2.solid.intersect(leftProbe);
      const hitFront = fb2.solid.intersect(frontProbe);
      expect(hitLeft.volume()).toBeLessThan(0.01);
      expect(hitFront.volume()).toBeGreaterThan(20);
      hitLeft.delete();
      hitFront.delete();
      leftProbe.delete();
      frontProbe.delete();
    } finally {
      plain.solid.delete();
      sides2.solid.delete();
      sides4.solid.delete();
      fb2.solid.delete();
      fb4.solid.delete();
    }
  });

  it("orients 4 cylindrical mounting tabs radially with equal distance from center", () => {
    const model: EnclosureModel = {
      width: 70,
      depth: 70,
      height: 28,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 0,
      profileShape: "cylinder",
      lidClosure: "snap",
      mountingTabs: true,
      mountingTabPlacement: "frontBack",
      mountingTabCount: 4,
      mountingTabLinked: false,
      features: [],
    };
    const built = buildEnclosure(model);
    try {
      expect(built.solid.status()).toBe("NoError");
      const tabs = computeMountAutoElements(model).filter((e) => e.id.startsWith("__tab_"));
      expect(tabs.length).toBe(4);
      const cx = model.width / 2;
      const cy = model.depth / 2;
      const radii = tabs.map((t) => Math.hypot(t.box.cx - cx, t.box.cy - cy));
      const expectedR = model.width / 2 + 12 / 2 - 2;
      for (const r of radii) {
        expect(r).toBeCloseTo(expectedR, 1);
      }
      // Check radial hole probes exist at -120°, -60°, 60°, 120° around the circle
      const holeR = model.width / 2 + 12 / 2;
      for (const deg of [-120, -60, 60, 120]) {
        const rad = (deg * Math.PI) / 180;
        const hx = cx + holeR * Math.cos(rad);
        const hy = cy + holeR * Math.sin(rad);
        // Through-hole center must be empty
        const holeProbe = probeBox(1.5, 1.5, hx - 0.75, hy - 0.75, 0, 3);
        const holeHit = built.solid.intersect(holeProbe);
        expect(holeHit.volume()).toBeLessThan(0.01);
        holeHit.delete();
        holeProbe.delete();
        // Solid material 5 mm tangentially outside the screw hole must exist
        const tx = hx + 5 * -Math.sin(rad);
        const ty = hy + 5 * Math.cos(rad);
        const probe = probeBox(2, 2, tx - 1, ty - 1, 0, 3);
        const hit = built.solid.intersect(probe);
        expect(hit.volume()).toBeGreaterThan(10);
        hit.delete();
        probe.delete();
      }
    } finally {
      built.solid.delete();
    }
  });

  it("places wall reinforcement ribs outside the enclosure when reinforcedExterior is enabled", () => {
    const model: EnclosureModel & { reinforcedExterior?: boolean } = {
      width: 90,
      depth: 70,
      height: 32,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      reinforced: true,
      reinforcedExterior: true,
      features: [],
    };
    const ribs = computeReinforcementElements(model);
    expect(ribs.length).toBeGreaterThan(0);
    expect(ribs.every((r) => r.id.startsWith("rib_"))).toBe(true);
    const frontRib = ribs.find((r) => r.id.startsWith("rib_front_"));
    expect(frontRib).toBeDefined();
    expect(frontRib!.box.cy).toBeLessThan(0);

    const built = buildEnclosure(model);
    try {
      expect(built.solid.status()).toBe("NoError");
      const bb = built.solid.boundingBox();
      expect(bb.min[0]).toBeLessThan(-0.5);
      expect(bb.max[0]).toBeGreaterThan(model.width + 0.5);
    } finally {
      built.solid.delete();
    }
  });

  it("aligns exterior front/back ribs with domed lid straps and reaches the lid seam flush", () => {
    const model: EnclosureModel & { reinforcedExterior?: boolean; domedLid?: boolean } = {
      width: 100,
      depth: 70,
      height: 32,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidThickness: 2.4,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      domedLid: true,
      reinforced: true,
      reinforcedExterior: true,
      features: [],
    };
    const ribs = computeReinforcementElements(model);
    const frontRibs = ribs.filter((r) => r.id.startsWith("rib_front_")).sort((a, b) => a.box.cx - b.box.cx);
    expect(frontRibs).toHaveLength(2);
    expect(frontRibs[0].box.cx).toBeCloseTo(22, 1);
    expect(frontRibs[1].box.cx).toBeCloseTo(78, 1);
    expect(frontRibs[0].box.z0 + frontRibs[0].box.h).toBeCloseTo(model.height, 2);
  });

  it("exposes mountingTabs as selectable 3D BoxAutoElements with matching tab bounding boxes", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      mountingTabs: true,
      mountingTabScrewSize: "M4",
      mountingTabPlacement: "sides",
      mountingTabCount: 4,
      features: [],
    };
    const mounts = computeMountAutoElements(model);
    const tabs = mounts.filter((m) => m.id === "__tabs__");
    expect(tabs).toHaveLength(4);
    expect(tabs.some((t) => t.box.cx < 0)).toBe(true);
    expect(tabs.some((t) => t.box.cx > model.width)).toBe(true);
  });

  it("computeMountAutoElements returns feet, handles, hinges, and snap latches", () => {
    const base: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 45,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "hinge",
      feet: true,
      feetCount: 4,
      feetHeight: 5,
      handles: true,
      features: [],
    };
    const mounts = computeMountAutoElements(base);
    expect(mounts.filter((m) => m.id === "__feet__")).toHaveLength(4);
    expect(mounts.filter((m) => m.id === "__handles__")).toHaveLength(2);
    const hinge = mounts.find((m) => m.id === "__hinges__");
    expect(hinge).toBeDefined();
    expect(hinge!.box.z0 + hinge!.box.h / 2).toBeCloseTo(base.height + 1.2, 1);

    const snapModel: EnclosureModel = {
      ...base,
      feet: false,
      handles: false,
      lidClosure: "snap",
      snapLatches: true,
    };
    const snapMounts = computeMountAutoElements(snapModel);
    expect(snapMounts.filter((m) => m.id === "__latches__")).toHaveLength(2);
  });

  it("adds finger-scoop bottom-front fillets in compartments when dividerScoop is enabled", () => {
    const base: EnclosureModel = {
      width: 110,
      depth: 80,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 6,
      profileShape: "rounded",
      lidClosure: "snap",
      dividers: true,
      dividerDir: "both",
      dividerCount: 3,
      dividerScoop: false,
      features: [],
    };
    const plain = buildEnclosure(base);
    const scooped = buildEnclosure({ ...base, dividerScoop: true });
    const lid = buildLid(base);

    expect(scooped.solid.status()).toBe("NoError");
    expect(scooped.volume).toBeGreaterThan(plain.volume + 10000);

    const flipped = lid.solid.rotate([180, 0, 0]).translate([0, base.depth, base.height + 2.4]);
    const col = scooped.solid.intersect(flipped);
    expect(col.volume()).toBeLessThan(0.01);

    const bbox = scooped.solid.boundingBox();
    expect(bbox.min[0]).toBeGreaterThanOrEqual(-0.01);
    expect(bbox.min[1]).toBeGreaterThanOrEqual(-0.01);
    expect(bbox.max[0]).toBeLessThanOrEqual(base.width + 0.01);
    expect(bbox.max[1]).toBeLessThanOrEqual(base.depth + 0.01);

    col.delete();
    flipped.delete();
    lid.solid.delete();
    scooped.solid.delete();
    plain.solid.delete();
  });

  it("keeps dividerScoop active when one horizontal segment is slightly shifted in Y", () => {
    const base: EnclosureModel = {
      width: 110,
      depth: 80,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 6,
      profileShape: "rounded",
      lidClosure: "snap",
      dividers: true,
      dividerDir: "both",
      dividerCount: 3,
      dividerScoop: false,
      elementPositionOverrides: { div_y_0_s0: 27.6 },
      features: [],
    };
    const plain = buildEnclosure(base);
    const scooped = buildEnclosure({ ...base, dividerScoop: true });
    expect(scooped.solid.status()).toBe("NoError");
    expect(scooped.volume).toBeGreaterThan(plain.volume + 5000);
    plain.solid.delete();
    scooped.solid.delete();
  });

  it("cuts a smooth top-edge front U-notch pull when handleStyle is frontNotch", () => {
    const base: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 40,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "open",
      handles: false,
      features: [],
    };
    const plain = buildEnclosure(base);
    const notchModel: EnclosureModel = { ...base, handles: true, handleStyle: "frontNotch" };
    const notched = buildEnclosure(notchModel);

    expect(notched.solid.status()).toBe("NoError");
    expect(notched.volume).toBeLessThan(plain.volume - 200);

    // Top-center of front wall is cut open by the U-notch
    const probe = probeBox(4, 4, 45, 1, 37, 4);
    const hit = notched.solid.intersect(probe);
    expect(hit.volume()).toBeLessThan(0.01);

    const mounts = computeMountAutoElements(notchModel);
    const handleMounts = mounts.filter((m) => m.id === "__handles__");
    expect(handleMounts).toHaveLength(1);
    expect(handleMounts[0]!.faceLabel).toBe("Front");

    hit.delete();
    probe.delete();
    notched.solid.delete();
    plain.solid.delete();
  });

  it("shifts mounting tabs CSG and auto-element positions when __tabs__ override is set", () => {
    const model: EnclosureModel = {
      width: 100,
      depth: 80,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      mountingTabs: true,
      mountingTabPlacement: "sides",
      mountingTabCount: 2,
      elementPositionOverrides: { __tabs__: 22 },
      features: [],
    };
    const mounts = computeMountAutoElements(model).filter((m) => m.id === "__tabs__");
    expect(mounts).toHaveLength(2);
    expect(mounts[0]!.box.cy).toBeCloseTo(22, 1);

    const built = buildEnclosure(model);
    const probeNew = probeBox(4, 4, -4, 27, 1.5, 2);
    const probeOld = probeBox(4, 4, -4, 40, 1.5, 2);
    const hitNew = built.solid.intersect(probeNew);
    const hitOld = built.solid.intersect(probeOld);
    try {
      expect(built.solid.status()).toBe("NoError");
      expect(hitNew.volume()).toBeGreaterThan(20);
      expect(hitOld.volume()).toBeLessThan(0.01);
    } finally {
      hitOld.delete();
      hitNew.delete();
      probeOld.delete();
      probeNew.delete();
      built.solid.delete();
    }
  });

  it("shifts snap-in feet pattern within wall bounds when __feet__ overrides are set", () => {
    const base: EnclosureModel = {
      width: 120,
      depth: 90,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 3,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      feet: true,
      feetCount: 2,
      feetDiameter: 10,
      features: [],
    };
    const shifted: EnclosureModel = {
      ...base,
      elementPositionOverrides: { __feet___x: 68, __feet___y: 45 },
    };
    const baseMounts = computeMountAutoElements(base).filter((m) => m.id === "__feet__");
    const shiftedMounts = computeMountAutoElements(shifted).filter((m) => m.id === "__feet__");
    expect(baseMounts).toHaveLength(2);
    expect(shiftedMounts).toHaveLength(2);
    expect(shiftedMounts[0]!.box.cx - baseMounts[0]!.box.cx).toBeCloseTo(8, 1);
    expect(shiftedMounts[1]!.box.cx - baseMounts[1]!.box.cx).toBeCloseTo(8, 1);
  });

  it("moves and deletes individual mounting tabs and snap-in feet when unlinked", () => {
    const tabModel: EnclosureModel = {
      width: 100,
      depth: 80,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      mountingTabs: true,
      mountingTabPlacement: "sides",
      mountingTabCount: 2,
      mountingTabLinked: false,
      elementPositionOverrides: { __tab_0__: 20, __tab_1__: 60 },
      features: [],
    };
    const tabs = computeMountAutoElements(tabModel).filter((m) => m.id.startsWith("__tab_"));
    expect(tabs.map((t) => t.id)).toEqual(["__tab_0__", "__tab_1__"]);
    expect(tabs[0]!.box.cy).toBeCloseTo(20, 1);
    expect(tabs[1]!.box.cy).toBeCloseTo(60, 1);

    const feetModel: EnclosureModel = {
      width: 120,
      depth: 90,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 3,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      feet: true,
      feetCount: 4,
      feetDiameter: 10,
      feetLinked: false,
      elementPositionOverrides: { __foot_0___x: 35, __foot_0___y: 45 },
      excludedElementIds: ["__foot_3__"],
      features: [],
    };
    const feet = computeMountAutoElements(feetModel).filter((m) => m.id.startsWith("__foot_"));
    expect(feet.map((f) => f.id)).toEqual(["__foot_0__", "__foot_1__", "__foot_2__"]);
    expect(feet[0]!.box.cx).toBeCloseTo(35, 1);
    expect(feet[0]!.box.cy).toBeCloseTo(45, 1);
  });

  it("keeps snap-in feet clear of bottom screw counterbores when screwsInverted is enabled", () => {
    const rectModel: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 32,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "screws",
      screwSize: "M3",
      screwsInverted: true,
      feet: true,
      feetCount: 4,
      feetDiameter: 10,
      features: [],
    };
    const spec = getScrewSpec("M3");
    const rectFeet = getFeetMetrics(rectModel);
    const rectScrews = getLidScrewPositions(rectModel);
    expect(rectFeet.positions.length).toBe(4);
    for (const [fx, fy] of rectFeet.positions) {
      for (const [sx, sy] of rectScrews) {
        expect(Math.hypot(fx - sx, fy - sy)).toBeGreaterThanOrEqual(rectFeet.footR + spec.counterboreRadius + 1);
      }
    }

    const cylModel: EnclosureModel = {
      ...rectModel,
      width: 80,
      depth: 80,
      cornerRadius: 0,
      profileShape: "cylinder",
    };
    const cylFeet = getFeetMetrics(cylModel);
    const cylScrews = getLidScrewPositions(cylModel);
    expect(cylFeet.positions.length).toBe(4);
    for (const [fx, fy] of cylFeet.positions) {
      for (const [sx, sy] of cylScrews) {
        expect(Math.hypot(fx - sx, fy - sy)).toBeGreaterThanOrEqual(cylFeet.footR + spec.counterboreRadius + 1);
      }
    }
  });
});
