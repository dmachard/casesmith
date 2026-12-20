import type { CrossSection, Manifold } from "manifold-3d";
import { getLidButtonMetrics } from "./enclosureButtons";
import {
  clamp,
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHandleMetrics,
  getHingeMetrics,
  getHingePositions,
  getScrewSpec,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  hasLid,
  r1,
  resolveLidScrews,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type VentPattern,
  type WallSide,
} from "./enclosureTypes";
import { extrude2D, getApi, makeProfile2D, rotateAndTranslate, safeDelete } from "./manifoldPrimitives";
import { measureTextBox } from "./ttfFont";

import {
  collectFloorObstacles,
  computeDividerElements,
  computeReinforcementElements,
  KEYHOLE,
} from "./elements/reinforcements";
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

/** Shared keyhole cutout geometry (mm) used by both placement and 3D CSG cutting. */
export const KEYHOLE_CUTOUT = {
  headRadiusMm: 3.8,
  headOffsetYMm: 4,
  slotWidthMm: 4.2,
  slotLengthMm: 8.2,
  slotCornerRadiusMm: 2.0,
} as const;

/** Returns the effective wall height (mm) for a given wall, accounting for clamshell split and console slope. */
export function getWallEffectiveHeight(model: EnclosureModel, wallSide: WallSide): number {
  if (model.hollow && model.lidClosure === "clamshell") return getClamshellSplitZ(model);
  const slope = getConsoleSlopeMetrics(model);
  if (slope.angleDeg > 0.1 && (wallSide === "front" || wallSide === "back")) {
    return wallSide === "back" ? slope.backH : slope.frontH;
  }
  return model.height;
}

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

/**
 * Computes each ventilation grille per face (Front, Back, Lid),
 * excluding user-deleted IDs.
 */
export function computeVentElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.ventilation || model.ventilation === "none") return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const { width, depth, height, wallThickness, features } = model;
  const out: BoxAutoElement[] = [];

  if (model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both")) {
    for (const [id, wallSide, faceLabel, wallCoord] of [
      ["vent_front", "front", "Front", wallThickness / 2],
      ["vent_back", "back", "Back", depth - wallThickness / 2],
      ["vent_left", "left", "Left", wallThickness / 2],
      ["vent_right", "right", "Right", width - wallThickness / 2],
    ] as [string, WallSide, string, number][]) {
      if (excluded.has(id)) continue;
      const wallH = getWallEffectiveHeight(model, wallSide);
      const layout = getWallVentLayout(model, wallH, wallSide);
      if (!layout) continue;
      const { slotW, slotH, pitch, count } = layout;
      const startPos = getWallVentStartX(model, wallSide, layout);
      const centerZ = getWallVentCenterZ(model, wallSide, wallH, layout);
      const xs = computeWallVentSlotXs(features, wallSide, startPos, count, pitch, slotW, centerZ, slotH);
      if (xs.length > 0) {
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
    }
  }

  if (hasLid(model) && (model.ventilation === "lid" || model.ventilation === "both") && !excluded.has("vent_lid")) {
    const availW = width - VENT.lidWidthMarginMm;
    const slotLen = Math.max(
      VENT.lidMinSlotLenMm,
      Math.min(model.lidVentLength ?? VENT.lidMaxSlotLenMm, depth - VENT.lidDepthMarginMm),
    );
    const [vcx, vcy] = getLidVentCenter(model, width / 2, depth / 2, availW, slotLen);
    const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, false);
    if (xs.length > 0) {
      const spanW = xs[xs.length - 1] - xs[0] + slotW;
      const cx = (xs[0] + xs[xs.length - 1]) / 2;
      out.push({
        id: "vent_lid",
        kind: "vent",
        label: "Lid vent",
        faceLabel: "Lid",
        sizeText: `${xs.length} slots`,
        box: { cx, cy: vcy, z0: height, w: spanW, d: slotLen, h: model.lidThickness ?? 2.4 },
        onLid: true,
      });
    }
  }
  return out;
}

/**
 * Computes each auto-generated element on the lid
 * (lid ventilation, individual lid screws, sliding lock screw).
 */
export function computeLidElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !hasLid(model)) return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const out: BoxAutoElement[] = [];

  // 1. Lid ventilation
  for (const v of computeVentElements(model)) {
    if (v.onLid) out.push(v);
  }

  // 2. Lid mounting screws (Screwed mode or Clamshell with screws)
  if (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) {
    const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
    const sizeLabel = model.screwSize ?? "M3";
    const d = spec.counterboreRadius * 2;
    const z0 = model.lidClosure === "clamshell" ? model.height - lidT : model.height;
    for (const { id, index, x, y } of resolveLidScrews(model)) {
      out.push({
        id,
        kind: "screw",
        label: `Lid screw #${index + 1}`,
        faceLabel: "Lid",
        sizeText: `${sizeLabel} (${r1(x)}×${r1(y)})`,
        box: { cx: x, cy: y, z0, w: d, d, h: lidT },
        onLid: true,
      });
    }
  }

  // 3. Locking screw (Sliding mode)
  if (model.lidClosure === "slide" && !model.slideOuter && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
    const sizeLabel = model.screwSize ?? "M3";
    const [sx, sy] = getSlideLockScrewPos(model);
    const d = spec.counterboreRadius * 2;
    out.push({
      id: "lid_slide_lock",
      kind: "screw",
      label: "Locking screw",
      faceLabel: "Lid",
      sizeText: `${sizeLabel} (${r1(sx)}×${r1(sy)})`,
      box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
      onLid: true,
    });
  }

  return out;
}

/**
 * Builds a unioned 2D CrossSection for non-slot ventilation patterns (`hex`, `dots`, `grid`, `diagonal`)
 * centered at (0, 0) within `spanW × spanH`, optionally skipping cells that fail `isCellAllowed`.
 */
function buildVentPatternCrossSection(
  pattern: Exclude<VentPattern, "slots">,
  spanW: number,
  spanH: number,
  isCellAllowed?: (dx: number, dy: number, halfSpan: number) => boolean,
): CrossSection | null {
  const { CrossSection } = getApi();
  const parts: CrossSection[] = [];
  try {
    if (pattern === "hex" || pattern === "dots") {
      const r = pattern === "hex" ? 1.6 : 1.35;
      const segs = pattern === "hex" ? 6 : 20;
      const dx = pattern === "hex" ? 4.2 : 3.9;
      const dy = pattern === "hex" ? 3.6 : 3.4;
      const maxX = spanW / 2 - r;
      const maxY = spanH / 2 - r;
      if (maxX >= 0 && maxY >= 0) {
        const rows = Math.floor(maxY / dy);
        for (let row = -rows; row <= rows; row++) {
          const cy = row * dy;
          const xOff = Math.abs(row) % 2 === 1 ? dx / 2 : 0;
          const cols = Math.floor((maxX + Math.abs(xOff)) / dx);
          for (let col = -cols; col <= cols; col++) {
            const cx = col * dx + xOff;
            if (Math.abs(cx) > maxX + 1e-6) continue;
            if (isCellAllowed && !isCellAllowed(cx, cy, r)) continue;
            const c = CrossSection.circle(r, segs);
            const moved = c.translate([cx, cy]);
            c.delete();
            parts.push(moved);
          }
        }
      }
    } else if (pattern === "grid") {
      const cell = 2.6;
      const pitch = 3.9;
      const half = cell / 2;
      const maxX = spanW / 2 - half;
      const maxY = spanH / 2 - half;
      if (maxX >= 0 && maxY >= 0) {
        const cols = Math.floor(maxX / pitch);
        const rows = Math.floor(maxY / pitch);
        for (let row = -rows; row <= rows; row++) {
          for (let col = -cols; col <= cols; col++) {
            const cx = col * pitch;
            const cy = row * pitch;
            if (isCellAllowed && !isCellAllowed(cx, cy, half)) continue;
            const sq = makeProfile2D(cell, cell, 0.45);
            const moved = sq.translate([cx, cy]);
            sq.delete();
            parts.push(moved);
          }
        }
      }
    } else if (pattern === "diagonal") {
      const slotW = 2.0;
      const pitch = 4.2;
      const pad = slotW / 2;
      const hw = spanW / 2 - pad;
      const hh = spanH / 2 - pad;
      if (hw > 0 && hh > 0) {
        const diagPitch = pitch * Math.SQRT2;
        const maxC = hw + hh;
        const steps = Math.floor(maxC / diagPitch);
        for (let k = -steps; k <= steps; k++) {
          // 45-deg line: u - v = c, parameterized by u = c/2 + t/sqrt2, v = -c/2 + t/sqrt2
          const c = k * diagPitch;
          const tMin = Math.max(-hw - c / 2, -hh + c / 2) * Math.SQRT2;
          const tMax = Math.min(hw - c / 2, hh + c / 2) * Math.SQRT2;
          const len = tMax - tMin;
          if (len < 2.6) continue;
          const tMid = (tMin + tMax) / 2;
          const cx = c / 2 + tMid / Math.SQRT2;
          const cy = -c / 2 + tMid / Math.SQRT2;
          if (isCellAllowed && !isCellAllowed(cx, cy, slotW / 2)) continue;
          const slot = makeProfile2D(slotW, len, 0.9);
          const rot = slot.rotate(-45);
          slot.delete();
          const moved = rot.translate([cx, cy]);
          rot.delete();
          parts.push(moved);
        }
      }
    }
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts.pop()!;
    const unioned = CrossSection.union(parts);
    return unioned;
  } finally {
    safeDelete(...parts);
  }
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

/**
 * Computes (kx, ky) positions for keyhole wall mounts in the floor,
 * automatically avoiding all PCB standoffs, screw posts, floor holes, and cradles.
 */
export function computeKeyholePositions(model: EnclosureModel): [number, number][] {
  if (!model.keyholeMounts || model.width < KEYHOLE.minEnclosureSpanMm || model.depth < KEYHOLE.minEnclosureSpanMm)
    return [];
  const { width, depth, wallThickness } = model;
  const minX = wallThickness + KEYHOLE.wallInsetXMm;
  const maxX = width - wallThickness - KEYHOLE.wallInsetXMm;
  const minY = wallThickness + KEYHOLE.wallInsetBottomMm;
  const maxY = depth - wallThickness - KEYHOLE.wallInsetTopMm;
  if (maxX < minX || maxY < minY) return [];

  const { circles, rects } = collectFloorObstacles(
    model,
    new Set(model.excludedElementIds ?? []),
    KEYHOLE.obstacleMarginMm,
  );

  const isInsideShape = (kx: number, ky: number): boolean => {
    if (
      kx < minX - KEYHOLE.epsilonMm ||
      kx > maxX + KEYHOLE.epsilonMm ||
      ky < minY - KEYHOLE.epsilonMm ||
      ky > maxY + KEYHOLE.epsilonMm
    ) {
      return false;
    }
    if (model.profileShape === "cylinder") {
      const R = Math.min(width, depth) / 2 - wallThickness - KEYHOLE.cylinderWallMarginMm;
      const dHead = Math.hypot(kx - width / 2, ky - KEYHOLE.headOffsetYMm - depth / 2) + KEYHOLE.headRadiusMm;
      const dTop = Math.hypot(kx - width / 2, ky + KEYHOLE.slotHalfHeightMm - depth / 2) + KEYHOLE.slotHalfWidthMm;
      return dHead <= R && dTop <= R;
    }
    return true;
  };

  const hitsObstacle = (kx: number, ky: number, placed: [number, number][]): boolean => {
    if (!isInsideShape(kx, ky)) return true;
    for (const [px, py] of placed) {
      if (Math.hypot(kx - px, ky - py) < KEYHOLE.minSpacingMm) return true;
    }
    // Keyhole footprint: Ø7.6 head at (kx, ky - 4) + 4.2×8.2 slot at (kx, ky)
    for (const c of circles) {
      if (Math.hypot(kx - c.x, ky - KEYHOLE.headOffsetYMm - c.y) < KEYHOLE.headRadiusMm + c.r) return true;
      const nearX = clamp(c.x, kx - KEYHOLE.slotHalfWidthMm, kx + KEYHOLE.slotHalfWidthMm);
      const nearY = clamp(c.y, ky - KEYHOLE.slotHalfHeightMm, ky + KEYHOLE.slotHalfHeightMm);
      if (Math.hypot(c.x - nearX, c.y - nearY) < c.r) return true;
    }
    const khX0 = kx - KEYHOLE.headRadiusMm;
    const khX1 = kx + KEYHOLE.headRadiusMm;
    const khY0 = ky - KEYHOLE.footprintTopOffsetMm;
    const khY1 = ky + KEYHOLE.slotHalfHeightMm;
    for (const rc of rects) {
      if (khX0 < rc.x1 && khX1 > rc.x0 && khY0 < rc.y1 && khY1 > rc.y0) return true;
    }
    return false;
  };

  const wantTwo = maxX - minX >= KEYHOLE.twoKeyholesMinSpanMm;
  const ky0 = clamp(depth * KEYHOLE.defaultYFraction, minY, maxY);
  const targets: { tx: number; ty: number; xMin: number; xMax: number }[] = wantTwo
    ? [
        {
          tx: Math.max(minX, width * KEYHOLE.targetXLeftFraction),
          ty: ky0,
          xMin: minX,
          xMax: width / 2 - KEYHOLE.centerHalfGapMm,
        },
        {
          tx: Math.min(maxX, width * KEYHOLE.targetXRightFraction),
          ty: ky0,
          xMin: width / 2 + KEYHOLE.centerHalfGapMm,
          xMax: maxX,
        },
      ]
    : [{ tx: width / 2, ty: ky0, xMin: minX, xMax: maxX }];

  const placed: [number, number][] = [];
  for (const t of targets) {
    if (!hitsObstacle(t.tx, t.ty, placed)) {
      placed.push([r1(t.tx), r1(t.ty)]);
      continue;
    }
    let best: [number, number] | null = null;
    let bestDist = Infinity;
    for (let x = t.xMin; x <= t.xMax + 0.01; x += KEYHOLE.searchStepMm) {
      for (let y = minY; y <= maxY + 0.01; y += KEYHOLE.searchStepMm) {
        if (hitsObstacle(x, y, placed)) continue;
        const d = Math.hypot(x - t.tx, y - t.ty);
        if (d < bestDist) {
          bestDist = d;
          best = [r1(x), r1(y)];
        }
      }
    }
    if (best) placed.push(best);
  }
  return placed;
}

/** Returns `true` when a lid is split into a flat plate + separate underside lip/ribs STL. */
export function isSplitSnapLid(model: EnclosureModel): boolean {
  return (
    hasLid(model) &&
    Boolean(model.splitLid) &&
    (model.lidClosure === "snap" ||
      model.lidClosure === "hinge" ||
      (Boolean(model.lidRibs) && model.lidClosure !== "slide"))
  );
}

export type PrintWarningKey = "lidEmbossOverhang" | "cutoutIslands" | "thinWallPattern";

export interface MountingTabEntry {
  id: string;
  side: -1 | 1;
  pos: number;
  perpC: number;
  holePerp: number;
}

export interface MountingTabMetrics {
  isFrontBack: boolean;
  count: 2 | 4;
  tabW: number;
  tabD: number;
  tabH: number;
  alongSpan: number;
  acrossSpan: number;
  minCenter: number;
  maxCenter: number;
  minSingleCenter: number;
  maxSingleCenter: number;
  alongCenters: number[];
  tabs: MountingTabEntry[];
}

/**
 * Single source of truth for wall mounting tab geometry and position.
 * Honors `elementPositionOverrides["__tabs__"]` when linked, or per-tab
 * `"__tab_<i>__"` overrides (plus `excludedElementIds`) when unlinked.
 */
export function getMountingTabMetrics(model: EnclosureModel): MountingTabMetrics {
  const isFrontBack = (model.mountingTabPlacement ?? "sides") === "frontBack";
  const count: 2 | 4 = model.mountingTabCount === 4 ? 4 : 2;
  const alongSpan = isFrontBack ? model.width : model.depth;
  const acrossSpan = isFrontBack ? model.depth : model.width;
  const tabW = 12;
  const tabD = Math.min(16, alongSpan);
  const tabH = 3;
  const mid = alongSpan / 2;
  const cornerInset = (model.cornerRadius ?? 0) * 0.5;
  let off = 0;
  if (count === 4 && alongSpan >= tabD * 2 + 6) {
    const candidate = Math.min(mid - tabD / 2 - cornerInset, alongSpan * 0.28);
    if (candidate >= tabD * 0.6) off = candidate;
  }
  const minSingleCenter = Math.min(mid, tabD / 2 + cornerInset);
  const maxSingleCenter = Math.max(minSingleCenter, alongSpan - minSingleCenter);
  const minCenter = Math.min(mid, tabD / 2 + cornerInset + off);
  const maxCenter = Math.max(minCenter, alongSpan - minCenter);
  const ov = model.elementPositionOverrides?.["__tabs__"];
  const center = typeof ov === "number" && Number.isFinite(ov) ? Math.max(minCenter, Math.min(maxCenter, ov)) : mid;
  const alongCenters = off > 0 ? [center - off, center + off] : [center];
  const unlinked = model.mountingTabLinked === false;
  const excluded = new Set(model.excludedElementIds ?? []);
  const tabs: MountingTabEntry[] = [];
  let idx = 0;
  for (const side of [-1, 1] as const) {
    const perpC = side < 0 ? -tabW / 2 + 1 : acrossSpan + tabW / 2 - 1;
    const holePerp = side < 0 ? -tabW / 2 : acrossSpan + tabW / 2;
    for (const ac of alongCenters) {
      const id = unlinked ? `__tab_${idx}__` : "__tabs__";
      idx++;
      if (unlinked && excluded.has(id)) continue;
      const tabOv = unlinked ? model.elementPositionOverrides?.[id] : undefined;
      const pos =
        typeof tabOv === "number" && Number.isFinite(tabOv)
          ? Math.max(minSingleCenter, Math.min(maxSingleCenter, tabOv))
          : ac;
      tabs.push({ id, side, pos, perpC, holePerp });
    }
  }
  return {
    isFrontBack,
    count,
    tabW,
    tabD,
    tabH,
    alongSpan,
    acrossSpan,
    minCenter,
    maxCenter,
    minSingleCenter,
    maxSingleCenter,
    alongCenters,
    tabs,
  };
}

/** Returns 3D-printability warning keys for combinations that require supports or risk fragile/detached parts. */
export function computeMountAutoElements(model: EnclosureModel): BoxAutoElement[] {
  const out: BoxAutoElement[] = [];
  if (model.mountingTabs) {
    const { isFrontBack, count, tabW, tabD, tabH, tabs } = getMountingTabMetrics(model);
    const screw = model.mountingTabScrewSize ?? "M4";
    for (const tab of tabs) {
      out.push({
        id: tab.id,
        kind: "mount",
        label: "Wall mounting tabs",
        faceLabel: screw,
        sizeText: `${model.mountingTabLinked === false ? 1 : count}× ${screw}`,
        box: isFrontBack
          ? { cx: tab.pos, cy: tab.perpC, z0: 0, w: tabD, d: tabW + 2, h: tabH }
          : { cx: tab.perpC, cy: tab.pos, z0: 0, w: tabW + 2, d: tabD, h: tabH },
      });
    }
  }
  if (model.dinRailClip) {
    out.push({
      id: "__din__",
      kind: "mount",
      label: "DIN rail clip",
      faceLabel: "Floor",
      sizeText: `DIN ${model.dinRailSize ?? 35} mm`,
      box: {
        cx: model.width / 2,
        cy: model.depth / 2,
        z0: 0,
        w: Math.max(20, model.dinClipWidth ?? 20),
        d: model.dinRailSize === 15 ? 24 : 38,
        h: model.floorThickness,
      },
    });
  }
  if (model.keyholeMounts) {
    for (const [kx, ky] of computeKeyholePositions(model)) {
      out.push({
        id: "__keyhole__",
        kind: "mount",
        label: "Keyhole mounts",
        faceLabel: "Floor",
        sizeText: "M3/M4",
        box: { cx: kx, cy: ky - 3, z0: 0, w: 8, d: 14, h: model.floorThickness },
      });
    }
  }
  const shape = model.profileShape ?? "rounded";
  const slope = getConsoleSlopeMetrics(model);
  const isSloped = slope.angleDeg > 0.1;
  const effectiveHeight = isSloped ? slope.backH : model.height;

  if (model.hollow && model.feet) {
    const { footH, footR, positions, footIds } = getFeetMetrics(model);
    for (let i = 0; i < positions.length; i++) {
      const [fx, fy] = positions[i];
      out.push({
        id: footIds[i] ?? "__feet__",
        kind: "mount",
        label: "Snap-in feet",
        faceLabel: "Floor",
        sizeText: `Ø${r1(footR * 2)}×${r1(footH)}`,
        box: { cx: fx, cy: fy, z0: -footH, w: footR * 2, d: footR * 2, h: footH },
      });
    }
  }

  if (model.hollow && model.handles && !isSloped && shape !== "cylinder") {
    const { valid, handleW, handleH, handlePos } = getHandleMetrics(model, effectiveHeight);
    if (valid) {
      if (model.handleStyle === "frontNotch") {
        const isBack = model.handlePlacement === "back";
        out.push({
          id: "__handles__",
          kind: "mount",
          label: isBack ? "Back notch pull" : "Front notch pull",
          faceLabel: isBack ? "Back" : "Front",
          sizeText: `${r1(handleW)}×${r1(handleH)}`,
          box: {
            cx: handlePos,
            cy: isBack ? model.depth - model.wallThickness / 2 : model.wallThickness / 2,
            z0: effectiveHeight - handleH,
            w: handleW,
            d: model.wallThickness + 1,
            h: handleH,
          },
        });
      } else if (model.handlePlacement === "frontBack") {
        const excluded = new Set(model.excludedElementIds ?? []);
        const fbFaces: { wall: "front" | "back"; faceLabel: string; cy: number }[] = [
          { wall: "front", faceLabel: "Front", cy: model.wallThickness / 2 },
          { wall: "back", faceLabel: "Back", cy: model.depth - model.wallThickness / 2 },
        ];
        for (const face of fbFaces) {
          const elId = model.handleLinked === false ? `__handle_${face.wall}__` : "__handles__";
          if (model.handleLinked === false && excluded.has(elId)) continue;
          const wm = getHandleMetrics(model, effectiveHeight, face.wall);
          out.push({
            id: elId,
            kind: "mount",
            label: "Side handles",
            faceLabel: face.faceLabel,
            sizeText: `${r1(wm.handleW)}×${r1(wm.handleH)}`,
            box: {
              cx: wm.handlePos,
              cy: face.cy,
              z0: wm.handleZ - (wm.handleH + 3) / 2,
              w: wm.handleW + 3,
              d: model.wallThickness + 1,
              h: wm.handleH + 3,
            },
          });
        }
      } else {
        const excluded = new Set(model.excludedElementIds ?? []);
        const sideFaces: { wall: "left" | "right"; faceLabel: string; cx: number }[] = [
          { wall: "left", faceLabel: "Left", cx: model.wallThickness / 2 },
          { wall: "right", faceLabel: "Right", cx: model.width - model.wallThickness / 2 },
        ];
        for (const side of sideFaces) {
          const elId = model.handleLinked === false ? `__handle_${side.wall}__` : "__handles__";
          if (model.handleLinked === false && excluded.has(elId)) continue;
          const wm = getHandleMetrics(model, effectiveHeight, side.wall);
          out.push({
            id: elId,
            kind: "mount",
            label: "Side handles",
            faceLabel: side.faceLabel,
            sizeText: `${r1(wm.handleW)}×${r1(wm.handleH)}`,
            box: {
              cx: side.cx,
              cy: wm.handlePos,
              z0: wm.handleZ - (wm.handleH + 3) / 2,
              w: model.wallThickness + 1,
              d: wm.handleW + 3,
              h: wm.handleH + 3,
            },
          });
        }
      }
    }
  }

  if (model.hollow && model.lidClosure === "hinge" && !isSloped && model.width >= 24) {
    const { hingeStyle, barrelR, yOffset, pivotZ, armGap, armThick, pinKnuckleW, clipArmW } = getHingeMetrics(model);
    const outerPad = hingeStyle === "pin" ? pinKnuckleW : hingeStyle === "clip" ? clipArmW : armThick;
    const hinges = getHingePositions(model);
    const bridgeH = barrelR * 2;
    for (const hPos of hinges) {
      const totalSpan = hPos.barrelSpan + 2 * (armGap + outerPad);
      out.push({
        id: "__hinges__",
        kind: "mount",
        label: "Hinge",
        faceLabel: "Back",
        sizeText: `${r1(totalSpan)} mm`,
        box: {
          cx: hPos.cx,
          cy: model.depth + yOffset,
          z0: effectiveHeight + pivotZ - barrelR,
          w: totalSpan,
          d: barrelR * 2,
          h: bridgeH,
        },
      });
    }
  }

  if (model.hollow && !isSloped && model.lidClosure === "snap" && model.snapLatches && shape !== "cylinder") {
    const latchLen = Math.min(20, Math.max(10, model.depth * 0.22));
    const latchSides: { faceLabel: string; cx: number }[] = [
      { faceLabel: "Left", cx: 0.35 },
      { faceLabel: "Right", cx: model.width - 0.35 },
    ];
    for (const side of latchSides) {
      out.push({
        id: "__latches__",
        kind: "mount",
        label: "Snap latches",
        faceLabel: side.faceLabel,
        sizeText: `${r1(latchLen)} mm`,
        box: {
          cx: side.cx,
          cy: model.depth / 2,
          z0: effectiveHeight - 2,
          w: 1.6,
          d: latchLen,
          h: 2,
        },
      });
    }
  }
  return out;
}

export interface WallElementMoveBounds {
  wallSide: WallSide;
  span: number;
  wallH: number;
  slotSpan: number;
  boxH: number;
  topMargin: number;
  botMargin: number;
  sideMargin: number;
  minCenterH: number;
  maxCenterH: number;
  minCenterZ: number;
  maxCenterZ: number;
}

/**
 * Single source of truth for allowed wall drag bounds (`xz`/`yz` axes).
 * Shared by both pointer drag clamping (`viewportDrag.ts`) and the red
 * forbidden-margin overlay (`placementTool.ts`) so visual limits match CSG exactly.
 */
/** Shared element-ID predicates used by CAD bounds, UI panels, drag clamping, and badges. */
export const isHandleElementId = (id: string): boolean => id === "__handles__" || id.startsWith("__handle_");
export const isTabElementId = (id: string): boolean => id === "__tabs__" || id.startsWith("__tab_");
export const isFootElementId = (id: string): boolean => id === "__feet__" || id.startsWith("__foot_");

export function getWallElementMoveBounds(
  model: EnclosureModel,
  el: BoxAutoElement,
  axis: "xz" | "yz",
): WallElementMoveBounds {
  const isXz = axis === "xz";
  const wall = model.wallThickness;
  const isHandle = isHandleElementId(el.id);
  const wallSide = (
    el.id === "__handles__"
      ? isXz
        ? "front"
        : "left"
      : el.id.startsWith("__handle_")
        ? el.id.slice("__handle_".length, -2)
        : el.id.slice("vent_".length)
  ) as WallSide;
  const wallH = getWallEffectiveHeight(model, wallSide);
  const span = isXz ? model.width : model.depth;
  const slotSpan = isXz ? el.box.w : el.box.d;
  const boxH = el.box.h;
  const sideMargin = isHandle ? wall + 6 : wall + 4;
  const topMargin = isHandle
    ? model.lidClosure === "slide" && !model.slideOuter
      ? 8.5
      : model.lidClosure === "slide" && model.slideOuter
        ? 5.5
        : 4.5
    : 2;
  const botMargin = model.floorThickness + 2;
  const minCenterH = isHandle ? sideMargin + Math.max(0, slotSpan - 3) / 2 : sideMargin;
  const maxCenterH = Math.max(minCenterH, span - minCenterH);
  const minCenterZ = botMargin + boxH / 2;
  const maxCenterZ = Math.max(minCenterZ, wallH - boxH / 2 - topMargin);
  return {
    wallSide,
    span,
    wallH,
    slotSpan,
    boxH,
    topMargin,
    botMargin,
    sideMargin,
    minCenterH,
    maxCenterH,
    minCenterZ,
    maxCenterZ,
  };
}

export function getPrintWarnings(model: EnclosureModel): PrintWarningKey[] {
  const out: PrintWarningKey[] = [];
  if (hasLid(model)) {
    const c = model.lidClosure;
    const hasBottomParts =
      (c === "snap" && !isSplitSnapLid(model)) ||
      c === "clamshell" ||
      c === "thread" ||
      (c === "slide" && getSlideStyle(model) !== "inner") ||
      (Boolean(model.lidRibs) && !isSplitSnapLid(model));
    const hasTopEmboss =
      (Boolean(model.lidBorder) && model.lidBorderMode !== "engrave") ||
      (Boolean(model.lidFlutes) && model.lidPatternMode === "emboss") ||
      model.features.some((f) => (f.kind === "text" || f.kind === "svg") && f.face === "lid" && f.mode === "emboss");
    if (hasBottomParts && hasTopEmboss) out.push("lidEmbossOverhang");
  }
  const hasIslandCutout = model.features.some(
    (f) =>
      f.kind === "text" &&
      f.mode === "cutout" &&
      (f.font ?? "sans") !== "stencil" &&
      f.font !== "allerta-stencil" &&
      /[ABDOPQR04689]/i.test(f.text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")),
  );
  if (hasIslandCutout) out.push("cutoutIslands");
  if (model.hollow && model.wallFlutes && model.wallPatternMode !== "emboss" && model.wallThickness < 1.6) {
    out.push("thinWallPattern");
  }
  return out;
}
