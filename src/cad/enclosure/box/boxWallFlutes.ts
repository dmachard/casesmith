import type { EnclosureBuildCtx } from "../buildEnclosure";
import {
  computeWallVentSlotXs,
  getWallEffectiveHeight,
  getWallVentCenterZ,
  getWallVentLayout,
  getWallVentStartX,
} from "../enclosureElements";
import { type EnclosureFeature, type WallPattern, type WallSide } from "../enclosureTypes";
import { getSlideGrooveMetrics, getThreadMetrics, isStackableActive, STACKABLE } from "../enclosureMetrics";
import { getSvgExclusionBox, getTextExclusionBox } from "../ttfFont";
import { buildWallPattern2D, getWallPatternPeriodX } from "../wallPatterns";
import { extrude2D, extrudeProfileRing, makeProfile2D, rotateAndTranslate, safeDelete } from "../manifoldPrimitives";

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

type WallCutout = Extract<EnclosureFeature, { kind: "wall-cutout" }>;
type VentLayoutMap = Record<WallSide, ReturnType<typeof getWallVentLayout>>;

interface FluteEnv {
  ctx: EnclosureBuildCtx;
  grooveDepth: number;
  zMin: number;
  topClear: number;
  patternMode: "engrave" | "emboss" | "cutout";
  cutDepth: number;
  wallCutouts: WallCutout[];
  layoutByWall: VentLayoutMap;
  excluded: Set<string>;
  wallTopAtY: (y: number) => number;
  ventBlockedXs: (wallSide: WallSide) => number[];
}

function makeFluteEnv(ctx: EnclosureBuildCtx): FluteEnv | null {
  const { model, slope, isSloped, effectiveHeight } = ctx;
  const { wallThickness, floorThickness, features } = model;
  if (!(model.hollow && model.wallFlutes)) return null;

  const grooveDepth = Math.min(WALL_FLUTES.maxDepthMm, wallThickness * WALL_FLUTES.depthWallRatio);
  if (grooveDepth < 0.15) return null;

  const stackBaseZ = isStackableActive(model) ? STACKABLE.stepHeightMm + wallThickness + STACKABLE.clearanceMm : 0;
  const zMin = Math.max(floorThickness, stackBaseZ) + WALL_FLUTES.bottomMarginMm;
  const topClear =
    model.lidClosure === "slide"
      ? getSlideGrooveMetrics(model).grooveH + WALL_FLUTES.slideTopExtraMm
      : model.lidClosure === "thread"
        ? getThreadMetrics(model).neckH + 2
        : WALL_FLUTES.topMarginMm;
  const patternMode = model.wallPatternMode ?? "engrave";
  const cutDepth = patternMode === "cutout" ? wallThickness + 2 : grooveDepth * 2;
  const wallCutouts = features.filter((f): f is WallCutout => f.kind === "wall-cutout");
  const hasSideVents =
    model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both");
  const getSideLayout = (wallSide: WallSide) =>
    hasSideVents ? getWallVentLayout(model, getWallEffectiveHeight(model, wallSide), wallSide) : null;
  const layoutByWall: VentLayoutMap = {
    front: getSideLayout("front"),
    back: getSideLayout("back"),
    left: getSideLayout("left"),
    right: getSideLayout("right"),
  };
  const excluded = new Set(model.excludedElementIds ?? []);
  const slopeTan = isSloped ? Math.tan((slope.angleDeg * Math.PI) / 180) : 0;

  return {
    ctx,
    grooveDepth,
    zMin,
    topClear,
    patternMode,
    cutDepth,
    wallCutouts,
    layoutByWall,
    excluded,
    wallTopAtY: (y) => (isSloped ? slope.frontH + y * slopeTan : effectiveHeight),
    ventBlockedXs: (wallSide) => {
      const wallH = getWallEffectiveHeight(model, wallSide);
      const sideLayout = layoutByWall[wallSide];
      if (!sideLayout || excluded.has(`vent_${wallSide}`)) return [];
      const startX = getWallVentStartX(model, wallSide, sideLayout);
      const centerZ = getWallVentCenterZ(model, wallSide, wallH, sideLayout);
      return computeWallVentSlotXs({
        features,
        wallSide,
        startX,
        count: sideLayout.count,
        pitch: sideLayout.pitch,
        slotW: sideLayout.slotW,
        centerZ,
        slotH: sideLayout.slotH,
      });
    },
  };
}

function emitRectWallSolid(
  env: FluteEnv,
  wallSide: WallSide,
  isHoriz: boolean,
  prof: ReturnType<typeof makeProfile2D>,
  u: number,
  zCenter: number,
  wallCoord: number,
): void {
  const { grooveDepth, patternMode, cutDepth } = env;
  const rot: [number, number, number] = [90, 0, isHoriz ? 0 : 90];
  const pos: [number, number, number] = isHoriz ? [u, wallCoord, zCenter] : [wallCoord, u, zCenter];
  if (patternMode === "emboss") {
    const z0 = wallSide === "front" || wallSide === "right" ? -0.2 : -grooveDepth;
    env.ctx.adds.push(rotateAndTranslate(extrude2D(prof, grooveDepth + 0.2, z0), rot, pos));
  } else {
    env.ctx.cuts.push(rotateAndTranslate(extrude2D(prof, cutDepth, -cutDepth / 2), rot, pos));
  }
}

function addCylinderRings(env: FluteEnv, radius: number): void {
  const { model, effectiveHeight, adds, cuts } = env.ctx;
  const { width, depth, wallThickness } = model;
  const zMax = effectiveHeight - env.topClear;
  const bandH = 1.3;
  const ringPitch = 4.2;
  const ringCount = Math.floor((zMax - env.zMin) / ringPitch);
  for (let i = 0; i < ringCount; i++) {
    const rz = env.zMin + (zMax - env.zMin - (ringCount - 1) * ringPitch) / 2 + i * ringPitch - bandH / 2;
    const hitsPort = env.wallCutouts.some((p) => Math.abs(rz + bandH / 2 - p.z) < p.height / 2 + bandH + 1);
    const hitsVent = [env.layoutByWall.front, env.layoutByWall.back].some(
      (vl) => vl && Math.abs(rz + bandH / 2 - vl.centerZ) < vl.slotH / 2 + bandH + 1,
    );
    if (hitsPort || hitsVent) continue;
    if (env.patternMode === "emboss") {
      adds.push(
        extrudeProfileRing({
          cx: width / 2,
          cy: depth / 2,
          outerW: (radius + env.grooveDepth) * 2,
          outerD: (radius + env.grooveDepth) * 2,
          innerW: (radius - 0.3) * 2,
          innerD: (radius - 0.3) * 2,
          rOut: 0,
          rIn: 0,
          z0: rz,
          height: bandH,
          shape: "cylinder",
          angleDeg: 0,
        }),
      );
    } else {
      const inD =
        env.patternMode === "cutout" ? Math.max(2, (radius - wallThickness - 1) * 2) : (radius - env.grooveDepth) * 2;
      cuts.push(
        extrudeProfileRing({
          cx: width / 2,
          cy: depth / 2,
          outerW: (radius + 1) * 2,
          outerD: (radius + 1) * 2,
          innerW: inD,
          innerD: inD,
          rOut: 0,
          rIn: 0,
          z0: rz,
          height: bandH,
          shape: "cylinder",
          angleDeg: 0,
        }),
      );
    }
  }
}

function getCylinderTileDepth(env: FluteEnv, sag: number, wallThickness: number): { depth: number; z0: number } {
  if (env.patternMode === "emboss") return { depth: env.grooveDepth + sag + 0.3, z0: -(sag + 0.3) };
  if (env.patternMode === "cutout") return { depth: wallThickness + sag + 2.0, z0: -(wallThickness + 1.0) };
  return { depth: env.grooveDepth + sag + 0.8, z0: -(env.grooveDepth + 0.4) };
}

function addCylinderPatternTiles(env: FluteEnv, radius: number, pattern: WallPattern): void {
  const { model, effectiveHeight, adds, cuts } = env.ctx;
  const { width, depth, wallThickness } = model;
  const zMax = effectiveHeight - env.topClear;
  const slotH = zMax - env.zMin;
  if (slotH < WALL_FLUTES.minSlotHeightMm) return;

  const periodX = getWallPatternPeriodX(pattern);
  const count = periodX
    ? Math.max(8, Math.round((2 * Math.PI * radius) / periodX))
    : Math.max(8, Math.floor((2 * Math.PI * radius) / Math.min(16, radius * 0.45)));
  const actualW = (2 * Math.PI * radius) / count;
  const sag = radius - Math.sqrt(Math.max(0, radius * radius - (actualW / 2) ** 2));
  let pat2d = buildWallPattern2D(
    periodX ?? actualW + 0.6,
    slotH,
    pattern,
    [],
    undefined,
    pattern === "voronoi" ? 2 : undefined,
    Boolean(periodX),
  );
  if (!pat2d) return;
  if (periodX) {
    const scaled = pat2d.scale([actualW / periodX, 1]);
    safeDelete(pat2d);
    pat2d = scaled;
  }
  const { depth: tileCutDepth, z0: tileZ0 } = getCylinderTileDepth(env, sag, wallThickness);
  const tileProto = extrude2D(pat2d, tileCutDepth, tileZ0);
  try {
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count;
      const px = width / 2 + Math.cos(angle) * radius;
      const py = depth / 2 + Math.sin(angle) * radius;
      if (model.mountingTabs && Math.abs(py - depth / 2) < WALL_FLUTES.mountingTabClearanceMm) continue;
      if (hitsCylinderPort(env.wallCutouts, px, py, width, depth, actualW / 2)) continue;
      const rot = tileProto.rotate([90, 0, (angle * 180) / Math.PI + 90]);
      try {
        (env.patternMode === "emboss" ? adds : cuts).push(rot.translate([px, py, (env.zMin + zMax) / 2]));
      } finally {
        safeDelete(rot);
      }
    }
  } finally {
    safeDelete(tileProto);
  }
}

function hitsCylinderPort(
  cutouts: WallCutout[],
  px: number,
  py: number,
  width: number,
  depth: number,
  halfWidth = WALL_FLUTES.slotWidthMm / 2,
): boolean {
  const halfSlot = halfWidth + WALL_FLUTES.portMarginMm;
  return cutouts.some((p) => {
    if (p.wall === "front" && py < depth / 2) return Math.abs(px - p.pos) < p.width / 2 + halfSlot;
    if (p.wall === "back" && py > depth / 2) return Math.abs(px - p.pos) < p.width / 2 + halfSlot;
    if (p.wall === "left" && px < width / 2) return Math.abs(py - p.pos) < p.width / 2 + halfSlot;
    if (p.wall === "right" && px > width / 2) return Math.abs(py - p.pos) < p.width / 2 + halfSlot;
    return false;
  });
}

function addCylinderFlutes(env: FluteEnv, radius: number): void {
  const { model, adds, cuts } = env.ctx;
  const { width, depth } = model;
  const count = Math.floor((2 * Math.PI * radius) / WALL_FLUTES.pitchMm);
  if (count < 4) return;
  const frontVents = env.ventBlockedXs("front");
  const backVents = env.ventBlockedXs("back");
  const slotW = WALL_FLUTES.slotWidthMm;
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * Math.PI) / count;
    const px = width / 2 + Math.cos(angle) * radius;
    const py = depth / 2 + Math.sin(angle) * radius;
    if (model.mountingTabs && Math.abs(py - depth / 2) < WALL_FLUTES.mountingTabClearanceMm) continue;
    if (hitsCylinderPort(env.wallCutouts, px, py, width, depth)) continue;
    const sideVents = py < depth / 2 ? frontVents : backVents;
    const sideLayout = py < depth / 2 ? env.layoutByWall.front : env.layoutByWall.back;
    if (
      sideLayout &&
      sideVents.some((vx) => Math.abs(px - vx) < sideLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
    ) {
      continue;
    }
    const zMax = env.wallTopAtY(py) - env.topClear;
    const slotH = zMax - env.zMin;
    if (slotH < WALL_FLUTES.minSlotHeightMm) continue;
    const raw =
      env.patternMode === "emboss"
        ? extrude2D(makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm), env.grooveDepth + 0.3, -0.3)
        : extrude2D(makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm), env.cutDepth, -env.cutDepth / 2);
    (env.patternMode === "emboss" ? adds : cuts).push(
      rotateAndTranslate(raw, [90, 0, (angle * 180) / Math.PI + 90], [px, py, (env.zMin + zMax) / 2]),
    );
  }
}

function collectWallExclusions(
  env: FluteEnv,
  wallSide: WallSide,
  wallCenterU: number,
  wallCenterZ: number,
): { cx: number; cy: number; w: number; h: number }[] {
  const { model } = env.ctx;
  const exclusions: { cx: number; cy: number; w: number; h: number }[] = [];
  for (const p of env.wallCutouts) {
    if (p.wall === wallSide) {
      exclusions.push({
        cx: p.pos - wallCenterU,
        cy: p.z - wallCenterZ,
        w: p.width + WALL_FLUTES.portMarginMm * 2,
        h: p.height + WALL_FLUTES.portMarginMm * 2,
      });
    }
  }
  for (const f of model.features) {
    if (f.kind === "text" && f.face === wallSide) {
      const { w, h } = getTextExclusionBox(f);
      exclusions.push({ cx: f.u - wallCenterU, cy: f.v - wallCenterZ, w, h });
    } else if (f.kind === "svg" && f.face === wallSide) {
      const { offsetX, offsetY, w, h } = getSvgExclusionBox(f);
      exclusions.push({ cx: f.u + offsetX - wallCenterU, cy: f.v + offsetY - wallCenterZ, w, h });
    }
  }
  const sideLayout = env.layoutByWall[wallSide];
  if (sideLayout && !env.excluded.has(`vent_${wallSide}`)) {
    const sideCenterZ = getWallVentCenterZ(model, wallSide, getWallEffectiveHeight(model, wallSide), sideLayout);
    for (const vx of env.ventBlockedXs(wallSide)) {
      exclusions.push({
        cx: vx - wallCenterU,
        cy: sideCenterZ - wallCenterZ,
        w: sideLayout.slotW + WALL_FLUTES.ventMarginMm * 2,
        h: sideLayout.slotH + WALL_FLUTES.ventMarginMm * 2,
      });
    }
  }
  return exclusions;
}

interface RectWallSpec {
  wallSide: WallSide;
  isHoriz: boolean;
  span: number;
  wallCoord: number;
}

function addRectWallPatterns(env: FluteEnv, walls: RectWallSpec[], pattern: WallPattern): void {
  const { r, model } = env.ctx;
  for (const { wallSide, isHoriz, span, wallCoord } of walls) {
    const avail = span - 2 * (r + WALL_FLUTES.cornerPadMm);
    const zMax = env.wallTopAtY(isHoriz ? wallCoord : model.depth / 2) - env.topClear;
    const slotH = zMax - env.zMin;
    if (avail < 8 || slotH < WALL_FLUTES.minSlotHeightMm) continue;
    const wallCenterU = span / 2;
    const wallCenterZ = (env.zMin + zMax) / 2;
    const pat2d = buildWallPattern2D(
      avail,
      slotH,
      pattern,
      collectWallExclusions(env, wallSide, wallCenterU, wallCenterZ),
    );
    if (pat2d) emitRectWallSolid(env, wallSide, isHoriz, pat2d, wallCenterU, wallCenterZ, wallCoord);
  }
}

function addRectWallFlutes(env: FluteEnv, walls: RectWallSpec[]): void {
  const { r, model } = env.ctx;
  const slotW = WALL_FLUTES.slotWidthMm;
  const pitch = WALL_FLUTES.pitchMm;
  for (const { wallSide, isHoriz, span, wallCoord } of walls) {
    const avail = span - 2 * (r + WALL_FLUTES.cornerPadMm);
    if (avail < slotW) continue;
    const count = Math.floor((avail + pitch - slotW) / pitch);
    if (count <= 0) continue;
    const startPos = span / 2 - ((count - 1) * pitch) / 2;
    const ventXs = env.ventBlockedXs(wallSide);
    const sideLayout = env.layoutByWall[wallSide];
    for (let i = 0; i < count; i++) {
      const pos = startPos + i * pitch;
      if (
        env.wallCutouts.some(
          (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + slotW / 2 + WALL_FLUTES.portMarginMm,
        )
      )
        continue;
      if (
        model.mountingTabs &&
        (wallSide === "left" || wallSide === "right") &&
        Math.abs(pos - model.depth / 2) < WALL_FLUTES.mountingTabClearanceMm
      )
        continue;
      if (
        sideLayout &&
        ventXs.some((vx) => Math.abs(pos - vx) < sideLayout.slotW / 2 + slotW / 2 + WALL_FLUTES.ventMarginMm)
      )
        continue;
      const zMax = env.wallTopAtY(isHoriz ? wallCoord : pos) - env.topClear;
      const slotH = zMax - env.zMin;
      if (slotH < WALL_FLUTES.minSlotHeightMm) continue;
      emitRectWallSolid(
        env,
        wallSide,
        isHoriz,
        makeProfile2D(slotW, slotH, WALL_FLUTES.cornerRadiusMm),
        pos,
        (env.zMin + zMax) / 2,
        wallCoord,
      );
    }
  }
}

export function addWallFlutes(ctx: EnclosureBuildCtx): void {
  const env = makeFluteEnv(ctx);
  if (!env) return;
  const { width, depth, wallPattern } = ctx.model;
  if (ctx.shape === "cylinder") {
    const radius = Math.min(width, depth) / 2;
    if (wallPattern === "rings") return addCylinderRings(env, radius);
    if (wallPattern && wallPattern !== "flutes") return addCylinderPatternTiles(env, radius, wallPattern);
    return addCylinderFlutes(env, radius);
  }
  const walls: RectWallSpec[] = [
    { wallSide: "front", isHoriz: true, span: width, wallCoord: 0 },
    { wallSide: "back", isHoriz: true, span: width, wallCoord: depth },
    { wallSide: "left", isHoriz: false, span: depth, wallCoord: 0 },
    { wallSide: "right", isHoriz: false, span: depth, wallCoord: width },
  ];
  const pattern: WallPattern = wallPattern ?? "flutes";
  if (pattern !== "flutes") return addRectWallPatterns(env, walls, pattern);
  addRectWallFlutes(env, walls);
}
