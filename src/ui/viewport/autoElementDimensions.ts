import * as THREE from "three";
import { isFootElementId, isHandleElementId } from "../../cad/enclosure/enclosureElements";
import type { BoxAutoElement, ScrewSize } from "../../cad/enclosure/enclosureTypes";
import type { EdgeKey, SizeKey } from "../../cad/enclosure/measure";
import { r1 } from "../../cad/math";
import type { FeatureBox3D } from "./placementOverlays";

export type AutoMoveAxis = "x" | "y" | "xy" | "xz" | "yz";
export interface AutoBoxDims {
  width: number;
  depth: number;
  height: number;
}

function clampCenter(val: number, half: number, span: number): number {
  const min = half;
  const max = Math.max(half, span - half);
  return r1(Math.max(min, Math.min(max, val)));
}

function isWallRibId(id: string): boolean {
  return (
    id.startsWith("rib_front_") ||
    id.startsWith("rib_back_") ||
    id.startsWith("rib_left_") ||
    id.startsWith("rib_right_")
  );
}

function isXzAutoElement(id: string, axis: AutoMoveAxis): boolean {
  if (id.startsWith("rib_front_") || id.startsWith("rib_back_")) return true;
  return axis === "x" && (isHandleElementId(id) || id === "lid_slide_lock");
}

function isYzAutoElement(id: string, axis: AutoMoveAxis): boolean {
  if (id.startsWith("rib_left_") || id.startsWith("rib_right_")) return true;
  return axis === "y" && id === "lid_slide_lock";
}

function resolveAutoElementPlane(el: BoxAutoElement, axis: AutoMoveAxis): "xz" | "yz" | "xy" {
  if (axis === "xz" || axis === "yz") return axis;
  if (isXzAutoElement(el.id, axis)) return "xz";
  if (isYzAutoElement(el.id, axis)) return "yz";
  return "xy";
}

function buildWallBox3D(el: BoxAutoElement, plane: "xz" | "yz", box: AutoBoxDims): FeatureBox3D {
  const { cx, cy, z0, w, d, h } = el.box;
  if (plane === "xz") {
    const isBack = cy > box.depth / 2;
    return {
      center: new THREE.Vector3(cx, isBack ? box.depth : 0, z0 + h / 2),
      normal: new THREE.Vector3(0, isBack ? 1 : -1, 0),
      w,
      h,
      isRound: false,
      onLid: false,
    };
  }
  const isRight = cx > box.width / 2;
  return {
    center: new THREE.Vector3(isRight ? box.width : 0, cy, z0 + h / 2),
    normal: new THREE.Vector3(isRight ? 1 : -1, 0, 0),
    w: d,
    h,
    isRound: false,
    onLid: false,
  };
}

/** Builds a face-aligned `FeatureBox3D` for rendering editable dimension guides on a selected auto element. */
export function buildAutoElementBox3D(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  box: AutoBoxDims,
  lidOffset: { x: number; y: number },
  lidTopZ: number,
): FeatureBox3D {
  const plane = resolveAutoElementPlane(el, axis);
  if (plane === "xz" || plane === "yz") return buildWallBox3D(el, plane, box);
  const { cx, cy, z0, w, d, h } = el.box;
  const onLid = Boolean(el.onLid);
  return {
    center: new THREE.Vector3(
      onLid ? cx + lidOffset.x : cx,
      onLid ? cy + lidOffset.y : cy,
      onLid ? lidTopZ : z0 + h / 2,
    ),
    normal: new THREE.Vector3(0, 0, 1),
    w,
    h: d,
    isRound: el.kind === "screw" || isFootElementId(el.id),
    onLid,
  };
}

function moveWallAxis(
  el: BoxAutoElement,
  isXz: boolean,
  edge: EdgeKey,
  d: number,
  box: AutoBoxDims,
): Record<string, number> | null {
  const { cx, cy, z0, w, d: elD, h } = el.box;
  const cz = r1(z0 + h / 2);
  const hh = h / 2;
  const fixedPos = r1(isXz ? cx : cy);
  if (edge === "minZ") return { [el.id]: fixedPos, [`${el.id}_z`]: clampCenter(d + hh, hh, box.height) };
  if (edge === "maxZ") return { [el.id]: fixedPos, [`${el.id}_z`]: clampCenter(box.height - d - hh, hh, box.height) };
  const half = (isXz ? w : elD) / 2;
  const span = isXz ? box.width : box.depth;
  const map: Partial<Record<EdgeKey, Record<string, number>>> = {
    [isXz ? "minX" : "minY"]: { [el.id]: clampCenter(d + half, half, span), [`${el.id}_z`]: cz },
    [isXz ? "maxX" : "maxY"]: { [el.id]: clampCenter(span - d - half, half, span), [`${el.id}_z`]: cz },
  };
  return map[edge] ?? null;
}

function moveXyAxis(el: BoxAutoElement, edge: EdgeKey, d: number, box: AutoBoxDims): Record<string, number> | null {
  const { cx, cy, w, d: elD } = el.box;
  const hw = w / 2;
  const hd = elD / 2;
  const map: Partial<Record<EdgeKey, Record<string, number>>> = {
    minX: { [`${el.id}_x`]: clampCenter(d + hw, hw, box.width), [`${el.id}_y`]: r1(cy) },
    maxX: { [`${el.id}_x`]: clampCenter(box.width - d - hw, hw, box.width), [`${el.id}_y`]: r1(cy) },
    minY: { [`${el.id}_x`]: r1(cx), [`${el.id}_y`]: clampCenter(d + hd, hd, box.depth) },
    maxY: { [`${el.id}_x`]: r1(cx), [`${el.id}_y`]: clampCenter(box.depth - d - hd, hd, box.depth) },
  };
  return map[edge] ?? null;
}

/** Computes a clamped `moveAutoElement` override map from an edge-distance edit, or `null` if the edge is fixed. */
export function computeAutoElementMove(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  edge: EdgeKey,
  dist: number,
  box: AutoBoxDims,
): Record<string, number> | null {
  const d = Math.max(0, dist);
  if (axis === "xz" || axis === "yz") return moveWallAxis(el, axis === "xz", edge, d, box);
  if (axis === "xy") return moveXyAxis(el, edge, d, box);
  const half = (axis === "x" ? el.box.w : el.box.d) / 2;
  const span = axis === "x" ? box.width : box.depth;
  const minEdge: EdgeKey = axis === "x" ? "minX" : "minY";
  const maxEdge: EdgeKey = axis === "x" ? "maxX" : "maxY";
  if (edge === minEdge) return { [el.id]: clampCenter(d + half, half, span) };
  if (edge === maxEdge) return { [el.id]: clampCenter(span - d - half, half, span) };
  return null;
}

/** Picks the auto element closest to `camPos` (so linked pairs always show dimensions on the frontmost face). */
export function pickClosestAutoElement(
  elements: readonly BoxAutoElement[],
  camPos: { x: number; y: number; z: number },
): BoxAutoElement | undefined {
  let best: BoxAutoElement | undefined;
  let bestDist = Infinity;
  for (const el of elements) {
    const dist = Math.hypot(el.box.cx - camPos.x, el.box.cy - camPos.y, el.box.z0 + el.box.h / 2 - camPos.z);
    if (dist < bestDist) {
      bestDist = dist;
      best = el;
    }
  }
  return best;
}

const WALL_VENT_IDS = new Set(["vent_front", "vent_back", "vent_left", "vent_right"]);
const ALL_VENT_IDS = new Set(["vent_lid", ...WALL_VENT_IDS]);

/** Returns which size badges (`width`/`height`/`diameter`) cannot be edited directly for this auto element. */
export function getBlockedAutoSizes(el: BoxAutoElement, axis: AutoMoveAxis): SizeKey[] {
  if (el.id.startsWith("div_")) return [];
  if (isWallRibId(el.id)) return [];
  if (el.id.startsWith("rib_floor_") || el.kind === "rib") {
    return axis === "x" ? ["height"] : axis === "y" ? ["width"] : ["width", "height"];
  }
  if (ALL_VENT_IDS.has(el.id)) return ["width"];
  if (!isResizableAutoElement(el)) return ["width", "height", "diameter"];
  return [];
}

type AutoElementSizePatch = {
  handleWidth?: number;
  handleHeight?: number;
  feetDiameter?: number;
  wallVentHeight?: number;
  lidVentLength?: number;
  screwSize?: ScrewSize;
  ribWidth?: number;
  ribHeight?: number;
  dividerThickness?: number;
  dividerHeight?: number;
};

/** Returns true if an auto element's size can be edited directly via `ProjectConfig`. */
export function isResizableAutoElement(el: BoxAutoElement): boolean {
  return (
    isHandleElementId(el.id) ||
    isFootElementId(el.id) ||
    el.kind === "screw" ||
    el.kind === "rib" ||
    el.id === "vent_lid" ||
    el.id === "vent_front" ||
    el.id === "vent_back" ||
    el.id === "vent_left" ||
    el.id === "vent_right"
  );
}

function nearestScrewSize(d: number): ScrewSize {
  if (d <= 1.85) return "M1.7";
  if (d <= 2.25) return "M2";
  if (d <= 2.75) return "M2.5";
  if (d <= 3.5) return "M3";
  return "M4";
}

type SizeResult = { patch: AutoElementSizePatch; positions?: Record<string, number> } | null;

function computeAnchoredCenter(
  minLocked: boolean,
  maxLocked: boolean,
  dMin: number,
  dMax: number,
  span: number,
  size: number,
): number | null {
  if (minLocked) return clampCenter(dMin + size / 2, size / 2, span);
  if (maxLocked) return clampCenter(span - dMax - size / 2, size / 2, span);
  return null;
}

function resizeHandleWidth(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  value: number,
  box: AutoBoxDims,
  locked: Set<string>,
): SizeResult {
  const isYz = axis === "yz";
  const minLocked = locked.has(isYz ? "minY" : "minX");
  const maxLocked = locked.has(isYz ? "maxY" : "maxX");
  if (minLocked && maxLocked) return null;
  const span = isYz ? box.depth : box.width;
  const center = isYz ? el.box.cy : el.box.cx;
  const curHalf = (isYz ? el.box.d : el.box.w) / 2;
  const dMin = Math.max(0, center - curHalf);
  const dMax = Math.max(0, span - (center + curHalf));
  const offset = minLocked ? dMin : maxLocked ? dMax : 0;
  const newW = r1(Math.max(10, Math.min(Math.min(80, r1(span - offset)), value)));
  const anchored = computeAnchoredCenter(minLocked, maxLocked, dMin, dMax, span, newW);
  if (anchored === null) return { patch: { handleWidth: newW } };
  return {
    patch: { handleWidth: newW },
    positions: { [el.id]: anchored, [`${el.id}_z`]: r1(el.box.z0 + el.box.h / 2) },
  };
}

function resizeHandleHeight(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  value: number,
  box: AutoBoxDims,
  locked: Set<string>,
): SizeResult {
  if (locked.has("minZ") && locked.has("maxZ")) return null;
  const dMin = Math.max(0, el.box.z0);
  const dMax = Math.max(0, box.height - (el.box.z0 + el.box.h));
  const avail = locked.has("minZ") ? box.height - dMin : locked.has("maxZ") ? box.height - dMax : box.height;
  const maxH = Math.max(5, Math.min(25, r1(avail)));
  const newH = r1(Math.max(5, Math.min(maxH, value)));
  const pos = r1(axis === "yz" ? el.box.cy : el.box.cx);
  if (locked.has("minZ")) {
    return {
      patch: { handleHeight: newH },
      positions: { [el.id]: pos, [`${el.id}_z`]: clampCenter(dMin + newH / 2, newH / 2, box.height) },
    };
  }
  if (locked.has("maxZ")) {
    return {
      patch: { handleHeight: newH },
      positions: { [el.id]: pos, [`${el.id}_z`]: clampCenter(box.height - dMax - newH / 2, newH / 2, box.height) },
    };
  }
  return { patch: { handleHeight: newH } };
}

function isXYLocked(locked: Set<string>): boolean {
  return (locked.has("minX") && locked.has("maxX")) || (locked.has("minY") && locked.has("maxY"));
}

function resizeVentElement(
  id: string,
  dim: SizeKey,
  value: number,
  box: AutoBoxDims,
  locked: Set<string>,
): SizeResult | undefined {
  if (id === "vent_lid") {
    if (dim !== "height" || (locked.has("minY") && locked.has("maxY"))) return null;
    const maxL = Math.max(6, Math.min(120, box.depth));
    return { patch: { lidVentLength: r1(Math.max(6, Math.min(maxL, value))) } };
  }
  if (WALL_VENT_IDS.has(id)) {
    if (dim !== "height" || (locked.has("minZ") && locked.has("maxZ"))) return null;
    const maxH = Math.max(4, Math.min(80, box.height));
    return { patch: { wallVentHeight: r1(Math.max(4, Math.min(maxH, value))) } };
  }
  return undefined;
}

function resizeRibOrDivider(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  dim: SizeKey,
  value: number,
  box: AutoBoxDims,
): SizeResult | undefined {
  if (el.id.startsWith("div_")) {
    const map: Partial<Record<SizeKey, SizeResult>> = {
      width: { patch: { dividerThickness: r1(Math.max(0.8, Math.min(4, value))) } },
      height: { patch: { dividerHeight: r1(Math.max(3, Math.min(box.height, value))) } },
    };
    return map[dim] ?? null;
  }
  if (el.kind === "rib") {
    if (isWallRibId(el.id) && dim === "height") {
      return { patch: { ribHeight: r1(Math.max(2, Math.min(box.height, value))) } };
    }
    const isThicknessDim = isWallRibId(el.id)
      ? dim === "width"
      : (axis === "x" && dim === "width") || (axis === "y" && dim === "height");
    return isThicknessDim ? { patch: { ribWidth: r1(Math.max(1, Math.min(8, value))) } } : null;
  }
  return undefined;
}

function resizeSimpleAutoElement(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  dim: SizeKey,
  value: number,
  box: AutoBoxDims,
  locked: Set<string>,
): SizeResult | undefined {
  if (isFootElementId(el.id)) {
    if (dim !== "diameter" || isXYLocked(locked)) return null;
    const maxD = Math.max(6, Math.min(25, box.width, box.depth));
    return { patch: { feetDiameter: r1(Math.max(6, Math.min(maxD, value))) } };
  }
  if (el.kind === "screw") {
    return dim === "diameter" && !isXYLocked(locked) ? { patch: { screwSize: nearestScrewSize(value) } } : null;
  }
  return resizeVentElement(el.id, dim, value, box, locked) ?? resizeRibOrDivider(el, axis, dim, value, box);
}

/** Resizes a handle, foot, vent, screw, or rib auto element while respecting locked edges. */
export function computeAutoElementSizeWithLocks(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  dim: SizeKey,
  value: number,
  box: AutoBoxDims,
  lockedDims?: readonly string[],
): SizeResult {
  const locked = new Set(lockedDims ?? []);
  const simple = resizeSimpleAutoElement(el, axis, dim, value, box, locked);
  if (simple !== undefined) return simple;
  if (!isHandleElementId(el.id)) return null;
  if (dim === "width") return resizeHandleWidth(el, axis, value, box, locked);
  if (dim === "height") return resizeHandleHeight(el, axis, value, box, locked);
  return null;
}
