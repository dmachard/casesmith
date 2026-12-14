import type { Manifold } from "manifold-3d";
import {
  computeDividerElements,
  computeKeyholePositions,
  computeReinforcementElements,
  computeWallVentSlotXs,
  getWallVentCenterZ,
  getWallVentLayout,
  getWallVentStartX,
  KEYHOLE_CUTOUT,
} from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getFlushSlideMetrics,
  getGasketGrooveMetrics,
  getHandleMetrics,
  getHingeMetrics,
  getInvertedLidBossHeight,
  getLidScrewPositions,
  getOuterSlideMetrics,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  type EnclosureFeature,
  type EnclosureModel,
  type ProfileShape,
  type WallPattern,
  type WallSide,
} from "./enclosureTypes";
import { buildWallPattern2D } from "./wallPatterns";
import { getTextExclusionSize } from "./strokeFont";
import { CadError } from "../errors";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeChamferedBase,
  extrudeProfileRing,
  extrudeWallRail,
  getApi,
  makeHelicalThread,
  makeProfile2D,
  makeTextCutters,
  makeWallCutoutSolid,
  rotateAndTranslate,
  safeDelete,
  unionAll,
  xCylAt,
} from "./manifoldPrimitives";

export {
  featureFromSurfaceHit,
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHandleMetrics,
  getHingeMetrics,
  getLidScrewPositions,
  getOuterSlideMetrics,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  hasLid,
  SCREW_BOSS_RADIUS,
  SCREW_MIN_PCB_MARGIN,
  textFeatureFromSurfaceHit,
  type BoxAutoElement,
  type DividerDirection,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type SlideStyle,
  type TextMode,
  type SwivelMode,
  type LidOptions,
  type PcbCornerCradle,
  type ProfileShape,
  type ScrewSize,
  type ScrewSpec,
  type SurfaceHit,
  type VentilationMode,
  type VerticalPcbGuide,
  type WallPattern,
  type WallShelfLedge,
  type WallSide,
} from "./enclosureTypes";
export { buildDinClip, manifoldToBinaryStl, manifoldToMeshData, setManifold } from "./manifoldPrimitives";
export {
  buildButtonsExport,
  buildLidButtonsPreview,
  getLidButtonMetrics,
  type LidButtonMetrics,
} from "./enclosureButtons";
export {
  computeDividerElements,
  computeKeyholePositions,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  getPrintWarnings,
  type PrintWarningKey,
} from "./enclosureElements";
export { buildLid } from "./enclosureLid";

interface EnclosureBuildCtx {
  model: EnclosureModel;
  r: number;
  shape: ProfileShape;
  angleDeg: number;
  slope: ReturnType<typeof getConsoleSlopeMetrics>;
  isSloped: boolean;
  effectiveHeight: number;
  innerW: number;
  innerD: number;
  innerH: number;
  adds: Manifold[];
  cuts: Manifold[];
}

function addStabilizerFoot(ctx: EnclosureBuildCtx): void {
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

function addGuideBackstopAndSupport(
  ctx: EnclosureBuildCtx,
  guide: VerticalGuide,
  end: { wall: WallSide; isStart: boolean },
  z0: number,
  backHeight: number,
  minSpanA: number,
  maxSpanB: number,
  wallCutouts: readonly WallCutoutFeature[],
): void {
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

function addVerticalGuides(ctx: EnclosureBuildCtx): void {
  const { model, shape, effectiveHeight, adds } = ctx;
  const { floorThickness, features } = model;
  if (!model.verticalGuides || model.verticalGuides.length === 0) return;

  const { halfSlotMm, ribThicknessMm, pcbOverlapMm, postOutwardMm } = GUIDE_RAIL;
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
        const { wallStart, wallEnd } = bounds;

        const distToWall = end.isStart ? g.spanStart - wallStart : wallEnd - g.spanEnd;
        let spanA: number;
        let spanB: number;
        if (distToWall <= GUIDE_RAIL.maxWallSpanGapMm) {
          spanA = end.isStart ? wallStart : g.spanEnd - pcbOverlapMm;
          spanB = end.isStart ? g.spanStart + pcbOverlapMm : wallEnd;
        } else {
          if (isUpperFloor) continue;
          spanA = end.isStart ? Math.max(wallStart, g.spanStart - postOutwardMm) : g.spanEnd - pcbOverlapMm;
          spanB = end.isStart ? g.spanStart + pcbOverlapMm : Math.min(wallEnd, g.spanEnd + postOutwardMm);
        }

        const spanLen = spanB - spanA;
        if (spanLen < GUIDE_RAIL.minRibSpanMm) continue;
        builtRibs++;
        backH = Math.min(backH, railH);
        minSpanA = Math.min(minSpanA, spanA);
        maxSpanB = Math.max(maxSpanB, spanB);

        adds.push(guideBoxAt(g.axis, (spanA + spanB) / 2, perpPos, z0, spanLen, ribThicknessMm, railH));
      }

      if (builtRibs === 2) {
        addGuideBackstopAndSupport(ctx, g, end, z0, backH, minSpanA, maxSpanB, wallCutouts);
      }
    }
  }
}

function addSideHandles(ctx: EnclosureBuildCtx): void {
  const { model, shape, isSloped, effectiveHeight, adds, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  if (!(model.hollow && model.handles && !isSloped && shape !== "cylinder")) return;
  const { valid, handleW, handleH, handleZ } = getHandleMetrics(model, effectiveHeight);
  if (!valid) return;

  for (const wall of ["left", "right"] as const) {
    // Raised outer bezel (+0.5 mm proud) + clean through-slot
    adds.push(
      makeWallCutoutSolid(
        {
          id: `handle_rim_${wall}`,
          kind: "wall-cutout",
          wall,
          pos: depth / 2,
          z: handleZ,
          width: handleW + 3,
          height: handleH + 3,
          shape: "slot",
        },
        width,
        depth,
        wallThickness + 0.5,
      ),
    );
    cuts.push(
      makeWallCutoutSolid(
        {
          id: `handle_${wall}`,
          kind: "wall-cutout",
          wall,
          pos: depth / 2,
          z: handleZ,
          width: handleW,
          height: handleH,
          shape: "slot",
        },
        width,
        depth,
        wallThickness + 4,
      ),
    );
  }
}

function addFeetPockets(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!(model.hollow && model.feet)) return;
  const { positions, socketR, pocketDepth } = getFeetMetrics(model);
  for (const [fx, fy] of positions) {
    cuts.push(cylAt(fx, fy, -0.2, socketR, pocketDepth + 0.2, 24));
  }
}

function buildFeetSet(model: EnclosureModel, inPlace: boolean): { solid: Manifold; volume: number } | null {
  if (!(model.hollow && model.feet)) return null;
  const { positions, stemR, footR, pocketDepth, footH } = getFeetMetrics(model);
  if (positions.length === 0) return null;
  const { Manifold } = getApi();
  const spacing = footR * 2 + 4;
  const stemH = Math.max(0.5, pocketDepth - 0.15);
  const zBase = inPlace ? -footH : 0;
  const parts: Manifold[] = [];
  try {
    for (let i = 0; i < positions.length; i++) {
      const gx = inPlace ? positions[i][0] : (i % 2) * spacing;
      const gy = inPlace ? positions[i][1] : Math.floor(i / 2) * spacing;
      const pad = cylAt(gx, gy, zBase, footR, footH, 28);
      let rawStem: Manifold | null = null;
      let stem: Manifold | null = null;
      try {
        rawStem = Manifold.cylinder(stemH, stemR, stemR - 0.25, 24, false);
        stem = rawStem.translate([gx, gy, zBase + footH]);
        parts.push(unionAll(pad, [stem]));
        stem = null;
      } finally {
        safeDelete(rawStem, stem);
      }
    }
    const [first, ...rest] = parts;
    parts.length = 0;
    const solid = unionAll(first, rest);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(...parts);
    throw err;
  }
}

/** Builds a printable 2×2 grid of 4 snap-in feet laid flat on Z = 0 (support-free). */
export function buildFeetExport(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  return buildFeetSet(model, false);
}

/** Builds the 4 snap-in feet positioned underneath the enclosure corners for 3D viewport preview. */
export function buildFeetPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  return buildFeetSet(model, true);
}

function addHingeParts(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, adds, cuts } = ctx;
  if (!(model.hollow && model.lidClosure === "hinge" && !isSloped && model.width >= 24)) return;
  const { width, depth, wallThickness } = model;
  const { barrelR, pinR, yOffset, barrelSpan, latchW, pivotZ } = getHingeMetrics(model);
  const cy = depth + yOffset;
  const barrelZ = effectiveHeight + pivotZ;
  const barrel = xCylAt(width / 2 - barrelSpan / 2, cy, barrelZ, barrelR, barrelR, barrelSpan, 24);
  const bridgeD = yOffset + wallThickness * 0.5;
  const bridgeH = Math.max(1.0, barrelR - pivotZ);
  const bridge = boxAt(
    width / 2,
    depth - wallThickness * 0.5 + bridgeD / 2,
    effectiveHeight - bridgeH,
    barrelSpan,
    bridgeD,
    bridgeH,
  );
  adds.push(barrel, bridge);

  const socketDepth = 4.5;
  const xLeft = width / 2 - barrelSpan / 2 - 0.5;
  const xRight = width / 2 + barrelSpan / 2 + 0.5 - socketDepth;
  // Conical lead-in chamfers on both barrel ends for easy snap-in assembly
  cuts.push(
    xCylAt(xLeft, cy, barrelZ, pinR, pinR, socketDepth, 20),
    xCylAt(xRight, cy, barrelZ, pinR, pinR, socketDepth, 20),
    xCylAt(width / 2 - barrelSpan / 2 - 0.1, cy, barrelZ, pinR + 0.6, pinR, 1.2, 20),
    xCylAt(width / 2 + barrelSpan / 2 - 1.1, cy, barrelZ, pinR, pinR + 0.6, 1.2, 20),
    boxAt(width / 2, 0.35, effectiveHeight - 1.4, latchW + 1.6, 1.0, 1.4),
  );
}

function addSwivelParts(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, adds, cuts } = ctx;
  if (!(model.hollow && model.lidClosure === "swivel" && !isSloped && model.width >= 20 && model.depth >= 20)) return;
  const { mode, px, py, bossR, pinR, pinH, snapHeadR, detentX, detentY, detentR, detentH } = getSwivelMetrics(model);
  const bossH = effectiveHeight - model.floorThickness;
  if (mode === "snap" && bossH > 1.5) {
    const slotDepth = Math.min(4.0, Math.max(1.2, bossH - 1.5));
    const reliefR = pinR + 0.6;
    const headH = 0.65;
    let boss = cylAt(px, py, model.floorThickness, bossR, bossH, 24);
    const pocket = cylAt(px, py, effectiveHeight - slotDepth, reliefR, slotDepth + 0.5, 24);
    const stem = cylAt(px, py, effectiveHeight - slotDepth - 0.5, pinR, slotDepth + 0.5 + pinH - headH + 0.05, 24);
    const rawHead = getApi().Manifold.cylinder(headH, snapHeadR, pinR * 0.85, 24, false);
    const head = rawHead.translate([px, py, effectiveHeight + pinH - headH]);
    rawHead.delete();
    const slot = boxAt(px, py, effectiveHeight - slotDepth, 0.9, reliefR * 2 + 0.4, slotDepth + pinH + 0.6);
    boss = diffAll(boss, [pocket]);
    boss = unionAll(boss, [stem, head]);
    boss = diffAll(boss, [slot]);
    adds.push(boss);
  } else {
    if (bossH > 1) {
      adds.push(cylAt(px, py, model.floorThickness, bossR, bossH, 24));
    }
    if (mode === "snap") {
      adds.push(cylAt(px, py, effectiveHeight - 0.2, pinR, pinH + 0.2, 24));
      adds.push(cylAt(px, py, effectiveHeight + pinH - 0.55, snapHeadR, 0.55, 24));
      cuts.push(boxAt(px, py, effectiveHeight + 0.1, 0.9, snapHeadR * 2 + 0.6, pinH + 0.8));
    } else {
      const spec = getScrewSpec("M3");
      const holeDepth = Math.max(1, Math.min(9, bossH - 1));
      cuts.push(cylAt(px, py, effectiveHeight - holeDepth, spec.pilotRadius, holeDepth + 0.5, 20));
    }
  }
  // Small closure detent nub on opposite front-right wall rim
  adds.push(cylAt(detentX, detentY, effectiveHeight - 0.1, detentR, detentH + 0.1, 16));
}

function addThreadNeck(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds } = ctx;
  const { width, depth } = model;
  if (!(model.hollow && model.lidClosure === "thread" && model.profileShape === "cylinder" && effectiveHeight >= 16)) {
    return;
  }
  const { threadDepth, pitch, turns, neckH, neckR, neckInnerR, halfRoot, halfCrest } = getThreadMetrics(model);
  if (neckInnerR < 4 || neckR <= neckInnerR + 0.8) return;
  const cx = width / 2;
  const cy = depth / 2;
  adds.push(
    extrudeProfileRing(
      cx,
      cy,
      neckR * 2,
      neckR * 2,
      neckInnerR * 2,
      neckInnerR * 2,
      neckR,
      neckInnerR,
      effectiveHeight - neckH - 0.5,
      neckH + 0.5,
      "cylinder",
      0,
    ),
    makeHelicalThread(
      cx,
      cy,
      effectiveHeight - neckH + 1.1,
      neckR - 0.15,
      threadDepth + 0.15,
      pitch,
      turns,
      halfRoot,
      halfCrest,
    ),
  );
}

function addSlideGroove(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!(model.lidClosure === "slide" && innerW > 6 && innerD > 6 && innerH > 5)) return;

  const slideStyle = getSlideStyle(model);
  if (slideStyle === "flush") {
    const { clear, skirtThick, dropH, ribOut, ribH, entry, horiz, pocketLen } = getFlushSlideMetrics(model);
    const pocketD = skirtThick + clear;
    const grooveD = pocketD + ribOut + 0.08;
    const grooveH = ribH + clear;
    if (horiz) {
      const len = pocketLen + 1;
      const cx = entry === "right" ? width - (pocketLen - 1) / 2 : (pocketLen - 1) / 2;
      for (const wallY of [0, depth]) {
        const py = wallY === 0 ? (pocketD - 0.5) / 2 : depth - (pocketD - 0.5) / 2;
        const gy = wallY === 0 ? (grooveD - 0.5) / 2 : depth - (grooveD - 0.5) / 2;
        cuts.push(boxAt(cx, py, effectiveHeight - dropH - clear, len, pocketD + 0.5, dropH + clear + 0.6));
        cuts.push(boxAt(cx, gy, effectiveHeight - dropH - clear, len, grooveD + 0.5, grooveH));
      }
    } else {
      const len = pocketLen + 1;
      const cy = entry === "back" ? depth - (pocketLen - 1) / 2 : (pocketLen - 1) / 2;
      for (const wallX of [0, width]) {
        const px = wallX === 0 ? (pocketD - 0.5) / 2 : width - (pocketD - 0.5) / 2;
        const gx = wallX === 0 ? (grooveD - 0.5) / 2 : width - (grooveD - 0.5) / 2;
        cuts.push(boxAt(px, cy, effectiveHeight - dropH - clear, pocketD + 0.5, len, dropH + clear + 0.6));
        cuts.push(boxAt(gx, cy, effectiveHeight - dropH - clear, grooveD + 0.5, len, grooveH));
      }
    }
    return;
  }

  if (slideStyle === "outer") {
    const { railOut, railH, railTopLand, horiz, railSpan } = getOuterSlideMetrics(model);
    const axis = horiz ? "x" : "y";
    const centerAxis = horiz ? width / 2 : depth / 2;
    const farPos = horiz ? depth : width;
    adds.push(
      extrudeWallRail(
        [
          [0, -railH],
          [0, 0],
          [railOut, 0],
          [railOut, -railTopLand],
        ],
        railSpan,
        axis,
        centerAxis,
        farPos,
        effectiveHeight,
      ),
      extrudeWallRail(
        [
          [0, -railH],
          [-railOut, -railTopLand],
          [-railOut, 0],
          [0, 0],
        ],
        railSpan,
        axis,
        centerAxis,
        0,
        effectiveHeight,
      ),
    );
    return;
  }

  const { grooveH, topRail } = getSlideGrooveMetrics(model);
  const grooveZ = effectiveHeight - topRail - grooveH;
  const grooveInset = Math.min(1.0, wallThickness * 0.5);
  const entry = getSlideEntryWall(model);

  const gW = innerW + (entry === "left" || entry === "right" ? grooveInset : 2 * grooveInset);
  const gD = innerD + (entry === "front" || entry === "back" ? grooveInset : 2 * grooveInset);
  const gCx = width / 2 + (entry === "right" ? -grooveInset / 2 : entry === "left" ? grooveInset / 2 : 0);
  const gCy = depth / 2 + (entry === "back" ? -grooveInset / 2 : entry === "front" ? grooveInset / 2 : 0);
  cuts.push(boxAt(gCx, gCy, grooveZ, gW, gD, grooveH));

  const rCorner = model.cornerRadius ?? 0;
  const edgeMargin = Math.max(wallThickness, rCorner);
  const lipSpanD = Math.max(0, depth - 2 * edgeMargin);
  const lipSpanW = Math.max(0, width - 2 * edgeMargin);
  const fullOpenH = grooveH + topRail + 0.5;
  if (entry === "right") {
    cuts.push(
      boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, grooveH),
    );
    if (lipSpanD >= 8) {
      cuts.push(boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, lipSpanD, fullOpenH));
    }
  } else if (entry === "left") {
    cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, grooveH));
    if (lipSpanD >= 8) {
      cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, lipSpanD, fullOpenH));
    }
  } else if (entry === "back") {
    cuts.push(
      boxAt(width / 2, depth - wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, grooveH),
    );
    if (lipSpanW >= 8) {
      cuts.push(boxAt(width / 2, depth - wallThickness / 2, grooveZ, lipSpanW, wallThickness + 2, fullOpenH));
    }
  } else {
    cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, grooveH));
    if (lipSpanW >= 8) {
      cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, lipSpanW, wallThickness + 2, fullOpenH));
    }
  }

  // Locking screw post at the end of the slide groove (stops directly beneath the lid at grooveZ)
  if (
    model.slideLockScrew &&
    !(model.excludedElementIds ?? []).includes("lid_slide_lock") &&
    grooveZ > floorThickness + 3
  ) {
    const spec = getScrewSpec(model.screwSize);
    const [sx, sy] = getSlideLockScrewPos(model);
    const bossH = grooveZ - floorThickness;
    const holeDepth = Math.min(10, bossH - 1);
    adds.push(cylAt(sx, sy, floorThickness, spec.bossRadius, bossH));
    if (holeDepth >= 2) {
      cuts.push(cylAt(sx, sy, grooveZ - holeDepth, spec.pilotRadius, holeDepth + 0.5));
    }
  }
}

function addShelfLedges(ctx: EnclosureBuildCtx): void {
  const { model, shape, adds } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!model.shelfLedges || model.shelfLedges.length === 0 || shape === "cylinder") return;

  const ledgeH = 2.4;
  for (const s of model.shelfLedges) {
    const len = s.spanEnd - s.spanStart;
    if (len < 4 || s.zTop - ledgeH < floorThickness + 2) continue;
    const mid = (s.spanStart + s.spanEnd) / 2;
    const d = s.depth + 0.5;
    if (s.wall === "left") adds.push(boxAt(wallThickness - 0.5 + d / 2, mid, s.zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "right")
      adds.push(boxAt(width - wallThickness + 0.5 - d / 2, mid, s.zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "front") adds.push(boxAt(mid, wallThickness - 0.5 + d / 2, s.zTop - ledgeH, len, d, ledgeH));
    else adds.push(boxAt(mid, depth - wallThickness + 0.5 - d / 2, s.zTop - ledgeH, len, d, ledgeH));
  }
}

function addPcbCradles(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!model.pcbCradles || model.pcbCradles.length === 0) return;

  const clampX = (v: number) => Math.max(wallThickness - 0.4, Math.min(width - wallThickness + 0.4, v));
  const clampY = (v: number) => Math.max(wallThickness - 0.4, Math.min(depth - wallThickness + 0.4, v));
  const addRect = (x0: number, x1: number, y0: number, y1: number, z0: number, h: number) => {
    const ax = clampX(Math.min(x0, x1));
    const bx = clampX(Math.max(x0, x1));
    const ay = clampY(Math.min(y0, y1));
    const by = clampY(Math.max(y0, y1));
    if (bx - ax < 0.6 || by - ay < 0.6 || h < 0.6) return;
    adds.push(boxAt((ax + bx) / 2, (ay + by) / 2, z0, bx - ax, by - ay, h));
  };
  for (const c of model.pcbCradles) {
    const seatH = Math.min(c.z, effectiveHeight - 2) - floorThickness;
    const rimH = Math.min(2.4, Math.max(0, effectiveHeight - 1 - c.z));
    if (seatH < 0.8) continue;
    const leg = Math.min(3.5, c.width * 0.35, c.depth * 0.35);
    const gap = 0.25;
    const rimT = 1.6;
    const seatIn = Math.min(1.6, c.width * 0.25, c.depth * 0.25);
    for (const sx of [-1, 1] as const) {
      for (const sy of [-1, 1] as const) {
        const cx = sx < 0 ? c.x : c.x + c.width;
        const cy = sy < 0 ? c.y : c.y + c.depth;
        addRect(
          cx + sx * (gap + rimT),
          cx - sx * seatIn,
          cy + sy * (gap + rimT),
          cy - sy * seatIn,
          floorThickness,
          seatH,
        );
        if (rimH >= 0.8) {
          addRect(cx + sx * (gap + rimT), cx - sx * leg, cy + sy * gap, cy + sy * (gap + rimT), c.z, rimH);
          addRect(cx + sx * gap, cx + sx * (gap + rimT), cy + sy * (gap + rimT), cy - sy * leg, c.z, rimH);
        }
      }
    }
  }
}

function addScrewBosses(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const hasScrews = model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews);
  if (!(hasScrews && innerW > 12 && innerD > 12 && innerH > 3)) return;
  const spec = getScrewSpec(model.screwSize);
  if (model.screwsInverted) {
    const lidBossH = getInvertedLidBossHeight(model);
    const boxBossH = Math.max(0, innerH - lidBossH);
    const cbDepth = Math.min(1.2, model.floorThickness * 0.6);
    for (const [sx, sy] of getLidScrewPositions(model)) {
      if (boxBossH > 0) adds.push(cylAt(sx, sy, model.floorThickness, spec.bossRadius, boxBossH));
      cuts.push(cylAt(sx, sy, -1, spec.throughRadius, effectiveHeight - lidBossH + 2));
      cuts.push(cylAt(sx, sy, -0.2, spec.counterboreRadius, cbDepth + 0.2));
    }
    return;
  }
  const holeDepth = Math.min(12, innerH);
  for (const [sx, sy] of getLidScrewPositions(model)) {
    adds.push(cylAt(sx, sy, model.floorThickness, spec.bossRadius, innerH));
    cuts.push(cylAt(sx, sy, effectiveHeight - holeDepth, spec.pilotRadius, holeDepth + 1));
  }
}

function addStandoffs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  const baseZ = model.hollow ? model.floorThickness : model.height;
  for (const f of model.features) {
    if (f.kind !== "standoff") continue;
    if (!(f.outerDiameter > 0 && f.height > 0)) continue;
    adds.push(cylAt(f.x, f.y, baseZ, f.outerDiameter / 2, f.height));
    if (f.holeDiameter > 0 && f.holeDiameter < f.outerDiameter) {
      cuts.push(cylAt(f.x, f.y, baseZ, f.holeDiameter / 2, f.height + 1));
    }
  }
}

function addMountingTabs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  if (!model.mountingTabs) return;
  const spec = getScrewSpec(model.mountingTabScrewSize ?? "M4");
  const tabW = 12;
  const tabD = Math.min(16, model.depth);
  const tabH = 3;
  const cy = model.depth / 2;
  for (const side of [-1, 1]) {
    const cx = side < 0 ? -tabW / 2 + 1 : model.width + tabW / 2 - 1;
    const holeX = side < 0 ? -tabW / 2 : model.width + tabW / 2;
    adds.push(extrude2D(makeProfile2D(tabW + 2, tabD, 3), tabH, 0, [cx, cy]));
    cuts.push(cylAt(holeX, cy, -1, spec.throughRadius, tabH + 2));
  }
}

function addDinClipHoles(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!model.dinRailClip) return;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  const holeOff = model.dinRailSize === 15 ? 5 : 10;
  for (const dy of [-holeOff, holeOff]) {
    cuts.push(cylAt(cx, cy + dy, -1, 1.7, model.floorThickness + 2));
    const cbDepth = Math.min(1.2, model.floorThickness * 0.5);
    cuts.push(cylAt(cx, cy + dy, model.floorThickness - cbDepth, 2.9, cbDepth + 0.3));
  }
}

function addKeyholes(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  const cutH = model.floorThickness + 2;
  for (const [kx, ky] of computeKeyholePositions(model)) {
    // Ø7.6 mm screw head at the bottom + Ø4.2 mm locking slot upward
    cuts.push(cylAt(kx, ky - KEYHOLE_CUTOUT.headOffsetYMm, -1, KEYHOLE_CUTOUT.headRadiusMm, cutH));
    cuts.push(
      extrude2D(
        makeProfile2D(KEYHOLE_CUTOUT.slotWidthMm, KEYHOLE_CUTOUT.slotLengthMm, KEYHOLE_CUTOUT.slotCornerRadiusMm),
        cutH,
        -1,
        [kx, ky],
      ),
    );
  }
}

function addGasketGroove(ctx: EnclosureBuildCtx): void {
  const { model, r, shape, angleDeg, isSloped, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  const gasket = getGasketGrooveMetrics(wallThickness);
  if (!(model.hollow && model.gasketGroove && gasket.supported && !isSloped && model.lidClosure !== "clamshell")) {
    return;
  }
  const { grooveW, grooveD, minInnerSpan } = gasket;
  const gInnerW = width - wallThickness - grooveW;
  const gInnerD = depth - wallThickness - grooveW;
  if (gInnerW <= minInnerSpan || gInnerD <= minInnerSpan) return;
  cuts.push(
    extrudeProfileRing(
      width / 2,
      depth / 2,
      width - wallThickness + grooveW,
      depth - wallThickness + grooveW,
      gInnerW,
      gInnerD,
      Math.max(0, r - (wallThickness - grooveW) / 2),
      Math.max(0, r - (wallThickness + grooveW) / 2),
      effectiveHeight - grooveD,
      grooveD + 0.5,
      shape,
      angleDeg,
    ),
  );
}

function addConsoleSlopeCut(ctx: EnclosureBuildCtx): void {
  const { model, slope, isSloped, effectiveHeight, cuts } = ctx;
  if (!isSloped) return;
  const { Manifold } = getApi();
  const bigW = model.width + 40;
  const bigD = model.depth * 3 + 40;
  const bigH = effectiveHeight + 40;
  const rawBox = Manifold.cube([bigW, bigD, bigH], false);
  let centered: Manifold;
  try {
    centered = rawBox.translate([-bigW / 2, -bigD / 2, 0]);
  } finally {
    safeDelete(rawBox);
  }
  cuts.push(rotateAndTranslate(centered, [slope.angleDeg, 0, 0], [model.width / 2, 0, slope.frontH]));
}

function addFeatureCutouts(ctx: EnclosureBuildCtx, skipText: boolean): void {
  const { model, shape, adds, cuts } = ctx;
  const { width, depth, height, wallThickness, features } = model;
  for (const f of features) {
    if (f.kind === "hole" && f.diameter > 0) {
      cuts.push(cylAt(f.x, f.y, -1, f.diameter / 2, height + 2));
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      cuts.push(boxAt(f.x, f.y, -1, f.width, f.height, height + 2));
    } else if (f.kind === "wall-cutout" && f.width > 0 && f.height > 0) {
      const effWall = shape === "rounded" ? wallThickness : Math.min(width, depth) * 0.35;
      cuts.push(makeWallCutoutSolid(f, width, depth, effWall));
    } else if (!skipText && f.kind === "text" && f.face !== "lid") {
      const solids = makeTextCutters(f, model);
      if (f.mode === "emboss") adds.push(...solids);
      else cuts.push(...solids);
    }
  }
}

const WALL_FLUTES = {
  /** Flute slot width, center-to-center pitch, and pill corner radius (mm). */
  slotWidthMm: 1.4,
  pitchMm: 3.2,
  cornerRadiusMm: 0.7,
  /** Maximum groove depth (mm) and max fraction of wallThickness so walls stay watertight. */
  maxDepthMm: 0.6,
  depthWallRatio: 0.28,
  /** Vertical margins from floor and top rim (mm), plus minimum usable flute height. */
  bottomMarginMm: 1.5,
  topMarginMm: 3.0,
  slideTopExtraMm: 2.5,
  minSlotHeightMm: 4,
  /** Margin kept clear of corners, wall ports, side vents, and mounting tabs (mm). */
  cornerPadMm: 2.0,
  portMarginMm: 1.5,
  ventMarginMm: 2.0,
  mountingTabClearanceMm: 9,
} as const;

function addWallFlutes(ctx: EnclosureBuildCtx): void {
  const { model, r, shape, slope, isSloped, effectiveHeight, adds, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness, features } = model;
  if (!(model.hollow && model.wallFlutes)) return;

  const grooveDepth = Math.min(WALL_FLUTES.maxDepthMm, wallThickness * WALL_FLUTES.depthWallRatio);
  const zMin = floorThickness + WALL_FLUTES.bottomMarginMm;
  const topClear =
    model.lidClosure === "slide"
      ? getSlideGrooveMetrics(model).grooveH + WALL_FLUTES.slideTopExtraMm
      : WALL_FLUTES.topMarginMm;
  if (grooveDepth < 0.15) return;

  const slopeTan = isSloped ? Math.tan((slope.angleDeg * Math.PI) / 180) : 0;
  const wallTopAtY = (y: number): number => (isSloped ? slope.frontH + y * slopeTan : effectiveHeight);
  const slotW = WALL_FLUTES.slotWidthMm;
  const pitch = WALL_FLUTES.pitchMm;
  const patternMode = model.wallPatternMode ?? "engrave";
  const cutDepth = patternMode === "cutout" ? wallThickness + 2 : grooveDepth * 2;
  const emitRectWallSolid = (
    wallSide: WallSide,
    isHoriz: boolean,
    prof: ReturnType<typeof makeProfile2D>,
    u: number,
    zCenter: number,
    wallCoord: number,
  ) => {
    const rot: [number, number, number] = [90, 0, isHoriz ? 0 : 90];
    const pos: [number, number, number] = isHoriz ? [u, wallCoord, zCenter] : [wallCoord, u, zCenter];
    if (patternMode === "emboss") {
      const z0 = wallSide === "front" || wallSide === "right" ? -0.2 : -grooveDepth;
      adds.push(rotateAndTranslate(extrude2D(prof, grooveDepth + 0.2, z0), rot, pos));
    } else {
      cuts.push(rotateAndTranslate(extrude2D(prof, cutDepth, -cutDepth / 2), rot, pos));
    }
  };
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );

  const hasSideVents =
    model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both");
  const ventLayout = hasSideVents ? getWallVentLayout(model, effectiveHeight) : null;
  const excluded = new Set(model.excludedElementIds ?? []);
  const ventBlockedXs = (wallSide: WallSide): number[] => {
    if (!ventLayout || (wallSide !== "front" && wallSide !== "back") || excluded.has(`vent_${wallSide}`)) return [];
    const startX = getWallVentStartX(model, wallSide, ventLayout);
    const centerZ = getWallVentCenterZ(model, wallSide, effectiveHeight, ventLayout);
    return computeWallVentSlotXs(
      features,
      wallSide,
      startX,
      ventLayout.count,
      ventLayout.pitch,
      ventLayout.slotW,
      centerZ,
      ventLayout.slotH,
    );
  };

  if (shape === "cylinder") {
    const radius = Math.min(width, depth) / 2;
    if (model.wallPattern === "rings") {
      const zMax = effectiveHeight - topClear;
      const bandH = 1.3;
      const ringPitch = 4.2;
      const ringCount = Math.floor((zMax - zMin) / ringPitch);
      for (let i = 0; i < ringCount; i++) {
        const rz = zMin + (zMax - zMin - (ringCount - 1) * ringPitch) / 2 + i * ringPitch - bandH / 2;
        const hitsPort = wallCutouts.some((p) => Math.abs(rz + bandH / 2 - p.z) < p.height / 2 + bandH + 1);
        const hitsVent = ventLayout && Math.abs(rz + bandH / 2 - ventLayout.centerZ) < ventLayout.slotH / 2 + bandH + 1;
        if (hitsPort || hitsVent) continue;
        const outD = (radius + 1) * 2;
        const inD = (radius - grooveDepth) * 2;
        cuts.push(extrudeProfileRing(width / 2, depth / 2, outD, outD, inD, inD, 0, 0, rz, bandH, "cylinder", 0));
      }
      return;
    }
    if (model.wallPattern && model.wallPattern !== "flutes") {
      const zMax = effectiveHeight - topClear;
      const slotH = zMax - zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) return;
      const tileW = Math.min(16, radius * 0.45);
      const count = Math.max(8, Math.floor((2 * Math.PI * radius) / tileW));
      const actualW = (2 * Math.PI * radius) / count;
      const sag = radius - Math.sqrt(Math.max(0, radius * radius - (actualW / 2) ** 2));
      const pat2d = buildWallPattern2D(actualW + 0.6, slotH, model.wallPattern, []);
      if (!pat2d) return;
      const tileCutDepth = grooveDepth + sag + 0.8;
      const tileProto = extrude2D(pat2d, tileCutDepth, -(grooveDepth + 0.4));
      try {
        for (let i = 0; i < count; i++) {
          const angle = (i * 2 * Math.PI) / count;
          const px = width / 2 + Math.cos(angle) * radius;
          const py = depth / 2 + Math.sin(angle) * radius;
          if (model.mountingTabs && Math.abs(py - depth / 2) < WALL_FLUTES.mountingTabClearanceMm) continue;
          const hitsPort = wallCutouts.some((p) => {
            const dist = p.wall === "front" || p.wall === "back" ? Math.abs(px - p.pos) : Math.abs(py - p.pos);
            return dist < p.width / 2 + actualW / 2 + WALL_FLUTES.portMarginMm;
          });
          if (hitsPort) continue;
          const rot = tileProto.rotate([90, 0, (angle * 180) / Math.PI + 90]);
          try {
            cuts.push(rot.translate([px, py, (zMin + zMax) / 2]));
          } finally {
            safeDelete(rot);
          }
        }
      } finally {
        safeDelete(tileProto);
      }
      return;
    }
    const count = Math.floor((2 * Math.PI * radius) / pitch);
    if (count < 4) return;
    const frontVents = ventBlockedXs("front");
    const backVents = ventBlockedXs("back");
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count;
      const px = width / 2 + Math.cos(angle) * radius;
      const py = depth / 2 + Math.sin(angle) * radius;
      if (model.mountingTabs && Math.abs(py - depth / 2) < WALL_FLUTES.mountingTabClearanceMm) continue;
      const hitsPort = wallCutouts.some((p) => {
        if (p.wall === "front" && py < depth / 2) {
          return Math.abs(px - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm;
        }
        if (p.wall === "back" && py > depth / 2) {
          return Math.abs(px - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm;
        }
        if (p.wall === "left" && px < width / 2) {
          return Math.abs(py - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm;
        }
        if (p.wall === "right" && px > width / 2) {
          return Math.abs(py - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm;
        }
        return false;
      });
      if (hitsPort) continue;
      const sideVents = py < depth / 2 ? frontVents : backVents;
      if (
        ventLayout &&
        sideVents.some((vx) => Math.abs(px - vx) < ventLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
      ) {
        continue;
      }
      const zMax = wallTopAtY(py) - topClear;
      const slotH = zMax - zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) continue;
      const raw = extrude2D(makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm), cutDepth, -cutDepth / 2);
      cuts.push(rotateAndTranslate(raw, [90, 0, (angle * 180) / Math.PI + 90], [px, py, (zMin + zMax) / 2]));
    }
    return;
  }

  const walls: { wallSide: WallSide; isHoriz: boolean; span: number; wallCoord: number }[] = [
    { wallSide: "front", isHoriz: true, span: width, wallCoord: 0 },
    { wallSide: "back", isHoriz: true, span: width, wallCoord: depth },
    { wallSide: "left", isHoriz: false, span: depth, wallCoord: 0 },
    { wallSide: "right", isHoriz: false, span: depth, wallCoord: width },
  ];

  const pattern: WallPattern = model.wallPattern ?? "flutes";
  if (pattern !== "flutes") {
    for (const { wallSide, isHoriz, span, wallCoord } of walls) {
      const avail = span - 2 * (r + WALL_FLUTES.cornerPadMm);
      const zMax = wallTopAtY(isHoriz ? wallCoord : depth / 2) - topClear;
      const slotH = zMax - zMin;
      if (avail < 8 || slotH < WALL_FLUTES.minSlotHeightMm) continue;
      const wallCenterU = span / 2;
      const wallCenterZ = (zMin + zMax) / 2;
      const exclusions: { cx: number; cy: number; w: number; h: number }[] = [];
      for (const p of wallCutouts) {
        if (p.wall === wallSide) {
          exclusions.push({
            cx: p.pos - wallCenterU,
            cy: p.z - wallCenterZ,
            w: p.width + WALL_FLUTES.portMarginMm * 2,
            h: p.height + WALL_FLUTES.portMarginMm * 2,
          });
        }
      }
      for (const f of features) {
        if (f.kind === "text" && f.face === wallSide) {
          const { w, h } = getTextExclusionSize(f);
          exclusions.push({ cx: f.u - wallCenterU, cy: f.v - wallCenterZ, w, h });
        }
      }
      if (ventLayout && (wallSide === "front" || wallSide === "back") && !excluded.has(`vent_${wallSide}`)) {
        for (const vx of ventBlockedXs(wallSide)) {
          exclusions.push({
            cx: vx - wallCenterU,
            cy: ventLayout.centerZ - wallCenterZ,
            w: ventLayout.slotW + WALL_FLUTES.ventMarginMm * 2,
            h: ventLayout.slotH + WALL_FLUTES.ventMarginMm * 2,
          });
        }
      }
      const pat2d = buildWallPattern2D(avail, slotH, pattern, exclusions);
      if (!pat2d) continue;
      emitRectWallSolid(wallSide, isHoriz, pat2d, wallCenterU, wallCenterZ, wallCoord);
    }
    return;
  }

  for (const { wallSide, isHoriz, span, wallCoord } of walls) {
    const avail = span - 2 * (r + WALL_FLUTES.cornerPadMm);
    if (avail < slotW) continue;
    const count = Math.floor((avail + pitch - slotW) / pitch);
    if (count <= 0) continue;
    const startPos = span / 2 - ((count - 1) * pitch) / 2;
    const ventXs = ventBlockedXs(wallSide);
    for (let i = 0; i < count; i++) {
      const pos = startPos + i * pitch;
      if (
        wallCutouts.some(
          (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm,
        )
      ) {
        continue;
      }
      if (
        model.mountingTabs &&
        (wallSide === "left" || wallSide === "right") &&
        Math.abs(pos - depth / 2) < WALL_FLUTES.mountingTabClearanceMm
      ) {
        continue;
      }
      if (
        ventLayout &&
        ventXs.some((vx) => Math.abs(pos - vx) < ventLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
      ) {
        continue;
      }
      const zMax = wallTopAtY(isHoriz ? wallCoord : pos) - topClear;
      const slotH = zMax - zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) continue;
      emitRectWallSolid(
        wallSide,
        isHoriz,
        makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm),
        pos,
        (zMin + zMax) / 2,
        wallCoord,
      );
    }
  }
}

function buildOuterBody(
  width: number,
  depth: number,
  effectiveHeight: number,
  wallThickness: number,
  r: number,
  shape: ProfileShape,
  angleDeg: number,
  baseChamfer: boolean | undefined,
  baseChamferSize: number | undefined,
): Manifold {
  if (!(baseChamfer && effectiveHeight > 2 && width > 4 && depth > 4)) {
    return extrude2D(makeProfile2D(width, depth, r, shape, angleDeg), effectiveHeight, 0, [width / 2, depth / 2]);
  }
  const c = Math.max(0.2, Math.min(2, wallThickness * 0.8, baseChamferSize ?? 0.6));
  return extrudeChamferedBase(width, depth, effectiveHeight, r, shape, angleDeg, c, width / 2, depth / 2);
}

function addLidPryNotch(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, cuts } = ctx;
  const { width, wallThickness } = model;
  if (!(
    model.hollow &&
    model.lidPryNotch &&
    !isSloped &&
    (model.lidClosure === "snap" || model.lidClosure === "clamshell") &&
    width >= 20
  )) {
    return;
  }
  const notchW = 10;
  const notchH = 1.6;
  cuts.push(boxAt(width / 2, wallThickness / 2, effectiveHeight - notchH, notchW, wallThickness + 2, notchH + 1));
}

function addSideVentilation(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, cuts } = ctx;
  const { depth, wallThickness, features } = model;
  if (!(
    model.hollow &&
    model.lidClosure !== "clamshell" &&
    (model.ventilation === "sides" || model.ventilation === "both")
  )) {
    return;
  }
  const layout = getWallVentLayout(model, effectiveHeight);
  if (!layout) return;
  const { slotW, slotH, pitch, count } = layout;
  const cutDepth = wallThickness + 2;
  const excludedVents = new Set(model.excludedElementIds ?? []);
  for (const [wallSide, ty] of [
    ["front", wallThickness / 2],
    ["back", depth - wallThickness / 2],
  ] as [WallSide, number][]) {
    if (excludedVents.has(`vent_${wallSide}`)) continue;
    const startX = getWallVentStartX(model, wallSide, layout);
    const centerZ = getWallVentCenterZ(model, wallSide, effectiveHeight, layout);
    const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
    for (const sx of xs) {
      const raw = extrude2D(makeProfile2D(slotW, slotH, 0.9), cutDepth, -cutDepth / 2);
      cuts.push(rotateAndTranslate(raw, [90, 0, 0], [sx, ty, centerZ]));
    }
  }
}

/** Builds the main 3D enclosure body solid (shell, bosses, standoffs, ribs, vents, and cutouts) and its volume in mm³. */
export function buildEnclosure(
  model: EnclosureModel,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const { width, depth, height, hollow, wallThickness, floorThickness } = model;
  if (!(width > 0 && depth > 0 && height > 0)) {
    throw new CadError("ERR_BOX_DIMS", "Invalid enclosure dimensions.");
  }

  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const slope = getConsoleSlopeMetrics(model);
  const isSloped = slope.angleDeg > 0.1;
  const effectiveHeight =
    hollow && model.lidClosure === "clamshell"
      ? getClamshellSplitZ(model)
      : isSloped
        ? Math.ceil(slope.backH + 2)
        : height;

  const isThread = hollow && model.lidClosure === "thread" && shape === "cylinder" && effectiveHeight >= 16;
  const threadNeckH = isThread ? getThreadMetrics(model).neckH : 0;

  let solid: Manifold | null = buildOuterBody(
    width,
    depth,
    effectiveHeight - threadNeckH,
    wallThickness,
    r,
    shape,
    angleDeg,
    model.baseChamfer,
    model.baseChamferSize,
  );

  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  const ctx: EnclosureBuildCtx = {
    model,
    r,
    shape,
    angleDeg,
    slope,
    isSloped,
    effectiveHeight,
    innerW: width - 2 * wallThickness,
    innerD: depth - 2 * wallThickness,
    innerH: effectiveHeight - floorThickness,
    adds,
    cuts,
  };

  try {
    addStabilizerFoot(ctx);

    if (hollow) {
      if (ctx.innerW > 0.5 && ctx.innerD > 0.5 && ctx.innerH > 0.5) {
        const innerR = Math.max(0, r - wallThickness);
        const cavProf = makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg);
        solid = diffAll(solid, [extrude2D(cavProf, ctx.innerH + 1, floorThickness, [width / 2, depth / 2])]);
      }

      addVerticalGuides(ctx);
      addSlideGroove(ctx);
      addHingeParts(ctx);
      addSwivelParts(ctx);
      addThreadNeck(ctx);
      addShelfLedges(ctx);
      addPcbCradles(ctx);
      addScrewBosses(ctx);

      // Anti-torsion reinforcements & compartment dividers (individually toggleable)
      for (const el of computeReinforcementElements(model)) {
        const { cx, cy, z0, w, d, h } = el.box;
        adds.push(boxAt(cx, cy, z0, w, d, h));
      }
      const dividerEls = computeDividerElements(model);
      if (dividerEls.length > 0 && ctx.innerW > 6 && ctx.innerD > 6) {
        const { CrossSection } = getApi();
        const innerR = Math.max(0, r - wallThickness);
        const divH = dividerEls[0].box.h;
        const divZ0 = dividerEls[0].box.z0;
        let rawCav: ReturnType<typeof makeProfile2D> | null = null;
        let cavProf: ReturnType<typeof makeProfile2D> | null = null;
        let divUnion: ReturnType<typeof CrossSection.union> | null = null;
        let pockets: ReturnType<typeof CrossSection.union> | null = null;
        let shrunk: ReturnType<typeof CrossSection.union> | null = null;
        let roundedPockets: ReturnType<typeof CrossSection.union> | null = null;
        let finalDivs: ReturnType<typeof CrossSection.union> | null = null;
        const divRects: ReturnType<typeof CrossSection.square>[] = [];
        try {
          for (const el of dividerEls) {
            let sq: ReturnType<typeof CrossSection.square> | null = null;
            try {
              sq = CrossSection.square([el.box.w, el.box.d], true);
              divRects.push(sq.translate([el.box.cx, el.box.cy]));
            } finally {
              safeDelete(sq);
            }
          }
          divUnion = CrossSection.union(divRects);
          if (model.dividerRounded) {
            rawCav = makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg);
            cavProf = rawCav.translate([width / 2, depth / 2]);
            const count = Math.max(2, model.dividerCount ?? 3);
            const minCell = Math.min(ctx.innerW / count, ctx.innerD / count);
            const rFillet = Math.min(2.5, Math.max(0.6, minCell * 0.25));
            pockets = cavProf.subtract(divUnion);
            shrunk = pockets.offset(-rFillet, "Round", 2, 16);
            roundedPockets = shrunk.offset(rFillet, "Round", 2, 16);
            finalDivs = cavProf.subtract(roundedPockets);
          } else {
            rawCav = makeProfile2D(ctx.innerW + 0.6, ctx.innerD + 0.6, Math.max(0, innerR + 0.3), shape, angleDeg);
            cavProf = rawCav.translate([width / 2, depth / 2]);
            finalDivs = divUnion.intersect(cavProf);
          }
          adds.push(extrude2D(finalDivs, divH, divZ0));
        } finally {
          safeDelete(finalDivs, roundedPockets, shrunk, pockets, divUnion, cavProf, rawCav, ...divRects);
        }
      }
    }

    addStandoffs(ctx);
    addMountingTabs(ctx);
    addDinClipHoles(ctx);
    addKeyholes(ctx);
    addFeetPockets(ctx);
    addSideHandles(ctx);
    addGasketGroove(ctx);
    addConsoleSlopeCut(ctx);
    addFeatureCutouts(ctx, Boolean(buildOpts?.skipText));
    addSideVentilation(ctx);
    addWallFlutes(ctx);
    addLidPryNotch(ctx);

    solid = unionAll(solid, adds);
    solid = diffAll(solid, cuts);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(solid, ...adds, ...cuts);
    throw err;
  }
}
