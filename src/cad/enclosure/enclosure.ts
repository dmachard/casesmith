import type { Manifold } from "manifold-3d";
import {
  computeDividerElements,
  computeReinforcementElements,
  computeWallVentSlotXs,
  getWallEffectiveHeight,
  getWallVentCenterZ,
  getWallVentLayout,
  getWallVentStartX,
  makeWallVentCutters,
} from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getCylinderFlatSpec,
  getEffectiveFloorThickness,
  getSlideGrooveMetrics,
  getThreadMetrics,
  isStackableActive,
  STACKABLE,
  type EnclosureFeature,
  type EnclosureModel,
  type ProfileShape,
  type WallPattern,
  type WallSide,
} from "./enclosureTypes";
import { buildWallPattern2D, getWallPatternPeriodX } from "./wallPatterns";
import { addSnapLatchGrooves, LID } from "./lid/lidHelpers";
import { getTextExclusionBox } from "./ttfFont";
import { CadError } from "../errors";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeChamferedBase,
  extrudeProfileRing,
  getApi,
  makeProfile2D,
  makeSvgCutters,
  makeTextCutters,
  makeWallCutoutSolid,
  rotateAndTranslate,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";

export {
  featureFromSurfaceHit,
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHandleMetrics,
  getHingeMetrics,
  hasPinHinge,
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
  svgFeatureFromSurfaceHit,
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
      if (f.depth && f.depth > 0) {
        const pocketD = Math.max(0.3, Math.min(floorTop - 0.4, f.depth));
        cuts.push(cylAt(f.x, f.y, floorTop - pocketD, f.diameter / 2, pocketD + 0.5));
      } else {
        cuts.push(cylAt(f.x, f.y, -1, f.diameter / 2, height + 2));
      }
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      if (f.depth && f.depth > 0) {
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
  const stackBaseZ = isStackableActive(model) ? STACKABLE.stepHeightMm + wallThickness + STACKABLE.clearanceMm : 0;
  const zMin = Math.max(floorThickness, stackBaseZ) + WALL_FLUTES.bottomMarginMm;
  const topClear =
    model.lidClosure === "slide"
      ? getSlideGrooveMetrics(model).grooveH + WALL_FLUTES.slideTopExtraMm
      : model.lidClosure === "thread"
        ? getThreadMetrics(model).neckH + 2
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
  const getSideLayout = (wallSide: WallSide) =>
    hasSideVents ? getWallVentLayout(model, getWallEffectiveHeight(model, wallSide), wallSide) : null;
  const frontVentLayout = getSideLayout("front");
  const backVentLayout = getSideLayout("back");
  const leftVentLayout = getSideLayout("left");
  const rightVentLayout = getSideLayout("right");
  const layoutByWall = {
    front: frontVentLayout,
    back: backVentLayout,
    left: leftVentLayout,
    right: rightVentLayout,
  } as const;
  const excluded = new Set(model.excludedElementIds ?? []);
  const ventBlockedXs = (wallSide: WallSide): number[] => {
    const wallH = getWallEffectiveHeight(model, wallSide);
    const sideLayout = layoutByWall[wallSide];
    if (!sideLayout || excluded.has(`vent_${wallSide}`)) return [];
    const startX = getWallVentStartX(model, wallSide, sideLayout);
    const centerZ = getWallVentCenterZ(model, wallSide, wallH, sideLayout);
    return computeWallVentSlotXs(
      features,
      wallSide,
      startX,
      sideLayout.count,
      sideLayout.pitch,
      sideLayout.slotW,
      centerZ,
      sideLayout.slotH,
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
        const hitsVent = [frontVentLayout, backVentLayout].some(
          (vl) => vl && Math.abs(rz + bandH / 2 - vl.centerZ) < vl.slotH / 2 + bandH + 1,
        );
        if (hitsPort || hitsVent) continue;
        if (patternMode === "emboss") {
          const outD = (radius + grooveDepth) * 2;
          const inD = (radius - 0.3) * 2;
          adds.push(extrudeProfileRing(width / 2, depth / 2, outD, outD, inD, inD, 0, 0, rz, bandH, "cylinder", 0));
        } else {
          const outD = (radius + 1) * 2;
          const inD =
            patternMode === "cutout" ? Math.max(2, (radius - wallThickness - 1) * 2) : (radius - grooveDepth) * 2;
          cuts.push(extrudeProfileRing(width / 2, depth / 2, outD, outD, inD, inD, 0, 0, rz, bandH, "cylinder", 0));
        }
      }
      return;
    }
    if (model.wallPattern && model.wallPattern !== "flutes") {
      const zMax = effectiveHeight - topClear;
      const slotH = zMax - zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) return;
      const periodX = getWallPatternPeriodX(model.wallPattern);
      const count = periodX
        ? Math.max(8, Math.round((2 * Math.PI * radius) / periodX))
        : Math.max(8, Math.floor((2 * Math.PI * radius) / Math.min(16, radius * 0.45)));
      const actualW = (2 * Math.PI * radius) / count;
      const sag = radius - Math.sqrt(Math.max(0, radius * radius - (actualW / 2) ** 2));
      let pat2d = buildWallPattern2D(
        periodX ?? actualW + 0.6,
        slotH,
        model.wallPattern,
        [],
        undefined,
        model.wallPattern === "voronoi" ? 2 : undefined,
        Boolean(periodX),
      );
      if (!pat2d) return;
      if (periodX) {
        const scaled = pat2d.scale([actualW / periodX, 1]);
        safeDelete(pat2d);
        pat2d = scaled;
      }
      const tileCutDepth =
        patternMode === "emboss"
          ? grooveDepth + sag + 0.3
          : patternMode === "cutout"
            ? wallThickness + sag + 2.0
            : grooveDepth + sag + 0.8;
      const tileZ0 =
        patternMode === "emboss"
          ? -(sag + 0.3)
          : patternMode === "cutout"
            ? -(wallThickness + 1.0)
            : -(grooveDepth + 0.4);
      const tileProto = extrude2D(pat2d, tileCutDepth, tileZ0);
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
            const target = patternMode === "emboss" ? adds : cuts;
            target.push(rot.translate([px, py, (zMin + zMax) / 2]));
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
      const sideLayout = py < depth / 2 ? frontVentLayout : backVentLayout;
      if (
        sideLayout &&
        sideVents.some((vx) => Math.abs(px - vx) < sideLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
      ) {
        continue;
      }
      const zMax = wallTopAtY(py) - topClear;
      const slotH = zMax - zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) continue;
      const raw =
        patternMode === "emboss"
          ? extrude2D(makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm), grooveDepth + 0.3, -0.3)
          : extrude2D(makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm), cutDepth, -cutDepth / 2);
      const target = patternMode === "emboss" ? adds : cuts;
      target.push(rotateAndTranslate(raw, [90, 0, (angle * 180) / Math.PI + 90], [px, py, (zMin + zMax) / 2]));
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
          const { w, h } = getTextExclusionBox(f);
          exclusions.push({ cx: f.u - wallCenterU, cy: f.v - wallCenterZ, w, h });
        } else if (f.kind === "svg" && f.face === wallSide) {
          const rawW = f.aspect >= 1 ? f.size : f.size * f.aspect;
          const rawH = f.aspect >= 1 ? f.size / f.aspect : f.size;
          exclusions.push({ cx: f.u - wallCenterU, cy: f.v - wallCenterZ, w: rawW + 2, h: rawH + 2 });
        }
      }
      const sideLayout = layoutByWall[wallSide];
      if (sideLayout && !excluded.has(`vent_${wallSide}`)) {
        const sideCenterZ = getWallVentCenterZ(model, wallSide, getWallEffectiveHeight(model, wallSide), sideLayout);
        for (const vx of ventBlockedXs(wallSide)) {
          exclusions.push({
            cx: vx - wallCenterU,
            cy: sideCenterZ - wallCenterZ,
            w: sideLayout.slotW + WALL_FLUTES.ventMarginMm * 2,
            h: sideLayout.slotH + WALL_FLUTES.ventMarginMm * 2,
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
      const sideLayout = layoutByWall[wallSide];
      if (
        sideLayout &&
        ventXs.some((vx) => Math.abs(pos - vx) < sideLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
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
            const scoopR = Math.min(12, divH * 0.6, minRowD * 0.45);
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
                cavSolid = extrude2D(innerProf, divH, divZ0);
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
