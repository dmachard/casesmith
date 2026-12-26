import { r1 } from "../math";
import { type EnclosureFeature } from "./enclosureTypes";
import { type FeatureKind, isWallFace, isWallMountedFeature } from "./featureRegistry";
import { getScreenClampEarMargin } from "./screenClamp";
import { getSmaBracketVerticalSpan } from "./smaBracket";

export type EdgeKey = "minX" | "maxX" | "minY" | "maxY" | "minZ" | "maxZ";
export type SizeKey = "diameter" | "width" | "height";
type BoxDims = { width: number; depth: number; height: number };

const EDGE_KEYS: readonly EdgeKey[] = ["minX", "maxX", "minY", "maxY", "minZ", "maxZ"];
const OPPOSITE_EDGE: Record<EdgeKey, EdgeKey> = {
  minX: "maxX",
  maxX: "minX",
  minY: "maxY",
  maxY: "minY",
  minZ: "maxZ",
  maxZ: "minZ",
};

function clampCenter(val: number, half: number, span: number): number {
  const min = half;
  const max = Math.max(half, span - half);
  return r1(Math.max(min, Math.min(max, val)));
}

function isWallFeature(f: EnclosureFeature): boolean {
  return isWallMountedFeature(f);
}

function screenClampHalfDims(f: Extract<EnclosureFeature, { kind: "screen-clamp" }>): {
  hw: number;
  hh: number;
  swap: boolean;
} {
  const swap = Math.abs(f.rotation ?? 0) % 180 === 90;
  const earMargin = getScreenClampEarMargin(f.screwSize, Boolean(f.heatSetInserts), f.clearance);
  return {
    hw: (swap ? f.pcbHeight : f.pcbWidth) / 2 + earMargin,
    hh: (swap ? f.pcbWidth : f.pcbHeight) / 2,
    swap,
  };
}

function applyScreenClampEdge(
  f: Extract<EnclosureFeature, { kind: "screen-clamp" }>,
  edge: EdgeKey,
  d: number,
  box: BoxDims,
): EnclosureFeature {
  const { hw, hh } = screenClampHalfDims(f);
  if (f.face === "lid") {
    const moved = applyXyEdge({ x: f.u, y: f.v }, hw, hh, edge, d, box);
    return { ...f, u: moved.x, v: moved.y };
  }
  const moved = applyWallEdge({ pos: f.u, z: f.v }, wallSpan(f.face, box), hw, hh, edge, d, box);
  return { ...f, u: moved.pos, v: moved.z };
}

function resizeScreenClamp(
  f: Extract<EnclosureFeature, { kind: "screen-clamp" }>,
  dim: SizeKey,
  raw: number,
  box?: BoxDims,
): EnclosureFeature {
  if (dim === "diameter") return f;
  const { swap } = screenClampHalfDims(f);
  const editW = (dim === "width") !== swap;
  if (!box) return editW ? { ...f, pcbWidth: raw } : { ...f, pcbHeight: raw };
  const spanU = f.face === "lid" ? box.width : wallSpan(f.face, box);
  const spanV = f.face === "lid" ? box.depth : box.height;
  const v = r1(Math.min(raw, dim === "width" ? spanU : spanV));
  const next = editW ? { ...f, pcbWidth: v } : { ...f, pcbHeight: v };
  const nh = screenClampHalfDims(next);
  return { ...next, u: clampCenter(next.u, nh.hw, spanU), v: clampCenter(next.v, nh.hh, spanV) };
}

function wallSpan(face: string | undefined, box: BoxDims): number {
  return face === "front" || face === "back" ? box.width : box.depth;
}

function applyXyEdge<T extends { x: number; y: number }>(
  f: T,
  hw: number,
  hh: number,
  edge: EdgeKey,
  d: number,
  box: BoxDims,
): T {
  const patch: Partial<Record<EdgeKey, Partial<{ x: number; y: number }>>> = {
    minX: { x: clampCenter(d + hw, hw, box.width) },
    maxX: { x: clampCenter(box.width - d - hw, hw, box.width) },
    minY: { y: clampCenter(d + hh, hh, box.depth) },
    maxY: { y: clampCenter(box.depth - d - hh, hh, box.depth) },
  };
  return patch[edge] ? { ...f, ...patch[edge] } : f;
}

function applyWallEdge<T>(f: T, span: number, hw: number, hh: number, edge: EdgeKey, d: number, box: BoxDims): T {
  const patch: Partial<Record<EdgeKey, { pos?: number; z?: number }>> = {
    minZ: { z: clampCenter(d + hh, hh, box.height) },
    maxZ: { z: clampCenter(box.height - d - hh, hh, box.height) },
    minX: { pos: clampCenter(d + hw, hw, span) },
    minY: { pos: clampCenter(d + hw, hw, span) },
    maxX: { pos: clampCenter(span - d - hw, hw, span) },
    maxY: { pos: clampCenter(span - d - hw, hw, span) },
  };
  return patch[edge] ? { ...f, ...patch[edge] } : f;
}

function applySmaBracketEdge(
  f: Extract<EnclosureFeature, { kind: "sma-bracket" }>,
  edge: EdgeKey,
  d: number,
  box: BoxDims,
): EnclosureFeature {
  const { width, totalH } = getSmaBracketVerticalSpan(f);
  const span = wallSpan(f.face, box);
  const minV = Math.min(box.height, totalH);
  if (edge === "minX" || edge === "minY") return { ...f, u: clampCenter(d + width / 2, width / 2, span) };
  if (edge === "maxX" || edge === "maxY") return { ...f, u: clampCenter(span - d - width / 2, width / 2, span) };
  if (edge === "maxZ") return { ...f, v: r1(Math.max(minV, Math.min(box.height, box.height - d))) };
  if (edge === "minZ") return { ...f, v: r1(Math.max(minV, Math.min(box.height, d + totalH))) };
  return f;
}

interface FeatureBoundsHandler<K extends FeatureKind> {
  applyEdge(f: Extract<EnclosureFeature, { kind: K }>, edge: EdgeKey, d: number, box: BoxDims): EnclosureFeature;
  resize(f: Extract<EnclosureFeature, { kind: K }>, dim: SizeKey, raw: number, box?: BoxDims): EnclosureFeature;
  clamp(f: Extract<EnclosureFeature, { kind: K }>, box: BoxDims): EnclosureFeature;
  edgeDist(f: Extract<EnclosureFeature, { kind: K }>, edge: EdgeKey, box: BoxDims): number | null;
}

const noopHandler = <K extends FeatureKind>(): FeatureBoundsHandler<K> => ({
  applyEdge: (f) => f,
  resize: (f) => f,
  clamp: (f) => f,
  edgeDist: () => null,
});

const BOUNDS_HANDLERS: { [K in FeatureKind]: FeatureBoundsHandler<K> } = {
  hole: {
    applyEdge: (f, edge, d, box) => applyXyEdge(f, f.diameter / 2, f.diameter / 2, edge, d, box),
    resize: resizeHole,
    clamp: clampHoleToBox,
    edgeDist: (f, edge, box) => xyEdgeDist(f.x, f.y, f.diameter / 2, f.diameter / 2, edge, box),
  },
  cutout: {
    applyEdge: (f, edge, d, box) => applyXyEdge(f, f.width / 2, f.height / 2, edge, d, box),
    resize: resizeRectXy,
    clamp: (f, box) => clampXyRectToBox(f, false, box),
    edgeDist: (f, edge, box) => xyEdgeDist(f.x, f.y, f.width / 2, f.height / 2, edge, box),
  },
  "lid-cutout": {
    applyEdge: (f, edge, d, box) => applyXyEdge(f, f.width / 2, f.height / 2, edge, d, box),
    resize: (f, dim, raw, box) =>
      f.shape === "round" || dim === "diameter" ? resizeRoundXy(f, raw, box) : resizeRectXy(f, dim, raw, box),
    clamp: (f, box) => clampXyRectToBox(f, f.shape === "round", box),
    edgeDist: (f, edge, box) => xyEdgeDist(f.x, f.y, f.width / 2, f.height / 2, edge, box),
  },
  "lid-button": {
    applyEdge: (f, edge, d, box) => applyXyEdge(f, f.width / 2, f.height / 2, edge, d, box),
    resize: (f) => f,
    clamp: (f, box) => clampXyRectToBox(f, false, box),
    edgeDist: (f, edge, box) => xyEdgeDist(f.x, f.y, f.width / 2, f.height / 2, edge, box),
  },
  standoff: {
    applyEdge: (f, edge, d, box) => {
      const hr = f.outerDiameter / 2;
      return isWallFace(f.face)
        ? applyWallEdge(f, wallSpan(f.face, box), hr, hr, edge, d, box)
        : applyXyEdge(f, hr, hr, edge, d, box);
    },
    resize: resizeStandoff,
    clamp: clampStandoffToBox,
    edgeDist: (f, edge, box) => {
      const hr = f.outerDiameter / 2;
      if (!isWallFace(f.face)) return xyEdgeDist(f.x, f.y, hr, hr, edge, box);
      const span = wallSpan(f.face, box);
      return wallEdgeDist(f.pos ?? span / 2, f.z ?? box.height / 2, span, hr, hr, edge, box);
    },
  },
  "wall-cutout": {
    applyEdge: (f, edge, d, box) => applyWallEdge(f, wallSpan(f.wall, box), f.width / 2, f.height / 2, edge, d, box),
    resize: resizeWallCutout,
    clamp: clampWallCutoutToBox,
    edgeDist: (f, edge, box) => wallEdgeDist(f.pos, f.z, wallSpan(f.wall, box), f.width / 2, f.height / 2, edge, box),
  },
  "screen-clamp": {
    applyEdge: applyScreenClampEdge,
    resize: resizeScreenClamp,
    clamp: (f) => f,
    edgeDist: (f, edge, box) => {
      const { hw, hh } = screenClampHalfDims(f);
      return f.face === "lid"
        ? xyEdgeDist(f.u, f.v, hw, hh, edge, box)
        : wallEdgeDist(f.u, f.v, wallSpan(f.face, box), hw, hh, edge, box);
    },
  },
  "sma-bracket": {
    applyEdge: applySmaBracketEdge,
    resize: (f) => f,
    clamp: (f) => f,
    edgeDist: (f, edge, box) => {
      const { width, totalH, centerV } = getSmaBracketVerticalSpan(f);
      return wallEdgeDist(f.u, centerV, wallSpan(f.face, box), width / 2, totalH / 2, edge, box);
    },
  },
  text: noopHandler<"text">(),
  svg: noopHandler<"svg">(),
};

function getBoundsHandler(f: EnclosureFeature): FeatureBoundsHandler<FeatureKind> {
  return BOUNDS_HANDLERS[f.kind] as FeatureBoundsHandler<FeatureKind>;
}

/** Returns a cloned `EnclosureFeature` repositioned so its edge sits `dist` mm from the given box face edge (clamped inside the box). */
export function applyEdgeDistance(f: EnclosureFeature, edge: EdgeKey, dist: number, box: BoxDims): EnclosureFeature {
  return getBoundsHandler(f).applyEdge(f, edge, Math.max(0, dist), box);
}

function resizeRectXy<T extends { x: number; y: number; width: number; height: number }>(
  f: T,
  dim: SizeKey,
  raw: number,
  box?: BoxDims,
): T {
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

function resizeRoundXy<T extends { x: number; y: number; width: number; height: number }>(
  f: T,
  raw: number,
  box?: BoxDims,
): T {
  const v = box ? r1(Math.min(raw, Math.min(box.width, box.depth))) : raw;
  return box
    ? { ...f, width: v, height: v, x: clampCenter(f.x, v / 2, box.width), y: clampCenter(f.y, v / 2, box.depth) }
    : { ...f, width: v, height: v };
}

function resizeStandoff(
  f: Extract<EnclosureFeature, { kind: "standoff" }>,
  dim: SizeKey,
  raw: number,
  box?: BoxDims,
): EnclosureFeature {
  if (dim !== "diameter") return f;
  if (!box) return { ...f, outerDiameter: raw };
  if (isWallFace(f.face)) {
    const span = wallSpan(f.face, box);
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

function resizeWallCutout(
  f: Extract<EnclosureFeature, { kind: "wall-cutout" }>,
  dim: SizeKey,
  raw: number,
  box?: BoxDims,
): EnclosureFeature {
  if (!box) {
    if (f.shape === "round" || dim === "diameter") return { ...f, width: raw, height: raw };
    return dim === "width" ? { ...f, width: raw } : { ...f, height: raw };
  }
  const span = wallSpan(f.wall, box);
  if (f.shape === "round" || dim === "diameter") {
    const v = r1(Math.min(raw, Math.min(span, box.height)));
    return { ...f, width: v, height: v, pos: clampCenter(f.pos, v / 2, span), z: clampCenter(f.z, v / 2, box.height) };
  }
  if (dim === "width") {
    const v = r1(Math.min(raw, span));
    return { ...f, width: v, pos: clampCenter(f.pos, v / 2, span) };
  }
  const v = r1(Math.min(raw, box.height));
  return { ...f, height: v, z: clampCenter(f.z, v / 2, box.height) };
}

function resizeHole(
  f: Extract<EnclosureFeature, { kind: "hole" }>,
  dim: SizeKey,
  raw: number,
  box?: BoxDims,
): EnclosureFeature {
  if (dim !== "diameter") return f;
  if (!box) return { ...f, diameter: raw };
  const v = r1(Math.min(raw, Math.min(box.width, box.depth)));
  return { ...f, diameter: v, x: clampCenter(f.x, v / 2, box.width), y: clampCenter(f.y, v / 2, box.depth) };
}

/** Returns a cloned `EnclosureFeature` resized to `valueMm` (clamped to [1, face span] and kept inside bounds). */
export function applyFeatureSize(f: EnclosureFeature, dim: SizeKey, valueMm: number, box?: BoxDims): EnclosureFeature {
  return getBoundsHandler(f).resize(f, dim, Math.max(1, r1(valueMm)), box);
}

function clampRound(val: number, maxSpan: number): number {
  return r1(Math.max(1, Math.min(val, maxSpan)));
}

function clampStandoffToBox(f: Extract<EnclosureFeature, { kind: "standoff" }>, box: BoxDims): EnclosureFeature {
  if (isWallFace(f.face)) {
    const span = wallSpan(f.face, box);
    const d = clampRound(f.outerDiameter, Math.min(span, box.height));
    const rawPos = f.pos ?? span / 2;
    const rawZ = f.z ?? box.height / 2;
    const pos = clampCenter(rawPos, d / 2, span);
    const z = clampCenter(rawZ, d / 2, box.height);
    return d === f.outerDiameter && pos === rawPos && z === rawZ ? f : { ...f, outerDiameter: d, pos, z };
  }
  const d = clampRound(f.outerDiameter, Math.min(box.width, box.depth));
  const x = clampCenter(f.x, d / 2, box.width);
  const y = clampCenter(f.y, d / 2, box.depth);
  return d === f.outerDiameter && x === f.x && y === f.y ? f : { ...f, outerDiameter: d, x, y };
}

function clampXyRectToBox<T extends { x: number; y: number; width: number; height: number }>(
  f: T,
  isRound: boolean,
  box: BoxDims,
): T {
  const w = clampRound(f.width, isRound ? Math.min(box.width, box.depth) : box.width);
  const h = isRound ? w : clampRound(f.height, box.depth);
  const x = clampCenter(f.x, w / 2, box.width);
  const y = clampCenter(f.y, h / 2, box.depth);
  return w === f.width && h === f.height && x === f.x && y === f.y ? f : { ...f, width: w, height: h, x, y };
}

function clampWallCutoutToBox(f: Extract<EnclosureFeature, { kind: "wall-cutout" }>, box: BoxDims): EnclosureFeature {
  const span = wallSpan(f.wall, box);
  const isRound = f.shape === "round";
  const w = clampRound(f.width, isRound ? Math.min(span, box.height) : span);
  const h = isRound ? w : clampRound(f.height, box.height);
  const pos = clampCenter(f.pos, w / 2, span);
  const z = clampCenter(f.z, h / 2, box.height);
  return w === f.width && h === f.height && pos === f.pos && z === f.z ? f : { ...f, width: w, height: h, pos, z };
}

function clampHoleToBox(f: Extract<EnclosureFeature, { kind: "hole" }>, box: BoxDims): EnclosureFeature {
  const d = clampRound(f.diameter, Math.min(box.width, box.depth));
  const x = clampCenter(f.x, d / 2, box.width);
  const y = clampCenter(f.y, d / 2, box.depth);
  return d === f.diameter && x === f.x && y === f.y ? f : { ...f, diameter: d, x, y };
}

/** Clamps an existing feature's size and center inside the box face bounds; returns `f` unchanged if already valid. */
export function clampFeatureToBox(f: EnclosureFeature, box: BoxDims): EnclosureFeature {
  return getBoundsHandler(f).clamp(f, box);
}

function xyEdgeDist(x: number, y: number, hw: number, hh: number, edge: EdgeKey, box: BoxDims): number | null {
  const map: Partial<Record<EdgeKey, number>> = {
    minX: x - hw,
    maxX: box.width - (x + hw),
    minY: y - hh,
    maxY: box.depth - (y + hh),
  };
  return map[edge] ?? null;
}

function wallEdgeDist(
  pos: number,
  z: number,
  span: number,
  hw: number,
  hh: number,
  edge: EdgeKey,
  box: BoxDims,
): number | null {
  const map: Partial<Record<EdgeKey, number>> = {
    minZ: z - hh,
    maxZ: box.height - (z + hh),
    minX: pos - hw,
    minY: pos - hw,
    maxX: span - (pos + hw),
    maxY: span - (pos + hw),
  };
  return map[edge] ?? null;
}

function getFeatureEdgeDistance(f: EnclosureFeature, edge: EdgeKey, box: BoxDims): number | null {
  return getBoundsHandler(f).edgeDist(f, edge, box);
}

/** Returns true if editing `edge` would violate a lock on `edge` itself or its opposite edge on the same axis. */
export function isEdgeEditBlocked(edge: EdgeKey, lockedDims?: readonly string[]): boolean {
  if (!lockedDims || lockedDims.length === 0) return false;
  return lockedDims.includes(edge) || lockedDims.includes(OPPOSITE_EDGE[edge]);
}

function isAxisPairLocked(locked: Set<string>, axis: "X" | "Y" | "Z"): boolean {
  return locked.has(`min${axis}`) && locked.has(`max${axis}`);
}

function isSizeDimLocked(dim: SizeKey, onWall: boolean, locked: Set<string>): boolean {
  const bx = isAxisPairLocked(locked, "X");
  const by = isAxisPairLocked(locked, "Y");
  const bz = isAxisPairLocked(locked, "Z");
  if (dim === "width") return onWall ? bx || by : bx;
  if (dim === "height") return onWall ? bz : by;
  return onWall ? bx || by || bz : bx || by;
}

function edgeAxis(edge: EdgeKey): "x" | "y" | "z" {
  if (edge.endsWith("X")) return "x";
  return edge.endsWith("Y") ? "y" : "z";
}

function computeLockedMaxSize(f: EnclosureFeature, dim: SizeKey, onWall: boolean, box: BoxDims, locked: Set<string>) {
  const spanMap = { x: box.width, y: box.depth, z: box.height };
  let maxW = Infinity;
  let maxH = Infinity;
  for (const edge of EDGE_KEYS) {
    if (!locked.has(edge)) continue;
    const dist = getFeatureEdgeDistance(f, edge, box);
    if (dist === null) continue;
    const axis = edgeAxis(edge);
    const avail = Math.max(1, r1(spanMap[axis] - Math.max(0, dist)));
    if (axis === "z" || (!onWall && axis === "y")) maxH = Math.min(maxH, avail);
    else maxW = Math.min(maxW, avail);
  }
  return dim === "diameter" ? Math.min(maxW, maxH) : dim === "width" ? maxW : maxH;
}

/** Resizes `f` via `applyFeatureSize` while preserving locked edges and capping to remaining available space. */
export function applyFeatureSizeWithLocks(
  f: EnclosureFeature,
  dim: SizeKey,
  valueMm: number,
  box: BoxDims,
  lockedDims?: readonly string[],
): EnclosureFeature {
  if (!lockedDims || lockedDims.length === 0) return applyFeatureSize(f, dim, valueMm, box);
  const locked = new Set(lockedDims);
  const onWall = isWallFeature(f);
  if (isSizeDimLocked(dim, onWall, locked)) return f;
  const maxAllowed = computeLockedMaxSize(f, dim, onWall, box, locked);
  let next = applyFeatureSize(f, dim, Math.min(valueMm, maxAllowed), box);
  for (const edge of EDGE_KEYS) {
    if (!locked.has(edge)) continue;
    const origDist = getFeatureEdgeDistance(f, edge, box);
    if (origDist !== null) next = applyEdgeDistance(next, edge, Math.max(0, origDist), box);
  }
  return next;
}
