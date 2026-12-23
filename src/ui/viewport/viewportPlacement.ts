import * as THREE from "three";
import {
  featureFromSurfaceHit,
  getScreenClampEarMargin,
  screenClampFeatureFromSurfaceHit,
  svgFeatureFromSurfaceHit,
  textFeatureFromSurfaceHit,
} from "../../cad/enclosure/enclosure";
import type { SavedCustomItem } from "../../cad/project/project";
import { setAutoPortOverride, upsertCustomFeature } from "../../cad/project/projectStore";
import { actions } from "../actions";
import { customDiamRow, customRectRow, customScreenRow, customTextRow } from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { renderBoxElements } from "../panels/elementsPanel";
import { cancelActiveTool, state, type PlacingItem } from "../state";
import type { EnclosureRaycaster, ViewportInteractionsDeps } from "./viewportInteractions";

function saveCustomItem(item: SavedCustomItem, isEditing: boolean): void {
  const lockedDims =
    isEditing && state.tool.mode === "placing" && state.tool.editing?.kind === "custom"
      ? state.tool.editing.backup.lockedDims
      : undefined;
  const saved = lockedDims && lockedDims.length > 0 ? { ...item, lockedDims } : item;
  actions.dispatchProject(upsertCustomFeature(saved, isEditing ? "Move custom feature" : "Add custom feature"));
}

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

function snapPlacementNormal(normal: THREE.Vector3, onLid: boolean, point?: THREE.Vector3): THREE.Vector3 {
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

function snapPointPair(
  valA: number,
  valB: number,
  halfA: number,
  halfB: number,
  minA: number,
  maxA: number,
  minB: number,
  maxB: number,
  hasItem: boolean,
  bypass: boolean,
): [number, number] {
  const a = hasItem ? clampItemSpan(valA, halfA, minA, maxA) : valA;
  const b = hasItem ? clampItemSpan(valB, halfB, minB, maxB) : valB;
  return [snapToCenter(a, (minA + maxA) / 2, bypass), snapToCenter(b, (minB + maxB) / 2, bypass)];
}

function snapPlacementPoint(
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
    hh = (swapped ? item.width : item.height) / 2;
  }
  if (onLid || Math.abs(n.z) > 0.7) {
    const ox = onLid ? lidOffset.x : 0;
    const oy = onLid ? lidOffset.y : 0;
    [out.x, out.y] = snapPointPair(out.x, out.y, hw, hh, ox, width + ox, oy, depth + oy, hasItem, bypass);
  } else if (Math.abs(n.x) >= Math.abs(n.y)) {
    [out.y, out.z] = snapPointPair(out.y, out.z, hw, hh, 0, depth, 0, height, hasItem, bypass);
  } else {
    [out.x, out.z] = snapPointPair(out.x, out.z, hw, hh, 0, width, 0, height, hasItem, bypass);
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

function clampPointToLockedDims(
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

function isBlockedCrossFaceMove(n: THREE.Vector3, onLid: boolean, deps: ViewportInteractionsDeps): boolean {
  if (state.tool.mode !== "placing" || state.tool.editing?.kind !== "custom") return false;
  const { feature: orig, lockedDims } = state.tool.editing.backup;
  if (!lockedDims || lockedDims.length === 0) return false;
  const origBox = deps.placement.getCustomFeatureBox3D?.(orig);
  if (!origBox) return false;
  return onLid !== origBox.onLid || n.dot(origBox.normal) < 0.7;
}

function snapCylinderScreenClamp(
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

export function handlePlacementMove(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  const res = raycastEnclosure(e);
  if (!res) {
    deps.placement.hidePlacementGuides();
    return;
  }
  const rawN = snapPlacementNormal(res.normal, res.onLid, res.point);
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const rawPt = clampPointToLockedDims(
    snapPlacementPoint(res.point, rawN, res.onLid, lidOffset, e.altKey),
    rawN,
    res.onLid,
    lidOffset,
  );
  const { pt, n } = snapCylinderScreenClamp(rawPt, rawN, res.onLid);
  if (isBlockedCrossFaceMove(n, res.onLid, deps)) return;
  deps.placement.ghostGroup.visible = true;
  deps.placement.ghostGroup.position.copy(pt).addScaledVector(n, 0.25);
  // Align ghost top with +Z on the 4 vertical walls (and +Y on the lid) to match the 3D engraving exactly
  if (Math.abs(n.z) > 0.9) deps.placement.ghostGroup.up.set(0, 1, 0);
  else deps.placement.ghostGroup.up.set(0, 0, 1);
  deps.placement.ghostGroup.lookAt(pt.clone().add(n));
  deps.placement.updatePlacementDimensions(pt, n, res.onLid);
}

function commitStandoffPlacement(
  id: string,
  placingHole: Extract<typeof state.tool, { mode: "placing" }>["item"] & { kind: "standoff" },
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isEditingCustom: boolean,
): void {
  const side = placingHole.side;
  const sizeText = `Ø${placingHole.outerDiameter} / Ø${placingHole.holeDiameter} × ${placingHole.standoffHeight} mm`;
  const rx = Math.round(hitData.x * 10) / 10;
  const ry = Math.round(hitData.y * 10) / 10;
  if (hitData.onLid) {
    saveCustomItem(
      {
        id,
        label: "Plot",
        sizeText,
        faceLabel: "Lid",
        feature: {
          id,
          kind: "standoff",
          x: rx,
          y: ry,
          outerDiameter: placingHole.outerDiameter,
          holeDiameter: placingHole.holeDiameter,
          height: placingHole.standoffHeight,
          onLid: true,
          face: "lid",
          side,
        },
      },
      isEditingCustom,
    );
    return;
  }
  if (Math.abs(hitData.nz) < 0.5) {
    const ref = featureFromSurfaceHit(id, placingHole.outerDiameter, hitData, state.model, placingHole.outerDiameter);
    if (ref.feature.kind !== "wall-cutout") return;
    saveCustomItem(
      {
        id,
        label: "Plot",
        sizeText,
        faceLabel: ref.faceLabel,
        feature: {
          id,
          kind: "standoff",
          x: rx,
          y: ry,
          outerDiameter: placingHole.outerDiameter,
          holeDiameter: placingHole.holeDiameter,
          height: placingHole.standoffHeight,
          face: ref.feature.wall,
          side,
          pos: ref.feature.pos,
          z: ref.feature.z,
        },
      },
      isEditingCustom,
    );
    return;
  }
  saveCustomItem(
    {
      id,
      label: "Plot",
      sizeText,
      faceLabel: "Floor",
      feature: {
        id,
        kind: "standoff",
        x: rx,
        y: ry,
        outerDiameter: placingHole.outerDiameter,
        holeDiameter: placingHole.holeDiameter,
        height: placingHole.standoffHeight,
        face: "floor",
        side,
      },
    },
    isEditingCustom,
  );
}

function commitHolePlacement(
  id: string,
  placingHole: Extract<typeof state.tool, { mode: "placing" }>["item"] & { kind: "hole" },
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isFlatLid: boolean,
  isEditingCustom: boolean,
): void {
  const created = featureFromSurfaceHit(
    id,
    placingHole.width,
    hitData,
    state.model,
    placingHole.height,
    placingHole.shape,
    placingHole.depth,
  );
  const mode = placingHole.mode;
  const preservedSide = placingHole.side ?? (isFlatLid && mode && mode !== "cutout" ? "inner" : undefined);
  const baseFeature = created.feature;
  const feature =
    baseFeature.kind === "lid-cutout"
      ? { ...baseFeature, ...(mode ? { mode } : {}), ...(preservedSide ? { side: preservedSide } : {}) }
      : baseFeature.kind === "hole" || baseFeature.kind === "cutout"
        ? { ...baseFeature, ...(mode ? { mode } : {}) }
        : baseFeature;
  const depthSuffix = placingHole.depth ? ` × ${placingHole.depth}` : "";
  const sizeText =
    placingHole.shape === "rect" || placingHole.shape === "slot"
      ? `${placingHole.width}×${placingHole.height}${depthSuffix} mm`
      : `Ø${placingHole.width}${depthSuffix} mm`;
  saveCustomItem({ id, label: placingHole.label, sizeText, faceLabel: created.faceLabel, feature }, isEditingCustom);
}

function commitTextPlacement(
  id: string,
  placingHole: Extract<PlacingItem, { kind: "text" }>,
  hitData: Parameters<typeof textFeatureFromSurfaceHit>[3],
  isEditingCustom: boolean,
): void {
  const created = textFeatureFromSurfaceHit(
    id,
    placingHole.text,
    placingHole.fontSize,
    hitData,
    state.model,
    placingHole.rotation,
    placingHole.align,
    placingHole.mode,
    placingHole.font,
  );
  const rotSuffix = placingHole.rotation ? ` • ${placingHole.rotation}°` : "";
  const shortLabel = placingHole.text.replace(/\s+/g, " ").toUpperCase();
  saveCustomItem(
    {
      id,
      label: `"${shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel}"`,
      sizeText: `${placingHole.fontSize} mm${rotSuffix}`,
      faceLabel: created.faceLabel,
      feature: created.feature,
    },
    isEditingCustom,
  );
}

function buildPlacementHitData(
  pt: THREE.Vector3,
  normal: THREE.Vector3,
  onLid: boolean,
  lidOffset: { x: number; y: number },
) {
  const isFlatLid = onLid && state.lidViewMode === "flat";
  return {
    x: onLid ? pt.x - lidOffset.x : pt.x,
    y: isFlatLid ? state.model.depth - pt.y : onLid ? pt.y - lidOffset.y : pt.y,
    z: pt.z,
    nx: normal.x,
    ny: normal.y,
    nz: normal.z,
    onLid,
  };
}

function commitScreenClampPlacement(
  id: string,
  item: Extract<typeof state.tool, { mode: "placing" }>["item"] & { kind: "screen-clamp" },
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isEditingCustom: boolean,
  angleDeg?: number,
): void {
  const created = screenClampFeatureFromSurfaceHit(
    id,
    {
      windowWidth: item.windowWidth,
      windowHeight: item.windowHeight,
      pcbWidth: item.pcbWidth,
      pcbHeight: item.pcbHeight,
      pcbThickness: item.pcbThickness,
    },
    hitData,
    state.model,
  );
  saveCustomItem(
    {
      id,
      label: "Écran",
      sizeText: `${item.windowWidth}×${item.windowHeight} mm`,
      faceLabel: created.faceLabel,
      feature: {
        ...created.feature,
        pocketDepth: item.pocketDepth,
        lipWidth: item.lipWidth,
        screwCount: item.screwCount,
        screwSize: item.screwSize,
        windowRadius: item.windowRadius ?? 0,
        windowChamfer: item.windowChamfer ?? 0,
        ...(item.windowMarginLeft !== undefined ? { windowMarginLeft: item.windowMarginLeft } : {}),
        ...(item.windowMarginTop !== undefined ? { windowMarginTop: item.windowMarginTop } : {}),
        frameStyle: item.frameStyle ?? "full",
        rotation: item.rotation,
        ...(angleDeg !== undefined ? { angleDeg } : {}),
      },
    },
    isEditingCustom,
  );
}

export function handlePlacementCommit(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  if (state.tool.mode !== "placing") return;
  const { item: placingHole, editing } = state.tool;
  const res = raycastEnclosure(e);
  if (!res) return;

  const isEditingCustom = editing?.kind === "custom";
  const id = isEditingCustom ? editing.backup.id : `user_hole_${++state.customHoleSeq}`;
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const rawN = snapPlacementNormal(res.normal, res.onLid, res.point);
  const rawPt = clampPointToLockedDims(
    snapPlacementPoint(res.point, rawN, res.onLid, lidOffset, e.altKey),
    rawN,
    res.onLid,
    lidOffset,
  );
  const { pt, n, angleDeg } = snapCylinderScreenClamp(rawPt, rawN, res.onLid);
  if (isBlockedCrossFaceMove(n, res.onLid, deps)) return;
  const hitData = buildPlacementHitData(pt, n, res.onLid, lidOffset);

  if (placingHole.kind === "text") {
    commitTextPlacement(id, placingHole, hitData, isEditingCustom);
  } else if (placingHole.kind === "screen-clamp") {
    commitScreenClampPlacement(id, placingHole, hitData, isEditingCustom, angleDeg);
  } else if (placingHole.kind === "standoff") {
    commitStandoffPlacement(id, placingHole, hitData, isEditingCustom);
  } else if (placingHole.kind === "svg") {
    const created = svgFeatureFromSurfaceHit(
      id,
      placingHole.name,
      placingHole.polygons,
      placingHole.aspect,
      placingHole.fillRule,
      placingHole.size,
      placingHole.depth,
      hitData,
      state.model,
      placingHole.rotation,
      placingHole.mode,
    );
    const rotSuffix = placingHole.rotation ? ` • ${placingHole.rotation}°` : "";
    saveCustomItem(
      {
        id,
        label: placingHole.name,
        sizeText: `${placingHole.size} mm${rotSuffix}`,
        faceLabel: created.faceLabel,
        feature: created.feature,
      },
      isEditingCustom,
    );
  } else if (editing?.kind === "autoPort") {
    const autoId = editing.backup.id;
    const created = featureFromSurfaceHit(
      autoId,
      placingHole.width,
      hitData,
      state.model,
      placingHole.height,
      placingHole.shape,
    );
    cancelActiveTool({ restoreBackup: false });
    state.selectedBoxElemId = autoId;
    renderBoxElements();
    actions.dispatchProject(setAutoPortOverride(autoId, created.feature, "Move automatic port"));
    deps.recomputeProposals(true);
    return;
  } else {
    commitHolePlacement(id, placingHole, hitData, res.onLid && state.lidViewMode === "flat", isEditingCustom);
  }
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customScreenRow.style.display = "none";
  cancelActiveTool({ restoreBackup: false });
  renderCustomHoles();
  deps.recomputeProposals(true);
}
