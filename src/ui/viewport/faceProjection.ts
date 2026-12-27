import * as THREE from "three";
import { getScreenClampEarMargin } from "../../cad/enclosure/screenClamp";
import { state } from "../state";
import type { ViewportInteractionsDeps } from "./viewportInteractions";

function snapWallNormal(normal: THREE.Vector3, point?: THREE.Vector3): THREE.Vector3 {
  if (point && state.model) {
    const { width, depth, wallThickness } = state.model;
    if (point.x > wallThickness && point.x < width - wallThickness) {
      if (point.y < wallThickness * 0.6) return new THREE.Vector3(0, -1, 0);
      if (point.y > depth - wallThickness * 0.6) return new THREE.Vector3(0, 1, 0);
    }
  }
  return Math.abs(normal.x) >= Math.abs(normal.y)
    ? new THREE.Vector3(Math.sign(normal.x) || 1, 0, 0)
    : new THREE.Vector3(0, Math.sign(normal.y) || 1, 0);
}

export function snapPlacementNormal(normal: THREE.Vector3, onLid: boolean, point?: THREE.Vector3): THREE.Vector3 {
  if (onLid && (state.model?.slopeAngleDeg ?? 0) <= 0.1) return new THREE.Vector3(0, 0, 1);
  if (onLid || Math.abs(normal.z) >= 0.7) return normal;
  if (state.model?.profileShape === "cylinder") return new THREE.Vector3(normal.x, normal.y, 0).normalize();
  return snapWallNormal(normal, point);
}

export function snapToCenter(val: number, center: number, bypass = false): number {
  return !bypass && Math.abs(val - center) <= 2.0 ? Math.round(center * 10) / 10 : val;
}

function clampItemSpan(val: number, half: number, minEdge: number, maxEdge: number): number {
  const min = minEdge + half;
  const max = maxEdge - half;
  if (min >= max) return (minEdge + maxEdge) / 2;
  return Math.max(min, Math.min(max, val));
}

interface SnapPointPairOpts {
  valA: number;
  valB: number;
  halfA: number;
  halfB: number;
  minA: number;
  maxA: number;
  minB: number;
  maxB: number;
  hasItem: boolean;
  bypass: boolean;
}

function snapPointPair({
  valA,
  valB,
  halfA,
  halfB,
  minA,
  maxA,
  minB,
  maxB,
  hasItem,
  bypass,
}: SnapPointPairOpts): [number, number] {
  const a = hasItem ? clampItemSpan(valA, halfA, minA, maxA) : valA;
  const b = hasItem ? clampItemSpan(valB, halfB, minB, maxB) : valB;
  return [snapToCenter(a, (minA + maxA) / 2, bypass), snapToCenter(b, (minB + maxB) / 2, bypass)];
}

export function snapPlacementPoint(
  point: THREE.Vector3,
  n: THREE.Vector3,
  onLid: boolean,
  lidOffset: { x: number; y: number },
  bypass: boolean,
): THREE.Vector3 {
  if (!state.model) return point;
  const out = point.clone();
  const { width, depth, height } = state.model;
  const hasItem = state.tool.mode === "placing";
  let hw = 0;
  let hh = 0;
  if (hasItem && state.tool.mode === "placing") {
    const item = state.tool.item;
    const swapped = item.kind === "text" && (item.rotation === 90 || item.rotation === 270);
    const earMargin = item.kind === "screen-clamp" ? getScreenClampEarMargin(item.screwSize) : 0;
    hw = (swapped ? item.height : item.width) / 2 + earMargin;
    hh = item.kind === "sma-bracket" ? 0 : (swapped ? item.width : item.height) / 2;
  }
  if (onLid || Math.abs(n.z) > 0.7) {
    const ox = onLid ? lidOffset.x : 0;
    const oy = onLid ? lidOffset.y : 0;
    [out.x, out.y] = snapPointPair({
      valA: out.x,
      valB: out.y,
      halfA: hw,
      halfB: hh,
      minA: ox,
      maxA: width + ox,
      minB: oy,
      maxB: depth + oy,
      hasItem,
      bypass,
    });
  } else if (Math.abs(n.x) >= Math.abs(n.y)) {
    [out.y, out.z] = snapPointPair({
      valA: out.y,
      valB: out.z,
      halfA: hw,
      halfB: hh,
      minA: 0,
      maxA: depth,
      minB: 0,
      maxB: height,
      hasItem,
      bypass,
    });
  } else {
    [out.x, out.z] = snapPointPair({
      valA: out.x,
      valB: out.z,
      halfA: hw,
      halfB: hh,
      minA: 0,
      maxA: width,
      minB: 0,
      maxB: height,
      hasItem,
      bypass,
    });
  }
  return out;
}

function applyLockedWallCoord(
  out: THREE.Vector3,
  orig: Record<string, unknown>,
  lockHoriz: boolean,
  lockZ: boolean,
  isSide: boolean,
): void {
  if (lockHoriz && typeof orig.pos === "number") {
    if (isSide) out.y = orig.pos;
    else out.x = orig.pos;
  }
  if (lockZ && typeof orig.z === "number") out.z = orig.z;
}

function clampXyLockedPoint(
  out: THREE.Vector3,
  orig: Record<string, unknown>,
  onLid: boolean,
  lidOffset: { x: number; y: number },
  lockH: boolean,
  lockV: boolean,
): void {
  const ox = onLid ? lidOffset.x : 0;
  const oy = onLid ? lidOffset.y : 0;
  const flatMirror = onLid && state.lidViewMode === "flat";
  if (lockH && typeof orig.x === "number") out.x = orig.x + ox;
  if (lockV && typeof orig.y === "number") out.y = flatMirror ? state.model.depth - orig.y : orig.y + oy;
}

export function clampPointToLockedDims(
  pt: THREE.Vector3,
  n: THREE.Vector3,
  onLid: boolean,
  lidOffset: { x: number; y: number },
): THREE.Vector3 {
  if (state.tool.mode !== "placing" || state.tool.editing?.kind !== "custom") return pt;
  const { feature: orig, lockedDims } = state.tool.editing.backup;
  if (!lockedDims?.length) return pt;
  const locked = new Set(lockedDims);
  const lockH = locked.has("minX") || locked.has("maxX");
  const lockV = locked.has("minY") || locked.has("maxY");
  const out = pt.clone();
  const rec = orig as unknown as Record<string, unknown>;
  if (Math.abs(n.z) > 0.7) clampXyLockedPoint(out, rec, onLid, lidOffset, lockH, lockV);
  else {
    const isSide = Math.abs(n.x) > 0.7;
    applyLockedWallCoord(out, rec, isSide ? lockV : lockH, locked.has("minZ") || locked.has("maxZ"), isSide);
  }
  return out;
}

export function isBlockedCrossFaceMove(n: THREE.Vector3, onLid: boolean, deps: ViewportInteractionsDeps): boolean {
  if (state.tool.mode !== "placing" || state.tool.editing?.kind !== "custom") return false;
  const { feature: orig, lockedDims } = state.tool.editing.backup;
  if (!lockedDims || lockedDims.length === 0) return false;
  const origBox = deps.placement.getCustomFeatureBox3D?.(orig);
  if (!origBox) return false;
  return onLid !== origBox.onLid || n.dot(origBox.normal) < 0.7;
}

export function snapCylinderScreenClamp(
  pt: THREE.Vector3,
  normal: THREE.Vector3,
  onLid: boolean,
): {
  pt: THREE.Vector3;
  n: THREE.Vector3;
  angleDeg?: number;
} {
  if (
    onLid ||
    state.tool.mode !== "placing" ||
    state.tool.item.kind !== "screen-clamp" ||
    state.model?.profileShape !== "cylinder"
  ) {
    return { pt, n: normal };
  }
  const { width, depth } = state.model;
  const cx = width / 2;
  const cy = depth / 2;
  const R = Math.min(width, depth) / 2;
  const rawAngle = Math.atan2(pt.y - cy, pt.x - cx);
  const angleDeg = Math.round(((rawAngle * 180) / Math.PI) * 2) / 2;
  const rad = (angleDeg * Math.PI) / 180;
  const nx = Math.cos(rad);
  const ny = Math.sin(rad);
  const outPt = new THREE.Vector3(cx + nx * R, cy + ny * R, pt.z);
  return { pt: outPt, n: new THREE.Vector3(nx, ny, 0), angleDeg };
}
