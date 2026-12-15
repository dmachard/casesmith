import type { Manifold } from "manifold-3d";
import { getLidButtonMetrics } from "./enclosureButtons";
import {
  clamp,
  getClamshellSplitZ,
  getLidScrewPositions,
  getScrewSpec,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getThreadMetrics,
  hasLid,
  r1,
  resolveLidScrews,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type WallSide,
} from "./enclosureTypes";
import { extrude2D, makeProfile2D } from "./manifoldPrimitives";
import { measureStrokeText } from "./strokeFont";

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

const VENT = {
  /** Margin (mm) around ports and engraved text when filtering vent slots. */
  wallPortClearanceMm: 2.5,
  textClearanceMm: 2.0,
  lidCutoutClearanceMm: 2.0,
  /** Side-wall vent slot geometry. */
  wallSlotWidthMm: 2.0,
  wallSlotPitchMm: 4.8,
  wallWidthMarginMm: 22,
  wallMaxSlots: 10,
  wallMaxSlotHeightMm: 8,
  wallMinSlotHeightMm: 4,
  wallBottomMarginMm: 4,
  wallStandardTopMarginMm: 3.5,
  wallSlideTopExtraMm: 2.8,
  wallCutDepthPadMm: 0.8,
  /** Lid vent slot geometry. */
  lidSlotWidthMm: 2.4,
  lidSlotPitchMm: 5.5,
  lidSlotCornerRadiusMm: 1.1,
  lidMinSlotLenMm: 6,
  lidMaxSlots: 8,
  lidOverrideEdgeMarginMm: 4,
  lidCutDepthPadMm: 2,
  /** Default available width/depth margins for lid vents (shared with enclosureLid.ts). */
  lidWidthMarginMm: 26,
  lidDepthMarginMm: 24,
  lidMaxSlotLenMm: 34,
} as const;

export const LID_VENT_DEFAULTS = {
  widthMarginMm: VENT.lidWidthMarginMm,
  depthMarginMm: VENT.lidDepthMarginMm,
  maxSlotLenMm: VENT.lidMaxSlotLenMm,
} as const;

/** Shared keyhole cutout geometry (mm) used by both placement and 3D CSG cutting. */
export const KEYHOLE_CUTOUT = {
  headRadiusMm: 3.8,
  headOffsetYMm: 4,
  slotWidthMm: 4.2,
  slotLengthMm: 8.2,
  slotCornerRadiusMm: 2.0,
} as const;

/** Computes shared side-wall ventilation slot grid parameters, or `null` if the wall is too small. */
export function getWallVentLayout(
  model: EnclosureModel,
  effectiveHeight: number,
): { slotW: number; slotH: number; pitch: number; count: number; startX: number; centerZ: number } | null {
  const slotW = VENT.wallSlotWidthMm;
  const pitch = VENT.wallSlotPitchMm;
  const availW = model.width - VENT.wallWidthMarginMm;
  const topMargin =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + VENT.wallSlideTopExtraMm
      : VENT.wallStandardTopMarginMm;
  const maxH = Math.max(VENT.wallMinSlotHeightMm, Math.min(80, model.wallVentHeight ?? VENT.wallMaxSlotHeightMm));
  const slotH = Math.min(maxH, effectiveHeight - model.floorThickness - topMargin - VENT.wallBottomMarginMm);
  if (availW < slotW || slotH < VENT.wallMinSlotHeightMm) return null;
  const maxSlots = Math.max(1, Math.min(30, Math.round(model.wallVentCount ?? VENT.wallMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const startX = model.width / 2 - ((count - 1) * pitch) / 2;
  const centerZ = effectiveHeight - topMargin - slotH / 2;
  return { slotW, slotH, pitch, count, startX, centerZ };
}

/** Returns the leftmost slot X for a front/back wall vent grille, honoring `elementPositionOverrides`. */
export function getWallVentStartX(
  model: EnclosureModel,
  wallSide: WallSide,
  layout: NonNullable<ReturnType<typeof getWallVentLayout>>,
): number {
  const ov = model.elementPositionOverrides?.[`vent_${wallSide}`];
  if (ov === undefined) return layout.startX;
  const spanHalf = ((layout.count - 1) * layout.pitch + layout.slotW) / 2;
  const minCx = model.wallThickness + 4 + spanHalf;
  const maxCx = model.width - model.wallThickness - 4 - spanHalf;
  if (minCx > maxCx) return layout.startX;
  const cx = r1(clamp(ov, minCx, maxCx));
  return cx - ((layout.count - 1) * layout.pitch) / 2;
}

/** Returns the center Z for a front/back wall vent grille, honoring `elementPositionOverrides`. */
export function getWallVentCenterZ(
  model: EnclosureModel,
  wallSide: WallSide,
  effectiveHeight: number,
  layout: NonNullable<ReturnType<typeof getWallVentLayout>>,
): number {
  const ov = model.elementPositionOverrides?.[`vent_${wallSide}_z`];
  if (ov === undefined) return layout.centerZ;
  const topMargin =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + VENT.wallSlideTopExtraMm
      : VENT.wallStandardTopMarginMm;
  const minZ = model.floorThickness + layout.slotH / 2 + 2;
  const maxZ = Math.max(minZ, effectiveHeight - topMargin - layout.slotH / 2);
  return r1(clamp(ov, minZ, maxZ));
}

/** Collects active lid/slide-lock screw boss circles that floor elements must not overlap. */
function collectScrewBosses(
  model: EnclosureModel,
  excluded: ReadonlySet<string>,
): { x: number; y: number; r: number }[] {
  const bosses: { x: number; y: number; r: number }[] = [];
  const spec = getScrewSpec(model.screwSize);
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

/** Collects 2D floor obstacle circles and rectangles padded by `margin` (mm). */
function collectFloorObstacles(
  model: EnclosureModel,
  excluded: ReadonlySet<string>,
  margin: number,
): { circles: { x: number; y: number; r: number }[]; rects: { x0: number; x1: number; y0: number; y1: number }[] } {
  const circles: { x: number; y: number; r: number }[] = [];
  const rects: { x0: number; x1: number; y0: number; y1: number }[] = [];

  for (const f of model.features) {
    if (f.kind === "standoff" && f.outerDiameter > 0) {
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
  for (const b of collectScrewBosses(model, excluded)) {
    circles.push({ x: b.x, y: b.y, r: b.r + margin });
  }
  if (model.dinRailClip) {
    const holeOff = model.dinRailSize === 15 ? 5 : 10;
    circles.push({ x: model.width / 2, y: model.depth / 2 - holeOff, r: KEYHOLE.dinHoleRadiusMm + margin });
    circles.push({ x: model.width / 2, y: model.depth / 2 + holeOff, r: KEYHOLE.dinHoleRadiusMm + margin });
  }
  for (const c of model.pcbCradles ?? []) {
    const pad = KEYHOLE.cradleFootHalfPadMm + margin;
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
    rects.push({
      x0: cx - w / 2 - margin,
      x1: cx + w / 2 + margin,
      y0: cy - d / 2 - margin,
      y1: cy + d / 2 + margin,
    });
  }
  return { circles, rects };
}

const KEYHOLE = {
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

/**
 * Computes each individual anti-torsion reinforcement (floor ribs, corner gussets, wall ribs),
 * excluding user-deleted IDs. Single source of truth for both 3D geometry and the UI list.
 */
export function computeReinforcementElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.reinforced) return [];
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const innerH = effectiveHeight - floorThickness;
  if (!(
    innerW > REINFORCEMENT.minInnerSpanMm &&
    innerD > REINFORCEMENT.minInnerSpanMm &&
    innerH > REINFORCEMENT.minInnerHeightMm
  ))
    return [];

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
  const ribW = REINFORCEMENT.ribWidthMm;
  const topClear =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH +
        getSlideGrooveMetrics(model).topRail +
        REINFORCEMENT.slideTopExtraClearanceMm
      : REINFORCEMENT.standardTopClearanceMm;
  const vertH = Math.max(0, effectiveHeight - topClear - floorThickness);
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );

  if (shape !== "rounded") {
    if (floorRibH >= REINFORCEMENT.minFloorRibHeightMm) {
      const R = Math.min(width, depth) / 2 - wallThickness - REINFORCEMENT.roundFloorInsetMm;
      const len = Math.max(REINFORCEMENT.minRoundFloorLenMm, 2 * R * REINFORCEMENT.roundFloorLengthFactor);
      pushIf({
        id: "rib_floor_x_0",
        kind: "rib",
        label: "Floor rib (X)",
        faceLabel: "Floor",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: len, d: ribW, h: floorRibH },
      });
      pushIf({
        id: "rib_floor_y_0",
        kind: "rib",
        label: "Floor rib (Y)",
        faceLabel: "Floor",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: ribW, d: len, h: floorRibH },
      });
    }
    return out;
  }

  // 1. Floor rib grid
  if (floorRibH >= REINFORCEMENT.minFloorRibHeightMm) {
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
      pushIf({
        id,
        kind: "rib",
        label: `Floor rib X${yFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Floor",
        sizeText: `${Math.round(innerW)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy, z0: floorThickness, w: innerW + 2 * REINFORCEMENT.wallFuseMm, d: ribW, h: floorRibH },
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
      pushIf({
        id,
        kind: "rib",
        label: `Floor rib Y${xFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Floor",
        sizeText: `${Math.round(innerD)}×${floorRibH.toFixed(1)} mm`,
        box: { cx, cy: depth / 2, z0: floorThickness, w: ribW, d: innerD + 2 * REINFORCEMENT.wallFuseMm, h: floorRibH },
      });
    });
  }

  const zones = model.pcbZones ?? [];
  const hitsPcb = (
    cx: number,
    cy: number,
    bw: number,
    bd: number,
    clear: number = REINFORCEMENT.pcbClearanceMm,
  ): boolean =>
    zones.some(
      (z) =>
        cx - bw / 2 < z.x + z.width + clear &&
        cx + bw / 2 > z.x - clear &&
        cy - bd / 2 < z.y + z.depth + clear &&
        cy + bd / 2 > z.y - clear,
    );

  // Existing screw posts (screw mode or slide locking screw) that must never be overlapped
  const screwBosses = collectScrewBosses(model, excluded);
  const hitsBoss = (cx: number, cy: number, bw: number, bd: number, clear = 1.5): boolean =>
    screwBosses.some((b) => {
      const nearX = Math.max(cx - bw / 2, Math.min(b.x, cx + bw / 2));
      const nearY = Math.max(cy - bd / 2, Math.min(b.y, cy + bd / 2));
      return Math.hypot(b.x - nearX, b.y - nearY) < b.r + clear;
    });

  // 2. 4 vertical corner gussets
  if (vertH >= 4 && model.lidClosure !== "screws") {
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

  // 3. Interior vertical ribs on unobstructed walls
  if (vertH >= 4) {
    const ribD = 2.0;
    const wallLabels: Record<WallSide, string> = { front: "Front", back: "Back", left: "Left", right: "Right" };
    const placeWallRibs = (wallSide: WallSide, spanLen: number) => {
      if (spanLen < 40) return;
      const maxRibs = spanLen >= 110 ? 3 : 2;
      const minSpacing = 18;
      const candidates: number[] = [];
      for (let pos = wallThickness + 5; pos <= spanLen - wallThickness - 5; pos += 2) {
        const isHoriz = wallSide === "front" || wallSide === "back";
        const cx = isHoriz
          ? pos
          : wallSide === "left"
            ? wallThickness - 0.3 + ribD / 2
            : width - wallThickness + 0.3 - ribD / 2;
        const cy = isHoriz
          ? wallSide === "front"
            ? wallThickness - 0.3 + ribD / 2
            : depth - wallThickness + 0.3 - ribD / 2
          : pos;
        const bw = isHoriz ? ribW : ribD;
        const bd = isHoriz ? ribD : ribW;
        const blockedPort = wallCutouts.some(
          (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + ribW / 2 + 3.5,
        );
        if (!blockedPort && !hitsPcb(cx, cy, bw, bd) && !hitsBoss(cx, cy, bw, bd)) {
          candidates.push(pos);
        }
      }
      if (candidates.length === 0) return;
      const center = spanLen / 2;
      candidates.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
      const chosen: number[] = [];
      for (const pos of candidates) {
        if (chosen.length >= maxRibs) break;
        if (chosen.every((c) => Math.abs(c - pos) >= minSpacing)) {
          chosen.push(pos);
        }
      }
      chosen.sort((a, b) => a - b);
      chosen.forEach((rawPos, idx) => {
        const id = `rib_${wallSide}_${idx}`;
        const pos = r1(clamp(posOverrides[id] ?? rawPos, wallThickness + 4, spanLen - wallThickness - 4));
        const box =
          wallSide === "front"
            ? { cx: pos, cy: wallThickness - 0.3 + ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
            : wallSide === "back"
              ? { cx: pos, cy: depth - wallThickness + 0.3 - ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
              : wallSide === "left"
                ? { cx: wallThickness - 0.3 + ribD / 2, cy: pos, z0: floorThickness, w: ribD, d: ribW, h: vertH }
                : {
                    cx: width - wallThickness + 0.3 - ribD / 2,
                    cy: pos,
                    z0: floorThickness,
                    w: ribD,
                    d: ribW,
                    h: vertH,
                  };
        pushIf({
          id,
          kind: "rib",
          label: `Wall rib${chosen.length > 1 ? ` #${idx + 1}` : ""}`,
          faceLabel: wallLabels[wallSide],
          sizeText: `${ribW}×${Math.round(vertH)} mm`,
          box,
        });
      });
    };
    placeWallRibs("front", width);
    placeWallRibs("back", width);
    placeWallRibs("left", depth);
    placeWallRibs("right", depth);
  }
  return out;
}

/**
 * Computes interior compartment divider walls (`div_x_*`, `div_y_*`),
 * excluding user-deleted IDs and respecting manual 3D position overrides.
 */
export function computeDividerElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.dividers || (model.slopeAngleDeg ?? 0) > 0.1) return [];
  const { width, depth, height, wallThickness, floorThickness } = model;
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  if (innerW < 10 || innerD < 10) return [];

  const topClear =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + getSlideGrooveMetrics(model).topRail + 0.6
      : model.lidClosure === "thread" && shape === "cylinder" && effectiveHeight >= 16
        ? getThreadMetrics(model).neckH + 1.0
        : model.lidClosure === "snap"
          ? 2.4
          : model.lidClosure === "clamshell"
            ? 2.2
            : 1.0;
  const divH = effectiveHeight - topClear - floorThickness;
  if (divH < 3) return [];

  const divT = r1(clamp(model.dividerThickness ?? 1.5, 0.8, 4));
  const compartments = Math.round(clamp(model.dividerCount ?? 3, 2, 10));
  const wallCount = compartments - 1;
  const dir = model.dividerDir ?? "vertical";
  const excluded = new Set(model.excludedElementIds ?? []);
  const posOverrides = model.elementPositionOverrides ?? {};
  const out: BoxAutoElement[] = [];

  const getLinePos = (axis: "x" | "y", idx: number): number => {
    const isX = axis === "x";
    const span = isX ? width : depth;
    const innerSpan = isX ? innerW : innerD;
    const baseId = `div_${axis}_${idx}`;
    const rawPos = posOverrides[baseId] ?? wallThickness + innerSpan * ((idx + 1) / compartments);
    return r1(clamp(rawPos, wallThickness + 3, span - wallThickness - 3));
  };

  const xLines =
    dir === "vertical" || dir === "both" ? Array.from({ length: wallCount }, (_, i) => getLinePos("x", i)) : [];
  const yLines =
    dir === "horizontal" || dir === "both" ? Array.from({ length: wallCount }, (_, i) => getLinePos("y", i)) : [];

  const pushSpan = (axis: "x" | "y", idx: number, linePos: number, crossBreaks: number[]) => {
    const baseId = `div_${axis}_${idx}`;
    if (excluded.has(baseId)) return;
    const isX = axis === "x";
    const span = isX ? width : depth;
    const crossSpan = isX ? depth : width;
    let cMin = wallThickness - 0.3;
    let cMax = crossSpan - wallThickness + 0.3;
    if (shape === "cylinder") {
      const R = Math.min(width, depth) / 2 - wallThickness + 0.3;
      const offset = Math.abs(linePos - span / 2);
      if (offset >= R - 2) return;
      const halfChord = Math.sqrt(R * R - offset * offset);
      cMin = crossSpan / 2 - halfChord;
      cMax = crossSpan / 2 + halfChord;
    }

    if (crossBreaks.length === 0) {
      const pos = r1(clamp(posOverrides[baseId] ?? linePos, wallThickness + 3, span - wallThickness - 3));
      const len = cMax - cMin;
      out.push({
        id: baseId,
        kind: "rib",
        label: `${isX ? "Vertical divider" : "Horizontal divider"} #${idx + 1}`,
        faceLabel: "Floor",
        sizeText: `${divT}×${Math.round(divH)} mm`,
        box: isX
          ? { cx: pos, cy: (cMin + cMax) / 2, z0: floorThickness, w: divT, d: len, h: divH }
          : { cx: (cMin + cMax) / 2, cy: pos, z0: floorThickness, w: len, d: divT, h: divH },
      });
      return;
    }

    const crossAxis = isX ? "y" : "x";
    const getCrossBound = (crossIdx: number, fallback: number, pickMin: boolean): number => {
      const cBase = `div_${crossAxis}_${crossIdx}`;
      if (excluded.has(cBase)) return fallback;
      const vals: number[] = [];
      for (const segIdx of [idx, idx + 1]) {
        const cSeg = `${cBase}_s${segIdx}`;
        if (!excluded.has(cSeg)) {
          vals.push(r1(clamp(posOverrides[cSeg] ?? fallback, wallThickness + 3, crossSpan - wallThickness - 3)));
        }
      }
      if (vals.length === 0) return fallback;
      return pickMin ? Math.min(...vals) : Math.max(...vals);
    };

    const sorted = [...crossBreaks].filter((b) => b > cMin + 1 && b < cMax - 1).sort((a, b) => a - b);
    const pts = [cMin, ...sorted, cMax];
    for (let s = 0; s < pts.length - 1; s++) {
      const segId = `${baseId}_s${s}`;
      if (excluded.has(segId)) continue;
      const pos = r1(clamp(posOverrides[segId] ?? linePos, wallThickness + 3, span - wallThickness - 3));
      const startPt = s > 0 ? getCrossBound(s - 1, pts[s], true) : pts[s];
      const endPt = s < pts.length - 2 ? getCrossBound(s, pts[s + 1], false) : pts[s + 1];
      const a = startPt - (s > 0 ? divT / 2 : 0);
      const b = endPt + (s < pts.length - 2 ? divT / 2 : 0);
      const segLen = b - a;
      if (segLen < 1) continue;
      const mid = (a + b) / 2;
      out.push({
        id: segId,
        kind: "rib",
        label: `${isX ? "Vertical divider" : "Horizontal divider"} #${idx + 1} (${s + 1})`,
        faceLabel: "Floor",
        sizeText: `${divT}×${Math.round(divH)} mm`,
        box: isX
          ? { cx: pos, cy: mid, z0: floorThickness, w: divT, d: segLen, h: divH }
          : { cx: mid, cy: pos, z0: floorThickness, w: segLen, d: divT, h: divH },
      });
    }
  };

  for (let i = 0; i < xLines.length; i++) pushSpan("x", i, xLines[i], dir === "both" ? yLines : []);
  for (let i = 0; i < yLines.length; i++) pushSpan("y", i, yLines[i], dir === "both" ? xLines : []);
  return out;
}

function getTextBounds2D(f: Extract<EnclosureFeature, { kind: "text" }>): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
} {
  const { width, height } = measureStrokeText(f.text, f.fontSize, f.font ?? "sans");
  const strokeW = Math.max(f.font === "bold" ? 0.85 : 0.6, f.fontSize * (f.font === "bold" ? 0.21 : 0.14));
  const w = width + strokeW;
  const h = height + strokeW;
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;
  return {
    uMin: f.u - rotW / 2,
    uMax: f.u + rotW / 2,
    vMin: f.v - rotH / 2,
    vMax: f.v + rotH / 2,
  };
}

/** Filters candidate X positions of side-wall ventilation slots to avoid colliding with ports or engraved text. */
export function computeWallVentSlotXs(
  features: EnclosureFeature[],
  wallSide: WallSide,
  startX: number,
  count: number,
  pitch: number,
  slotW: number,
  centerZ: number,
  slotH: number,
): number[] {
  const wallPorts = features.filter((f) => f.kind === "wall-cutout" && f.wall === wallSide);
  const wallTexts = features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === wallSide)
    .map(getTextBounds2D);
  const textMargin = VENT.textClearanceMm;
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    if (
      wallPorts.some(
        (p) => p.kind === "wall-cutout" && Math.abs(sx - p.pos) < p.width / 2 + slotW / 2 + VENT.wallPortClearanceMm,
      )
    ) {
      continue;
    }
    if (
      wallTexts.some(
        (tb) =>
          sx + slotW / 2 + textMargin > tb.uMin &&
          sx - slotW / 2 - textMargin < tb.uMax &&
          centerZ + slotH / 2 + textMargin > tb.vMin &&
          centerZ - slotH / 2 - textMargin < tb.vMax,
      )
    ) {
      continue;
    }
    xs.push(sx);
  }
  return xs;
}

function computeLidVentSlotXs(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  mirrorY: boolean,
): { xs: number[]; slotW: number } {
  const slotW = VENT.lidSlotWidthMm;
  const pitch = VENT.lidSlotPitchMm;
  if (availW < slotW || slotLen < VENT.lidMinSlotLenMm) return { xs: [], slotW };
  const maxSlots = Math.max(1, Math.min(24, Math.round(model.lidVentCount ?? VENT.lidMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const startX = cx - ((count - 1) * pitch) / 2;
  const margin = VENT.lidCutoutClearanceMm;
  const lidObstacles = model.features
    .filter(
      (f): f is Extract<EnclosureFeature, { kind: "lid-cutout" | "lid-button" }> =>
        (f.kind === "lid-cutout" || f.kind === "lid-button") && f.width > 0 && f.height > 0,
    )
    .map((f) => {
      if (f.kind === "lid-button") {
        const m = getLidButtonMetrics(f, model);
        return { x: f.x, y: f.y, width: m.sleeveOutW, height: m.sleeveOutH };
      }
      return { x: f.x, y: f.y, width: f.width, height: f.height };
    });
  const lidTexts = model.features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === "lid")
    .map(getTextBounds2D);
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    const hitCutout = lidObstacles.some((c) => {
      const ly = mirrorY ? model.depth - c.y : c.y;
      return (
        Math.abs(sx - c.x) < c.width / 2 + slotW / 2 + margin && Math.abs(cy - ly) < c.height / 2 + slotLen / 2 + margin
      );
    });
    if (hitCutout) continue;
    const hitText = lidTexts.some((tb) => {
      const vMin = mirrorY ? model.depth - tb.vMax : tb.vMin;
      const vMax = mirrorY ? model.depth - tb.vMin : tb.vMax;
      return (
        sx + slotW / 2 + margin > tb.uMin &&
        sx - slotW / 2 - margin < tb.uMax &&
        cy + slotLen / 2 + margin > vMin &&
        cy - slotLen / 2 - margin < vMax
      );
    });
    if (hitText) continue;
    xs.push(sx);
  }
  return { xs, slotW };
}

function getLidVentCenter(
  model: EnclosureModel,
  defCx: number,
  defCy: number,
  availW: number,
  slotLen: number,
): [number, number] {
  const ov = model.elementPositionOverrides;
  if (!ov) return [defCx, defCy];
  const slotW = VENT.lidSlotWidthMm;
  const pitch = VENT.lidSlotPitchMm;
  const maxSlots = Math.max(1, Math.min(24, Math.round(model.lidVentCount ?? VENT.lidMaxSlots)));
  const count = Math.min(maxSlots, Math.floor((availW + pitch - slotW) / pitch));
  const halfW = ((Math.max(1, count) - 1) * pitch + slotW) / 2;
  const halfD = slotLen / 2;
  const minX = model.wallThickness + VENT.lidOverrideEdgeMarginMm + halfW;
  const maxX = Math.max(minX, model.width - model.wallThickness - VENT.lidOverrideEdgeMarginMm - halfW);
  const minY = model.wallThickness + VENT.lidOverrideEdgeMarginMm + halfD;
  const maxY = Math.max(minY, model.depth - model.wallThickness - VENT.lidOverrideEdgeMarginMm - halfD);
  const cx = ov["vent_lid_x"] !== undefined ? r1(clamp(ov["vent_lid_x"], minX, maxX)) : defCx;
  const cy = ov["vent_lid_y"] !== undefined ? r1(clamp(ov["vent_lid_y"], minY, maxY)) : defCy;
  return [cx, cy];
}

/**
 * Computes each ventilation grille per face (Front, Back, Lid),
 * excluding user-deleted IDs.
 */
export function computeVentElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.ventilation || model.ventilation === "none") return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const { width, depth, height, wallThickness, features } = model;
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const out: BoxAutoElement[] = [];

  if (model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both")) {
    const layout = getWallVentLayout(model, effectiveHeight);
    if (layout) {
      const { slotW, slotH, pitch, count } = layout;
      for (const [id, wallSide, faceLabel, cy] of [
        ["vent_front", "front", "Front", wallThickness / 2],
        ["vent_back", "back", "Back", depth - wallThickness / 2],
      ] as [string, WallSide, string, number][]) {
        if (excluded.has(id)) continue;
        const startX = getWallVentStartX(model, wallSide, layout);
        const centerZ = getWallVentCenterZ(model, wallSide, effectiveHeight, layout);
        const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
        if (xs.length > 0) {
          const spanW = xs[xs.length - 1] - xs[0] + slotW;
          const cx = (xs[0] + xs[xs.length - 1]) / 2;
          out.push({
            id,
            kind: "vent",
            label: "Wall vent",
            faceLabel,
            sizeText: `${xs.length} slots`,
            box: { cx, cy, z0: centerZ - slotH / 2, w: spanW, d: wallThickness + VENT.wallCutDepthPadMm, h: slotH },
          });
        }
      }
    }
  }

  if (hasLid(model) && (model.ventilation === "lid" || model.ventilation === "both") && !excluded.has("vent_lid")) {
    const availW = width - VENT.lidWidthMarginMm;
    const slotLen = Math.max(
      VENT.lidMinSlotLenMm,
      Math.min(model.lidVentLength ?? VENT.lidMaxSlotLenMm, depth - VENT.lidDepthMarginMm),
    );
    const [vcx, vcy] = getLidVentCenter(model, width / 2, depth / 2, availW, slotLen);
    const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, false);
    if (xs.length > 0) {
      const spanW = xs[xs.length - 1] - xs[0] + slotW;
      const cx = (xs[0] + xs[xs.length - 1]) / 2;
      out.push({
        id: "vent_lid",
        kind: "vent",
        label: "Lid vent",
        faceLabel: "Lid",
        sizeText: `${xs.length} slots`,
        box: { cx, cy: vcy, z0: height, w: spanW, d: slotLen, h: model.lidThickness ?? 2.4 },
        onLid: true,
      });
    }
  }
  return out;
}

/**
 * Computes each auto-generated element on the lid
 * (lid ventilation, individual lid screws, sliding lock screw).
 */
export function computeLidElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !hasLid(model)) return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const out: BoxAutoElement[] = [];

  // 1. Lid ventilation
  for (const v of computeVentElements(model)) {
    if (v.onLid) out.push(v);
  }

  // 2. Lid mounting screws (Screwed mode or Clamshell with screws)
  if (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const d = spec.counterboreRadius * 2;
    const z0 = model.lidClosure === "clamshell" ? model.height - lidT : model.height;
    for (const { id, index, x, y } of resolveLidScrews(model)) {
      out.push({
        id,
        kind: "screw",
        label: `Lid screw #${index + 1}`,
        faceLabel: "Lid",
        sizeText: `${sizeLabel} (${x}×${y})`,
        box: { cx: x, cy: y, z0, w: d, d, h: lidT },
        onLid: true,
      });
    }
  }

  // 3. Locking screw (Sliding mode)
  if (model.lidClosure === "slide" && !model.slideOuter && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const [sx, sy] = getSlideLockScrewPos(model);
    const d = spec.counterboreRadius * 2;
    out.push({
      id: "lid_slide_lock",
      kind: "screw",
      label: "Locking screw",
      faceLabel: "Lid",
      sizeText: `${sizeLabel} (${sx}×${sy})`,
      box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
      onLid: true,
    });
  }

  return out;
}

/** Builds extruded cutter solids for all non-colliding ventilation slots on the lid. */
export function makeLidVentCutters(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  thickness: number,
  mirrorY: boolean,
): Manifold[] {
  const [vcx, rawVcy] = getLidVentCenter(model, cx, cy, availW, slotLen);
  const vcy = mirrorY ? model.depth - rawVcy : rawVcy;
  const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, mirrorY);
  const out: Manifold[] = [];
  for (const sx of xs) {
    out.push(
      extrude2D(makeProfile2D(slotW, slotLen, VENT.lidSlotCornerRadiusMm), thickness + VENT.lidCutDepthPadMm, -1, [
        sx,
        vcy,
      ]),
    );
  }
  return out;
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

export type PrintWarningKey = "lidEmbossOverhang" | "cutoutIslands" | "thinWallPattern";

/** Returns 3D-printability warning keys for combinations that require supports or risk fragile/detached parts. */
export function getPrintWarnings(model: EnclosureModel): PrintWarningKey[] {
  const out: PrintWarningKey[] = [];
  if (hasLid(model)) {
    const c = model.lidClosure;
    const hasBottomParts =
      c === "snap" || c === "clamshell" || c === "thread" || (c === "slide" && getSlideStyle(model) !== "inner");
    const hasTopEmboss =
      (Boolean(model.lidBorder) && model.lidBorderMode !== "engrave") ||
      (Boolean(model.lidFlutes) && model.lidPatternMode === "emboss") ||
      model.features.some((f) => f.kind === "text" && f.face === "lid" && f.mode === "emboss");
    if (hasBottomParts && hasTopEmboss) out.push("lidEmbossOverhang");
  }
  const hasIslandCutout = model.features.some(
    (f) =>
      f.kind === "text" &&
      f.mode === "cutout" &&
      (f.font ?? "sans") !== "stencil" &&
      /[ABDOPQR04689]/i.test(f.text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")),
  );
  if (hasIslandCutout) out.push("cutoutIslands");
  if (model.hollow && model.wallFlutes && model.wallPatternMode !== "emboss" && model.wallThickness < 1.6) {
    out.push("thinWallPattern");
  }
  return out;
}
