import { r1 } from "../math";
import type { EnclosureFeature } from "./enclosureTypes";

export type EdgeKey = "minX" | "maxX" | "minY" | "maxY" | "minZ" | "maxZ";
export type SizeKey = "diameter" | "width" | "height";

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface Distance3DResult {
  distance: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface EdgeDimensionsResult {
  axis1: { edgeCoord: number; dist: number; centered: boolean };
  axis2: { edgeCoord: number; dist: number; centered: boolean };
  plane: "lid" | "lr" | "fb";
}

export interface Segment3D {
  a: Point3D;
  b: Point3D;
}

/**
 * Snaps a 3D point to the nearest vertex or edge within a given radius (mm).
 * Vertices (exact corners) take priority, followed by orthogonal projection onto the nearest edge.
 */
export function snapPointToSegments(
  point: Point3D,
  segments: Segment3D[],
  maxSnapDist = 2.5,
): { point: Point3D; snapped: "vertex" | "edge" | "none" } {
  let bestVertex: Point3D | null = null;
  let bestVertexDist = maxSnapDist;
  let bestEdgePt: Point3D | null = null;
  let bestEdgeDist = maxSnapDist;

  for (const { a, b } of segments) {
    const da = Math.hypot(point.x - a.x, point.y - a.y, point.z - a.z);
    if (da < bestVertexDist) {
      bestVertexDist = da;
      bestVertex = a;
    }
    const db = Math.hypot(point.x - b.x, point.y - b.y, point.z - b.z);
    if (db < bestVertexDist) {
      bestVertexDist = db;
      bestVertex = b;
    }

    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * abx + (point.y - a.y) * aby + (point.z - a.z) * abz) / lenSq));
    const px = a.x + t * abx;
    const py = a.y + t * aby;
    const pz = a.z + t * abz;
    const dEdge = Math.hypot(point.x - px, point.y - py, point.z - pz);
    if (dEdge < bestEdgeDist) {
      bestEdgeDist = dEdge;
      bestEdgePt = { x: px, y: py, z: pz };
    }
  }

  if (bestVertex) return { point: bestVertex, snapped: "vertex" };
  if (bestEdgePt) return { point: bestEdgePt, snapped: "edge" };
  return { point, snapped: "none" };
}

export interface HoveredEdgeResult {
  a: Point3D;
  b: Point3D;
  length: number;
}

/**
 * Finds the full straight edge closest to a 3D point (within maxDist mm),
 * merging contiguous collinear sub-segments produced by tessellation.
 */
export function findHoveredEdge(point: Point3D, segments: Segment3D[], maxDist = 2.5): HoveredEdgeResult | null {
  let best: Segment3D | null = null;
  let bestDist = maxDist;

  for (const seg of segments) {
    const abx = seg.b.x - seg.a.x;
    const aby = seg.b.y - seg.a.y;
    const abz = seg.b.z - seg.a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 0.04) continue; // ignore micro-segments < 0.2 mm
    const t = Math.max(
      0,
      Math.min(1, ((point.x - seg.a.x) * abx + (point.y - seg.a.y) * aby + (point.z - seg.a.z) * abz) / lenSq),
    );
    const px = seg.a.x + t * abx;
    const py = seg.a.y + t * aby;
    const pz = seg.a.z + t * abz;
    const d = Math.hypot(point.x - px, point.y - py, point.z - pz);
    if (d < bestDist) {
      bestDist = d;
      best = seg;
    }
  }
  if (!best) return null;

  const baseLen = Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y, best.b.z - best.a.z);
  const dx = (best.b.x - best.a.x) / baseLen;
  const dy = (best.b.y - best.a.y) / baseLen;
  const dz = (best.b.z - best.a.z) / baseLen;

  // Group all collinear segments lying on the same 3D line
  const intervals: [number, number][] = [];
  for (const seg of segments) {
    const sx = seg.b.x - seg.a.x;
    const sy = seg.b.y - seg.a.y;
    const sz = seg.b.z - seg.a.z;
    const sLen = Math.hypot(sx, sy, sz);
    if (sLen < 0.05) continue;
    const dot = Math.abs((sx * dx + sy * dy + sz * dz) / sLen);
    if (dot < 0.999) continue;

    // Orthogonal distance from seg.a to the line (best.a, d)
    const vx = seg.a.x - best.a.x;
    const vy = seg.a.y - best.a.y;
    const vz = seg.a.z - best.a.z;
    const projA = vx * dx + vy * dy + vz * dz;
    const perpA = Math.hypot(vx - projA * dx, vy - projA * dy, vz - projA * dz);
    if (perpA > 0.08) continue;

    const projB = (seg.b.x - best.a.x) * dx + (seg.b.y - best.a.y) * dy + (seg.b.z - best.a.z) * dz;
    intervals.push([Math.min(projA, projB), Math.max(projA, projB)]);
  }

  intervals.sort((u, v) => u[0] - v[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1] + 0.15) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  // Return the continuous chain containing the hovered segment [0, baseLen]
  const chain = merged.find(([s, e]) => s <= 0.05 && e >= baseLen - 0.05) ?? [0, baseLen];
  const [minT, maxT] = chain;
  return {
    a: { x: best.a.x + dx * minT, y: best.a.y + dy * minT, z: best.a.z + dz * minT },
    b: { x: best.a.x + dx * maxT, y: best.a.y + dy * maxT, z: best.a.z + dz * maxT },
    length: r1(maxT - minT),
  };
}

/**
 * Measures the 3D Euclidean distance (and X/Y/Z deltas) between 2 points in millimeters.
 */
export function measureDistance3D(a: Point3D, b: Point3D): Distance3DResult {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const dz = Math.abs(b.z - a.z);
  return {
    distance: r1(Math.hypot(dx, dy, dz)),
    dx: r1(dx),
    dy: r1(dy),
    dz: r1(dz),
  };
}

/**
 * Computes distances to the 2 nearest edges of an enclosure face (plus centering detection < 1 mm).
 */
export function computeEdgeDistances(
  point: Point3D,
  normal: Point3D,
  onLid: boolean,
  box: { width: number; depth: number; height: number },
): EdgeDimensionsResult {
  if (onLid || (Math.abs(normal.z) > 0.7 && point.z > box.height * 0.5)) {
    const edgeX = point.x <= box.width - point.x ? 0 : box.width;
    const edgeY = point.y <= box.depth - point.y ? 0 : box.depth;
    return {
      plane: "lid",
      axis1: {
        edgeCoord: edgeX,
        dist: r1(Math.min(point.x, box.width - point.x)),
        centered: Math.abs(point.x - box.width / 2) < 1.0,
      },
      axis2: {
        edgeCoord: edgeY,
        dist: r1(Math.min(point.y, box.depth - point.y)),
        centered: Math.abs(point.y - box.depth / 2) < 1.0,
      },
    };
  }

  if (Math.abs(normal.x) >= Math.abs(normal.y)) {
    const edgeY = point.y <= box.depth - point.y ? 0 : box.depth;
    const edgeZ = point.z <= box.height - point.z ? 0 : box.height;
    return {
      plane: "lr",
      axis1: {
        edgeCoord: edgeY,
        dist: r1(Math.min(point.y, box.depth - point.y)),
        centered: Math.abs(point.y - box.depth / 2) < 1.0,
      },
      axis2: {
        edgeCoord: edgeZ,
        dist: r1(Math.min(point.z, box.height - point.z)),
        centered: Math.abs(point.z - box.height / 2) < 1.0,
      },
    };
  }

  const edgeX = point.x <= box.width - point.x ? 0 : box.width;
  const edgeZ = point.z <= box.height - point.z ? 0 : box.height;
  return {
    plane: "fb",
    axis1: {
      edgeCoord: edgeX,
      dist: r1(Math.min(point.x, box.width - point.x)),
      centered: Math.abs(point.x - box.width / 2) < 1.0,
    },
    axis2: {
      edgeCoord: edgeZ,
      dist: r1(Math.min(point.z, box.height - point.z)),
      centered: Math.abs(point.z - box.height / 2) < 1.0,
    },
  };
}

function clampCenter(val: number, half: number, span: number): number {
  const min = half;
  const max = Math.max(half, span - half);
  return r1(Math.max(min, Math.min(max, val)));
}

/** Returns a cloned `EnclosureFeature` repositioned so its edge sits `dist` mm from the given box face edge (clamped inside the box). */
export function applyEdgeDistance(
  f: EnclosureFeature,
  edge: EdgeKey,
  dist: number,
  box: { width: number; depth: number; height: number },
): EnclosureFeature {
  const d = Math.max(0, dist);
  if (f.kind === "lid-cutout" || f.kind === "lid-button" || f.kind === "cutout") {
    const hw = f.width / 2;
    const hh = f.height / 2;
    if (edge === "minX") return { ...f, x: clampCenter(d + hw, hw, box.width) };
    if (edge === "maxX") return { ...f, x: clampCenter(box.width - d - hw, hw, box.width) };
    if (edge === "minY") return { ...f, y: clampCenter(d + hh, hh, box.depth) };
    if (edge === "maxY") return { ...f, y: clampCenter(box.depth - d - hh, hh, box.depth) };
    return f;
  }
  if (f.kind === "hole") {
    const hr = f.diameter / 2;
    if (edge === "minX") return { ...f, x: clampCenter(d + hr, hr, box.width) };
    if (edge === "maxX") return { ...f, x: clampCenter(box.width - d - hr, hr, box.width) };
    if (edge === "minY") return { ...f, y: clampCenter(d + hr, hr, box.depth) };
    if (edge === "maxY") return { ...f, y: clampCenter(box.depth - d - hr, hr, box.depth) };
    return f;
  }
  if (f.kind === "standoff") {
    const hr = f.outerDiameter / 2;
    if (f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right") {
      if (edge === "minZ") return { ...f, z: clampCenter(d + hr, hr, box.height) };
      if (edge === "maxZ") return { ...f, z: clampCenter(box.height - d - hr, hr, box.height) };
      const span = f.face === "front" || f.face === "back" ? box.width : box.depth;
      if (edge === "minX" || edge === "minY") return { ...f, pos: clampCenter(d + hr, hr, span) };
      if (edge === "maxX" || edge === "maxY") return { ...f, pos: clampCenter(span - d - hr, hr, span) };
      return f;
    }
    if (edge === "minX") return { ...f, x: clampCenter(d + hr, hr, box.width) };
    if (edge === "maxX") return { ...f, x: clampCenter(box.width - d - hr, hr, box.width) };
    if (edge === "minY") return { ...f, y: clampCenter(d + hr, hr, box.depth) };
    if (edge === "maxY") return { ...f, y: clampCenter(box.depth - d - hr, hr, box.depth) };
    return f;
  }
  if (f.kind === "wall-cutout") {
    const hw = f.width / 2;
    const hh = f.height / 2;
    const span = f.wall === "front" || f.wall === "back" ? box.width : box.depth;
    if (edge === "minZ") return { ...f, z: clampCenter(d + hh, hh, box.height) };
    if (edge === "maxZ") return { ...f, z: clampCenter(box.height - d - hh, hh, box.height) };
    if (edge === "minX" || edge === "minY") return { ...f, pos: clampCenter(d + hw, hw, span) };
    if (edge === "maxX" || edge === "maxY") return { ...f, pos: clampCenter(span - d - hw, hw, span) };
  }
  return f;
}

/** Returns a cloned `EnclosureFeature` resized to `valueMm` (clamped to [1, face span] and kept inside bounds). */
export function applyFeatureSize(
  f: EnclosureFeature,
  dim: SizeKey,
  valueMm: number,
  box?: { width: number; depth: number; height: number },
): EnclosureFeature {
  const raw = Math.max(1, r1(valueMm));
  if (f.kind === "hole") {
    if (dim !== "diameter") return f;
    const v = box ? r1(Math.min(raw, Math.min(box.width, box.depth))) : raw;
    return box
      ? { ...f, diameter: v, x: clampCenter(f.x, v / 2, box.width), y: clampCenter(f.y, v / 2, box.depth) }
      : { ...f, diameter: v };
  }
  if (f.kind === "standoff") {
    if (dim !== "diameter") return f;
    const onWall = f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right";
    if (!box) return { ...f, outerDiameter: raw };
    if (onWall) {
      const span = f.face === "front" || f.face === "back" ? box.width : box.depth;
      const v = r1(Math.min(raw, Math.min(span, box.height)));
      return {
        ...f,
        outerDiameter: v,
        pos: clampCenter(f.pos ?? span / 2, v / 2, span),
        z: clampCenter(f.z ?? box.height / 2, v / 2, box.height),
      };
    }
    const v = r1(Math.min(raw, Math.min(box.width, box.depth)));
    return { ...f, outerDiameter: v, x: clampCenter(f.x, v / 2, box.width), y: clampCenter(f.y, v / 2, box.depth) };
  }
  if (f.kind === "cutout") {
    if (dim === "width") {
      const v = box ? r1(Math.min(raw, box.width)) : raw;
      return box ? { ...f, width: v, x: clampCenter(f.x, v / 2, box.width) } : { ...f, width: v };
    }
    if (dim === "height") {
      const v = box ? r1(Math.min(raw, box.depth)) : raw;
      return box ? { ...f, height: v, y: clampCenter(f.y, v / 2, box.depth) } : { ...f, height: v };
    }
    return f;
  }
  if (f.kind === "lid-cutout") {
    if (f.shape === "round" || dim === "diameter") {
      const v = box ? r1(Math.min(raw, Math.min(box.width, box.depth))) : raw;
      return box
        ? { ...f, width: v, height: v, x: clampCenter(f.x, v / 2, box.width), y: clampCenter(f.y, v / 2, box.depth) }
        : { ...f, width: v, height: v };
    }
    if (dim === "width") {
      const v = box ? r1(Math.min(raw, box.width)) : raw;
      return box ? { ...f, width: v, x: clampCenter(f.x, v / 2, box.width) } : { ...f, width: v };
    }
    if (dim === "height") {
      const v = box ? r1(Math.min(raw, box.depth)) : raw;
      return box ? { ...f, height: v, y: clampCenter(f.y, v / 2, box.depth) } : { ...f, height: v };
    }
  }
  if (f.kind === "wall-cutout") {
    const span = box ? (f.wall === "front" || f.wall === "back" ? box.width : box.depth) : Infinity;
    if (f.shape === "round" || dim === "diameter") {
      const v = box ? r1(Math.min(raw, Math.min(span, box.height))) : raw;
      return box
        ? { ...f, width: v, height: v, pos: clampCenter(f.pos, v / 2, span), z: clampCenter(f.z, v / 2, box.height) }
        : { ...f, width: v, height: v };
    }
    if (dim === "width") {
      const v = box ? r1(Math.min(raw, span)) : raw;
      return box ? { ...f, width: v, pos: clampCenter(f.pos, v / 2, span) } : { ...f, width: v };
    }
    if (dim === "height") {
      const v = box ? r1(Math.min(raw, box.height)) : raw;
      return box ? { ...f, height: v, z: clampCenter(f.z, v / 2, box.height) } : { ...f, height: v };
    }
  }
  return f;
}

/** Clamps an existing feature's size and center inside the box face bounds; returns `f` unchanged if already valid. */
export function clampFeatureToBox(
  f: EnclosureFeature,
  box: { width: number; depth: number; height: number },
): EnclosureFeature {
  if (f.kind === "hole") {
    const d = r1(Math.max(1, Math.min(f.diameter, Math.min(box.width, box.depth))));
    const x = clampCenter(f.x, d / 2, box.width);
    const y = clampCenter(f.y, d / 2, box.depth);
    return d === f.diameter && x === f.x && y === f.y ? f : { ...f, diameter: d, x, y };
  }
  if (f.kind === "standoff") {
    const onWall = f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right";
    if (onWall) {
      const span = f.face === "front" || f.face === "back" ? box.width : box.depth;
      const d = r1(Math.max(1, Math.min(f.outerDiameter, Math.min(span, box.height))));
      const rawPos = f.pos ?? span / 2;
      const rawZ = f.z ?? box.height / 2;
      const pos = clampCenter(rawPos, d / 2, span);
      const z = clampCenter(rawZ, d / 2, box.height);
      return d === f.outerDiameter && pos === rawPos && z === rawZ ? f : { ...f, outerDiameter: d, pos, z };
    }
    const d = r1(Math.max(1, Math.min(f.outerDiameter, Math.min(box.width, box.depth))));
    const x = clampCenter(f.x, d / 2, box.width);
    const y = clampCenter(f.y, d / 2, box.depth);
    return d === f.outerDiameter && x === f.x && y === f.y ? f : { ...f, outerDiameter: d, x, y };
  }
  if (f.kind === "cutout" || f.kind === "lid-cutout" || f.kind === "lid-button") {
    const isRound = f.kind === "lid-cutout" && f.shape === "round";
    const w = r1(Math.max(1, Math.min(f.width, isRound ? Math.min(box.width, box.depth) : box.width)));
    const h = isRound ? w : r1(Math.max(1, Math.min(f.height, box.depth)));
    const x = clampCenter(f.x, w / 2, box.width);
    const y = clampCenter(f.y, h / 2, box.depth);
    return w === f.width && h === f.height && x === f.x && y === f.y ? f : { ...f, width: w, height: h, x, y };
  }
  if (f.kind === "wall-cutout") {
    const span = f.wall === "front" || f.wall === "back" ? box.width : box.depth;
    const isRound = f.shape === "round";
    const w = r1(Math.max(1, Math.min(f.width, isRound ? Math.min(span, box.height) : span)));
    const h = isRound ? w : r1(Math.max(1, Math.min(f.height, box.height)));
    const pos = clampCenter(f.pos, w / 2, span);
    const z = clampCenter(f.z, h / 2, box.height);
    return w === f.width && h === f.height && pos === f.pos && z === f.z ? f : { ...f, width: w, height: h, pos, z };
  }
  return f;
}
