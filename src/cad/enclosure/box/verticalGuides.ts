import type { Manifold } from "manifold-3d";
import type { EnclosureBuildCtx } from "../buildEnclosure";
import type { EnclosureFeature, EnclosureModel, ProfileShape, WallSide } from "../enclosureTypes";
import { boxAt, extrude2D, makeProfile2D } from "../manifoldPrimitives";

export function addStabilizerFoot(ctx: EnclosureBuildCtx): void {
  const { model, r, adds } = ctx;
  if (!model.stabilizerFoot) return;
  const footPadY = 12;
  const footPadX = 3;
  const fp = makeProfile2D(model.width + 2 * footPadX, model.depth + 2 * footPadY, r + 2, "rounded");
  adds.push(extrude2D(fp, 3, 0, [model.width / 2, model.depth / 2]));
}

const GUIDE_RAIL = {
  /** Half of the 2.0 mm card-edge slot (1.6 mm PCB + 0.4 mm sliding clearance). */
  halfSlotMm: 1.0,
  /** Thickness of each side rib forming the U-channel. */
  ribThicknessMm: 1.8,
  /** Overlap of each rib alongside the PCB edge. */
  pcbOverlapMm: 2.2,
  /** Outward extension of a standalone post when too far from the wall. */
  postOutwardMm: 2.2,
  /** Minimum Z offset above floor to treat a guide as an upper-tier rail. */
  upperTierThresholdMm: 0.5,
  /** Clearance kept below enclosure top rim for guide rails. */
  topClearanceMm: 2,
  /** Minimum usable rail/backstop height. */
  minRailHeightMm: 3,
  /** Margin kept around wall cutouts so rails do not obstruct ports. */
  cutoutClearanceMm: 1.5,
  /** Radial overlap into cylindrical walls for a watertight CSG union. */
  cylinderWallFuseMm: 0.6,
  /** Minimum radial margin from cylinder inner wall before skipping a rib. */
  cylinderEdgeMarginMm: 0.5,
  /** Overlap into flat rectangular walls for a watertight CSG union. */
  boxWallOverlapMm: 0.5,
  /** Maximum PCB-to-wall gap that still spans continuously to the wall. */
  maxWallSpanGapMm: 10,
  /** Minimum rib span length to emit geometry. */
  minRibSpanMm: 1.2,
  /** Thickness of the U-channel end backstop. */
  backstopThicknessMm: 1.8,
  /** Axial clearance between PCB edge and end backstop. */
  backstopGapMm: 0.3,
  /** Minimum backstop length to emit geometry. */
  minBackstopLenMm: 0.8,
  /** Minimum lift above z0 before emitting a raised-PCB bottom support. */
  minSupportLiftMm: 0.5,
  /** Clearance kept below enclosure top rim for PCB bottom supports. */
  supportTopClearanceMm: 3,
  /** Outward extension of the PCB bottom support beyond the PCB edge. */
  supportOutwardMm: 0.5,
  /** Minimum height and length for the PCB bottom support block. */
  minSupportHeightMm: 0.8,
  minSupportLenMm: 1.0,
} as const;

type WallCutoutFeature = Extract<EnclosureFeature, { kind: "wall-cutout" }>;
type VerticalGuide = NonNullable<EnclosureModel["verticalGuides"]>[number];

function guideBoxAt(
  axis: VerticalGuide["axis"],
  spanMid: number,
  perpCenter: number,
  z0: number,
  spanLen: number,
  perpWidth: number,
  height: number,
): Manifold {
  return axis === "x"
    ? boxAt(spanMid, perpCenter, z0, spanLen, perpWidth, height)
    : boxAt(perpCenter, spanMid, z0, perpWidth, spanLen, height);
}

function clampHeightForWallCutouts(
  wall: WallSide,
  center: number,
  halfSpan: number,
  maxHeight: number,
  z0: number,
  wallCutouts: readonly WallCutoutFeature[],
): number {
  let height = maxHeight;
  for (const p of wallCutouts) {
    if (p.wall !== wall) continue;
    if (Math.abs(center - p.pos) < p.width / 2 + halfSpan + GUIDE_RAIL.cutoutClearanceMm) {
      height = Math.min(height, p.z - p.height / 2 - GUIDE_RAIL.cutoutClearanceMm - z0);
    }
  }
  return height;
}

function computeGuideWallBounds(
  guide: VerticalGuide,
  perpPos: number,
  model: EnclosureModel,
  shape: ProfileShape,
): { wallStart: number; wallEnd: number } | null {
  const { width, depth, wallThickness } = model;
  if (shape === "cylinder") {
    const radius = Math.min(width, depth) / 2;
    const rFuse = Math.min(
      radius - GUIDE_RAIL.cylinderWallFuseMm,
      radius - wallThickness + GUIDE_RAIL.cylinderWallFuseMm,
    );
    const dx = Math.abs(perpPos - width / 2) + GUIDE_RAIL.ribThicknessMm / 2;
    if (dx >= rFuse - GUIDE_RAIL.cylinderEdgeMarginMm) return null;
    const wallHalf = Math.sqrt(rFuse * rFuse - dx * dx);
    return { wallStart: depth / 2 - wallHalf, wallEnd: depth / 2 + wallHalf };
  }
  const perpMax = guide.axis === "x" ? depth : width;
  if (
    perpPos - GUIDE_RAIL.ribThicknessMm / 2 < wallThickness ||
    perpPos + GUIDE_RAIL.ribThicknessMm / 2 > perpMax - wallThickness
  ) {
    return null;
  }
  const spanMax = guide.axis === "x" ? width : depth;
  return {
    wallStart: wallThickness - GUIDE_RAIL.boxWallOverlapMm,
    wallEnd: spanMax - wallThickness + GUIDE_RAIL.boxWallOverlapMm,
  };
}

function addGuideBackstopAndSupport(opts: {
  ctx: EnclosureBuildCtx;
  guide: VerticalGuide;
  end: { wall: WallSide; isStart: boolean };
  z0: number;
  backHeight: number;
  minSpanA: number;
  maxSpanB: number;
  wallCutouts: readonly WallCutoutFeature[];
}): void {
  const { ctx, guide, end, z0, backHeight, minSpanA, maxSpanB, wallCutouts } = opts;
  const { effectiveHeight, adds } = ctx;
  const { halfSlotMm, ribThicknessMm, pcbOverlapMm } = GUIDE_RAIL;
  const uWidth = 2 * (halfSlotMm + ribThicknessMm);
  const clampedBackH = clampHeightForWallCutouts(end.wall, guide.slotCenter, uWidth / 2, backHeight, z0, wallCutouts);
  const backStart = end.isStart
    ? Math.max(minSpanA, guide.spanStart - GUIDE_RAIL.backstopGapMm - GUIDE_RAIL.backstopThicknessMm)
    : guide.spanEnd + GUIDE_RAIL.backstopGapMm;
  const backEnd = end.isStart
    ? guide.spanStart - GUIDE_RAIL.backstopGapMm
    : Math.min(maxSpanB, guide.spanEnd + GUIDE_RAIL.backstopGapMm + GUIDE_RAIL.backstopThicknessMm);
  const backLen = backEnd - backStart;
  if (clampedBackH >= GUIDE_RAIL.minRailHeightMm && backLen >= GUIDE_RAIL.minBackstopLenMm) {
    adds.push(guideBoxAt(guide.axis, (backStart + backEnd) / 2, guide.slotCenter, z0, backLen, uWidth, clampedBackH));
  }

  if (guide.pcbBottomZ === undefined || guide.pcbBottomZ <= z0 + GUIDE_RAIL.minSupportLiftMm) return;
  const restH = Math.min(guide.pcbBottomZ, effectiveHeight - GUIDE_RAIL.supportTopClearanceMm) - z0;
  const restStart = end.isStart
    ? Math.max(minSpanA, guide.spanStart - GUIDE_RAIL.supportOutwardMm)
    : guide.spanEnd - pcbOverlapMm;
  const restEnd = end.isStart
    ? guide.spanStart + pcbOverlapMm
    : Math.min(maxSpanB, guide.spanEnd + GUIDE_RAIL.supportOutwardMm);
  const restLen = restEnd - restStart;
  if (restH >= GUIDE_RAIL.minSupportHeightMm && restLen >= GUIDE_RAIL.minSupportLenMm) {
    const restWidth = 2 * halfSlotMm + ribThicknessMm;
    adds.push(guideBoxAt(guide.axis, (restStart + restEnd) / 2, guide.slotCenter, z0, restLen, restWidth, restH));
  }
}

function computeGuideRibSpan(
  g: NonNullable<EnclosureBuildCtx["model"]["verticalGuides"]>[number],
  end: { wall: WallSide; isStart: boolean },
  bounds: { wallStart: number; wallEnd: number },
  isUpperFloor: boolean,
): [number, number] | null {
  const { pcbOverlapMm, postOutwardMm } = GUIDE_RAIL;
  const distToWall = end.isStart ? g.spanStart - bounds.wallStart : bounds.wallEnd - g.spanEnd;
  if (distToWall <= GUIDE_RAIL.maxWallSpanGapMm) {
    return end.isStart ? [bounds.wallStart, g.spanStart + pcbOverlapMm] : [g.spanEnd - pcbOverlapMm, bounds.wallEnd];
  }
  if (isUpperFloor) return null;
  return end.isStart
    ? [Math.max(bounds.wallStart, g.spanStart - postOutwardMm), g.spanStart + pcbOverlapMm]
    : [g.spanEnd - pcbOverlapMm, Math.min(bounds.wallEnd, g.spanEnd + postOutwardMm)];
}

export function addVerticalGuides(ctx: EnclosureBuildCtx): void {
  const { model, shape, effectiveHeight, adds } = ctx;
  const { floorThickness, features } = model;
  if (!model.verticalGuides || model.verticalGuides.length === 0) return;

  const { halfSlotMm, ribThicknessMm } = GUIDE_RAIL;
  const wallCutouts = features.filter((f): f is WallCutoutFeature => f.kind === "wall-cutout");

  for (const g of model.verticalGuides) {
    const z0 = Math.max(floorThickness, g.zStart ?? floorThickness);
    const isUpperFloor = z0 > floorThickness + GUIDE_RAIL.upperTierThresholdMm;
    const baseRailH = Math.max(0, Math.min(effectiveHeight - GUIDE_RAIL.topClearanceMm, g.zEnd) - z0);
    if (baseRailH < GUIDE_RAIL.minRailHeightMm) continue;

    const ends: { wall: WallSide; isStart: boolean }[] =
      g.axis === "x"
        ? [
            { wall: "left", isStart: true },
            { wall: "right", isStart: false },
          ]
        : [
            { wall: "front", isStart: true },
            { wall: "back", isStart: false },
          ];

    for (const end of ends) {
      let backH = baseRailH;
      let builtRibs = 0;
      let minSpanA = Infinity;
      let maxSpanB = -Infinity;

      for (const side of [-1, 1]) {
        const perpPos = g.slotCenter + side * (halfSlotMm + ribThicknessMm / 2);
        const railH = clampHeightForWallCutouts(end.wall, perpPos, ribThicknessMm / 2, baseRailH, z0, wallCutouts);
        if (railH < GUIDE_RAIL.minRailHeightMm) continue;

        const bounds = computeGuideWallBounds(g, perpPos, model, shape);
        if (!bounds) continue;
        const span = computeGuideRibSpan(g, end, bounds, isUpperFloor);
        if (!span) continue;
        const [spanA, spanB] = span;
        const spanLen = spanB - spanA;
        if (spanLen < GUIDE_RAIL.minRibSpanMm) continue;
        builtRibs++;
        backH = Math.min(backH, railH);
        minSpanA = Math.min(minSpanA, spanA);
        maxSpanB = Math.max(maxSpanB, spanB);

        adds.push(guideBoxAt(g.axis, (spanA + spanB) / 2, perpPos, z0, spanLen, ribThicknessMm, railH));
      }

      if (builtRibs === 2) {
        addGuideBackstopAndSupport({ ctx, guide: g, end, z0, backHeight: backH, minSpanA, maxSpanB, wallCutouts });
      }
    }
  }
}
