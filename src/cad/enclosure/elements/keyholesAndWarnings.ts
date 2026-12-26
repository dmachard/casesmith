import { getClamshellSplitZ, getConsoleSlopeMetrics, getSlideStyle, hasLid } from "../enclosureMetrics";
import type { EnclosureFeature, EnclosureModel, WallSide } from "../enclosureTypes";
import { clamp, r1 } from "../../math";
import { collectScrewBosses, computeDividerElements, computeReinforcementElements } from "./reinforcements";

const KEYHOLE = {
  /** Minimum outer enclosure size (mm) to place floor keyholes. */
  minEnclosureSpanMm: 24,
  /** Inset from inner walls (extra Y margin at bottom for the Ø7.6 mm keyhole head). */
  wallInsetXMm: 6,
  wallInsetBottomMm: 9.5,
  wallInsetTopMm: 6,
  /** Clearance (mm) around floor obstacles (standoffs, holes, cutouts, ribs, cradles). */
  obstacleMarginMm: 1.6,
  /** DIN clip M3 hole radius + half cradle pad (mm). */
  dinHoleRadiusMm: 3.2,
  cradleFootHalfPadMm: 2.5,
  /** Cylinder inner radius safety margin (mm). */
  cylinderWallMarginMm: 1.5,
  /** Keyhole geometry: Ø7.6 head (r=3.8) at y-4, 4.2×8.2 slot (halfW=2.1, halfH=4.1). */
  headRadiusMm: 3.8,
  headOffsetYMm: 4,
  slotHalfWidthMm: 2.1,
  slotHalfHeightMm: 4.1,
  footprintTopOffsetMm: 7.8,
  /** Minimum center-to-center spacing (mm) between two keyholes, and width threshold for 2 keyholes. */
  minSpacingMm: 12,
  twoKeyholesMinSpanMm: 18,
  centerHalfGapMm: 4,
  defaultYFraction: 0.6,
  targetXLeftFraction: 0.25,
  targetXRightFraction: 0.75,
  searchStepMm: 2,
  epsilonMm: 1e-4,
} as const;

function pushFeatureFloorObstacle(
  f: EnclosureFeature,
  margin: number,
  circles: { x: number; y: number; r: number }[],
  rects: { x0: number; x1: number; y0: number; y1: number }[],
): void {
  if (
    f.kind === "standoff" &&
    !f.onLid &&
    (!f.face || f.face === "floor") &&
    f.side !== "outer" &&
    f.outerDiameter > 0
  ) {
    circles.push({ x: f.x, y: f.y, r: f.outerDiameter / 2 + margin });
  } else if (f.kind === "hole" && f.diameter > 0) {
    circles.push({ x: f.x, y: f.y, r: f.diameter / 2 + margin });
  } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
    rects.push({
      x0: f.x - f.width / 2 - margin,
      x1: f.x + f.width / 2 + margin,
      y0: f.y - f.height / 2 - margin,
      y1: f.y + f.height / 2 + margin,
    });
  }
}

/** Collects 2D floor obstacle circles and rectangles padded by `margin` (mm). */
function collectFloorObstacles(
  model: EnclosureModel,
  excluded: ReadonlySet<string>,
  margin: number,
): { circles: { x: number; y: number; r: number }[]; rects: { x0: number; x1: number; y0: number; y1: number }[] } {
  const circles: { x: number; y: number; r: number }[] = [];
  const rects: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const f of model.features) pushFeatureFloorObstacle(f, margin, circles, rects);
  for (const b of collectScrewBosses(model, excluded)) circles.push({ x: b.x, y: b.y, r: b.r + margin });
  if (model.dinRailClip) {
    const holeOff = model.dinRailSize === 15 ? 5 : 10;
    const r = KEYHOLE.dinHoleRadiusMm + margin;
    circles.push(
      { x: model.width / 2, y: model.depth / 2 - holeOff, r },
      { x: model.width / 2, y: model.depth / 2 + holeOff, r },
    );
  }
  const pad = KEYHOLE.cradleFootHalfPadMm + margin;
  for (const c of model.pcbCradles ?? []) {
    for (const [cx, cy] of [
      [c.x, c.y],
      [c.x + c.width, c.y],
      [c.x, c.y + c.depth],
      [c.x + c.width, c.y + c.depth],
    ]) {
      rects.push({ x0: cx - pad, x1: cx + pad, y0: cy - pad, y1: cy + pad });
    }
  }
  for (const el of [...computeReinforcementElements(model), ...computeDividerElements(model)]) {
    const { cx, cy, w, d } = el.box;
    rects.push({ x0: cx - w / 2 - margin, x1: cx + w / 2 + margin, y0: cy - d / 2 - margin, y1: cy + d / 2 + margin });
  }
  return { circles, rects };
}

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

function hasLidEmbossOverhang(model: EnclosureModel): boolean {
  if (!hasLid(model)) return false;
  const c = model.lidClosure;
  const hasBottomParts =
    (c === "snap" && !isSplitSnapLid(model)) ||
    c === "clamshell" ||
    c === "thread" ||
    (c === "slide" && getSlideStyle(model) !== "inner") ||
    (Boolean(model.lidRibs) && !isSplitSnapLid(model));
  if (!hasBottomParts) return false;
  return (
    (Boolean(model.lidBorder) && model.lidBorderMode !== "engrave") ||
    (Boolean(model.lidFlutes) && model.lidPatternMode === "emboss") ||
    model.features.some((f) => (f.kind === "text" || f.kind === "svg") && f.face === "lid" && f.mode === "emboss")
  );
}

export function getPrintWarnings(model: EnclosureModel): PrintWarningKey[] {
  const out: PrintWarningKey[] = [];
  if (hasLidEmbossOverhang(model)) out.push("lidEmbossOverhang");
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
