import * as THREE from "three";
import { featureFromSurfaceHit } from "../../cad/enclosure/enclosureMetrics";
import { commitSvgPlacement, commitTextPlacement } from "./commitAnnotations";
import { commitScreenClampPlacement, commitSmaBracketPlacement } from "./editPlacingItem";
import {
  clampPointToLockedDims,
  isBlockedCrossFaceMove,
  snapCylinderScreenClamp,
  snapPlacementNormal,
  snapPlacementPoint,
} from "./faceProjection";
export { snapToCenter } from "./faceProjection";
import type { SavedCustomItem } from "../../cad/project/project";
import { setAutoPortOverride, upsertCustomFeature } from "../../cad/project/projectStore";
import { customDiamRow, customRectRow, customScreenRow, customTextRow } from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { cancelActiveTool, dispatchProject, selectBoxElem, state, type PlacingItem } from "../state";
import type { EnclosureRaycaster, ViewportInteractionsDeps } from "./viewportInteractions";

function saveCustomItem(item: SavedCustomItem, isEditing: boolean): void {
  const lockedDims =
    isEditing && state.tool.mode === "placing" && state.tool.editing?.kind === "custom"
      ? state.tool.editing.backup.lockedDims
      : undefined;
  const saved = lockedDims && lockedDims.length > 0 ? { ...item, lockedDims } : item;
  dispatchProject(upsertCustomFeature(saved, isEditing ? "Move custom feature" : "Add custom feature"));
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
      : baseFeature.kind === "hole" || baseFeature.kind === "cutout" || baseFeature.kind === "wall-cutout"
        ? { ...baseFeature, ...(mode ? { mode } : {}) }
        : baseFeature;
  const depthSuffix = placingHole.depth ? ` × ${placingHole.depth}` : "";
  const sizeText =
    placingHole.shape === "rect" || placingHole.shape === "slot"
      ? `${placingHole.width}×${placingHole.height}${depthSuffix} mm`
      : `Ø${placingHole.width}${depthSuffix} mm`;
  saveCustomItem({ id, label: placingHole.label, sizeText, faceLabel: created.faceLabel, feature }, isEditingCustom);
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
    y: isFlatLid ? state.model.depth - (pt.y - lidOffset.y) : onLid ? pt.y - lidOffset.y : pt.y,
    z: pt.z,
    nx: normal.x,
    ny: normal.y,
    nz: normal.z,
    onLid,
  };
}

type PlacementHitData = { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean };

interface PlacementCommitContext {
  id: string;
  hitData: PlacementHitData;
  isEditingCustom: boolean;
  isFlatLid: boolean;
  angleDeg?: number;
}

type PlacementCommitHandler<K extends PlacingItem["kind"]> = (
  item: Extract<PlacingItem, { kind: K }>,
  ctx: PlacementCommitContext,
) => boolean;

const PLACEMENT_COMMITTERS: { [K in PlacingItem["kind"]]: PlacementCommitHandler<K> } = {
  text: (item, ctx) => commitTextPlacement(ctx.id, item, ctx.hitData, ctx.isEditingCustom, saveCustomItem),
  "screen-clamp": (item, ctx) =>
    commitScreenClampPlacement(ctx.id, item, ctx.hitData, ctx.isEditingCustom, saveCustomItem, ctx.angleDeg),
  "sma-bracket": (item, ctx) =>
    commitSmaBracketPlacement(ctx.id, item, ctx.hitData, ctx.isEditingCustom, saveCustomItem, ctx.angleDeg),
  standoff: (item, ctx) => {
    commitStandoffPlacement(ctx.id, item, ctx.hitData, ctx.isEditingCustom);
    return true;
  },
  svg: (item, ctx) => commitSvgPlacement(ctx.id, item, ctx.hitData, ctx.isEditingCustom, saveCustomItem),
  hole: (item, ctx) => {
    commitHolePlacement(ctx.id, item, ctx.hitData, ctx.isFlatLid, ctx.isEditingCustom);
    return true;
  },
};

function nextCustomHoleId(): string {
  const existing = new Set(state.doc.customHoles.map((h) => h.id));
  let id = `user_hole_${++state.customHoleSeq}`;
  while (existing.has(id)) id = `user_hole_${++state.customHoleSeq}`;
  return id;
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
  const id = isEditingCustom ? editing.backup.id : nextCustomHoleId();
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

  if (placingHole.kind === "hole" && editing?.kind === "autoPort") {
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
    selectBoxElem(autoId);
    dispatchProject(setAutoPortOverride(autoId, created.feature, "Move automatic port"));
    return;
  }

  const commit = PLACEMENT_COMMITTERS[placingHole.kind] as PlacementCommitHandler<PlacingItem["kind"]>;
  if (
    !commit(placingHole, {
      id,
      hitData,
      isEditingCustom,
      isFlatLid: res.onLid && state.lidViewMode === "flat",
      angleDeg,
    })
  ) {
    return;
  }
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customScreenRow.style.display = "none";
  cancelActiveTool({ restoreBackup: false });
  renderCustomHoles();
}
