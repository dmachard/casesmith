import type { EnclosureFeature, EnclosureModel } from "./enclosure/enclosureTypes";
import { isTtfFontLoaded } from "./enclosure/ttfFont";

export type CacheablePart = "box" | "lid" | "lidLip" | "din" | "buttons" | "feet" | "hingePin" | "screenFrames";

const BOX_IGNORED_KEYS = new Set([
  "dinClipWidth",
  "lidChamfer",
  "lidChamferSize",
  "lidFlutes",
  "lidBorder",
  "lidBorderMode",
  "lidRibs",
  "lidPattern",
  "lidPatternMode",
  "lidVentPattern",
  "lidVentCount",
  "lidVentLength",
  "domedLid",
  "slideThumbNotch",
  "lidButtonSleeves",
  "splitLid",
]);

const LID_IGNORED_KEYS = new Set([
  "dinRailClip",
  "dinRailSize",
  "dinClipWidth",
  "baseChamfer",
  "baseChamferSize",
  "wallFlutes",
  "wallPattern",
  "wallPatternMode",
  "wallVentPattern",
  "wallVentCount",
  "wallVentHeight",
  "feet",
  "feetHeight",
  "feetCount",
  "feetDiameter",
  "feetLinked",
  "handles",
  "handleStyle",
  "handleLinked",
  "handlePlacement",
  "handleWidth",
  "handleHeight",
  "mountingTabs",
  "mountingTabScrewSize",
  "mountingTabPlacement",
  "mountingTabCount",
  "mountingTabLinked",
  "keyholeMounts",
  "gasketGroove",
  "stabilizerFoot",
  "dividers",
  "dividerDir",
  "dividerCount",
  "dividerThickness",
  "dividerHeight",
  "dividerRounded",
  "dividerScoop",
  "verticalGuides",
  "shelfLedges",
  "pcbCradles",
  "reinforced",
  "reinforcedExterior",
  "ribWidth",
]);

function isLidOnlyFeature(f: EnclosureFeature): boolean {
  if (f.kind === "lid-cutout") return true;
  if (f.kind === "standoff") return Boolean(f.onLid || f.face === "lid");
  if (f.kind === "text" || f.kind === "svg" || f.kind === "screen-clamp") return f.face === "lid";
  return false;
}

function isLidRelevantFeature(f: EnclosureFeature): boolean {
  return f.kind === "lid-button" || isLidOnlyFeature(f);
}

function loadedFontsFor(features: readonly EnclosureFeature[]): string[] {
  const loaded = new Set<string>();
  for (const f of features) {
    if (f.kind === "text" && f.font && isTtfFontLoaded(f.font)) loaded.add(f.font);
  }
  return Array.from(loaded).sort();
}

function pickModelWithout(
  model: EnclosureModel,
  ignored: ReadonlySet<string>,
  features: readonly EnclosureFeature[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(model)) {
    if (k !== "features" && !ignored.has(k)) out[k] = v;
  }
  out.features = features;
  return out;
}

/**
 * Computes conservative canonical cache keys per CSG part so `cadWorker` skips rebuilding
 * unchanged solids (e.g. box stays cached when only lid text or DIN clip width changes).
 */
export function computePartCacheKeys(model: EnclosureModel, lidThickness: number): Record<CacheablePart, string> {
  const features = model.features ?? [];
  const boxFeatures = features.filter((f) => !isLidOnlyFeature(f));
  const lidFeatures = features.filter(isLidRelevantFeature);

  const boxKey = JSON.stringify({
    model: pickModelWithout(model, BOX_IGNORED_KEYS, boxFeatures),
    fonts: loadedFontsFor(boxFeatures),
  });
  const lidKey = JSON.stringify({
    model: pickModelWithout(model, LID_IGNORED_KEYS, lidFeatures),
    lidThickness,
    fonts: loadedFontsFor(lidFeatures),
  });
  const hingePinKey = JSON.stringify({
    hollow: model.hollow,
    lidClosure: model.lidClosure,
    hingeStyle: model.hingeStyle,
    hingeCount: model.hingeCount,
    hingePinDiameter: model.hingePinDiameter,
    width: model.width,
    depth: model.depth,
    height: model.height,
    wallThickness: model.wallThickness,
    lidThickness,
    lidClearance: model.lidClearance,
    cornerRadius: model.cornerRadius,
    profileShape: model.profileShape,
    slopeAngleDeg: model.slopeAngleDeg,
  });
  const dinKey = JSON.stringify({
    active: Boolean(model.dinRailClip),
    railSize: model.dinRailSize,
    clipWidth: model.dinClipWidth,
  });
  const buttonsKey = JSON.stringify({
    hollow: model.hollow,
    lidClosure: model.lidClosure,
    height: model.height,
    lidThickness,
    slopeAngleDeg: model.slopeAngleDeg,
    lidClearance: model.lidClearance,
    lidButtonSleeves: model.lidButtonSleeves,
    features: features.filter((f) => f.kind === "lid-button"),
  });
  const feetKey = JSON.stringify({
    feet: model.feet,
    feetHeight: model.feetHeight,
    feetCount: model.feetCount,
    feetDiameter: model.feetDiameter,
    feetLinked: model.feetLinked,
    width: model.width,
    depth: model.depth,
    wallThickness: model.wallThickness,
    floorThickness: model.floorThickness,
    cornerRadius: model.cornerRadius,
    profileShape: model.profileShape,
    cylinderFlatSides: model.cylinderFlatSides,
    cylinderFlatDepth: model.cylinderFlatDepth,
    elementPositionOverrides: model.elementPositionOverrides,
    elementSizeOverrides: model.elementSizeOverrides,
    excludedElementIds: model.excludedElementIds,
  });
  const screenFramesKey = JSON.stringify({
    wallThickness: model.wallThickness,
    lidThickness,
    features: features.filter((f) => f.kind === "screen-clamp"),
  });

  return {
    box: boxKey,
    lid: lidKey,
    lidLip: lidKey,
    din: dinKey,
    buttons: buttonsKey,
    feet: feetKey,
    hingePin: hingePinKey,
    screenFrames: screenFramesKey,
  };
}
