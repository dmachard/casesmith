import { computeDividerElements } from "./dividers";
export { computeDividerElements };

import {
  getScrewSpec,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type WallSide,
} from "../enclosureTypes";
import {
  clamp,
  getClamshellSplitZ,
  getLidScrewPositions,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  isDomedLidActive,
  isStackableActive,
  STACKABLE,
  r1,
} from "../enclosureMetrics";

export const KEYHOLE = {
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

const REINFORCEMENT = {
  /** Minimum inner cavity span (mm) and height (mm) required to add anti-torsion ribs. */
  minInnerSpanMm: 14,
  minInnerHeightMm: 4,
  /** Maximum floor rib height (mm) and required clearance below the lid. */
  maxFloorRibHeightMm: 2.5,
  floorRibTopClearanceMm: 3,
  minFloorRibHeightMm: 1.2,
  /** Width/thickness (mm) of floor and wall ribs. */
  ribWidthMm: 2.0,
  /** Overlap into walls (mm) for watertight CSG union. */
  wallFuseMm: 0.4,
  /** Top clearance above vertical ribs (slide lid adds groove + rail + 0.6 mm). */
  slideTopExtraClearanceMm: 0.6,
  standardTopClearanceMm: 2.4,
  /** Threshold inner span (mm) to switch from 1 centered floor rib to 2 ribs at 1/3 and 2/3. */
  twoFloorRibsThresholdMm: 45,
  /** Wall margin (mm) when clamping user-moved floor ribs. */
  floorRibWallMarginMm: 3,
  /** Default radial inset (mm) and length factor for circular/octagonal floor ribs. */
  roundFloorInsetMm: 1,
  roundFloorLengthFactor: 0.94,
  minRoundFloorLenMm: 4,
  /** Clearance (mm) kept around PCB footprints and screw bosses. */
  pcbClearanceMm: 0.8,
  bossClearanceMm: 1.5,
  /** Minimum vertical rib height (mm) and corner gusset size (mm). */
  minVertHeightMm: 4,
  gussetSizeMm: 3.0,
  /** Overlap (mm) of gussets/wall ribs into the inner wall. */
  wallOverlapMm: 0.3,
  /** Clearance (mm) around wall cutouts for corner gussets and wall ribs. */
  gussetPortClearanceMm: 1.5,
  wallRibPortClearanceMm: 3.5,
  /** Wall rib placement rules: minimum wall span, 3-rib threshold, spacing, search step, edge margins. */
  minWallSpanMm: 40,
  threeRibsWallSpanMm: 110,
  minRibSpacingMm: 18,
  searchStepMm: 2,
  searchEdgeMarginMm: 5,
  clampEdgeMarginMm: 4,
} as const;

function collectScrewBosses(
  model: EnclosureModel,
  excluded: ReadonlySet<string>,
): { x: number; y: number; r: number }[] {
  const bosses: { x: number; y: number; r: number }[] = [];
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  if (model.lidClosure === "screws") {
    for (const [sx, sy] of getLidScrewPositions(model)) {
      bosses.push({ x: sx, y: sy, r: spec.bossRadius });
    }
  }
  if (model.lidClosure === "slide" && !model.slideOuter && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const [sx, sy] = getSlideLockScrewPos(model);
    bosses.push({ x: sx, y: sy, r: spec.bossRadius });
  }
  return bosses;
}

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
export function collectFloorObstacles(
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

interface ReinforcementContext {
  model: EnclosureModel;
  innerW: number;
  innerD: number;
  floorRibH: number;
  ribW: number;
  vertH: number;
  exterior: boolean;
  posOverrides: Record<string, number>;
  wallCutouts: Extract<EnclosureFeature, { kind: "wall-cutout" }>[];
  pushIf: (el: BoxAutoElement) => void;
  hitsPcb: (cx: number, cy: number, bw: number, bd: number, clear?: number) => boolean;
  hitsBoss: (cx: number, cy: number, bw: number, bd: number, clear?: number) => boolean;
}

function resolveRibHeight(
  sizeOverrides: Record<string, number>,
  id: string,
  defaultH: number,
  minH: number,
  maxH: number,
): number {
  const ov = sizeOverrides[`${id}_h`];
  if (typeof ov !== "number" || !Number.isFinite(ov)) return defaultH;
  return r1(clamp(ov, minH, Math.max(minH, maxH)));
}

function addFloorRibGrid(ctx: ReinforcementContext): void {
  const { model, innerW, innerD, floorRibH, ribW, exterior, posOverrides, pushIf } = ctx;
  if (exterior || floorRibH < REINFORCEMENT.minFloorRibHeightMm) return;
  const { width, depth, height, wallThickness, floorThickness } = model;
  const sizeOverrides = model.elementSizeOverrides ?? {};
  const innerH = (model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height) - floorThickness;
  const yFracs = innerD >= REINFORCEMENT.twoFloorRibsThresholdMm ? [1 / 3, 2 / 3] : [0.5];
  yFracs.forEach((yf, i) => {
    const id = `rib_floor_x_${i}`;
    const rawCy = posOverrides[id] ?? wallThickness + innerD * yf;
    const cy = r1(
      clamp(
        rawCy,
        wallThickness + REINFORCEMENT.floorRibWallMarginMm,
        depth - wallThickness - REINFORCEMENT.floorRibWallMarginMm,
      ),
    );
    const h = resolveRibHeight(sizeOverrides, id, floorRibH, 1, innerH);
    pushIf({
      id,
      kind: "rib",
      label: `Floor rib X${yFracs.length > 1 ? ` #${i + 1}` : ""}`,
      faceLabel: "Floor",
      sizeText: `${Math.round(innerW)}×${h.toFixed(1)} mm`,
      box: { cx: width / 2, cy, z0: floorThickness, w: innerW + 2 * REINFORCEMENT.wallFuseMm, d: ribW, h },
    });
  });
  const xFracs = innerW >= REINFORCEMENT.twoFloorRibsThresholdMm ? [1 / 3, 2 / 3] : [0.5];
  xFracs.forEach((xf, i) => {
    const id = `rib_floor_y_${i}`;
    const rawCx = posOverrides[id] ?? wallThickness + innerW * xf;
    const cx = r1(
      clamp(
        rawCx,
        wallThickness + REINFORCEMENT.floorRibWallMarginMm,
        width - wallThickness - REINFORCEMENT.floorRibWallMarginMm,
      ),
    );
    const h = resolveRibHeight(sizeOverrides, id, floorRibH, 1, innerH);
    pushIf({
      id,
      kind: "rib",
      label: `Floor rib Y${xFracs.length > 1 ? ` #${i + 1}` : ""}`,
      faceLabel: "Floor",
      sizeText: `${Math.round(innerD)}×${h.toFixed(1)} mm`,
      box: { cx, cy: depth / 2, z0: floorThickness, w: ribW, d: innerD + 2 * REINFORCEMENT.wallFuseMm, h },
    });
  });
}

function addCornerGussets(ctx: ReinforcementContext): void {
  const { model, vertH, exterior, wallCutouts, pushIf, hitsPcb, hitsBoss } = ctx;
  if (exterior || vertH < 4 || model.lidClosure === "screws") return;
  const { width, depth, wallThickness, floorThickness } = model;
  const gSize = 3.0;
  const corners: [string, string, number, number][] = [
    ["gusset_fl", "Front-Left", wallThickness - 0.3 + gSize / 2, wallThickness - 0.3 + gSize / 2],
    ["gusset_fr", "Front-Right", width - wallThickness + 0.3 - gSize / 2, wallThickness - 0.3 + gSize / 2],
    ["gusset_bl", "Back-Left", wallThickness - 0.3 + gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
    ["gusset_br", "Back-Right", width - wallThickness + 0.3 - gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
  ];
  for (const [id, cornerName, cx, cy] of corners) {
    const hitsPort =
      wallCutouts.some(
        (p) =>
          ((p.wall === "front" && cy < depth / 2) || (p.wall === "back" && cy > depth / 2)) &&
          Math.abs(cx - p.pos) < p.width / 2 + gSize / 2 + 1.5,
      ) ||
      wallCutouts.some(
        (p) =>
          ((p.wall === "left" && cx < width / 2) || (p.wall === "right" && cx > width / 2)) &&
          Math.abs(cy - p.pos) < p.width / 2 + gSize / 2 + 1.5,
      );
    if (!hitsPort && !hitsPcb(cx, cy, gSize, gSize) && !hitsBoss(cx, cy, gSize, gSize)) {
      pushIf({
        id,
        kind: "rib",
        label: "Corner gusset",
        faceLabel: cornerName,
        sizeText: `${gSize}×${Math.round(vertH)} mm`,
        box: { cx, cy, z0: floorThickness, w: gSize, d: gSize, h: vertH },
      });
    }
  }
}

function addWallVerticalRibs(ctx: ReinforcementContext, effectiveHeight: number): void {
  const { model, ribW, vertH, exterior, posOverrides, wallCutouts, pushIf, hitsPcb, hitsBoss } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  const ribZ0 = exterior
    ? isStackableActive(model)
      ? STACKABLE.stepHeightMm + wallThickness + STACKABLE.clearanceMm
      : model.baseChamfer
        ? Math.min(2, model.baseChamferSize ?? 0.6)
        : 0
    : floorThickness;
  const domed = isDomedLidActive(model);
  const ribH = exterior ? Math.max(0, effectiveHeight - ribZ0) : vertH;
  if (ribH < 4) return;

  const ribD = 2.0;
  const wallLabels: Record<WallSide, string> = { front: "Front", back: "Back", left: "Left", right: "Right" };
  const wallCoord = (wallSide: WallSide, pos: number, w: number, d: number) =>
    wallSide === "front"
      ? { cx: pos, cy: exterior ? 0.3 - ribD / 2 : wallThickness - 0.3 + ribD / 2, z0: ribZ0, w, d, h: ribH }
      : wallSide === "back"
        ? {
            cx: pos,
            cy: exterior ? depth - 0.3 + ribD / 2 : depth - wallThickness + 0.3 - ribD / 2,
            z0: ribZ0,
            w,
            d,
            h: ribH,
          }
        : wallSide === "left"
          ? { cx: exterior ? 0.3 - ribD / 2 : wallThickness - 0.3 + ribD / 2, cy: pos, z0: ribZ0, w: d, d: w, h: ribH }
          : {
              cx: exterior ? width - 0.3 + ribD / 2 : width - wallThickness + 0.3 - ribD / 2,
              cy: pos,
              z0: ribZ0,
              w: d,
              d: w,
              h: ribH,
            };

  const pickRibPositions = (
    candidates: number[],
    spanLen: number,
    maxRibs: number,
    minSpacing: number,
    domedStrap: boolean,
  ): number[] => {
    const chosen: number[] = [];
    if (exterior) {
      const targets = maxRibs === 2 ? [spanLen * 0.22, spanLen * 0.78] : [spanLen * 0.2, spanLen * 0.5, spanLen * 0.8];
      for (const t of targets) {
        const nearest = [...candidates].sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
        if (nearest !== undefined && chosen.every((c) => Math.abs(c - nearest) >= minSpacing)) {
          chosen.push(domedStrap && Math.abs(nearest - t) <= 2 ? r1(t) : nearest);
        }
      }
      return chosen.sort((a, b) => a - b);
    }
    const center = spanLen / 2;
    candidates.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
    for (const pos of candidates) {
      if (chosen.length >= maxRibs) break;
      if (chosen.every((c) => Math.abs(c - pos) >= minSpacing)) chosen.push(pos);
    }
    return chosen.sort((a, b) => a - b);
  };

  const placeWallRibs = (wallSide: WallSide, spanLen: number) => {
    if (spanLen < 40) return;
    const isHoriz = wallSide === "front" || wallSide === "back";
    const domedStrap = exterior && domed && isHoriz;
    const inset = Math.min(3, Math.max(0.6, (model.cornerRadius ?? 0) * 0.4));
    const effRibW = domedStrap ? Math.max(4, Math.min(8, (width - 2 * inset) * 0.08)) : ribW;
    const maxRibs = domedStrap ? 2 : spanLen >= 110 ? 3 : 2;
    const candidates: number[] = [];
    for (let pos = wallThickness + 5; pos <= spanLen - wallThickness - 5; pos += 2) {
      const box = wallCoord(wallSide, pos, effRibW, ribD);
      const blockedPort = wallCutouts.some(
        (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + effRibW / 2 + 3.5,
      );
      if (
        !blockedPort &&
        (exterior || (!hitsPcb(box.cx, box.cy, box.w, box.d) && !hitsBoss(box.cx, box.cy, box.w, box.d)))
      ) {
        candidates.push(pos);
      }
    }
    if (candidates.length === 0) return;
    const chosen = pickRibPositions(candidates, spanLen, maxRibs, 18, domedStrap);
    chosen.forEach((rawPos, idx) => {
      const id = `rib_${wallSide}_${idx}`;
      const pos = r1(clamp(posOverrides[id] ?? rawPos, wallThickness + 4, spanLen - wallThickness - 4));
      const h = resolveRibHeight(model.elementSizeOverrides ?? {}, id, ribH, 2, ribH);
      const hText = h === ribH ? String(Math.round(h)) : h.toFixed(1);
      pushIf({
        id,
        kind: "rib",
        label: `Wall rib${chosen.length > 1 ? ` #${idx + 1}` : ""}`,
        faceLabel: wallLabels[wallSide],
        sizeText: `${r1(effRibW)}×${hText} mm`,
        box: { ...wallCoord(wallSide, pos, effRibW, ribD), h },
      });
    });
  };
  placeWallRibs("front", width);
  placeWallRibs("back", width);
  placeWallRibs("left", depth);
  placeWallRibs("right", depth);
}

function addRoundFloorCrossRibs(
  model: EnclosureModel,
  floorRibH: number,
  ribW: number,
  pushIf: (el: BoxAutoElement) => void,
): void {
  if (floorRibH < REINFORCEMENT.minFloorRibHeightMm) return;
  const { width, depth, wallThickness, floorThickness } = model;
  const R = Math.min(width, depth) / 2 - wallThickness - REINFORCEMENT.roundFloorInsetMm;
  const len = Math.max(REINFORCEMENT.minRoundFloorLenMm, 2 * R * REINFORCEMENT.roundFloorLengthFactor);
  const sizeOverrides = model.elementSizeOverrides ?? {};
  const innerH = model.height - floorThickness;
  const hX = resolveRibHeight(sizeOverrides, "rib_floor_x_0", floorRibH, 1, innerH);
  const hY = resolveRibHeight(sizeOverrides, "rib_floor_y_0", floorRibH, 1, innerH);
  pushIf({
    id: "rib_floor_x_0",
    kind: "rib",
    label: "Floor rib (X)",
    faceLabel: "Floor",
    sizeText: `${Math.round(len)}×${hX.toFixed(1)} mm`,
    box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: len, d: ribW, h: hX },
  });
  pushIf({
    id: "rib_floor_y_0",
    kind: "rib",
    label: "Floor rib (Y)",
    faceLabel: "Floor",
    sizeText: `${Math.round(len)}×${hY.toFixed(1)} mm`,
    box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: ribW, d: len, h: hY },
  });
}

function hasMinReinforcementSpace(innerW: number, innerD: number, innerH: number): boolean {
  return (
    innerW > REINFORCEMENT.minInnerSpanMm &&
    innerD > REINFORCEMENT.minInnerSpanMm &&
    innerH > REINFORCEMENT.minInnerHeightMm
  );
}

export function computeReinforcementElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.reinforced) return [];
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const innerH = effectiveHeight - floorThickness;
  if (!hasMinReinforcementSpace(innerW, innerD, innerH)) return [];

  const excluded = new Set(model.excludedElementIds ?? []);
  const posOverrides = model.elementPositionOverrides ?? {};
  const out: BoxAutoElement[] = [];
  const pushIf = (el: BoxAutoElement) => {
    if (!excluded.has(el.id)) out.push(el);
  };

  const floorRibH = Math.min(
    REINFORCEMENT.maxFloorRibHeightMm,
    Math.max(0, innerH - REINFORCEMENT.floorRibTopClearanceMm),
  );
  const ribW = Math.max(1, Math.min(8, model.ribWidth ?? REINFORCEMENT.ribWidthMm));
  const exterior = Boolean(model.reinforcedExterior) && shape === "rounded";
  if (!exterior && shape !== "rounded") {
    addRoundFloorCrossRibs(model, floorRibH, ribW, pushIf);
    return out;
  }

  const topClear =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH +
        getSlideGrooveMetrics(model).topRail +
        REINFORCEMENT.slideTopExtraClearanceMm
      : REINFORCEMENT.standardTopClearanceMm;
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );
  const zones = model.pcbZones ?? [];
  const screwBosses = collectScrewBosses(model, excluded);
  const ctx = createReinforcementContext(
    model,
    innerW,
    innerD,
    floorRibH,
    ribW,
    Math.max(0, effectiveHeight - topClear - floorThickness),
    exterior,
    posOverrides,
    wallCutouts,
    zones,
    screwBosses,
    pushIf,
  );

  addFloorRibGrid(ctx);
  addCornerGussets(ctx);
  addWallVerticalRibs(ctx, effectiveHeight);
  return out;
}

function createReinforcementContext(
  model: EnclosureModel,
  innerW: number,
  innerD: number,
  floorRibH: number,
  ribW: number,
  vertH: number,
  exterior: boolean,
  posOverrides: Record<string, number>,
  wallCutouts: Extract<EnclosureFeature, { kind: "wall-cutout" }>[],
  zones: NonNullable<EnclosureModel["pcbZones"]>,
  screwBosses: { x: number; y: number; r: number }[],
  pushIf: (el: BoxAutoElement) => void,
): ReinforcementContext {
  return {
    model,
    innerW,
    innerD,
    floorRibH,
    ribW,
    vertH,
    exterior,
    posOverrides,
    wallCutouts,
    pushIf,
    hitsPcb: (cx, cy, bw, bd, clear = REINFORCEMENT.pcbClearanceMm) =>
      zones.some(
        (z) =>
          cx - bw / 2 < z.x + z.width + clear &&
          cx + bw / 2 > z.x - clear &&
          cy - bd / 2 < z.y + z.depth + clear &&
          cy + bd / 2 > z.y - clear,
      ),
    hitsBoss: (cx, cy, bw, bd, clear = 1.5) =>
      screwBosses.some((b) => {
        const nearX = Math.max(cx - bw / 2, Math.min(b.x, cx + bw / 2));
        const nearY = Math.max(cy - bd / 2, Math.min(b.y, cy + bd / 2));
        return Math.hypot(b.x - nearX, b.y - nearY) < b.r + clear;
      }),
  };
}
