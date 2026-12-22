import * as THREE from "three";
import {
  featureFromSurfaceHit,
  svgFeatureFromSurfaceHit,
  textFeatureFromSurfaceHit,
} from "../../cad/enclosure/enclosure";
import type { SavedCustomItem } from "../../cad/project/project";
import { setAutoPortOverride, upsertCustomFeature } from "../../cad/project/projectStore";
import { actions } from "../actions";
import { customDiamRow, customRectRow, customTextRow } from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { renderBoxElements } from "../panels/elementsPanel";
import { cancelActiveTool, state } from "../state";
import type { EnclosureRaycaster, ViewportInteractionsDeps } from "./viewportInteractions";

function saveCustomItem(item: SavedCustomItem, isEditing: boolean): void {
  const lockedDims =
    isEditing && state.tool.mode === "placing" && state.tool.editing?.kind === "custom"
      ? state.tool.editing.backup.lockedDims
      : undefined;
  const saved = lockedDims && lockedDims.length > 0 ? { ...item, lockedDims } : item;
  actions.dispatchProject(upsertCustomFeature(saved, isEditing ? "Move custom feature" : "Add custom feature"));
}

function snapPlacementNormal(normal: THREE.Vector3, onLid: boolean, point?: THREE.Vector3): THREE.Vector3 {
  if (onLid && (state.model?.slopeAngleDeg ?? 0) <= 0.1) {
    return new THREE.Vector3(0, 0, 1);
  }
  if (!onLid && state.model?.profileShape === "cylinder" && Math.abs(normal.z) < 0.7) {
    return new THREE.Vector3(normal.x, normal.y, 0).normalize();
  }
  if (!onLid && Math.abs(normal.z) < 0.7) {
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
  return normal;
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
  let hw = 0;
  let hh = 0;
  const hasItem = state.tool.mode === "placing";
  if (hasItem && state.tool.mode === "placing") {
    const item = state.tool.item;
    const swapped = item.kind === "text" && (item.rotation === 90 || item.rotation === 270);
    hw = (swapped ? item.height : item.width) / 2;
    hh = (swapped ? item.width : item.height) / 2;
  }
  if (onLid || Math.abs(n.z) > 0.7) {
    const ox = onLid ? lidOffset.x : 0;
    const oy = onLid ? lidOffset.y : 0;
    if (hasItem) {
      out.x = clampItemSpan(out.x, hw, ox, width + ox);
      out.y = clampItemSpan(out.y, hh, oy, depth + oy);
    }
    out.x = snapToCenter(out.x, width / 2 + ox, bypass);
    out.y = snapToCenter(out.y, depth / 2 + oy, bypass);
  } else if (Math.abs(n.x) >= Math.abs(n.y)) {
    if (hasItem) {
      out.y = clampItemSpan(out.y, hw, 0, depth);
      out.z = clampItemSpan(out.z, hh, 0, height);
    }
    out.y = snapToCenter(out.y, depth / 2, bypass);
    out.z = snapToCenter(out.z, height / 2, bypass);
  } else {
    if (hasItem) {
      out.x = clampItemSpan(out.x, hw, 0, width);
      out.z = clampItemSpan(out.z, hh, 0, height);
    }
    out.x = snapToCenter(out.x, width / 2, bypass);
    out.z = snapToCenter(out.z, height / 2, bypass);
  }
  return out;
}

function clampPointToLockedDims(
  pt: THREE.Vector3,
  n: THREE.Vector3,
  onLid: boolean,
  lidOffset: { x: number; y: number },
): THREE.Vector3 {
  if (state.tool.mode !== "placing" || state.tool.editing?.kind !== "custom") return pt;
  const { feature: orig, lockedDims } = state.tool.editing.backup;
  if (!lockedDims || lockedDims.length === 0) return pt;
  const locked = new Set(lockedDims);
  const lockH = locked.has("minX") || locked.has("maxX");
  const lockV = locked.has("minY") || locked.has("maxY");
  const lockZ = locked.has("minZ") || locked.has("maxZ");
  const out = pt.clone();
  if (Math.abs(n.z) > 0.7) {
    const ox = onLid ? lidOffset.x : 0;
    const oy = onLid ? lidOffset.y : 0;
    const flatMirror = onLid && state.lidViewMode === "flat";
    if (lockH && "x" in orig) out.x = orig.x + ox;
    if (lockV && "y" in orig) out.y = flatMirror ? state.model.depth - orig.y : orig.y + oy;
  } else if (Math.abs(n.x) > 0.7) {
    if (lockV && "pos" in orig && orig.pos !== undefined) out.y = orig.pos;
    if (lockZ && "z" in orig && orig.z !== undefined) out.z = orig.z;
  } else {
    if (lockH && "pos" in orig && orig.pos !== undefined) out.x = orig.pos;
    if (lockZ && "z" in orig && orig.z !== undefined) out.z = orig.z;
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
  const n = snapPlacementNormal(res.normal, res.onLid, res.point);
  if (isBlockedCrossFaceMove(n, res.onLid, deps)) return;
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const pt = clampPointToLockedDims(
    snapPlacementPoint(res.point, n, res.onLid, lidOffset, e.altKey),
    n,
    res.onLid,
    lidOffset,
  );
  deps.placement.ghostGroup.visible = true;
  deps.placement.ghostGroup.position.copy(pt).addScaledVector(n, 0.25);
  // Align ghost top with +Z on the 4 vertical walls (and +Y on the lid) to match the 3D engraving exactly
  if (Math.abs(n.z) > 0.9) deps.placement.ghostGroup.up.set(0, 1, 0);
  else deps.placement.ghostGroup.up.set(0, 0, 1);
  deps.placement.ghostGroup.lookAt(pt.clone().add(n));
  deps.placement.updatePlacementDimensions(pt, n, res.onLid);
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
  const n = snapPlacementNormal(res.normal, res.onLid, res.point);
  if (isBlockedCrossFaceMove(n, res.onLid, deps)) return;
  const pt = clampPointToLockedDims(
    snapPlacementPoint(res.point, n, res.onLid, lidOffset, e.altKey),
    n,
    res.onLid,
    lidOffset,
  );
  const isFlatLid = res.onLid && state.lidViewMode === "flat";
  const hitData = {
    x: res.onLid ? pt.x - lidOffset.x : pt.x,
    y: isFlatLid ? state.model.depth - pt.y : res.onLid ? pt.y - lidOffset.y : pt.y,
    z: pt.z,
    nx: res.normal.x,
    ny: res.normal.y,
    nz: res.normal.z,
    onLid: res.onLid,
  };

  if (placingHole.kind === "text") {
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
  } else if (placingHole.kind === "standoff") {
    const side = placingHole.side;
    const sizeText = `Ø${placingHole.outerDiameter} / Ø${placingHole.holeDiameter} × ${placingHole.standoffHeight} mm`;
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
            x: Math.round(hitData.x * 10) / 10,
            y: Math.round(hitData.y * 10) / 10,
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
    } else if (Math.abs(hitData.nz) < 0.5) {
      const ref = featureFromSurfaceHit(id, placingHole.outerDiameter, hitData, state.model, placingHole.outerDiameter);
      if (ref.feature.kind === "wall-cutout") {
        saveCustomItem(
          {
            id,
            label: "Plot",
            sizeText,
            faceLabel: ref.faceLabel,
            feature: {
              id,
              kind: "standoff",
              x: Math.round(hitData.x * 10) / 10,
              y: Math.round(hitData.y * 10) / 10,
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
      }
    } else {
      saveCustomItem(
        {
          id,
          label: "Plot",
          sizeText,
          faceLabel: "Floor",
          feature: {
            id,
            kind: "standoff",
            x: Math.round(hitData.x * 10) / 10,
            y: Math.round(hitData.y * 10) / 10,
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
        ? {
            ...baseFeature,
            ...(mode ? { mode } : {}),
            ...(preservedSide ? { side: preservedSide } : {}),
          }
        : baseFeature.kind === "hole" || baseFeature.kind === "cutout"
          ? { ...baseFeature, ...(mode ? { mode } : {}) }
          : baseFeature;
    const depthSuffix = placingHole.depth ? ` × ${placingHole.depth}` : "";
    const sizeText =
      placingHole.shape === "rect" || placingHole.shape === "slot"
        ? `${placingHole.width}×${placingHole.height}${depthSuffix} mm`
        : `Ø${placingHole.width}${depthSuffix} mm`;
    saveCustomItem(
      {
        id,
        label: placingHole.label,
        sizeText,
        faceLabel: created.faceLabel,
        feature,
      },
      isEditingCustom,
    );
  }
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  cancelActiveTool({ restoreBackup: false });
  renderCustomHoles();
  deps.recomputeProposals(true);
}
