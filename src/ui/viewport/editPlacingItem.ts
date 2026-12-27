import { screenClampFeatureFromSurfaceHit, smaBracketFeatureFromSurfaceHit } from "../../cad/enclosure/surfaceHit";
import type { EnclosureFeature } from "../../cad/enclosure/enclosureTypes";
import type { FeatureKind } from "../../cad/enclosure/featureRegistry";
import { doesScreenClampFitFace } from "../../cad/enclosure/screenClamp";
import { t } from "../i18n";
import { measureTextBox } from "../../cad/enclosure/ttfFont";
import type { SavedCustomItem } from "../../cad/project/project";
import {
  customDiamDepth,
  customDiamInput,
  customDiamRow,
  customRectDepth,
  customRectH,
  customRectRow,
  customRectW,
  customSvgDepth,
  customSvgModeBtns,
  customSvgRow,
  customSvgSize,
  customTextAlignBtns,
  customTextFontSelect,
  customTextInput,
  customTextModeBtns,
  customTextRow,
  customTextSize,
} from "../dom";
import { state, type PlacingItem } from "../state";

function prepareTextEdit(f: Extract<EnclosureFeature, { kind: "text" }>): PlacingItem {
  customTextInput.value = f.text;
  customTextSize.value = String(f.fontSize);
  state.currentTextAlign = f.align ?? "center";
  for (const b of customTextAlignBtns) b.classList.toggle("selected", b.dataset.align === state.currentTextAlign);
  state.currentTextMode = f.mode ?? "engrave";
  for (const b of customTextModeBtns) b.classList.toggle("selected", b.dataset.mode === state.currentTextMode);
  state.currentTextFont = f.font ?? "sans";
  customTextFontSelect.value = state.currentTextFont;
  customTextRow.style.display = "flex";
  const dims = measureTextBox(f.text, f.fontSize, state.currentTextFont);
  const rot = f.rotation ?? 0;
  const swapped = Math.abs(rot) % 180 === 90;
  return {
    kind: "text",
    text: f.text,
    fontSize: f.fontSize,
    width: Math.max(4, swapped ? dims.height : dims.width),
    height: Math.max(4, swapped ? dims.width : dims.height),
    rotation: rot,
    align: state.currentTextAlign,
    mode: state.currentTextMode,
    font: state.currentTextFont,
  };
}

function prepareSvgEdit(f: Extract<EnclosureFeature, { kind: "svg" }>): PlacingItem {
  customSvgSize.value = String(f.size);
  customSvgDepth.value = String(f.depth);
  const mode = f.mode ?? "engrave";
  for (const b of customSvgModeBtns) b.classList.toggle("selected", b.dataset.mode === mode);
  customSvgRow.style.display = "flex";
  const rawW = f.aspect >= 1 ? f.size : f.size * f.aspect;
  const rawH = f.aspect >= 1 ? f.size / f.aspect : f.size;
  const rot = f.rotation ?? 0;
  const swapped = Math.abs(rot) % 180 === 90;
  return {
    kind: "svg",
    name: f.name,
    polygons: f.polygons,
    aspect: f.aspect,
    fillRule: f.fillRule ?? "EvenOdd",
    size: f.size,
    depth: f.depth,
    width: Math.max(4, swapped ? rawH : rawW),
    height: Math.max(4, swapped ? rawW : rawH),
    rotation: rot,
    mode,
  };
}

function prepareCutoutEdit(
  label: string,
  f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>,
): PlacingItem {
  const mode = f.mode;
  const side = f.kind === "lid-cutout" ? f.side : undefined;
  const extras = {
    ...(f.depth ? { depth: f.depth } : {}),
    ...(mode ? { mode } : {}),
    ...(side ? { side } : {}),
  };
  if (f.shape === "rect" || f.shape === "slot") {
    customRectW.value = String(f.width);
    customRectH.value = String(f.height);
    customRectDepth.value = String(f.depth ?? 0);
    customRectRow.style.display = "flex";
    return { kind: "hole", label, width: f.width, height: f.height, shape: f.shape, ...extras };
  }
  customDiamInput.value = String(f.width);
  customDiamDepth.value = String(f.depth ?? 0);
  customDiamRow.style.display = "flex";
  return { kind: "hole", label, width: f.width, height: f.width, shape: "round", ...extras };
}

function prepareScreenClampEdit(f: Extract<EnclosureFeature, { kind: "screen-clamp" }>): PlacingItem {
  const rot = (((f.rotation ?? 0) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  return {
    kind: "screen-clamp",
    windowWidth: f.windowWidth,
    windowHeight: f.windowHeight,
    pcbWidth: f.pcbWidth,
    pcbHeight: f.pcbHeight,
    pcbThickness: f.pcbThickness,
    pocketDepth: f.pocketDepth ?? 0.6,
    lipWidth: f.lipWidth ?? 2.5,
    screwCount: f.screwCount ?? 4,
    screwSize: f.screwSize ?? "M2.5",
    windowRadius: f.windowRadius ?? 0,
    windowChamfer: f.windowChamfer ?? 0,
    ...(f.windowMarginLeft !== undefined ? { windowMarginLeft: f.windowMarginLeft } : {}),
    ...(f.windowMarginTop !== undefined ? { windowMarginTop: f.windowMarginTop } : {}),
    frameStyle: f.frameStyle ?? "full",
    rotation: rot,
    width: swap ? f.pcbHeight : f.pcbWidth,
    height: swap ? f.pcbWidth : f.pcbHeight,
  };
}

function prepareSmaBracketEdit(f: Extract<EnclosureFeature, { kind: "sma-bracket" }>): PlacingItem {
  return {
    kind: "sma-bracket",
    width: f.width ?? 13,
    height: f.thickness ?? 2.8,
    depth: f.depth ?? 13,
    thickness: f.thickness ?? 2.8,
    holeDiameter: f.holeDiameter ?? 6.5,
    cableHoleDiameter: f.cableHoleDiameter ?? 4,
  };
}

/** Builds and saves a `screen-clamp` custom feature from a committed 3D placement hit, rejecting oversized placements. */
export function commitScreenClampPlacement(
  id: string,
  item: Extract<PlacingItem, { kind: "screen-clamp" }>,
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isEditingCustom: boolean,
  saveCustomItem: (saved: SavedCustomItem, isEditing: boolean) => void,
  angleDeg?: number,
): boolean {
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
  const feature = {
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
  };
  if (!doesScreenClampFitFace(feature, state.model)) return false;
  saveCustomItem(
    {
      id,
      label: t("custom.screen"),
      sizeText: `${item.windowWidth}×${item.windowHeight} mm`,
      faceLabel: created.faceLabel,
      feature,
    },
    isEditingCustom,
  );
  return true;
}

/** Builds and saves an `sma-bracket` custom feature from a committed 3D wall placement hit. */
export function commitSmaBracketPlacement(
  id: string,
  item: Extract<PlacingItem, { kind: "sma-bracket" }>,
  hitData: { x: number; y: number; z: number; nx: number; ny: number; nz: number; onLid: boolean },
  isEditingCustom: boolean,
  saveCustomItem: (saved: SavedCustomItem, isEditing: boolean) => void,
  angleDeg?: number,
): boolean {
  const created = smaBracketFeatureFromSurfaceHit(
    id,
    {
      width: item.width,
      depth: item.depth,
      thickness: item.thickness,
      holeDiameter: item.holeDiameter,
      cableHoleDiameter: item.cableHoleDiameter,
    },
    hitData,
    state.model,
  );
  if (!created) return false;
  saveCustomItem(
    {
      id,
      label: t("custom.sma"),
      sizeText: `Ø${item.holeDiameter} mm`,
      faceLabel: created.faceLabel,
      feature: angleDeg !== undefined ? { ...created.feature, angleDeg } : created.feature,
    },
    isEditingCustom,
  );
  return true;
}

type EditPreparer<K extends FeatureKind> = (
  f: Extract<EnclosureFeature, { kind: K }>,
  label: string,
) => PlacingItem | null;

const EDIT_PREPARERS: { [K in FeatureKind]: EditPreparer<K> } = {
  text: (f) => prepareTextEdit(f),
  svg: (f) => prepareSvgEdit(f),
  "screen-clamp": (f) => prepareScreenClampEdit(f),
  "sma-bracket": (f) => prepareSmaBracketEdit(f),
  standoff: (f) => ({
    kind: "standoff",
    outerDiameter: f.outerDiameter,
    holeDiameter: f.holeDiameter,
    standoffHeight: f.height,
    side: f.side ?? "inner",
    width: f.outerDiameter,
    height: f.outerDiameter,
  }),
  "wall-cutout": (f, label) => prepareCutoutEdit(label, f),
  "lid-cutout": (f, label) => prepareCutoutEdit(label, f),
  hole: (f, label) => {
    customDiamInput.value = String(f.diameter);
    customDiamDepth.value = String(f.depth ?? 0);
    customDiamRow.style.display = "flex";
    return {
      kind: "hole",
      label,
      width: f.diameter,
      height: f.diameter,
      shape: "round",
      ...(f.depth ? { depth: f.depth } : {}),
    };
  },
  cutout: (f, label) => {
    customRectW.value = String(f.width);
    customRectH.value = String(f.height);
    customRectDepth.value = String(f.depth ?? 0);
    customRectRow.style.display = "flex";
    return {
      kind: "hole",
      label,
      width: f.width,
      height: f.height,
      shape: "rect",
      ...(f.depth ? { depth: f.depth } : {}),
    };
  },
  "lid-button": () => null,
};

/** Syncs sidebar inputs for an existing custom feature and returns the corresponding `PlacingItem` to move it. */
export function prepareEditPlacingItem(item: SavedCustomItem): PlacingItem | null {
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customSvgRow.style.display = "none";
  const prepare = EDIT_PREPARERS[item.feature.kind] as EditPreparer<FeatureKind>;
  return prepare(item.feature, item.label);
}
