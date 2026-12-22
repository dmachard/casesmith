import { r1 } from "../math";
export {
  applyEdgeDistance,
  applyFeatureSize,
  applyFeatureSizeWithLocks,
  clampFeatureToBox,
  isEdgeEditBlocked,
  type EdgeKey,
  type SizeKey,
} from "./featureBounds";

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
