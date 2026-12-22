import type { Manifold } from "manifold-3d";
import { getLidButtonMetrics } from "./enclosureButtons";
import {
  getScrewSpec,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type WallSide,
} from "./enclosureTypes";
import { clamp, getSlideGrooveMetrics, getSlideLockScrewPos, hasLid, r1, resolveLidScrews } from "./enclosureMetrics";
import { extrude2D, makeProfile2D, rotateAndTranslate } from "./manifoldPrimitives";
import { measureTextBox } from "./ttfFont";

import {
  getWallEffectiveHeight,
  isSplitSnapLid,
  KEYHOLE_CUTOUT,
  computeKeyholePositions,
  getPrintWarnings,
  type PrintWarningKey,
} from "./elements/keyholesAndWarnings";
export {
  computeKeyholePositions,
  getPrintWarnings,
  getWallEffectiveHeight,
  isSplitSnapLid,
  KEYHOLE_CUTOUT,
  type PrintWarningKey,
};
import { buildVentPatternCrossSection } from "./elements/ventPatterns";
import { computeDividerElements, computeReinforcementElements } from "./elements/reinforcements";
export { computeDividerElements, computeReinforcementElements };

const VENT = {
  /** Margin (mm) around ports and engraved text when filtering vent slots. */
  wallPortClearanceMm: 2.5,
  textClearanceMm: 2.0,
  lidCutoutClearanceMm: 2.0,
  /** Side-wall vent slot geometry. */
  wallSlotWidthMm: 2.0,
  wallSlotPitchMm: 4.8,
  wallWidthMarginMm: 22,
  wallMaxSlots: 10,
  wallMaxSlotHeightMm: 8,
  wallMinSlotHeightMm: 4,
  wallBottomMarginMm: 4,
  wallStandardTopMarginMm: 3.5,
  wallSlideTopExtraMm: 2.8,
  wallCutDepthPadMm: 0.8,
  /** Lid vent slot geometry. */
  lidSlotWidthMm: 2.4,
  lidSlotPitchMm: 5.5,
  lidSlotCornerRadiusMm: 1.1,
  lidMinSlotLenMm: 6,
  lidMaxSlots: 8,
  lidOverrideEdgeMarginMm: 4,
  lidCutDepthPadMm: 2,
  /** Default available width/depth margins for lid vents (shared with enclosureLid.ts). */
  lidWidthMarginMm: 26,
  lidDepthMarginMm: 24,
  lidMaxSlotLenMm: 34,
} as const;

export const LID_VENT_DEFAULTS = {
  widthMarginMm: VENT.lidWidthMarginMm,
  depthMarginMm: VENT.lidDepthMarginMm,
  maxSlotLenMm: VENT.lidMaxSlotLenMm,
} as const;

/** Computes shared side-wall ventilation slot grid parameters, or `null` if the wall is too small. */
export function getWallVentLayout(
  model: EnclosureModel,
  effectiveHeight: number,
  wallSide: WallSide = "front",
): { slotW: number; slotH: number; pitch: number; count: number; startX: number; centerZ: number } | null {
  const slotW = VENT.wallSlotWidthMm;
  const pitch = VENT.wallSlotPitchMm;
  const wallSpan = wallSide === "left" || wallSide === "right" ? model.depth : model.width;
  const availW = wallSpan - VENT.wallWidthMarginMm;
  const topMargin =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + VENT.wallSlideTopExtraMm
      : VENT.wallStandardTopMarginMm;
  const maxH = Math.max(VENT.wallMinSlotHeightMm, Math.min(80, model.wallVentHeight ?? VENT.wallMaxSlotHeightMm));
  const slotH = Math.min(maxH, effectiveHeight - model.floorThickness - topMargin - VENT.wallBottomMarginMm);
  if (availW < slotW || slotH < VENT.wallMinSlotHeightMm) return null;
  const maxSlots = Math.max(1, Math.min(30, Math.round(model.wallVentCount ?? VENT.wallMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const startX = wallSpan / 2 - ((count - 1) * pitch) / 2;
  const centerZ = effectiveHeight - topMargin - slotH / 2;
  return { slotW, slotH, pitch, count, startX, centerZ };
}

/** Returns the leftmost slot position along the wall for a side-wall vent grille, honoring `elementPositionOverrides`. */
export function getWallVentStartX(
  model: EnclosureModel,
  wallSide: WallSide,
  layout: NonNullable<ReturnType<typeof getWallVentLayout>>,
): number {
  const ov = model.elementPositionOverrides?.[`vent_${wallSide}`];
  if (ov === undefined) return layout.startX;
  const wallSpan = wallSide === "left" || wallSide === "right" ? model.depth : model.width;
  const spanHalf = ((layout.count - 1) * layout.pitch + layout.slotW) / 2;
  const minCx = model.wallThickness + 4 + spanHalf;
  const maxCx = wallSpan - model.wallThickness - 4 - spanHalf;
  if (minCx > maxCx) return layout.startX;
  const cx = r1(clamp(ov, minCx, maxCx));
  return cx - ((layout.count - 1) * layout.pitch) / 2;
}

/** Returns the center Z for a front/back wall vent grille, honoring `elementPositionOverrides`. */
export function getWallVentCenterZ(
  model: EnclosureModel,
  wallSide: WallSide,
  effectiveHeight: number,
  layout: NonNullable<ReturnType<typeof getWallVentLayout>>,
): number {
  const ov = model.elementPositionOverrides?.[`vent_${wallSide}_z`];
  if (ov === undefined) return layout.centerZ;
  const topMargin =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + VENT.wallSlideTopExtraMm
      : VENT.wallStandardTopMarginMm;
  const minZ = model.floorThickness + layout.slotH / 2 + 2;
  const maxZ = Math.max(minZ, effectiveHeight - topMargin - layout.slotH / 2);
  return r1(clamp(ov, minZ, maxZ));
}

function getTextBounds2D(f: Extract<EnclosureFeature, { kind: "text" | "svg" }>): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
} {
  let w: number;
  let h: number;
  if (f.kind === "svg") {
    w = (f.aspect >= 1 ? f.size : f.size * f.aspect) + 1;
    h = (f.aspect >= 1 ? f.size / f.aspect : f.size) + 1;
  } else {
    const { width, height } = measureTextBox(f.text, f.fontSize, f.font ?? "sans");
    const strokeW = Math.max(f.font === "bold" ? 0.85 : 0.6, f.fontSize * (f.font === "bold" ? 0.21 : 0.14));
    w = width + strokeW;
    h = height + strokeW;
  }
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;
  return {
    uMin: f.u - rotW / 2,
    uMax: f.u + rotW / 2,
    vMin: f.v - rotH / 2,
    vMax: f.v + rotH / 2,
  };
}

/** Filters candidate X positions of side-wall ventilation slots to avoid colliding with ports or engraved text. */
export function computeWallVentSlotXs(
  features: EnclosureFeature[],
  wallSide: WallSide,
  startX: number,
  count: number,
  pitch: number,
  slotW: number,
  centerZ: number,
  slotH: number,
): number[] {
  const wallPorts = features.filter((f) => f.kind === "wall-cutout" && f.wall === wallSide);
  const wallTexts = features
    .filter(
      (f): f is Extract<EnclosureFeature, { kind: "text" | "svg" }> =>
        (f.kind === "text" || f.kind === "svg") && f.face === wallSide,
    )
    .map(getTextBounds2D);
  const textMargin = VENT.textClearanceMm;
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    if (
      wallPorts.some(
        (p) => p.kind === "wall-cutout" && Math.abs(sx - p.pos) < p.width / 2 + slotW / 2 + VENT.wallPortClearanceMm,
      )
    ) {
      continue;
    }
    if (
      wallTexts.some(
        (tb) =>
          sx + slotW / 2 + textMargin > tb.uMin &&
          sx - slotW / 2 - textMargin < tb.uMax &&
          centerZ + slotH / 2 + textMargin > tb.vMin &&
          centerZ - slotH / 2 - textMargin < tb.vMax,
      )
    ) {
      continue;
    }
    xs.push(sx);
  }
  return xs;
}

function computeLidVentSlotXs(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  mirrorY: boolean,
): { xs: number[]; slotW: number } {
  const slotW = VENT.lidSlotWidthMm;
  const pitch = VENT.lidSlotPitchMm;
  if (availW < slotW || slotLen < VENT.lidMinSlotLenMm) return { xs: [], slotW };
  const maxSlots = Math.max(1, Math.min(24, Math.round(model.lidVentCount ?? VENT.lidMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const startX = cx - ((count - 1) * pitch) / 2;
  const margin = VENT.lidCutoutClearanceMm;
  const lidObstacles = model.features
    .filter(
      (f): f is Extract<EnclosureFeature, { kind: "lid-cutout" | "lid-button" }> =>
        (f.kind === "lid-cutout" || f.kind === "lid-button") && f.width > 0 && f.height > 0,
    )
    .map((f) => {
      if (f.kind === "lid-button") {
        const m = getLidButtonMetrics(f, model);
        return { x: f.x, y: f.y, width: m.sleeveOutW, height: m.sleeveOutH };
      }
      return { x: f.x, y: f.y, width: f.width, height: f.height };
    });
  const lidTexts = model.features
    .filter(
      (f): f is Extract<EnclosureFeature, { kind: "text" | "svg" }> =>
        (f.kind === "text" || f.kind === "svg") && f.face === "lid",
    )
    .map(getTextBounds2D);
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    const hitCutout = lidObstacles.some((c) => {
      const ly = mirrorY ? model.depth - c.y : c.y;
      return (
        Math.abs(sx - c.x) < c.width / 2 + slotW / 2 + margin && Math.abs(cy - ly) < c.height / 2 + slotLen / 2 + margin
      );
    });
    if (hitCutout) continue;
    const hitText = lidTexts.some((tb) => {
      const vMin = mirrorY ? model.depth - tb.vMax : tb.vMin;
      const vMax = mirrorY ? model.depth - tb.vMin : tb.vMax;
      return (
        sx + slotW / 2 + margin > tb.uMin &&
        sx - slotW / 2 - margin < tb.uMax &&
        cy + slotLen / 2 + margin > vMin &&
        cy - slotLen / 2 - margin < vMax
      );
    });
    if (hitText) continue;
    xs.push(sx);
  }
  return { xs, slotW };
}

function getLidVentCenter(
  model: EnclosureModel,
  defCx: number,
  defCy: number,
  availW: number,
  slotLen: number,
): [number, number] {
  const ov = model.elementPositionOverrides;
  if (!ov) return [defCx, defCy];
  const slotW = VENT.lidSlotWidthMm;
  const pitch = VENT.lidSlotPitchMm;
  const maxSlots = Math.max(1, Math.min(24, Math.round(model.lidVentCount ?? VENT.lidMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const halfW = ((Math.max(1, count) - 1) * pitch + slotW) / 2;
  const halfD = slotLen / 2;
  const minX = model.wallThickness + VENT.lidOverrideEdgeMarginMm + halfW;
  const maxX = Math.max(minX, model.width - model.wallThickness - VENT.lidOverrideEdgeMarginMm - halfW);
  const minY = model.wallThickness + VENT.lidOverrideEdgeMarginMm + halfD;
  const maxY = Math.max(minY, model.depth - model.wallThickness - VENT.lidOverrideEdgeMarginMm - halfD);
  const cx = ov["vent_lid_x"] !== undefined ? r1(clamp(ov["vent_lid_x"], minX, maxX)) : defCx;
  const cy = ov["vent_lid_y"] !== undefined ? r1(clamp(ov["vent_lid_y"], minY, maxY)) : defCy;
  return [cx, cy];
}

function computeWallVentElements(model: EnclosureModel, excluded: Set<string>): BoxAutoElement[] {
  const { width, depth, wallThickness, features } = model;
  const out: BoxAutoElement[] = [];
  const walls: [string, WallSide, string, number][] = [
    ["vent_front", "front", "Front", wallThickness / 2],
    ["vent_back", "back", "Back", depth - wallThickness / 2],
    ["vent_left", "left", "Left", wallThickness / 2],
    ["vent_right", "right", "Right", width - wallThickness / 2],
  ];
  for (const [id, wallSide, faceLabel, wallCoord] of walls) {
    if (excluded.has(id)) continue;
    const wallH = getWallEffectiveHeight(model, wallSide);
    const layout = getWallVentLayout(model, wallH, wallSide);
    if (!layout) continue;
    const { slotW, slotH, pitch, count } = layout;
    const startPos = getWallVentStartX(model, wallSide, layout);
    const centerZ = getWallVentCenterZ(model, wallSide, wallH, layout);
    const xs = computeWallVentSlotXs(features, wallSide, startPos, count, pitch, slotW, centerZ, slotH);
    if (xs.length === 0) continue;
    const spanW = xs[xs.length - 1] - xs[0] + slotW;
    const centerPos = (xs[0] + xs[xs.length - 1]) / 2;
    const isLR = wallSide === "left" || wallSide === "right";
    out.push({
      id,
      kind: "vent",
      label: "Wall vent",
      faceLabel,
      sizeText: `${xs.length} slots`,
      box: {
        cx: isLR ? wallCoord : centerPos,
        cy: isLR ? centerPos : wallCoord,
        z0: centerZ - slotH / 2,
        w: isLR ? wallThickness + VENT.wallCutDepthPadMm : spanW,
        d: isLR ? spanW : wallThickness + VENT.wallCutDepthPadMm,
        h: slotH,
      },
    });
  }
  return out;
}

function computeLidVentElement(model: EnclosureModel): BoxAutoElement | null {
  const { width, depth, height } = model;
  const availW = width - VENT.lidWidthMarginMm;
  const slotLen = Math.max(
    VENT.lidMinSlotLenMm,
    Math.min(model.lidVentLength ?? VENT.lidMaxSlotLenMm, depth - VENT.lidDepthMarginMm),
  );
  const [vcx, vcy] = getLidVentCenter(model, width / 2, depth / 2, availW, slotLen);
  const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, false);
  if (xs.length === 0) return null;
  return {
    id: "vent_lid",
    kind: "vent",
    label: "Lid vent",
    faceLabel: "Lid",
    sizeText: `${xs.length} slots`,
    box: {
      cx: (xs[0] + xs[xs.length - 1]) / 2,
      cy: vcy,
      z0: height,
      w: xs[xs.length - 1] - xs[0] + slotW,
      d: slotLen,
      h: model.lidThickness ?? 2.4,
    },
    onLid: true,
  };
}

/**
 * Computes each ventilation grille per face (Front, Back, Lid),
 * excluding user-deleted IDs.
 */
export function computeVentElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.ventilation || model.ventilation === "none") return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const out: BoxAutoElement[] = [];
  if (model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both")) {
    out.push(...computeWallVentElements(model, excluded));
  }
  if (hasLid(model) && (model.ventilation === "lid" || model.ventilation === "both") && !excluded.has("vent_lid")) {
    const lidVent = computeLidVentElement(model);
    if (lidVent) out.push(lidVent);
  }
  return out;
}

function collectLidScrewElements(model: EnclosureModel, lidT: number): BoxAutoElement[] {
  const hasScrews = model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews);
  if (!hasScrews) return [];
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const sizeLabel = model.screwSize ?? "M3";
  const d = spec.counterboreRadius * 2;
  const z0 = model.lidClosure === "clamshell" ? model.height - lidT : model.height;
  return resolveLidScrews(model).map(({ id, index, x, y }) => ({
    id,
    kind: "screw" as const,
    label: `Lid screw #${index + 1}`,
    faceLabel: "Lid",
    sizeText: `${sizeLabel} (${r1(x)}×${r1(y)})`,
    box: { cx: x, cy: y, z0, w: d, d, h: lidT },
    onLid: true,
  }));
}

/**
 * Computes each auto-generated element on the lid
 * (lid ventilation, individual lid screws, sliding lock screw).
 */
export function computeLidElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !hasLid(model)) return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const out: BoxAutoElement[] = [
    ...computeVentElements(model).filter((v) => v.onLid),
    ...collectLidScrewElements(model, lidT),
  ];
  if (model.lidClosure === "slide" && !model.slideOuter && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
    const [sx, sy] = getSlideLockScrewPos(model);
    const d = spec.counterboreRadius * 2;
    out.push({
      id: "lid_slide_lock",
      kind: "screw",
      label: "Locking screw",
      faceLabel: "Lid",
      sizeText: `${model.screwSize ?? "M3"} (${r1(sx)}×${r1(sy)})`,
      box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
      onLid: true,
    });
  }
  return out;
}

/** Builds extruded cutter solids for all non-colliding ventilation slots/patterns on a side wall. */
export function makeWallVentCutters(
  model: EnclosureModel,
  wallSide: WallSide,
  wallCoord: number,
  wallH: number,
  cutDepth: number,
): Manifold[] {
  const layout = getWallVentLayout(model, wallH, wallSide);
  if (!layout) return [];
  const { slotW, slotH, pitch, count } = layout;
  const startPos = getWallVentStartX(model, wallSide, layout);
  const centerZ = getWallVentCenterZ(model, wallSide, wallH, layout);
  const isLR = wallSide === "left" || wallSide === "right";
  const pattern = model.wallVentPattern ?? "slots";
  const out: Manifold[] = [];

  if (pattern === "slots") {
    const xs = computeWallVentSlotXs(model.features, wallSide, startPos, count, pitch, slotW, centerZ, slotH);
    for (const sPos of xs) {
      const raw = extrude2D(makeProfile2D(slotW, slotH, 0.9), cutDepth, -cutDepth / 2);
      out.push(
        rotateAndTranslate(
          raw,
          isLR ? [90, 0, 90] : [90, 0, 0],
          isLR ? [wallCoord, sPos, centerZ] : [sPos, wallCoord, centerZ],
        ),
      );
    }
    return out;
  }

  const spanW = Math.max(slotW, (count - 1) * pitch + slotW);
  const centerAlong = startPos + ((count - 1) * pitch) / 2;
  const wallPorts = model.features.filter((f) => f.kind === "wall-cutout" && f.wall === wallSide);
  const wallTexts = model.features
    .filter(
      (f): f is Extract<EnclosureFeature, { kind: "text" | "svg" }> =>
        (f.kind === "text" || f.kind === "svg") && f.face === wallSide,
    )
    .map(getTextBounds2D);
  const cs = buildVentPatternCrossSection(pattern, spanW, slotH, (dx, dy, half) => {
    const wx = centerAlong + dx;
    const wz = centerZ + dy;
    if (
      wallPorts.some(
        (p) => p.kind === "wall-cutout" && Math.abs(wx - p.pos) < p.width / 2 + half + VENT.wallPortClearanceMm,
      )
    ) {
      return false;
    }
    if (
      wallTexts.some(
        (tb) =>
          wx + half + VENT.textClearanceMm > tb.uMin &&
          wx - half - VENT.textClearanceMm < tb.uMax &&
          wz + half + VENT.textClearanceMm > tb.vMin &&
          wz - half - VENT.textClearanceMm < tb.vMax,
      )
    ) {
      return false;
    }
    return true;
  });
  if (cs) {
    const raw = extrude2D(cs, cutDepth, -cutDepth / 2);
    out.push(
      rotateAndTranslate(
        raw,
        isLR ? [90, 0, 90] : [90, 0, 0],
        isLR ? [wallCoord, centerAlong, centerZ] : [centerAlong, wallCoord, centerZ],
      ),
    );
  }
  return out;
}

/** Builds extruded cutter solids for all non-colliding ventilation slots/patterns on the lid. */
export function makeLidVentCutters(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  thickness: number,
  mirrorY: boolean,
): Manifold[] {
  const [vcx, rawVcy] = getLidVentCenter(model, cx, cy, availW, slotLen);
  const vcy = mirrorY ? model.depth - rawVcy : rawVcy;
  const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, mirrorY);
  const pattern = model.lidVentPattern ?? "slots";
  const out: Manifold[] = [];
  if (pattern === "slots") {
    for (const sx of xs) {
      out.push(
        extrude2D(makeProfile2D(slotW, slotLen, VENT.lidSlotCornerRadiusMm), thickness + VENT.lidCutDepthPadMm, -1, [
          sx,
          vcy,
        ]),
      );
    }
    return out;
  }
  const maxSlots = Math.max(1, Math.min(24, Math.round(model.lidVentCount ?? VENT.lidMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + VENT.lidSlotPitchMm - slotW) / VENT.lidSlotPitchMm));
  const spanW = Math.max(slotW, (count - 1) * VENT.lidSlotPitchMm + slotW);
  const cs = buildVentPatternCrossSection(pattern, spanW, slotLen);
  if (cs) {
    out.push(extrude2D(cs, thickness + VENT.lidCutDepthPadMm, -1, [vcx, vcy]));
  }
  return out;
}

export {
  computeMountAutoElements,
  getMountingTabMetrics,
  getWallElementMoveBounds,
  isFootElementId,
  isHandleElementId,
  isTabElementId,
  type MountingTabEntry,
  type MountingTabMetrics,
  type WallElementMoveBounds,
} from "./elements/mountsAndBounds";
