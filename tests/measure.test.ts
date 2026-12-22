import { describe, it, expect } from "vitest";
import {
  applyEdgeDistance,
  applyFeatureSize,
  computeEdgeDistances,
  findHoveredEdge,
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
});
