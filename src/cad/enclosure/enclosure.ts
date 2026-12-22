import { addWallFlutes } from "./box/boxWallFlutes";
import type { Manifold } from "manifold-3d";
import {
  computeDividerElements,
  computeReinforcementElements,
  getWallEffectiveHeight,
  makeWallVentCutters,
} from "./enclosureElements";
import { type EnclosureModel, type ProfileShape, type WallSide } from "./enclosureTypes";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getCylinderFlatSpec,
  getEffectiveFloorThickness,
  getThreadMetrics,
  isStackableActive,
  STACKABLE,
} from "./enclosureMetrics";
import { addSnapLatchGrooves, LID } from "./lid/lidHelpers";
import { CadError } from "../errors";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeChamferedBase,
  getApi,
  makeProfile2D,
  makeWallCutoutSolid,
  rotateAndTranslate,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";
import { makeSvgCutters, makeTextCutters } from "./faceCutters";

export {
  featureFromSurfaceHit,
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHandleMetrics,
  getLidScrewPositions,
  getOuterSlideMetrics,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  hasLid,
  svgFeatureFromSurfaceHit,
  textFeatureFromSurfaceHit,
} from "./enclosureMetrics";
export { getHingeMetrics, hasPinHinge } from "./hingeMetrics";
export {
  getScrewSpec,
  SCREW_BOSS_RADIUS,
  SCREW_MIN_PCB_MARGIN,
  type BoxAutoElement,
  type DividerDirection,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type SlideStyle,
  type TextMode,
  type SwivelMode,
  type LidOptions,
  type MagnetSize,
  type HandlePlacement,
  type HandleStyle,
  type HingeLatchEdge,
  type HingeLatchStyle,
  type HingeStyle,
  type MountingTabPlacement,
  type PcbCornerCradle,
  type ProfileShape,
  type ScrewSize,
  type ScrewSpec,
  type SurfaceHit,
  type VentilationMode,
  type VentPattern,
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
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  getMountingTabMetrics,
  getPrintWarnings,
  getWallEffectiveHeight,
  getWallElementMoveBounds,
  isFootElementId,
  isHandleElementId,
  isSplitSnapLid,
  isTabElementId,
  type MountingTabMetrics,
  type PrintWarningKey,
  type WallElementMoveBounds,
} from "./enclosureElements";
export { buildHingePinExport, buildLid, buildLidLipExport } from "./enclosureLid";

export interface EnclosureBuildCtx {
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

import { addStabilizerFoot, addVerticalGuides } from "./box/verticalGuides";
import { addHingeParts, addMagnetBosses, addSlideGroove, addSwivelParts, addThreadNeck } from "./box/boxClosures";

import {
  addDinClipHoles,
  addFeetPockets,
  addGasketGroove,
  addKeyholes,
  addMountingTabs,
  addPcbCradles,
  addScrewBosses,
  addShelfLedges,
  addSideHandles,
  addStandoffs,
} from "./box/boxMounts";
export { buildFeetExport, buildFeetPreview } from "./box/boxMounts";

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
  const floorTop = model.hollow ? getEffectiveFloorThickness(model) : height;
  for (const f of features) {
    if (f.kind === "hole" && f.diameter > 0) {
      const mode = f.mode ?? (f.depth && f.depth > 0 ? "pocket" : "cutout");
      if (mode === "emboss") {
        const reliefH = Math.max(0.3, Math.min(20, f.depth ?? 1));
        adds.push(cylAt(f.x, f.y, floorTop - 0.2, f.diameter / 2, reliefH + 0.2));
      } else if (mode === "pocket" && f.depth && f.depth > 0) {
        const pocketD = Math.max(0.3, Math.min(floorTop - 0.4, f.depth));
        cuts.push(cylAt(f.x, f.y, floorTop - pocketD, f.diameter / 2, pocketD + 0.5));
      } else {
        cuts.push(cylAt(f.x, f.y, -1, f.diameter / 2, height + 2));
      }
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      const mode = f.mode ?? (f.depth && f.depth > 0 ? "pocket" : "cutout");
      if (mode === "emboss") {
        const reliefH = Math.max(0.3, Math.min(20, f.depth ?? 1));
        adds.push(boxAt(f.x, f.y, floorTop - 0.2, f.width, f.height, reliefH + 0.2));
      } else if (mode === "pocket" && f.depth && f.depth > 0) {
        const pocketD = Math.max(0.3, Math.min(floorTop - 0.4, f.depth));
        cuts.push(boxAt(f.x, f.y, floorTop - pocketD, f.width, f.height, pocketD + 0.5));
      } else {
        cuts.push(boxAt(f.x, f.y, -1, f.width, f.height, height + 2));
      }
    } else if (f.kind === "wall-cutout" && f.width > 0 && f.height > 0) {
      const flat = getCylinderFlatSpec(model);
      const effWall =
        shape === "rounded"
          ? wallThickness
          : flat?.sides.includes(f.wall)
            ? wallThickness + flat.depth * 2
            : Math.min(width, depth) * 0.35;
      cuts.push(makeWallCutoutSolid(f, width, depth, effWall));
    } else if (!skipText && f.kind === "text" && f.face !== "lid") {
      const solids = makeTextCutters(f, model);
      if (f.mode === "emboss") adds.push(...solids);
      else cuts.push(...solids);
    } else if (!skipText && f.kind === "svg" && f.face !== "lid") {
      const solids = makeSvgCutters(f, model);
      if (f.mode === "emboss") adds.push(...solids);
      else cuts.push(...solids);
    }
  }
}

function buildStackableOuterBody(
  width: number,
  depth: number,
  effectiveHeight: number,
  wallThickness: number,
  r: number,
  shape: ProfileShape,
  angleDeg: number,
): Manifold {
  const stepH = STACKABLE.stepHeightMm;
  const stepInset = wallThickness + STACKABLE.clearanceMm;
  const bevelH = stepInset;
  if (effectiveHeight <= stepH + bevelH + 1) {
    return extrude2D(makeProfile2D(width, depth, r, shape, angleDeg), effectiveHeight, 0, [width / 2, depth / 2]);
  }
  const { Manifold } = getApi();
  const stepW = width - 2 * stepInset;
  const stepD = depth - 2 * stepInset;
  const stepR = Math.max(0, r - stepInset);
  let stepSolid: Manifold | null = null;
  let bevelBot: Manifold | null = null;
  let bevelTop: Manifold | null = null;
  let bevelSolid: Manifold | null = null;
  let upperSolid: Manifold | null = null;
  try {
    stepSolid = extrude2D(makeProfile2D(stepW, stepD, stepR, shape, angleDeg), stepH + 0.05, 0, [width / 2, depth / 2]);
    bevelBot = extrude2D(makeProfile2D(stepW, stepD, stepR, shape, angleDeg), 0.05, stepH, [width / 2, depth / 2]);
    bevelTop = extrude2D(makeProfile2D(width, depth, r, shape, angleDeg), 0.05, stepH + bevelH, [width / 2, depth / 2]);
    bevelSolid = Manifold.hull([bevelBot, bevelTop]);
    upperSolid = extrude2D(
      makeProfile2D(width, depth, r, shape, angleDeg),
      effectiveHeight - (stepH + bevelH),
      stepH + bevelH,
      [width / 2, depth / 2],
    );
    return Manifold.union([stepSolid, bevelSolid, upperSolid]);
  } finally {
    safeDelete(upperSolid);
    safeDelete(bevelSolid);
    safeDelete(bevelTop);
    safeDelete(bevelBot);
    safeDelete(stepSolid);
  }
}

function buildOuterBody(
  model: EnclosureModel,
  effectiveHeight: number,
  r: number,
  shape: ProfileShape,
  angleDeg: number,
): Manifold {
  const { width, depth, wallThickness, baseChamfer, baseChamferSize } = model;
  if (isStackableActive(model)) {
    return buildStackableOuterBody(width, depth, effectiveHeight, wallThickness, r, shape, angleDeg);
  }
  const flat = getCylinderFlatSpec(model);
  if (!(baseChamfer && effectiveHeight > 2 && width > 4 && depth > 4)) {
    return extrude2D(makeProfile2D(width, depth, r, shape, angleDeg, flat), effectiveHeight, 0, [width / 2, depth / 2]);
  }
  const c = Math.max(0.2, Math.min(2, wallThickness * 0.8, baseChamferSize ?? 0.6));
  return extrudeChamferedBase(width, depth, effectiveHeight, r, shape, angleDeg, c, width / 2, depth / 2, flat);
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
  const { model, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  if (!(
    model.hollow &&
    model.lidClosure !== "clamshell" &&
    (model.ventilation === "sides" || model.ventilation === "both")
  )) {
    return;
  }
  const cutDepth = wallThickness + 2;
  const excludedVents = new Set(model.excludedElementIds ?? []);
  for (const [wallSide, wallCoord] of [
    ["front", wallThickness / 2],
    ["back", depth - wallThickness / 2],
    ["left", wallThickness / 2],
    ["right", width - wallThickness / 2],
  ] as [WallSide, number][]) {
    if (excludedVents.has(`vent_${wallSide}`)) continue;
    const wallH = getWallEffectiveHeight(model, wallSide);
    cuts.push(...makeWallVentCutters(model, wallSide, wallCoord, wallH, cutDepth));
  }
}

/** Builds the main 3D enclosure body solid (shell, bosses, standoffs, ribs, vents, and cutouts) and its volume in mm³. */
export function buildEnclosure(
  model: EnclosureModel,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const { width, depth, height, hollow, wallThickness } = model;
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

  const effectiveFloor = getEffectiveFloorThickness(model);
  let solid: Manifold | null = buildOuterBody(model, effectiveHeight - threadNeckH, r, shape, angleDeg);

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
    innerH: effectiveHeight - effectiveFloor,
    adds,
    cuts,
  };

  try {
    addStabilizerFoot(ctx);

    if (hollow) {
      if (ctx.innerW > 0.5 && ctx.innerD > 0.5 && ctx.innerH > 0.5) {
        const innerR = Math.max(0, r - wallThickness);
        const cavProf = makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg, getCylinderFlatSpec(model));
        solid = diffAll(solid, [extrude2D(cavProf, ctx.innerH + 1, effectiveFloor, [width / 2, depth / 2])]);
      }

      addVerticalGuides(ctx);
      addSlideGroove(ctx);
      addHingeParts(ctx);
      addSwivelParts(ctx);
      addThreadNeck(ctx);
      addShelfLedges(ctx);
      addPcbCradles(ctx);
      addScrewBosses(ctx);
      addMagnetBosses(ctx);

      // Anti-torsion reinforcements & compartment dividers (individually toggleable)
      for (const el of computeReinforcementElements(model)) {
        const { cx, cy, z0, w, d, h } = el.box;
        adds.push(boxAt(cx, cy, z0, w, d, h));
      }
      const dividerEls = computeDividerElements(model);
      if (dividerEls.length > 0 && ctx.innerW > 6 && ctx.innerD > 6) {
        const { CrossSection } = getApi();
        const innerR = Math.max(0, r - wallThickness);
        const divZ0 = dividerEls[0].box.z0;
        const byHeight = new Map<number, typeof dividerEls>();
        for (const el of dividerEls) {
          const group = byHeight.get(el.box.h);
          if (group) group.push(el);
          else byHeight.set(el.box.h, [el]);
        }
        let rawCav: ReturnType<typeof makeProfile2D> | null = null;
        let cavProf: ReturnType<typeof makeProfile2D> | null = null;
        try {
          rawCav = model.dividerRounded
            ? makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg)
            : makeProfile2D(ctx.innerW + 0.6, ctx.innerD + 0.6, Math.max(0, innerR + 0.3), shape, angleDeg);
          cavProf = rawCav.translate([width / 2, depth / 2]);
          for (const [divH, group] of byHeight) {
            let divUnion: ReturnType<typeof CrossSection.union> | null = null;
            let pockets: ReturnType<typeof CrossSection.union> | null = null;
            let shrunk: ReturnType<typeof CrossSection.union> | null = null;
            let roundedPockets: ReturnType<typeof CrossSection.union> | null = null;
            let finalDivs: ReturnType<typeof CrossSection.union> | null = null;
            const divRects: ReturnType<typeof CrossSection.square>[] = [];
            try {
              for (const el of group) {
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
                const count = Math.max(2, model.dividerCount ?? 3);
                const minCell = Math.min(ctx.innerW / count, ctx.innerD / count);
                const rFillet = Math.min(2.5, Math.max(0.6, minCell * 0.25));
                pockets = cavProf.subtract(divUnion);
                shrunk = pockets.offset(-rFillet, "Round", 2, 16);
                roundedPockets = shrunk.offset(rFillet, "Round", 2, 16);
                finalDivs = cavProf.subtract(roundedPockets);
              } else {
                finalDivs = divUnion.intersect(cavProf);
              }
              adds.push(extrude2D(finalDivs, divH, divZ0));
            } finally {
              for (const sq of divRects) safeDelete(sq);
              safeDelete(finalDivs);
              safeDelete(roundedPockets);
              safeDelete(shrunk);
              safeDelete(pockets);
              safeDelete(divUnion);
            }
          }
          if (model.dividerScoop) {
            const yLinesMap = new Map<number, { cy: number; d: number }>();
            for (const e of dividerEls) {
              if (e.id.startsWith("div_y_") && !yLinesMap.has(e.box.cy)) {
                yLinesMap.set(e.box.cy, { cy: e.box.cy, d: e.box.d });
              }
            }
            const yDivs = [...yLinesMap.values()].sort((a, b) => a.cy - b.cy);
            const yFronts = [wallThickness, ...yDivs.map((e) => e.cy + e.d / 2)];
            const yBacks = [...yDivs.map((e) => e.cy - e.d / 2), depth - wallThickness];
            const minRowD = Math.min(...yFronts.map((yf, i) => (yBacks[i] ?? depth - wallThickness) - yf));
            const scoopH = Math.min(...dividerEls.map((e) => e.box.h));
            const scoopR = Math.min(12, scoopH * 0.6, minRowD * 0.45);
            if (scoopR >= 2) {
              let sq: ReturnType<typeof CrossSection.square> | null = null;
              let sqBackRaw: ReturnType<typeof CrossSection.square> | null = null;
              let sqBack: ReturnType<typeof CrossSection.square> | null = null;
              let circRaw: ReturnType<typeof CrossSection.circle> | null = null;
              let circ: ReturnType<typeof CrossSection.circle> | null = null;
              let circBack: ReturnType<typeof CrossSection.circle> | null = null;
              let scoopSec: ReturnType<typeof CrossSection.square> | null = null;
              let scoopSecBack: ReturnType<typeof CrossSection.square> | null = null;
              let innerRaw: ReturnType<typeof makeProfile2D> | null = null;
              let innerProf: ReturnType<typeof makeProfile2D> | null = null;
              let cavSolid: ReturnType<typeof extrude2D> | null = null;
              try {
                sq = CrossSection.square([scoopR, scoopR], false);
                sqBackRaw = CrossSection.square([scoopR, scoopR], false);
                sqBack = sqBackRaw.translate([0, -scoopR]);
                circRaw = CrossSection.circle(scoopR, 24);
                circ = circRaw.translate([scoopR, scoopR]);
                circBack = circRaw.translate([scoopR, -scoopR]);
                scoopSec = sq.subtract(circ);
                scoopSecBack = sqBack.subtract(circBack);
                innerRaw = makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg);
                innerProf = innerRaw.translate([width / 2, depth / 2]);
                cavSolid = extrude2D(innerProf, scoopH, divZ0);
                const pushScoopAt = (sec: NonNullable<typeof scoopSec>, yPos: number) => {
                  let rawPrism: ReturnType<typeof extrude2D> | null = null;
                  let placedPrism: ReturnType<typeof rotateAndTranslate> | null = null;
                  try {
                    rawPrism = getApi().Manifold.extrude(sec, ctx.innerW + 0.6);
                    placedPrism = rotateAndTranslate(
                      rawPrism,
                      [0, -90, 0],
                      [wallThickness + ctx.innerW + 0.3, yPos, divZ0],
                    );
                    adds.push(placedPrism.intersect(cavSolid!));
                  } finally {
                    safeDelete(placedPrism, rawPrism);
                  }
                };
                for (const yf of yFronts) pushScoopAt(scoopSec, yf);
                for (const yb of yBacks) pushScoopAt(scoopSecBack, yb);
              } finally {
                safeDelete(
                  cavSolid,
                  innerProf,
                  innerRaw,
                  scoopSecBack,
                  scoopSec,
                  circBack,
                  circ,
                  circRaw,
                  sqBack,
                  sqBackRaw,
                  sq,
                );
              }
            }
          }
        } finally {
          safeDelete(cavProf, rawCav);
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
    if (model.hollow && !isSloped && model.lidClosure === "snap" && model.snapLatches) {
      addSnapLatchGrooves(cuts, model, effectiveHeight, LID.defaultLipHeightMm);
    }

    solid = unionAll(solid, adds);
    solid = diffAll(solid, cuts);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(solid, ...adds, ...cuts);
    throw err;
  }
}
