import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { layoutStrokeText, measureStrokeText } from "../../src/cad/enclosure/strokeFont";
import {
  buildButtonsExport,
  buildLidButtonsPreview,
  getLidButtonMetrics,
} from "../../src/cad/enclosure/enclosureButtons";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { computeVentElements } from "../../src/cad/enclosure/enclosureElements";
import { featureFromSurfaceHit, textFeatureFromSurfaceHit } from "../../src/cad/enclosure/enclosureMetrics";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { findSmartScrewPositions } from "../../src/cad/pcb/pcbLayout";

let manifoldApi: ManifoldToplevel;

function probeBox(w: number, d: number, cx: number, cy: number, z0: number, h: number) {
  const b = manifoldApi.Manifold.cube([w, d, h], true);
  const res = b.translate([cx, cy, z0 + h / 2]);
  b.delete();
  return res;
}

describe("3D Enclosure CSG Engine — basics-and-cutouts", () => {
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
    const lidText = textFeatureFromSurfaceHit({
      id: "txt1",
      text: "LORA",
      fontSize: 6,
      hit: { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    });
    expect(lidText.faceLabel).toBe("Lid");
    expect(lidText.feature.face).toBe("lid");

    const wallText = textFeatureFromSurfaceHit({
      id: "txt2",
      text: "ON",
      fontSize: 6,
      hit: { x: 45, y: 0, z: 15, nx: 0, ny: -1, nz: 0, onLid: false },
      model,
      rotation: 90,
    });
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
    const lidBase = textFeatureFromSurfaceHit({
      id: "t1",
      text: "HI",
      fontSize: 8,
      hit: { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    });
    const wallBase = textFeatureFromSurfaceHit({
      id: "t2",
      text: "HI",
      fontSize: 8,
      hit: { x: 45, y: 0, z: 15, nx: 0, ny: -1, nz: 0, onLid: false },
      model,
    });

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
    const lidBase = textFeatureFromSurfaceHit({
      id: "tf",
      text: "HI",
      fontSize: 8,
      hit: { x: 45, y: 25, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
    });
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
    const txt = textFeatureFromSurfaceHit({
      id: "t_long",
      text: "MORGANE",
      fontSize: 8,
      hit: { x: 50, y: 30, z: 28, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      rotation: 0,
      align: "center",
      mode: "engrave",
      font: "bold",
    });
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
    const small = textFeatureFromSurfaceHit({
      id: "t_s",
      text: "A\nB",
      fontSize: 5,
      hit: { x: 45, y: 30, z: 25, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      rotation: 0,
      align: "left",
    });
    const big = textFeatureFromSurfaceHit({
      id: "t_b",
      text: "A\nB",
      fontSize: 10,
      hit: { x: 45, y: 30, z: 25, nx: 0, ny: 0, nz: 1, onLid: true },
      model,
      rotation: 0,
      align: "right",
    });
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

  it("omits concentric guide sleeves under the lid when lidButtonSleeves is false", () => {
    const btn = {
      id: "btn_flat",
      kind: "lid-button" as const,
      x: 40,
      y: 35,
      shape: "round" as const,
      width: 6,
      height: 6,
      contactZ: 15,
    };
    const model: EnclosureModel = {
      width: 80,
      depth: 70,
      height: 30,
      wallThickness: 2.4,
      floorThickness: 2.4,
      cornerRadius: 4,
      hollow: true,
      lidClosure: "screws",
      lidThickness: 2.4,
      lidButtonSleeves: false,
      features: [btn],
    };
    const m = getLidButtonMetrics(btn, model);
    expect(m.sleeveH).toBe(0);
    const lid = buildLid(model, { thickness: 2.4 });
    const sleeveProbe = probeBox(1.0, 1.0, 40 + (m.sleeveInW + m.sleeveOutW) / 4, 70 - 35, 2.5, 0.8);
    const sleeveHit = lid.solid.intersect(sleeveProbe);
    try {
      expect(lid.solid.status()).toBe("NoError");
      expect(sleeveHit.volume()).toBeLessThan(0.01);
    } finally {
      sleeveHit.delete();
      sleeveProbe.delete();
      lid.solid.delete();
    }
  });
});
