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
import { getRibMoveAxis } from "../panels/elementsPanel";
import { dispatchProject, getLockedAutoDims } from "../state";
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

type SizeTextFormatter<K extends EnclosureFeature["kind"]> = (
  f: Extract<EnclosureFeature, { kind: K }>,
  fallback: string,
) => string;

const CUSTOM_SIZE_TEXT_FORMATTERS: { [K in EnclosureFeature["kind"]]: SizeTextFormatter<K> } = {
  hole: (f) => `Ø${f.diameter} mm`,
  standoff: (f) => `Ø${f.outerDiameter} / Ø${f.holeDiameter} × ${f.height} mm`,
  cutout: (f) => `${f.width}×${f.height} mm`,
  "lid-cutout": (f) => (f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`),
  "wall-cutout": (f) => (f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`),
  text: (f) => `${f.fontSize} mm`,
  svg: (f) => `${f.size} mm`,
  "lid-button": (_f, fallback) => fallback,
  "screen-clamp": (_f, fallback) => fallback,
  "sma-bracket": (_f, fallback) => fallback,
};

function formatCustomSizeText(f: EnclosureFeature, fallback: string): string {
  const format = CUSTOM_SIZE_TEXT_FORMATTERS[f.kind] as SizeTextFormatter<EnclosureFeature["kind"]>;
  return format(f, fallback);
}

function applyUvSize(
  f: Extract<EnclosureFeature, { kind: "text" | "svg" }>,
  _dim: SizeKey,
  value: number,
): EnclosureFeature {
  if (f.kind === "text") return { ...f, fontSize: r1(Math.max(3, Math.min(60, value))) };
  return { ...f, size: r1(Math.max(4, Math.min(120, value))) };
}

function clampUvCenter(val: number, half: number, span: number): number {
  return r1(Math.max(half, Math.min(Math.max(half, span - half), val)));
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
  if (f.face === "lid") {
    const map: Partial<Record<EdgeKey, EnclosureFeature>> = {
      minX: { ...f, u: clampUvCenter(d + hw, hw, model.width) },
      maxX: { ...f, u: clampUvCenter(model.width - d - hw, hw, model.width) },
      minY: { ...f, v: clampUvCenter(d + hh, hh, model.depth) },
      maxY: { ...f, v: clampUvCenter(model.depth - d - hh, hh, model.depth) },
    };
    return map[edge] ?? f;
  }
  const span = f.face === "front" || f.face === "back" ? model.width : model.depth;
  const map: Partial<Record<EdgeKey, EnclosureFeature>> = {
    minZ: { ...f, v: clampUvCenter(d + hh, hh, model.height) },
    maxZ: { ...f, v: clampUvCenter(model.height - d - hh, hh, model.height) },
    minX: { ...f, u: clampUvCenter(d + hw, hw, span) },
    minY: { ...f, u: clampUvCenter(d + hw, hw, span) },
    maxX: { ...f, u: clampUvCenter(span - d - hw, hw, span) },
    maxY: { ...f, u: clampUvCenter(span - d - hw, hw, span) },
  };
  return map[edge] ?? f;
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
      dispatchProject(upsertCustomFeature({ ...item, feature: nextFeat }, "Edit dimension"));
    },
    onEditSize: (dim, value) => {
      const nextFeat =
        clamped.kind === "text" || clamped.kind === "svg"
          ? applyUvSize(clamped, dim, value)
          : applyFeatureSizeWithLocks(clamped, dim, value, model, lockedDims);
      const sizeText = formatCustomSizeText(nextFeat, item.sizeText);
      dispatchProject(upsertCustomFeature({ ...item, feature: nextFeat, sizeText }, "Resize feature"));
    },
    onToggleLock: (key) => {
      const cur = new Set(item.lockedDims ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      const nextLocked = Array.from(cur);
      dispatchProject(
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
        dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Edit port dimension"));
      }
    },
    onEditSize: (dim, value) => {
      const nextFeat = applyFeatureSizeWithLocks(portFeat, dim, value, model, lockedDims);
      if (nextFeat.kind === "wall-cutout" || nextFeat.kind === "lid-cutout") {
        dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Resize auto port"));
      }
    },
    onToggleLock: (key) => {
      dispatchProject(toggleAutoElementLock(portFeat.id, key));
      onLockChanged();
    },
  };
}

const WALL_RIB_PREFIXES = ["rib_front_", "rib_back_", "rib_left_", "rib_right_"];

function getAutoHiddenEdges(id: string, axis: string): EdgeKey[] | undefined {
  if (WALL_RIB_PREFIXES.some((p) => id.startsWith(p))) return ["minZ", "maxZ"];
  if (!id.startsWith("rib_floor_") && !id.startsWith("div_")) return undefined;
  return axis === "x" ? ["minY", "maxY"] : axis === "y" ? ["minX", "maxX"] : undefined;
}

function dispatchAutoSizeEdit(
  el: BoxAutoElement,
  isDivider: boolean,
  patch: ReturnType<typeof computeAutoElementSizeWithLocks>,
): void {
  if (!patch) return;
  if (patch.positions) dispatchProject(moveAutoElement(patch.positions));
  if (el.id.startsWith("__foot_") && patch.patch.feetDiameter !== undefined) {
    dispatchProject(setAutoElementSizeOverride(el.id, patch.patch.feetDiameter));
  } else if (isDivider && patch.patch.dividerHeight !== undefined) {
    dispatchProject(setAutoElementSizeOverride(`${el.id}_h`, patch.patch.dividerHeight));
  } else if (isDivider && patch.patch.dividerThickness !== undefined) {
    dispatchProject(setAutoElementSizeOverride(`${el.id}_t`, patch.patch.dividerThickness));
  } else if (el.kind === "rib" && patch.patch.ribHeight !== undefined) {
    dispatchProject(setAutoElementSizeOverride(`${el.id}_h`, patch.patch.ribHeight));
  } else {
    dispatchProject(patchBoxConfig(`Resize ${el.kind}`, patch.patch));
  }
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
  const hiddenEdges = getAutoHiddenEdges(el.id, axis);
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
      dispatchProject(moveAutoElement(positions));
    },
    onEditSize: (dim, value) => {
      if (!sizeEditable) return;
      dispatchAutoSizeEdit(el, isDivider, computeAutoElementSizeWithLocks(el, axis, dim, value, model, lockedDims));
    },
    onToggleLock: (key) => {
      dispatchProject(toggleAutoElementLock(el.id, key));
      onLockChanged();
    },
  };
}

export interface DimensionGuidesLike {
  showEditableFeatureDimensions: (opts: {
    feature: EnclosureFeature;
    box: FeatureBox3D;
    lidOffset: { x: number; y: number };
    onEdit: (edge: EdgeKey, newDist: number) => void;
    onEditSize?: (dim: SizeKey, newValue: number) => void;
    lockedDims?: readonly string[];
    onToggleLock?: (key: string) => void;
    hiddenEdges?: readonly EdgeKey[];
    blockedSizes?: readonly SizeKey[];
    sizeOverride?: { width: number; height: number };
  }) => void;
}

/** Renders a `DimensionTarget` through the shared overlay guide renderer. */
export function showDimensionTarget(
  guides: DimensionGuidesLike,
  target: DimensionTarget,
  lidOffset: { x: number; y: number },
): void {
  guides.showEditableFeatureDimensions({
    feature: target.feature,
    box: target.box,
    lidOffset,
    onEdit: target.onEditEdge,
    onEditSize: target.onEditSize,
    lockedDims: target.lockedDims,
    onToggleLock: target.onToggleLock,
    hiddenEdges: target.hiddenEdges,
    blockedSizes: target.blockedSizes,
    sizeOverride: target.sizeOverride,
  });
}
