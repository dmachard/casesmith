import type { EnclosureBuildCtx } from "../enclosure";
import {
  computeWallVentSlotXs,
  getWallEffectiveHeight,
  getWallVentCenterZ,
  getWallVentLayout,
  getWallVentStartX,
} from "../enclosureElements";
import { type EnclosureFeature, type WallPattern, type WallSide } from "../enclosureTypes";
import { getSlideGrooveMetrics, getThreadMetrics, isStackableActive, STACKABLE } from "../enclosureMetrics";
import { getTextExclusionBox } from "../ttfFont";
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

export function addWallFlutes(ctx: EnclosureBuildCtx): void {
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
