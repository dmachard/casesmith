import * as THREE from "three";
import { isFootElementId, isHandleElementId, type BoxAutoElement } from "../../cad/enclosure/enclosure";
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

function resolveAutoElementPlane(el: BoxAutoElement, axis: AutoMoveAxis): "xz" | "yz" | "xy" {
  if (axis === "xz" || axis === "yz") return axis;
  const id = el.id;
  if (
    id.startsWith("rib_front_") ||
    id.startsWith("rib_back_") ||
    (isHandleElementId(id) && axis === "x") ||
    (id === "lid_slide_lock" && axis === "x")
  ) {
    return "xz";
  }
  if (id.startsWith("rib_left_") || id.startsWith("rib_right_") || (id === "lid_slide_lock" && axis === "y")) {
    return "yz";
  }
  return "xy";
}

/** Builds a face-aligned `FeatureBox3D` for rendering editable dimension guides on a selected auto element. */
export function buildAutoElementBox3D(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  box: AutoBoxDims,
  lidOffset: { x: number; y: number },
  lidTopZ: number,
): FeatureBox3D {
  const { cx, cy, z0, w, d, h } = el.box;
  const plane = resolveAutoElementPlane(el, axis);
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
  if (plane === "yz") {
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
  const onLid = Boolean(el.onLid);
  const isRound = el.kind === "screw" || isFootElementId(el.id);
  return {
    center: new THREE.Vector3(
      onLid ? cx + lidOffset.x : cx,
      onLid ? cy + lidOffset.y : cy,
      onLid ? lidTopZ : z0 + h / 2,
    ),
    normal: new THREE.Vector3(0, 0, 1),
    w,
    h: d,
    isRound,
    onLid,
  };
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
  const { cx, cy, z0, w, d: elD, h } = el.box;
  const cz = r1(z0 + h / 2);
  const hw = w / 2;
  const hd = elD / 2;
  const hh = h / 2;

  if (axis === "xz") {
    if (edge === "minX") return { [el.id]: clampCenter(d + hw, hw, box.width), [`${el.id}_z`]: cz };
    if (edge === "maxX") return { [el.id]: clampCenter(box.width - d - hw, hw, box.width), [`${el.id}_z`]: cz };
    if (edge === "minZ") return { [el.id]: r1(cx), [`${el.id}_z`]: clampCenter(d + hh, hh, box.height) };
    if (edge === "maxZ") return { [el.id]: r1(cx), [`${el.id}_z`]: clampCenter(box.height - d - hh, hh, box.height) };
    return null;
  }
  if (axis === "yz") {
    if (edge === "minY") return { [el.id]: clampCenter(d + hd, hd, box.depth), [`${el.id}_z`]: cz };
    if (edge === "maxY") return { [el.id]: clampCenter(box.depth - d - hd, hd, box.depth), [`${el.id}_z`]: cz };
    if (edge === "minZ") return { [el.id]: r1(cy), [`${el.id}_z`]: clampCenter(d + hh, hh, box.height) };
    if (edge === "maxZ") return { [el.id]: r1(cy), [`${el.id}_z`]: clampCenter(box.height - d - hh, hh, box.height) };
    return null;
  }
  if (axis === "xy") {
    if (edge === "minX") return { [`${el.id}_x`]: clampCenter(d + hw, hw, box.width), [`${el.id}_y`]: r1(cy) };
    if (edge === "maxX")
      return { [`${el.id}_x`]: clampCenter(box.width - d - hw, hw, box.width), [`${el.id}_y`]: r1(cy) };
    if (edge === "minY") return { [`${el.id}_x`]: r1(cx), [`${el.id}_y`]: clampCenter(d + hd, hd, box.depth) };
    if (edge === "maxY")
      return { [`${el.id}_x`]: r1(cx), [`${el.id}_y`]: clampCenter(box.depth - d - hd, hd, box.depth) };
    return null;
  }
  if (axis === "x") {
    if (edge === "minX") return { [el.id]: clampCenter(d + hw, hw, box.width) };
    if (edge === "maxX") return { [el.id]: clampCenter(box.width - d - hw, hw, box.width) };
    return null;
  }
  if (edge === "minY") return { [el.id]: clampCenter(d + hd, hd, box.depth) };
  if (edge === "maxY") return { [el.id]: clampCenter(box.depth - d - hd, hd, box.depth) };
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

/** Returns which size badges (`width`/`height`/`diameter`) cannot be edited directly for this auto element. */
export function getBlockedAutoSizes(el: BoxAutoElement, axis: AutoMoveAxis): SizeKey[] {
  if (el.id.startsWith("div_")) return [];
  if (isWallRibId(el.id)) return ["height"];
  if (el.id.startsWith("rib_floor_") || el.kind === "rib") {
    return axis === "x" ? ["height"] : axis === "y" ? ["width"] : ["width", "height"];
  }
  if (
    el.id === "vent_lid" ||
    el.id === "vent_front" ||
    el.id === "vent_back" ||
    el.id === "vent_left" ||
    el.id === "vent_right"
  ) {
    return ["width"];
  }
  if (!isResizableAutoElement(el)) return ["width", "height", "diameter"];
  return [];
}

import type { ScrewSize } from "../../cad/enclosure/enclosure";

export type AutoElementSizePatch = {
  handleWidth?: number;
  handleHeight?: number;
  feetDiameter?: number;
  wallVentHeight?: number;
  lidVentLength?: number;
  screwSize?: ScrewSize;
  ribWidth?: number;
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
  if (d <= 2.25) return "M2";
  if (d <= 2.75) return "M2.5";
  if (d <= 3.5) return "M3";
  return "M4";
}

/** Resizes a handle, foot, vent, screw, or rib auto element while respecting locked edges. */
export function computeAutoElementSizeWithLocks(
  el: BoxAutoElement,
  axis: AutoMoveAxis,
  dim: SizeKey,
  value: number,
  box: AutoBoxDims,
  lockedDims?: readonly string[],
): { patch: AutoElementSizePatch; positions?: Record<string, number> } | null {
  const locked = new Set(lockedDims ?? []);
  if (isFootElementId(el.id)) {
    if (dim !== "diameter") return null;
    if ((locked.has("minX") && locked.has("maxX")) || (locked.has("minY") && locked.has("maxY"))) return null;
    const maxD = Math.max(6, Math.min(25, box.width, box.depth));
    return { patch: { feetDiameter: r1(Math.max(6, Math.min(maxD, value))) } };
  }
  if (el.kind === "screw") {
    if (dim !== "diameter") return null;
    if ((locked.has("minX") && locked.has("maxX")) || (locked.has("minY") && locked.has("maxY"))) return null;
    return { patch: { screwSize: nearestScrewSize(value) } };
  }
  if (el.id === "vent_lid") {
    if (dim !== "height") return null;
    if (locked.has("minY") && locked.has("maxY")) return null;
    const maxL = Math.max(6, Math.min(120, box.depth));
    return { patch: { lidVentLength: r1(Math.max(6, Math.min(maxL, value))) } };
  }
  if (el.id === "vent_front" || el.id === "vent_back" || el.id === "vent_left" || el.id === "vent_right") {
    if (dim !== "height") return null;
    if (locked.has("minZ") && locked.has("maxZ")) return null;
    const maxH = Math.max(4, Math.min(80, box.height));
    return { patch: { wallVentHeight: r1(Math.max(4, Math.min(maxH, value))) } };
  }
  if (el.id.startsWith("div_")) {
    if (dim === "width") {
      return { patch: { dividerThickness: r1(Math.max(0.8, Math.min(4, value))) } };
    }
    if (dim === "height") {
      return { patch: { dividerHeight: r1(Math.max(3, Math.min(box.height, value))) } };
    }
    return null;
  }
  if (el.kind === "rib") {
    const isThicknessDim = isWallRibId(el.id)
      ? dim === "width"
      : (axis === "x" && dim === "width") || (axis === "y" && dim === "height");
    if (!isThicknessDim) return null;
    return { patch: { ribWidth: r1(Math.max(1, Math.min(8, value))) } };
  }
  if (!isHandleElementId(el.id)) return null;
  if (dim === "width") {
    const minKey = axis === "yz" ? "minY" : "minX";
    const maxKey = axis === "yz" ? "maxY" : "maxX";
    if (locked.has(minKey) && locked.has(maxKey)) return null;
    const span = axis === "yz" ? box.depth : box.width;
    const center = axis === "yz" ? el.box.cy : el.box.cx;
    const curHalf = (axis === "yz" ? el.box.d : el.box.w) / 2;
    const dMin = Math.max(0, center - curHalf);
    const dMax = Math.max(0, span - (center + curHalf));
    const avail = locked.has(minKey) ? span - dMin : locked.has(maxKey) ? span - dMax : span;
    const maxW = Math.max(10, Math.min(80, r1(avail)));
    const newW = r1(Math.max(10, Math.min(maxW, value)));
    const cz = r1(el.box.z0 + el.box.h / 2);
    if (locked.has(minKey)) {
      return {
        patch: { handleWidth: newW },
        positions: { [el.id]: clampCenter(dMin + newW / 2, newW / 2, span), [`${el.id}_z`]: cz },
      };
    }
    if (locked.has(maxKey)) {
      return {
        patch: { handleWidth: newW },
        positions: { [el.id]: clampCenter(span - dMax - newW / 2, newW / 2, span), [`${el.id}_z`]: cz },
      };
    }
    return { patch: { handleWidth: newW } };
  }
  if (dim === "height") {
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
  return null;
}
