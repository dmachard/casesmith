import { getClamshellSplitZ, getConsoleSlopeMetrics, getSlideStyle, hasLid } from "../enclosureMetrics";
import type { EnclosureModel, WallSide } from "../enclosureTypes";
import { clamp, r1 } from "../../math";
import { collectFloorObstacles, KEYHOLE } from "./reinforcements";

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
