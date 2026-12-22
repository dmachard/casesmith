import { type BoxAutoElement, type EnclosureFeature, type EnclosureModel } from "../../cad/enclosure/enclosure";
import { r1 } from "../../cad/math";
import {
  applyEdgeDistance,
  applyFeatureSizeWithLocks,
  clampFeatureToBox,
  isEdgeEditBlocked,
  type EdgeKey,
  type SizeKey,
} from "../../cad/enclosure/measure";
import type { SavedCustomItem } from "../../cad/project/project";
import {
  moveAutoElement,
  patchBoxConfig,
  setAutoElementSizeOverride,
  setAutoPortOverride,
  toggleAutoElementLock,
  upsertCustomFeature,
} from "../../cad/project/projectStore";
import { actions } from "../actions";
import { getRibMoveAxis } from "../panels/elementsPanel";
import { getLockedAutoDims } from "../state";
import {
  buildAutoElementBox3D,
  computeAutoElementMove,
  computeAutoElementSizeWithLocks,
  getBlockedAutoSizes,
  isResizableAutoElement,
} from "./autoElementDimensions";
import type { FeatureBox3D } from "./placementOverlays";

/** Single unified contract for rendering and editing 3D dimension badges on any enclosure element. */
export interface DimensionTarget {
  id: string;
  feature: EnclosureFeature;
  box: FeatureBox3D;
  lockedDims: readonly string[];
  hiddenEdges?: readonly EdgeKey[];
  blockedSizes?: readonly SizeKey[];
  sizeOverride?: { width: number; height: number };
  sizeEditable: boolean;
  onEditEdge: (edge: EdgeKey, dist: number) => void;
  onEditSize?: (dim: SizeKey, value: number) => void;
  onToggleLock: (key: string) => void;
}

function formatCustomSizeText(f: EnclosureFeature, fallback: string): string {
  if (f.kind === "hole") return `Ø${f.diameter} mm`;
  if (f.kind === "standoff") return `Ø${f.outerDiameter} / Ø${f.holeDiameter} × ${f.height} mm`;
  if (f.kind === "cutout") return `${f.width}×${f.height} mm`;
  if (f.kind === "lid-cutout" || f.kind === "wall-cutout") {
    return f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`;
  }
  if (f.kind === "text") return `${f.fontSize} mm`;
  if (f.kind === "svg") return `${f.size} mm`;
  return fallback;
}

function applyUvSize(
  f: Extract<EnclosureFeature, { kind: "text" | "svg" }>,
  _dim: SizeKey,
  value: number,
): EnclosureFeature {
  if (f.kind === "text") return { ...f, fontSize: r1(Math.max(3, Math.min(60, value))) };
  return { ...f, size: r1(Math.max(4, Math.min(120, value))) };
}

function applyUvEdgeDistance(
  f: Extract<EnclosureFeature, { kind: "text" | "svg" }>,
  edge: EdgeKey,
  dist: number,
  box: FeatureBox3D,
  model: EnclosureModel,
): EnclosureFeature {
  const d = Math.max(0, dist);
  const hw = box.w / 2;
  const hh = box.h / 2;
  const clamp = (val: number, half: number, span: number) =>
    r1(Math.max(half, Math.min(Math.max(half, span - half), val)));
  if (f.face === "lid") {
    if (edge === "minX") return { ...f, u: clamp(d + hw, hw, model.width) };
    if (edge === "maxX") return { ...f, u: clamp(model.width - d - hw, hw, model.width) };
    if (edge === "minY") return { ...f, v: clamp(d + hh, hh, model.depth) };
    if (edge === "maxY") return { ...f, v: clamp(model.depth - d - hh, hh, model.depth) };
    return f;
  }
  const span = f.face === "front" || f.face === "back" ? model.width : model.depth;
  if (edge === "minZ") return { ...f, v: clamp(d + hh, hh, model.height) };
  if (edge === "maxZ") return { ...f, v: clamp(model.height - d - hh, hh, model.height) };
  if (edge === "minX" || edge === "minY") return { ...f, u: clamp(d + hw, hw, span) };
  if (edge === "maxX" || edge === "maxY") return { ...f, u: clamp(span - d - hw, hw, span) };
  return f;
}

/** Builds a `DimensionTarget` for a user-placed custom feature (hole, rect, standoff, lid/wall cutout, text, svg). */
export function buildCustomDimensionTarget(
  item: SavedCustomItem,
  box: FeatureBox3D,
  model: EnclosureModel,
  onLockChanged: () => void,
): DimensionTarget {
  const clamped = clampFeatureToBox(item.feature, model);
  const lockedDims = item.lockedDims ?? [];
  return {
    id: item.id,
    feature: clamped,
    box,
    lockedDims,
    sizeEditable: true,
    onEditEdge: (edge, dist) => {
      if (isEdgeEditBlocked(edge, lockedDims)) return;
      const nextFeat =
        clamped.kind === "text" || clamped.kind === "svg"
          ? applyUvEdgeDistance(clamped, edge, dist, box, model)
          : applyEdgeDistance(clamped, edge, dist, model);
      actions.dispatchProject(upsertCustomFeature({ ...item, feature: nextFeat }, "Edit dimension"));
      actions.recomputeProposals(true);
    },
    onEditSize: (dim, value) => {
      const nextFeat =
        clamped.kind === "text" || clamped.kind === "svg"
          ? applyUvSize(clamped, dim, value)
          : applyFeatureSizeWithLocks(clamped, dim, value, model, lockedDims);
      const sizeText = formatCustomSizeText(nextFeat, item.sizeText);
      actions.dispatchProject(upsertCustomFeature({ ...item, feature: nextFeat, sizeText }, "Resize feature"));
      actions.recomputeProposals(true);
    },
    onToggleLock: (key) => {
      const cur = new Set(item.lockedDims ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      const nextLocked = Array.from(cur);
      actions.dispatchProject(
        upsertCustomFeature(
          { ...item, lockedDims: nextLocked.length > 0 ? nextLocked : undefined },
          "Toggle dimension lock",
        ),
      );
      onLockChanged();
    },
  };
}

/** Builds a `DimensionTarget` for an auto-generated wall or lid port cutout. */
export function buildAutoPortDimensionTarget(
  portFeat: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>,
  box: FeatureBox3D,
  model: EnclosureModel,
  onLockChanged: () => void,
): DimensionTarget {
  const lockedDims = getLockedAutoDims(portFeat.id) ?? [];
  return {
    id: portFeat.id,
    feature: portFeat,
    box,
    lockedDims,
    sizeEditable: true,
    onEditEdge: (edge, dist) => {
      if (isEdgeEditBlocked(edge, lockedDims)) return;
      const nextFeat = applyEdgeDistance(portFeat, edge, dist, model);
      if (nextFeat.kind === "wall-cutout" || nextFeat.kind === "lid-cutout") {
        actions.dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Edit port dimension"));
        actions.recomputeProposals(true);
      }
    },
    onEditSize: (dim, value) => {
      const nextFeat = applyFeatureSizeWithLocks(portFeat, dim, value, model, lockedDims);
      if (nextFeat.kind === "wall-cutout" || nextFeat.kind === "lid-cutout") {
        actions.dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Resize auto port"));
        actions.recomputeProposals(true);
      }
    },
    onToggleLock: (key) => {
      actions.dispatchProject(toggleAutoElementLock(portFeat.id, key));
      onLockChanged();
    },
  };
}

/** Builds a `DimensionTarget` for any auto-generated element (handles, vents, feet, screws, tabs, ribs, dividers). */
export function buildAutoElementDimensionTarget(
  el: BoxAutoElement,
  model: EnclosureModel,
  lidOffset: { x: number; y: number },
  lidTopZ: number,
  onLockChanged: () => void,
): DimensionTarget {
  const axis = getRibMoveAxis(el.id);
  const box = buildAutoElementBox3D(el, axis, model, lidOffset, lidTopZ);
  const lockedDims = getLockedAutoDims(el.id) ?? [];
  const sizeEditable = isResizableAutoElement(el);
  const blockedSizes = getBlockedAutoSizes(el, axis);
  const isSpanningBar = el.id.startsWith("rib_floor_") || el.id.startsWith("div_");
  const isWallRib =
    el.id.startsWith("rib_front_") ||
    el.id.startsWith("rib_back_") ||
    el.id.startsWith("rib_left_") ||
    el.id.startsWith("rib_right_");
  const hiddenEdges: EdgeKey[] | undefined = isWallRib
    ? ["minZ", "maxZ"]
    : isSpanningBar
      ? axis === "x"
        ? ["minY", "maxY"]
        : axis === "y"
          ? ["minX", "maxX"]
          : undefined
      : undefined;
  const isDivider = el.id.startsWith("div_");
  const sizeOverride = isDivider ? { width: axis === "y" ? el.box.d : el.box.w, height: el.box.h } : undefined;
  const feature: EnclosureFeature = {
    id: el.id,
    kind: "cutout",
    x: el.box.cx,
    y: el.box.cy,
    width: el.box.w,
    height: el.box.d,
  };
  return {
    id: el.id,
    feature,
    box,
    lockedDims,
    hiddenEdges,
    blockedSizes,
    sizeOverride,
    sizeEditable,
    onEditEdge: (edge, dist) => {
      if (isEdgeEditBlocked(edge, lockedDims)) return;
      const positions = computeAutoElementMove(el, axis, edge, dist, model);
      if (!positions) return;
      actions.dispatchProject(moveAutoElement(positions));
      actions.recomputeProposals(true);
    },
    onEditSize: (dim, value) => {
      if (!sizeEditable) return;
      const res = computeAutoElementSizeWithLocks(el, axis, dim, value, model, lockedDims);
      if (!res) return;
      if (res.positions) actions.dispatchProject(moveAutoElement(res.positions));
      if (el.id.startsWith("__foot_") && res.patch.feetDiameter !== undefined) {
        actions.dispatchProject(setAutoElementSizeOverride(el.id, res.patch.feetDiameter));
      } else if (isDivider && res.patch.dividerHeight !== undefined) {
        actions.dispatchProject(setAutoElementSizeOverride(`${el.id}_h`, res.patch.dividerHeight));
      } else if (isDivider && res.patch.dividerThickness !== undefined) {
        actions.dispatchProject(setAutoElementSizeOverride(`${el.id}_t`, res.patch.dividerThickness));
      } else {
        actions.dispatchProject(patchBoxConfig(`Resize ${el.kind}`, res.patch));
      }
      actions.recomputeProposals(true);
    },
    onToggleLock: (key) => {
      actions.dispatchProject(toggleAutoElementLock(el.id, key));
      onLockChanged();
    },
  };
}

export interface DimensionGuidesLike {
  showEditableFeatureDimensions: (
    f: EnclosureFeature,
    box: FeatureBox3D,
    lidOffset: { x: number; y: number },
    onEdit: (edge: EdgeKey, newDist: number) => void,
    onEditSize?: (dim: SizeKey, newValue: number) => void,
    lockedDims?: readonly string[],
    onToggleLock?: (key: string) => void,
    hiddenEdges?: readonly EdgeKey[],
    blockedSizes?: readonly SizeKey[],
    sizeOverride?: { width: number; height: number },
  ) => void;
}

/** Renders a `DimensionTarget` through the shared overlay guide renderer. */
export function showDimensionTarget(
  guides: DimensionGuidesLike,
  target: DimensionTarget,
  lidOffset: { x: number; y: number },
): void {
  guides.showEditableFeatureDimensions(
    target.feature,
    target.box,
    lidOffset,
    target.onEditEdge,
    target.onEditSize,
    target.lockedDims,
    target.onToggleLock,
    target.hiddenEdges,
    target.blockedSizes,
    target.sizeOverride,
  );
}
