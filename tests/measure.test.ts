import { describe, it, expect } from "vitest";
import {
  applyEdgeDistance,
  applyFeatureSize,
  applyFeatureSizeWithLocks,
  clampFeatureToBox,
  computeEdgeDistances,
  findHoveredEdge,
  isEdgeEditBlocked,
  measureDistance3D,
  snapPointToSegments,
} from "../src/cad/enclosure/measure";
import type { EnclosureFeature } from "../src/cad/enclosure/enclosureTypes";

describe("3D Measurement & Real-Time Dimensions", () => {
  it("computes exact 3D distance and X/Y/Z deltas between 2 points", () => {
    const res = measureDistance3D({ x: 10, y: 20, z: 5 }, { x: 13, y: 24, z: 5 });
    expect(res.distance).toBe(5);
    expect(res.dx).toBe(3);
    expect(res.dy).toBe(4);
    expect(res.dz).toBe(0);

    const diag = measureDistance3D({ x: 0, y: 0, z: 0 }, { x: 10, y: 10, z: 10 });
    expect(diag.distance).toBeCloseTo(17.3, 1);
  });

  it("computes distances to the 2 nearest edges and detects centering on the lid", () => {
    const box = { width: 100, depth: 50, height: 30 };

    const centered = computeEdgeDistances({ x: 50.2, y: 24.8, z: 30 }, { x: 0, y: 0, z: 1 }, true, box);
    expect(centered.plane).toBe("lid");
    expect(centered.axis1.centered).toBe(true);
    expect(centered.axis2.centered).toBe(true);

    const offCenter = computeEdgeDistances({ x: 12, y: 40, z: 30 }, { x: 0, y: 0, z: 1 }, true, box);
    expect(offCenter.axis1.dist).toBe(12);
    expect(offCenter.axis1.edgeCoord).toBe(0);
    expect(offCenter.axis2.dist).toBe(10);
    expect(offCenter.axis2.edgeCoord).toBe(50);
    expect(offCenter.axis1.centered).toBe(false);
  });

  it("computes edge distances on a side wall", () => {
    const box = { width: 100, depth: 50, height: 30 };
    const hit = computeEdgeDistances({ x: 100, y: 15, z: 22 }, { x: 1, y: 0, z: 0 }, false, box);
    expect(hit.plane).toBe("lr");
    expect(hit.axis1.dist).toBe(15);
    expect(hit.axis2.dist).toBe(8);
    expect(hit.axis2.edgeCoord).toBe(30);
  });

  it("snaps a point to a nearby vertex or edge (and stays free when far away)", () => {
    const segs = [{ a: { x: 0, y: 0, z: 0 }, b: { x: 50, y: 0, z: 0 } }];

    const nearCorner = snapPointToSegments({ x: 1.0, y: 1.0, z: 0 }, segs, 2.5);
    expect(nearCorner.snapped).toBe("vertex");
    expect(nearCorner.point).toEqual({ x: 0, y: 0, z: 0 });

    const nearEdge = snapPointToSegments({ x: 25, y: 1.2, z: 0.5 }, segs, 2.5);
    expect(nearEdge.snapped).toBe("edge");
    expect(nearEdge.point.x).toBeCloseTo(25, 3);
    expect(nearEdge.point.y).toBeCloseTo(0, 3);
    expect(nearEdge.point.z).toBeCloseTo(0, 3);

    const far = snapPointToSegments({ x: 25, y: 10, z: 0 }, segs, 2.5);
    expect(far.snapped).toBe("none");
    expect(far.point.y).toBe(10);
  });

  it("detects the hovered edge and merges contiguous collinear sub-segments into total length", () => {
    const segs = [
      // 30 mm edge split into 2 collinear segments (0..12 and 12..30)
      { a: { x: 0, y: 0, z: 5 }, b: { x: 12, y: 0, z: 5 } },
      { a: { x: 12, y: 0, z: 5 }, b: { x: 30, y: 0, z: 5 } },
      // Another collinear edge separated by a gap (40..50) -> must NOT merge
      { a: { x: 40, y: 0, z: 5 }, b: { x: 50, y: 0, z: 5 } },
    ];
    const edge = findHoveredEdge({ x: 8, y: 0.6, z: 5 }, segs, 2.5);
    expect(edge).not.toBeNull();
    expect(edge!.length).toBe(30);
    expect(edge!.a.x).toBeCloseTo(0, 3);
    expect(edge!.b.x).toBeCloseTo(30, 3);

    expect(findHoveredEdge({ x: 8, y: 10, z: 5 }, segs, 2.5)).toBeNull();
  });

  it("repositions a lid cutout, floor standoff, and wall cutout from an edge distance", () => {
    const box = { width: 100, depth: 60, height: 30 };
    const lidRect: EnclosureFeature = {
      id: "lc1",
      kind: "lid-cutout",
      x: 50,
      y: 30,
      width: 20,
      height: 10,
      shape: "rect",
    };
    const movedLeft = applyEdgeDistance(lidRect, "minX", 15, box) as typeof lidRect;
    expect(movedLeft.x).toBe(25); // 15 + 20/2
    const movedRight = applyEdgeDistance(lidRect, "maxX", 10, box) as typeof lidRect;
    expect(movedRight.x).toBe(80); // 100 - 10 - 10
    const movedFront = applyEdgeDistance(lidRect, "minY", 5, box) as typeof lidRect;
    expect(movedFront.y).toBe(10); // 5 + 10/2
    const movedBack = applyEdgeDistance(lidRect, "maxY", 8, box) as typeof lidRect;
    expect(movedBack.y).toBe(47); // 60 - 8 - 5

    const wallHole: EnclosureFeature = {
      id: "wc1",
      kind: "wall-cutout",
      wall: "right",
      pos: 30,
      z: 15,
      width: 12,
      height: 8,
      shape: "rect",
    };
    const movedWallTop = applyEdgeDistance(wallHole, "maxZ", 4, box) as typeof wallHole;
    expect(movedWallTop.z).toBe(22); // 30 - 4 - 4
    const movedWallBack = applyEdgeDistance(wallHole, "maxY", 6, box) as typeof wallHole;
    expect(movedWallBack.pos).toBe(48); // 60 - 6 - 6
  });

  it("resizes round holes, standoffs, and rectangular cutouts via applyFeatureSize", () => {
    const hole: EnclosureFeature = { id: "h1", kind: "hole", x: 20, y: 20, diameter: 8 };
    expect((applyFeatureSize(hole, "diameter", 12) as typeof hole).diameter).toBe(12);

    const standoff: EnclosureFeature = {
      id: "s1",
      kind: "standoff",
      x: 20,
      y: 20,
      outerDiameter: 6,
      holeDiameter: 2.2,
      height: 4,
    };
    expect((applyFeatureSize(standoff, "diameter", 8) as typeof standoff).outerDiameter).toBe(8);

    const lidRound: EnclosureFeature = {
      id: "lr1",
      kind: "lid-cutout",
      x: 20,
      y: 20,
      width: 10,
      height: 10,
      shape: "round",
    };
    const resizedRound = applyFeatureSize(lidRound, "diameter", 14) as typeof lidRound;
    expect(resizedRound.width).toBe(14);
    expect(resizedRound.height).toBe(14);

    const rect: EnclosureFeature = {
      id: "rc1",
      kind: "lid-cutout",
      x: 20,
      y: 20,
      width: 20,
      height: 12,
      shape: "rect",
    };
    expect((applyFeatureSize(rect, "width", 30) as typeof rect).width).toBe(30);
    expect((applyFeatureSize(rect, "height", 16) as typeof rect).height).toBe(16);
  });

  it("clamps edge distances inside the face bounds so elements never leave the box", () => {
    const box = { width: 80, depth: 60, height: 35 };
    const wallRect: EnclosureFeature = {
      id: "wc_guard",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 17.5,
      width: 12,
      height: 10,
      shape: "rect",
    };
    const overTop = applyEdgeDistance(wallRect, "maxZ", 200, box) as typeof wallRect;
    expect(overTop.z).toBe(5); // 0 + 10/2 (stays flush inside bottom edge, never negative!)
    const overBottom = applyEdgeDistance(wallRect, "minZ", 200, box) as typeof wallRect;
    expect(overBottom.z).toBe(30); // 35 - 10/2
    const overLeft = applyEdgeDistance(wallRect, "minX", 500, box) as typeof wallRect;
    expect(overLeft.pos).toBe(74); // 80 - 12/2

    const lidRect: EnclosureFeature = {
      id: "lc_guard",
      kind: "lid-cutout",
      x: 40,
      y: 30,
      width: 20,
      height: 10,
      shape: "rect",
    };
    const overRight = applyEdgeDistance(lidRect, "maxX", 500, box) as typeof lidRect;
    expect(overRight.x).toBe(10); // 20/2
    const overBack = applyEdgeDistance(lidRect, "maxY", 500, box) as typeof lidRect;
    expect(overBack.y).toBe(5); // 10/2
    const negDist = applyEdgeDistance(lidRect, "minX", -10, box) as typeof lidRect;
    expect(negDist.x).toBe(10); // clamped to 0 + 20/2
  });

  it("clamps resized width, height, and diameter to fit inside the box face", () => {
    const box = { width: 80, depth: 60, height: 35, wallThickness: 2.4 };
    const lidRect: EnclosureFeature = {
      id: "lc_big",
      kind: "lid-cutout",
      x: 10,
      y: 10,
      width: 20,
      height: 12,
      shape: "rect",
    };
    const bigW = applyFeatureSize(lidRect, "width", 500, box) as typeof lidRect;
    expect(bigW.width).toBeCloseTo(box.width, 1);
    expect(bigW.x).toBeCloseTo(box.width / 2, 1);

    const bigH = applyFeatureSize(lidRect, "height", 500, box) as typeof lidRect;
    expect(bigH.height).toBeCloseTo(box.depth, 1);
    expect(bigH.y).toBeCloseTo(box.depth / 2, 1);

    const wallRect: EnclosureFeature = {
      id: "wc_big",
      kind: "wall-cutout",
      wall: "right",
      pos: 5,
      z: 5,
      width: 10,
      height: 10,
      shape: "rect",
    };
    const bigWallH = applyFeatureSize(wallRect, "height", 999, box) as typeof wallRect;
    expect(bigWallH.height).toBeCloseTo(box.height, 1);
    expect(bigWallH.z).toBeCloseTo(box.height / 2, 1);

    const roundHole: EnclosureFeature = { id: "h_big", kind: "hole", x: 5, y: 5, diameter: 6 };
    const bigD = applyFeatureSize(roundHole, "diameter", 999, box) as typeof roundHole;
    expect(bigD.diameter).toBeCloseTo(Math.min(box.width, box.depth), 1);
    expect(bigD.x).toBeGreaterThanOrEqual(bigD.diameter / 2);
  });

  it("clamps existing out-of-bounds features inside the box without changing in-bounds ones", () => {
    const box = { width: 80, depth: 60, height: 35 };

    // Screenshot bug: H=35 on height=35 box with bottom=3 => z=20.5 poked 3 mm out the top
    const overflowWall: EnclosureFeature = {
      id: "wc_overflow",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 20.5,
      width: 10,
      height: 35,
      shape: "rect",
    };
    const fixedWall = clampFeatureToBox(overflowWall, box) as typeof overflowWall;
    expect(fixedWall.height).toBe(35);
    expect(fixedWall.z).toBe(17.5);
    expect(fixedWall.pos).toBe(40);

    // Oversized wall cutout on side wall
    const bigSide: EnclosureFeature = {
      id: "wc_side",
      kind: "wall-cutout",
      wall: "right",
      pos: 5,
      z: 50,
      width: 90,
      height: 50,
      shape: "rect",
    };
    const fixedSide = clampFeatureToBox(bigSide, box) as typeof bigSide;
    expect(fixedSide.width).toBe(60);
    expect(fixedSide.height).toBe(35);
    expect(fixedSide.pos).toBe(30);
    expect(fixedSide.z).toBe(17.5);

    // Hole / lid cutout / standoff
    const outHole: EnclosureFeature = { id: "h_out", kind: "hole", x: 1, y: 59, diameter: 10 };
    const fixedHole = clampFeatureToBox(outHole, box) as typeof outHole;
    expect(fixedHole.x).toBe(5);
    expect(fixedHole.y).toBe(55);

    const outLid: EnclosureFeature = {
      id: "lc_out",
      kind: "lid-cutout",
      x: 78,
      y: 2,
      width: 20,
      height: 10,
      shape: "rect",
    };
    const fixedLid = clampFeatureToBox(outLid, box) as typeof outLid;
    expect(fixedLid.x).toBe(70);
    expect(fixedLid.y).toBe(5);

    const outStandoff: EnclosureFeature = {
      id: "st_out",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 8,
      holeDiameter: 3,
      height: 6,
      face: "front",
      pos: 2,
      z: 34,
    };
    const fixedStandoff = clampFeatureToBox(outStandoff, box) as typeof outStandoff;
    expect(fixedStandoff.pos).toBe(4);
    expect(fixedStandoff.z).toBe(31);

    // In-bounds feature returns equivalent unchanged object
    const valid: EnclosureFeature = {
      id: "wc_ok",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 17.5,
      width: 12,
      height: 10,
      shape: "rect",
    };
    expect(clampFeatureToBox(valid, box)).toBe(valid);
  });

  it("preserves locked edge distances when resizing a feature (diameter, width, height)", () => {
    const box = { width: 80, depth: 60, height: 35 };

    // Screenshot case: wall standoff with top edge (maxZ) locked at 14.3 mm
    const standoff: EnclosureFeature = {
      id: "st_lock",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 6.5,
      holeDiameter: 3,
      height: 6,
      face: "front",
      side: "outer",
      pos: 40,
      z: 35 - 14.3 - 6.5 / 2, // 17.45 => top = 20.7, maxZ = 14.3
    };
    const grown = applyFeatureSizeWithLocks(standoff, "diameter", 10.5, box, ["maxZ"]) as typeof standoff;
    expect(grown.outerDiameter).toBe(10.5);
    expect(Math.abs(box.height - (grown.z! + grown.outerDiameter / 2) - 14.3)).toBeLessThanOrEqual(0.06);

    const grownExact = applyFeatureSizeWithLocks(standoff, "diameter", 10, box, ["maxZ"]) as typeof standoff;
    expect(grownExact.outerDiameter).toBe(10);
    expect(box.height - (grownExact.z! + grownExact.outerDiameter / 2)).toBeCloseTo(14.3, 1);

    // Lid rect with minX locked at 8 mm, grow width 10 -> 20 => left edge stays 8 mm
    const lidRect: EnclosureFeature = {
      id: "lc_lock",
      kind: "lid-cutout",
      x: 13,
      y: 25,
      width: 10,
      height: 10,
      shape: "rect",
    };
    const wider = applyFeatureSizeWithLocks(lidRect, "width", 20, box, ["minX"]) as typeof lidRect;
    expect(wider.width).toBe(20);
    expect(wider.x - wider.width / 2).toBeCloseTo(8, 1);

    // Lid rect with maxY locked at 10 mm, grow height 10 -> 16 => back edge stays 10 mm
    const taller = applyFeatureSizeWithLocks(lidRect, "height", 16, box, ["maxY"]) as typeof lidRect;
    expect(taller.height).toBe(16);
    expect(box.depth - (taller.y + taller.height / 2)).toBeCloseTo(box.depth - 30, 1);

    // Wall rect with minZ locked at 5 mm, grow height 10 -> 18 => bottom edge stays 5 mm
    const wallRect: EnclosureFeature = {
      id: "wc_lock",
      kind: "wall-cutout",
      wall: "front",
      pos: 40,
      z: 10,
      width: 12,
      height: 10,
      shape: "rect",
    };
    const tallerWall = applyFeatureSizeWithLocks(wallRect, "height", 18, box, ["minZ"]) as typeof wallRect;
    expect(tallerWall.height).toBe(18);
    expect(tallerWall.z - tallerWall.height / 2).toBeCloseTo(5, 1);
  });

  it("blocks editing an opposite edge or resizing an axis when constrained by locked edges", () => {
    const box = { width: 80, depth: 60, height: 35 };
    // Screenshot case: 20 mm (maxX) and 10 mm (maxZ) locked => editing 50 mm (minX) or 15 mm (minZ) must be blocked
    expect(isEdgeEditBlocked("minX", ["maxX", "maxZ"])).toBe(true);
    expect(isEdgeEditBlocked("minZ", ["maxX", "maxZ"])).toBe(true);
    expect(isEdgeEditBlocked("minY", ["maxX", "maxZ"])).toBe(false);
    expect(isEdgeEditBlocked("maxX", undefined)).toBe(false);

    // Resizing a feature when both opposite edges on that axis are locked is a no-op
    const standoff: EnclosureFeature = {
      id: "st_both",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 10,
      holeDiameter: 3,
      height: 6,
      face: "front",
      side: "outer",
      pos: 55,
      z: 20,
    };
    expect(applyFeatureSizeWithLocks(standoff, "diameter", 14, box, ["minX", "maxX"])).toBe(standoff);
    expect(applyFeatureSizeWithLocks(standoff, "diameter", 14, box, ["minZ", "maxZ"])).toBe(standoff);

    const lidRect: EnclosureFeature = {
      id: "lc_both",
      kind: "lid-cutout",
      x: 40,
      y: 30,
      width: 20,
      height: 10,
      shape: "rect",
    };
    expect(applyFeatureSizeWithLocks(lidRect, "width", 30, box, ["minX", "maxX"])).toBe(lidRect);
    expect(applyFeatureSizeWithLocks(lidRect, "height", 20, box, ["minY", "maxY"])).toBe(lidRect);
    // Perpendicular axis lock still allows resizing width
    expect((applyFeatureSizeWithLocks(lidRect, "width", 30, box, ["minY", "maxY"]) as typeof lidRect).width).toBe(30);
  });

  it("caps resized diameter/width/height to remaining space when one edge is locked", () => {
    const box = { width: 80, depth: 60, height: 35 };
    // Screenshot case: maxZ locked at 10 mm and maxX locked at 37 mm on an 80x35 wall
    // => remaining vertical space = 35 - 10 = 25 mm, horizontal = 80 - 37 = 43 mm
    // => diameter must cap at min(25, 43) = 25 mm and NEVER break maxZ or maxX
    const standoff: EnclosureFeature = {
      id: "st_cap",
      kind: "standoff",
      x: 0,
      y: 0,
      outerDiameter: 10,
      holeDiameter: 3,
      height: 6,
      face: "front",
      side: "outer",
      pos: 80 - 37 - 5, // 38 => maxX = 37
      z: 35 - 10 - 5, // 20 => maxZ = 10
    };
    const capped = applyFeatureSizeWithLocks(standoff, "diameter", 50, box, ["maxZ", "maxX"]) as typeof standoff;
    expect(capped.outerDiameter).toBe(25);
    expect(box.height - (capped.z! + capped.outerDiameter / 2)).toBeCloseTo(10, 1);
    expect(box.width - (capped.pos! + capped.outerDiameter / 2)).toBeCloseTo(37, 1);

    // Same for rect width with maxX locked at 37 mm on width=80 => caps at 43 mm
    const wallRect: EnclosureFeature = {
      id: "wc_cap",
      kind: "wall-cutout",
      wall: "front",
      pos: 38,
      z: 17.5,
      width: 10,
      height: 10,
      shape: "rect",
    };
    const cappedW = applyFeatureSizeWithLocks(wallRect, "width", 70, box, ["maxX"]) as typeof wallRect;
    expect(cappedW.width).toBe(43);
    expect(box.width - (cappedW.pos + cappedW.width / 2)).toBeCloseTo(37, 1);
  });
});
