import { svgFeatureFromSurfaceHit, textFeatureFromSurfaceHit } from "../../cad/enclosure/enclosure";
import { overlapsFaceOpening } from "../../cad/enclosure/faceOpenings";
import type { SavedCustomItem } from "../../cad/project/project";
import { state, type PlacingItem } from "../state";

type SaveCustomItemFn = (item: SavedCustomItem, isEditing: boolean) => void;

export function commitTextPlacement(
  id: string,
  placingHole: Extract<PlacingItem, { kind: "text" }>,
  hitData: Parameters<typeof textFeatureFromSurfaceHit>[3],
  isEditingCustom: boolean,
  saveCustomItem: SaveCustomItemFn,
): boolean {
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
  if (
    overlapsFaceOpening(
      created.feature.face,
      created.feature.u,
      created.feature.v,
      placingHole.width / 2,
      placingHole.height / 2,
      state.model,
    )
  ) {
    return false;
  }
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
  return true;
}

export function commitSvgPlacement(
  id: string,
  item: Extract<PlacingItem, { kind: "svg" }>,
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isEditingCustom: boolean,
  saveCustomItem: SaveCustomItemFn,
): boolean {
  const created = svgFeatureFromSurfaceHit(
    id,
    item.name,
    item.polygons,
    item.aspect,
    item.fillRule,
    item.size,
    item.depth,
    hitData,
    state.model,
    item.rotation,
    item.mode,
  );
  if (
    overlapsFaceOpening(
      created.feature.face,
      created.feature.u,
      created.feature.v,
      item.width / 2,
      item.height / 2,
      state.model,
    )
  ) {
    return false;
  }
  const rotSuffix = item.rotation ? ` • ${item.rotation}°` : "";
  saveCustomItem(
    {
      id,
      label: item.name,
      sizeText: `${item.size} mm${rotSuffix}`,
      faceLabel: created.faceLabel,
      feature: created.feature,
    },
    isEditingCustom,
  );
  return true;
}
