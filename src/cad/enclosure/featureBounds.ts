import { r1 } from "../math";
import type { EnclosureFeature } from "./enclosureTypes";

export type EdgeKey = "minX" | "maxX" | "minY" | "maxY" | "minZ" | "maxZ";
export type SizeKey = "diameter" | "width" | "height";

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

function getFeatureEdgeDistance(
  f: EnclosureFeature,
  edge: EdgeKey,
  box: { width: number; depth: number; height: number },
): number | null {
  if (f.kind === "lid-cutout" || f.kind === "lid-button" || f.kind === "cutout") {
    if (edge === "minX") return f.x - f.width / 2;
    if (edge === "maxX") return box.width - (f.x + f.width / 2);
    if (edge === "minY") return f.y - f.height / 2;
    if (edge === "maxY") return box.depth - (f.y + f.height / 2);
    return null;
  }
  if (f.kind === "hole") {
    const hr = f.diameter / 2;
    if (edge === "minX") return f.x - hr;
    if (edge === "maxX") return box.width - (f.x + hr);
    if (edge === "minY") return f.y - hr;
    if (edge === "maxY") return box.depth - (f.y + hr);
    return null;
  }
  if (f.kind === "standoff") {
    const hr = f.outerDiameter / 2;
    const onWall = f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right";
    if (onWall) {
      const span = f.face === "front" || f.face === "back" ? box.width : box.depth;
      const pos = f.pos ?? span / 2;
      const z = f.z ?? box.height / 2;
      if (edge === "minZ") return z - hr;
      if (edge === "maxZ") return box.height - (z + hr);
      if (edge === "minX" || edge === "minY") return pos - hr;
      if (edge === "maxX" || edge === "maxY") return span - (pos + hr);
      return null;
    }
    if (edge === "minX") return f.x - hr;
    if (edge === "maxX") return box.width - (f.x + hr);
    if (edge === "minY") return f.y - hr;
    if (edge === "maxY") return box.depth - (f.y + hr);
    return null;
  }
  if (f.kind === "wall-cutout") {
    const hw = f.width / 2;
    const hh = f.height / 2;
    const span = f.wall === "front" || f.wall === "back" ? box.width : box.depth;
    if (edge === "minZ") return f.z - hh;
    if (edge === "maxZ") return box.height - (f.z + hh);
    if (edge === "minX" || edge === "minY") return f.pos - hw;
    if (edge === "maxX" || edge === "maxY") return span - (f.pos + hw);
  }
  return null;
}

const EDGE_KEYS: readonly EdgeKey[] = ["minX", "maxX", "minY", "maxY", "minZ", "maxZ"];

const OPPOSITE_EDGE: Record<EdgeKey, EdgeKey> = {
  minX: "maxX",
  maxX: "minX",
  minY: "maxY",
  maxY: "minY",
  minZ: "maxZ",
  maxZ: "minZ",
};

/** Returns true if editing `edge` would violate a lock on `edge` itself or its opposite edge on the same axis. */
export function isEdgeEditBlocked(edge: EdgeKey, lockedDims?: readonly string[]): boolean {
  if (!lockedDims || lockedDims.length === 0) return false;
  return lockedDims.includes(edge) || lockedDims.includes(OPPOSITE_EDGE[edge]);
}

/** Resizes `f` via `applyFeatureSize` while preserving locked edges and capping to remaining available space. */
export function applyFeatureSizeWithLocks(
  f: EnclosureFeature,
  dim: SizeKey,
  valueMm: number,
  box: { width: number; depth: number; height: number },
  lockedDims?: readonly string[],
): EnclosureFeature {
  if (!lockedDims || lockedDims.length === 0) return applyFeatureSize(f, dim, valueMm, box);
  const locked = new Set(lockedDims);
  const blockX = locked.has("minX") && locked.has("maxX");
  const blockY = locked.has("minY") && locked.has("maxY");
  const blockZ = locked.has("minZ") && locked.has("maxZ");
  const onWall =
    f.kind === "wall-cutout" ||
    (f.kind === "standoff" && (f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right"));
  if (dim === "width" && (onWall ? blockX || blockY : blockX)) return f;
  if (dim === "height" && (onWall ? blockZ : blockY)) return f;
  if (dim === "diameter" && (onWall ? blockX || blockY || blockZ : blockX || blockY)) return f;

  const spanOf = (axis: "x" | "y" | "z") => (axis === "x" ? box.width : axis === "y" ? box.depth : box.height);
  let maxW = Infinity;
  let maxH = Infinity;
  for (const edge of EDGE_KEYS) {
    if (!locked.has(edge)) continue;
    const dist = getFeatureEdgeDistance(f, edge, box);
    if (dist === null) continue;
    const axis = edge.endsWith("X") ? "x" : edge.endsWith("Y") ? "y" : "z";
    const avail = Math.max(1, r1(spanOf(axis) - Math.max(0, dist)));
    if (axis === "z" || (!onWall && axis === "y")) maxH = Math.min(maxH, avail);
    else maxW = Math.min(maxW, avail);
  }
  const cappedValue =
    dim === "diameter"
      ? Math.min(valueMm, maxW, maxH)
      : dim === "width"
        ? Math.min(valueMm, maxW)
        : Math.min(valueMm, maxH);

  let next = applyFeatureSize(f, dim, cappedValue, box);
  for (const edge of EDGE_KEYS) {
    if (!locked.has(edge)) continue;
    const origDist = getFeatureEdgeDistance(f, edge, box);
    if (origDist === null) continue;
    next = applyEdgeDistance(next, edge, Math.max(0, origDist), box);
  }
  return next;
}
