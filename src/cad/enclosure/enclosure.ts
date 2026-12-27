import { addDividers } from "./box/boxDividers";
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
import { LID } from "./lid/lidHelpers";
import { addSnapLatchGrooves } from "./lid/lidSnapAndFinish";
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
import { collectWallScreenClampParts } from "./screenClamp";
import { collectWallSmaBracketParts, type SmaBracketFeature } from "./smaBracket";
import { collectWallButtonGuideParts } from "./box/buttonGuides";
export type { SmaBracketFeature };

export {
  featureFromSurfaceHit,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHandleMetrics,
  getLidScrewPositions,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  hasLid,
  svgFeatureFromSurfaceHit,
  textFeatureFromSurfaceHit,
} from "./enclosureMetrics";
export { screenClampFeatureFromSurfaceHit, smaBracketFeatureFromSurfaceHit } from "./surfaceHit";
export { FEATURE_CAPABILITIES, isFaceUVFeature, isWallFace } from "./featureRegistry";
export { LID_CAPABILITIES } from "./lidCapabilities";
export { getHingeMetrics } from "./hingeMetrics";
export {
  getScrewSpec,
  SCREW_BOSS_RADIUS,
  type BoxAutoElement,
  type DividerDirection,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type SlideStyle,
  type TextMode,
  type HandlePlacement,
  type HandleStyle,
  type HingeLatchEdge,
  type HingeLatchStyle,
  type HingeStyle,
  type MountingTabPlacement,
  type PcbCornerCradle,
  type ScrewSize,
  type VentilationMode,
  type VentPattern,
  type VerticalPcbGuide,
  type WallPattern,
  type WallShelfLedge,
  type WallSide,
} from "./enclosureTypes";
export { buildDinClip } from "./dinClip";
export { manifoldToBinaryStl, manifoldToMeshData, setManifold } from "./manifoldPrimitives";
export { buildButtonsExport, buildLidButtonsPreview, getLidButtonMetrics } from "./enclosureButtons";
export {
  computeDividerElements,
  computeKeyholePositions,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  getMountingTabMetrics,
  getPrintWarnings,
  getRibHeightBounds,
  getWallElementMoveBounds,
  isFootElementId,
  isHandleElementId,
  isSplitSnapLid,
  isTabElementId,
} from "./enclosureElements";
export {
  buildLidScreenFramesPreview,
  buildScreenFramesExport,
  buildWallScreenFramesPreview,
  getScreenClampEarMargin,
  type ScreenClampFeature,
} from "./screenClamp";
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

function applyFloorFeature(
  adds: Manifold[],
  cuts: Manifold[],
  mode: string,
  depth: number | undefined,
  floorTop: number,
  boxHeight: number,
  makeSolid: (z0: number, h: number) => Manifold,
): void {
  if (mode === "emboss") {
    const reliefH = Math.max(0.3, Math.min(20, depth ?? 1));
    adds.push(makeSolid(floorTop - 0.2, reliefH + 0.2));
  } else if (mode === "pocket" && depth && depth > 0) {
    const pocketD = Math.max(0.3, Math.min(floorTop - 0.4, depth));
    cuts.push(makeSolid(floorTop - pocketD, pocketD + 0.5));
  } else {
    cuts.push(makeSolid(-1, boxHeight + 2));
  }
}

function resolveEffectiveWallThickness(
  model: EnclosureModel,
  shape: ProfileShape,
  wall: Extract<EnclosureBuildCtx["model"]["features"][number], { kind: "wall-cutout" }>["wall"],
): number {
  if (shape === "rounded") return model.wallThickness;
  const flat = getCylinderFlatSpec(model);
  return flat?.sides.includes(wall) ? model.wallThickness + flat.depth * 2 : Math.min(model.width, model.depth) * 0.35;
}

function applyTextOrSvgFeature(
  ctx: EnclosureBuildCtx,
  f: Extract<EnclosureBuildCtx["model"]["features"][number], { kind: "text" | "svg" }>,
): void {
  const solids = f.kind === "text" ? makeTextCutters(f, ctx.model) : makeSvgCutters(f, ctx.model);
  (f.mode === "emboss" ? ctx.adds : ctx.cuts).push(...solids);
}

function applyWallCutoutFeature(
  ctx: EnclosureBuildCtx,
  f: Extract<EnclosureBuildCtx["model"]["features"][number], { kind: "wall-cutout" }>,
): void {
  const solid = makeWallCutoutSolid(
    f,
    ctx.model.width,
    ctx.model.depth,
    resolveEffectiveWallThickness(ctx.model, ctx.shape, f.wall),
  );
  (f.mode === "emboss" ? ctx.adds : ctx.cuts).push(solid);
}

function applySingleFeature(
  ctx: EnclosureBuildCtx,
  f: EnclosureBuildCtx["model"]["features"][number],
  floorTop: number,
  skipText: boolean,
): void {
  const { model, adds, cuts } = ctx;
  const mode = (f as { mode?: string; depth?: number }).mode ?? ((f as { depth?: number }).depth ? "pocket" : "cutout");
  if (f.kind === "hole" && f.diameter > 0) {
    applyFloorFeature(adds, cuts, mode, f.depth, floorTop, model.height, (z0, h) =>
      cylAt(f.x, f.y, z0, f.diameter / 2, h),
    );
  } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
    applyFloorFeature(adds, cuts, mode, f.depth, floorTop, model.height, (z0, h) =>
      boxAt(f.x, f.y, z0, f.width, f.height, h),
    );
  } else if (f.kind === "wall-cutout" && f.width > 0 && f.height > 0) {
    applyWallCutoutFeature(ctx, f);
  } else if (!skipText && (f.kind === "text" || f.kind === "svg") && f.face !== "lid") {
    applyTextOrSvgFeature(ctx, f);
  }
}

function addFeatureCutouts(ctx: EnclosureBuildCtx, skipText: boolean): void {
  const floorTop = ctx.model.hollow ? getEffectiveFloorThickness(ctx.model) : ctx.model.height;
  for (const f of ctx.model.features) applySingleFeature(ctx, f, floorTop, skipText);
  collectWallScreenClampParts(ctx.model, ctx.adds, ctx.cuts);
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
  return extrudeChamferedBase({
    w: width,
    d: depth,
    h: effectiveHeight,
    r,
    shape,
    angleDeg,
    c,
    cx: width / 2,
    cy: depth / 2,
    flat,
  });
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

function addHollowInternals(ctx: EnclosureBuildCtx, solid: Manifold, effectiveFloor: number): Manifold {
  const { model, r, shape, angleDeg, adds } = ctx;
  const { width, depth, wallThickness } = model;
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
  for (const el of computeReinforcementElements(model)) {
    const { cx, cy, z0, w, d, h } = el.box;
    adds.push(boxAt(cx, cy, z0, w, d, h));
  }
  addDividers(
    {
      model,
      adds,
      innerW: ctx.innerW,
      innerD: ctx.innerD,
      innerR: Math.max(0, r - wallThickness),
      shape,
      angleDeg,
    },
    computeDividerElements(model),
  );
  return solid;
}

function createEnclosureBuildCtx(model: EnclosureModel): {
  ctx: EnclosureBuildCtx;
  effectiveFloor: number;
  threadNeckH: number;
} {
  const { width, depth, height, hollow, wallThickness } = model;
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
  return {
    effectiveFloor,
    threadNeckH,
    ctx: {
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
      adds: [],
      cuts: [],
    },
  };
}

/** Builds the main 3D enclosure body solid (shell, bosses, standoffs, ribs, vents, and cutouts) and its volume in mm³. */
export function buildEnclosure(
  model: EnclosureModel,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  if (!(model.width > 0 && model.depth > 0 && model.height > 0)) {
    throw new CadError("ERR_BOX_DIMS", "Invalid enclosure dimensions.");
  }
  const { ctx, effectiveFloor, threadNeckH } = createEnclosureBuildCtx(model);
  const { adds, cuts } = ctx;
  const smaAdds: Manifold[] = [];
  const smaCuts: Manifold[] = [];
  let solid: Manifold | null = buildOuterBody(model, ctx.effectiveHeight - threadNeckH, ctx.r, ctx.shape, ctx.angleDeg);

  try {
    addStabilizerFoot(ctx);
    if (model.hollow) solid = addHollowInternals(ctx, solid, effectiveFloor);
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
    if (model.hollow && !ctx.isSloped && model.lidClosure === "snap" && model.snapLatches) {
      addSnapLatchGrooves(cuts, model, ctx.effectiveHeight, LID.defaultLipHeightMm);
    }

    solid = unionAll(solid, adds);
    solid = diffAll(solid, cuts);
    // Attach external SMA brackets and internal button guides after wall flutes/patterns so grooves never notch them.
    collectWallSmaBracketParts(model, smaAdds, smaCuts);
    collectWallButtonGuideParts(model, smaAdds);
    if (smaAdds.length > 0 || smaCuts.length > 0) {
      solid = unionAll(solid, smaAdds);
      solid = diffAll(solid, smaCuts);
    }
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(solid, ...adds, ...cuts, ...smaAdds, ...smaCuts);
    throw err;
  }
}
