import type { Manifold } from "manifold-3d";
import { computeKeyholePositions, computeReinforcementElements, computeWallVentSlotXs } from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getLidScrewPositions,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  type EnclosureFeature,
  type EnclosureModel,
  type ProfileShape,
  type WallSide,
} from "./enclosureTypes";
import { CadError } from "./errors";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeProfileRing,
  getApi,
  makeProfile2D,
  makeTextCutters,
  makeWallCutoutSolid,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";

export {
  featureFromSurfaceHit,
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getLidScrewPositions,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  hasLid,
  SCREW_BOSS_RADIUS,
  SCREW_MIN_PCB_MARGIN,
  textFeatureFromSurfaceHit,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type LidOptions,
  type PcbCornerCradle,
  type ProfileShape,
  type ScrewSize,
  type ScrewSpec,
  type SurfaceHit,
  type VentilationMode,
  type VerticalPcbGuide,
  type WallShelfLedge,
  type WallSide,
} from "./enclosureTypes";
export { buildDinClip, manifoldToBinaryStl, manifoldToMeshData, setManifold } from "./manifoldPrimitives";
export {
  computeKeyholePositions,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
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
  const fc = fp.translate([model.width / 2, model.depth / 2]);
  fp.delete();
  adds.push(extrude2D(fc, 3, 0));
}

function addVerticalGuides(ctx: EnclosureBuildCtx): void {
  const { model, shape, effectiveHeight, adds } = ctx;
  const { width, depth, wallThickness, floorThickness, features } = model;
  if (!model.verticalGuides || model.verticalGuides.length === 0) return;

  const halfSlot = 1.0;
  const ribT = 1.8;
  const overlapOnPcb = 2.2;
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );

  for (const g of model.verticalGuides) {
    const z0 = Math.max(floorThickness, g.zStart ?? floorThickness);
    const isUpperFloor = z0 > floorThickness + 0.5;
    const baseRailH = Math.max(0, Math.min(effectiveHeight - 2, g.zEnd) - z0);
    if (baseRailH < 3) continue;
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
        const perpPos = g.slotCenter + side * (halfSlot + ribT / 2);
        let railH = baseRailH;
        for (const p of wallCutouts) {
          if (p.wall !== end.wall) continue;
          if (Math.abs(perpPos - p.pos) < p.width / 2 + ribT / 2 + 1.5) {
            railH = Math.min(railH, p.z - p.height / 2 - 1.5 - z0);
          }
        }
        if (railH < 3) continue;

        let wallStart: number;
        let wallEnd: number;
        if (shape === "cylinder") {
          const R = Math.min(width, depth) / 2;
          const rFuse = Math.min(R - 0.6, R - wallThickness + 0.6);
          const dx = Math.abs(perpPos - width / 2) + ribT / 2;
          if (dx >= rFuse - 0.5) continue;
          const wallHalf = Math.sqrt(rFuse * rFuse - dx * dx);
          wallStart = depth / 2 - wallHalf;
          wallEnd = depth / 2 + wallHalf;
        } else {
          if (
            perpPos - ribT / 2 < wallThickness ||
            perpPos + ribT / 2 > (g.axis === "x" ? depth : width) - wallThickness
          ) {
            continue;
          }
          const maxAxis = g.axis === "x" ? width : depth;
          wallStart = wallThickness - 0.5;
          wallEnd = maxAxis - wallThickness + 0.5;
        }

        const distToWall = end.isStart ? g.spanStart - wallStart : wallEnd - g.spanEnd;
        const postOut = 2.2;
        let spanA: number;
        let spanB: number;
        if (distToWall <= 10) {
          spanA = end.isStart ? wallStart : g.spanEnd - overlapOnPcb;
          spanB = end.isStart ? g.spanStart + overlapOnPcb : wallEnd;
        } else {
          if (isUpperFloor) continue;
          spanA = end.isStart ? Math.max(wallStart, g.spanStart - postOut) : g.spanEnd - overlapOnPcb;
          spanB = end.isStart ? g.spanStart + overlapOnPcb : Math.min(wallEnd, g.spanEnd + postOut);
        }

        const spanLen = spanB - spanA;
        if (spanLen < 1.2) continue;
        const spanMid = (spanA + spanB) / 2;
        builtRibs++;
        backH = Math.min(backH, railH);
        minSpanA = Math.min(minSpanA, spanA);
        maxSpanB = Math.max(maxSpanB, spanB);

        const rx = g.axis === "x" ? spanMid : perpPos;
        const ry = g.axis === "x" ? perpPos : spanMid;
        const rw = g.axis === "x" ? spanLen : ribT;
        const rd = g.axis === "x" ? ribT : spanLen;
        adds.push(boxAt(rx, ry, z0, rw, rd, railH));
      }

      if (builtRibs === 2) {
        const uWidth = 2 * (halfSlot + ribT);
        const backT = 1.8;
        const backGap = 0.3;
        for (const p of wallCutouts) {
          if (p.wall !== end.wall) continue;
          if (Math.abs(g.slotCenter - p.pos) < p.width / 2 + uWidth / 2 + 1.5) {
            backH = Math.min(backH, p.z - p.height / 2 - 1.5 - z0);
          }
        }
        const backStart = end.isStart ? Math.max(minSpanA, g.spanStart - backGap - backT) : g.spanEnd + backGap;
        const backEnd = end.isStart ? g.spanStart - backGap : Math.min(maxSpanB, g.spanEnd + backGap + backT);
        const backLen = backEnd - backStart;
        if (backH >= 3 && backLen >= 0.8) {
          const backMid = (backStart + backEnd) / 2;
          const bx = g.axis === "x" ? backMid : g.slotCenter;
          const by = g.axis === "x" ? g.slotCenter : backMid;
          const bw = g.axis === "x" ? backLen : uWidth;
          const bd = g.axis === "x" ? uWidth : backLen;
          adds.push(boxAt(bx, by, z0, bw, bd, backH));
        }
        if (g.pcbBottomZ !== undefined && g.pcbBottomZ > z0 + 0.5) {
          const restH = Math.min(g.pcbBottomZ, effectiveHeight - 3) - z0;
          const restStart = end.isStart ? Math.max(minSpanA, g.spanStart - 0.5) : g.spanEnd - overlapOnPcb;
          const restEnd = end.isStart ? g.spanStart + overlapOnPcb : Math.min(maxSpanB, g.spanEnd + 0.5);
          const restLen = restEnd - restStart;
          if (restH >= 0.8 && restLen >= 1.0) {
            const restMid = (restStart + restEnd) / 2;
            const restW = 2 * halfSlot + ribT;
            const rx = g.axis === "x" ? restMid : g.slotCenter;
            const ry = g.axis === "x" ? g.slotCenter : restMid;
            const rw = g.axis === "x" ? restLen : restW;
            const rd = g.axis === "x" ? restW : restLen;
            adds.push(boxAt(rx, ry, z0, rw, rd, restH));
          }
        }
      }
    }
  }
}

function addSlideGroove(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!(model.lidClosure === "slide" && innerW > 6 && innerD > 6 && innerH > 5)) return;

  const { grooveH, topRail } = getSlideGrooveMetrics(model);
  const grooveZ = effectiveHeight - topRail - grooveH;
  const grooveInset = Math.min(1.0, wallThickness * 0.5);
  const entry = getSlideEntryWall(model);

  const gW = innerW + (entry === "left" || entry === "right" ? grooveInset : 2 * grooveInset);
  const gD = innerD + (entry === "front" || entry === "back" ? grooveInset : 2 * grooveInset);
  const gCx = width / 2 + (entry === "right" ? -grooveInset / 2 : entry === "left" ? grooveInset / 2 : 0);
  const gCy = depth / 2 + (entry === "back" ? -grooveInset / 2 : entry === "front" ? grooveInset / 2 : 0);
  cuts.push(boxAt(gCx, gCy, grooveZ, gW, gD, grooveH));

  const openH = topRail + grooveH + 0.5;
  if (entry === "right") {
    cuts.push(boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, openH));
  } else if (entry === "left") {
    cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, openH));
  } else if (entry === "back") {
    cuts.push(boxAt(width / 2, depth - wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, openH));
  } else {
    cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, openH));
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
  if (!(model.lidClosure === "screws" && innerW > 12 && innerD > 12 && innerH > 3)) return;
  const spec = getScrewSpec(model.screwSize);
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
  const tabW = 12;
  const tabD = Math.min(16, model.depth);
  const tabH = 3;
  const cy = model.depth / 2;
  for (const side of [-1, 1]) {
    const cx = side < 0 ? -tabW / 2 + 1 : model.width + tabW / 2 - 1;
    const holeX = side < 0 ? -tabW / 2 : model.width + tabW / 2;
    const tp = makeProfile2D(tabW + 2, tabD, 3);
    const tc = tp.translate([cx, cy]);
    tp.delete();
    adds.push(extrude2D(tc, tabH, 0));
    cuts.push(cylAt(holeX, cy, -1, 2.1, tabH + 2));
  }
}

function addDinClipHoles(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!model.dinRailClip) return;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  for (const dy of [-10, 10]) {
    cuts.push(cylAt(cx, cy + dy, -1, 1.7, model.floorThickness + 2));
    const cbDepth = Math.min(1.2, model.floorThickness * 0.5);
    cuts.push(cylAt(cx, cy + dy, model.floorThickness - cbDepth, 2.9, cbDepth + 0.3));
  }
}

function addKeyholes(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  for (const [kx, ky] of computeKeyholePositions(model)) {
    // Ø7.6 mm screw head at the bottom + Ø4.2 mm locking slot upward
    cuts.push(cylAt(kx, ky - 4, -1, 3.8, model.floorThickness + 2));
    const slotP = makeProfile2D(4.2, 8.2, 2.0);
    const slotC = slotP.translate([kx, ky]);
    slotP.delete();
    cuts.push(extrude2D(slotC, model.floorThickness + 2, -1));
  }
}

function addGasketGroove(ctx: EnclosureBuildCtx): void {
  const { model, r, shape, angleDeg, isSloped, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  if (!(model.hollow && model.gasketGroove && wallThickness >= 2.8 && !isSloped && model.lidClosure !== "clamshell")) {
    return;
  }
  const grooveW = Math.max(1.2, Math.min(1.6, wallThickness - 1.4));
  const grooveD = 1.2;
  const gInnerW = width - wallThickness - grooveW;
  const gInnerD = depth - wallThickness - grooveW;
  if (gInnerW <= 4 || gInnerD <= 4) return;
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
  const centered = rawBox.translate([-bigW / 2, -bigD / 2, 0]);
  rawBox.delete();
  const tilted = centered.rotate([slope.angleDeg, 0, 0]);
  centered.delete();
  const placed = tilted.translate([model.width / 2, 0, slope.frontH]);
  tilted.delete();
  cuts.push(placed);
}

function addFeatureCutouts(ctx: EnclosureBuildCtx, skipText: boolean): void {
  const { model, shape, cuts } = ctx;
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
      cuts.push(...makeTextCutters(f, model));
    }
  }
}

function addSideVentilation(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness, features } = model;
  if (!(
    model.hollow &&
    model.lidClosure !== "clamshell" &&
    (model.ventilation === "sides" || model.ventilation === "both")
  )) {
    return;
  }
  const slotW = 2.0;
  const pitch = 4.8;
  const availW = width - 22;
  const topMargin = model.lidClosure === "slide" ? getSlideGrooveMetrics(model).grooveH + 2.8 : 3.5;
  const slotH = Math.min(8, effectiveHeight - floorThickness - topMargin - 4);
  if (availW < slotW || slotH < 4) return;

  const count = Math.min(10, Math.floor((availW + pitch - slotW) / pitch));
  const startX = width / 2 - ((count - 1) * pitch) / 2;
  const centerZ = effectiveHeight - topMargin - slotH / 2;
  const cutDepth = wallThickness + 2;
  const excludedVents = new Set(model.excludedElementIds ?? []);
  for (const [wallSide, ty] of [
    ["front", wallThickness / 2],
    ["back", depth - wallThickness / 2],
  ] as [WallSide, number][]) {
    if (excludedVents.has(`vent_${wallSide}`)) continue;
    const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
    for (const sx of xs) {
      const raw = extrude2D(makeProfile2D(slotW, slotH, 0.9), cutDepth, -cutDepth / 2);
      const rot = raw.rotate([90, 0, 0]);
      raw.delete();
      const t = rot.translate([sx, ty, centerZ]);
      rot.delete();
      cuts.push(t);
    }
  }
}

export function buildEnclosure(
  model: EnclosureModel,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const { width, depth, height, hollow, wallThickness, floorThickness } = model;
  if (!(width > 0 && depth > 0 && height > 0)) {
    throw new CadError("ERR_BOX_DIMS", "Dimensions du boîtier invalides.");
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

  const outerProf = makeProfile2D(width, depth, r, shape, angleDeg);
  const outerCentered = outerProf.translate([width / 2, depth / 2]);
  safeDelete(outerProf);
  let solid: Manifold | null = extrude2D(outerCentered, effectiveHeight, 0);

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
        const cavC = cavProf.translate([width / 2, depth / 2]);
        cavProf.delete();
        solid = diffAll(solid, [extrude2D(cavC, ctx.innerH + 1, floorThickness)]);
      }

      addVerticalGuides(ctx);
      addSlideGroove(ctx);
      addShelfLedges(ctx);
      addPcbCradles(ctx);
      addScrewBosses(ctx);

      // Anti-torsion reinforcements (floor grid + corner gussets + wall ribs, individually toggleable)
      for (const el of computeReinforcementElements(model)) {
        const { cx, cy, z0, w, d, h } = el.box;
        adds.push(boxAt(cx, cy, z0, w, d, h));
      }
    }

    addStandoffs(ctx);
    addMountingTabs(ctx);
    addDinClipHoles(ctx);
    addKeyholes(ctx);
    addGasketGroove(ctx);
    addConsoleSlopeCut(ctx);
    addFeatureCutouts(ctx, Boolean(buildOpts?.skipText));
    addSideVentilation(ctx);

    solid = unionAll(solid, adds);
    solid = diffAll(solid, cuts);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(solid, ...adds, ...cuts);
    throw err;
  }
}
