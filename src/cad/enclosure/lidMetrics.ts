import { clamp, r1, r2 } from "../math";
import { getScrewSpec, type EnclosureModel, type SlideStyle, type SwivelMode, type WallSide } from "./enclosureTypes";

/** Returns `true` when the enclosure is hollow and uses a closed lid (`lidClosure !== "open"`). */
export function hasLid(model: EnclosureModel): boolean {
  return model.hollow && model.lidClosure !== "open";
}

/** Picks the best entry wall for a sliding lid, preferring walls without connector cutouts. */
export function getSlideEntryWall(model: EnclosureModel): WallSide {
  const used = new Set(model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall));
  for (const w of ["right", "back", "left", "front"] as WallSide[]) {
    if (!used.has(w)) return w;
  }
  return "right";
}

/** Default lid fit clearance per side in mm, tuned for a typical FDM printer. */
export const DEFAULT_LID_CLEARANCE = 0.2;
/** Tighter default fit clearance per side (mm) for cylindrical snap-fit lids to prevent loose spinning. */
const DEFAULT_CYLINDER_SNAP_CLEARANCE = 0.1;

/** Returns the lid fit clearance per side (in mm) used by every lid closure. */
export function getLidClearance(model: EnclosureModel): number {
  if (model.lidClearance !== undefined) return model.lidClearance;
  if (model.profileShape === "cylinder" && model.lidClosure === "snap") return DEFAULT_CYLINDER_SNAP_CLEARANCE;
  return DEFAULT_LID_CLEARANCE;
}

/** Computes sliding-lid thickness, groove height (with clearance), top rail thickness, and groove Z base (in mm). */
export function getSlideGrooveMetrics(model: EnclosureModel): {
  lidThickness: number;
  grooveH: number;
  topRail: number;
  grooveZ: number;
} {
  const lidThickness = Math.max(1.2, model.lidThickness ?? 2.4);
  // Vertical play = fit clearance + 0.1 mm (0.3 mm at the default fit)
  const grooveH = r2(lidThickness + getLidClearance(model) + 0.1);
  const topRail = 1.2;
  const grooveZ = model.height - topRail - grooveH;
  return { lidThickness, grooveH, topRail, grooveZ };
}

export function getSlideStyle(model: EnclosureModel): SlideStyle {
  return model.slideStyle ?? (model.slideOuter ? "outer" : "inner");
}

export function getOuterSlideMetrics(model: EnclosureModel) {
  const railOut = 1.4;
  const railH = 2.2;
  const railTopLand = 0.8;
  const skirtWall = 1.6;
  const clear = getLidClearance(model);
  const capPad = railOut + clear + skirtWall;
  const skirtDrop = railH + clear + 1.0;
  const entry = getSlideEntryWall(model);
  const horiz = entry === "left" || entry === "right";
  const r = model.cornerRadius ?? 0;
  const railSpan = Math.max(8, (horiz ? model.width : model.depth) - 2 * Math.max(r, 2.5));
  return { railOut, railH, railTopLand, skirtWall, clear, capPad, skirtDrop, entry, horiz, railSpan };
}

export function getFlushSlideMetrics(model: EnclosureModel) {
  const clear = getLidClearance(model);
  const skirtThick = Math.min(1.4, Math.max(0.9, model.wallThickness * 0.55));
  const dropH = 2.6;
  const ribOut = 0.55;
  const ribH = 0.85;
  const entry = getSlideEntryWall(model);
  const horiz = entry === "left" || entry === "right";
  const r = model.cornerRadius ?? 0;
  const entryInset = Math.max(r, 2.5);
  const spanTotal = horiz ? model.width : model.depth;
  const skirtLen = Math.max(8, spanTotal * 0.65 - entryInset);
  const pocketLen = entryInset + skirtLen + clear;
  return { clear, skirtThick, dropH, ribOut, ribH, entry, horiz, entryInset, skirtLen, pocketLen };
}

/** Returns shared helical screw-thread neck and lid skirt dimensions (in mm) for round jar lids. */
export function getThreadMetrics(model: EnclosureModel) {
  const { width, depth, wallThickness } = model;
  const R = Math.min(width, depth) / 2;
  const clear = getLidClearance(model);
  const skirtThick = 1.2;
  const threadDepth = 0.7;
  const pitch = 2.4;
  const turns = 2.0;
  const neckH = 7.5;
  const neckR = R - skirtThick - threadDepth - clear * 1.5;
  const neckWall = Math.max(1.2, wallThickness * 0.75);
  const neckInnerR = Math.max(4, neckR - neckWall);
  const halfRoot = 0.85;
  const halfCrest = 0.28;
  return { R, clear, skirtThick, threadDepth, pitch, turns, neckH, neckR, neckInnerR, halfRoot, halfCrest };
}

/** Returns `true` when magnetic corner closure is active and geometrically valid. */
export function isMagnetClosureActive(model: EnclosureModel): boolean {
  if (!model.magnetClosure || !model.hollow) return false;
  if (model.lidClosure !== "snap" && model.lidClosure !== "hinge") return false;
  if ((model.profileShape ?? "rounded") === "cylinder") return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  return model.width >= 30 && model.depth >= 30;
}

/** Returns magnet pocket radius/depth, corner boss radius, and corner centers (in mm). */
export function getMagnetMetrics(model: EnclosureModel): {
  magR: number;
  magDepth: number;
  bossR: number;
  positions: [number, number][];
} {
  const is8x3 = model.magnetSize === "8x3";
  const magR = is8x3 ? 4.15 : 3.15;
  const magDepth = is8x3 ? 3.2 : 2.2;
  const bossR = is8x3 ? 5.8 : 4.8;
  const inset = Math.max(model.wallThickness + bossR - 0.5, (model.cornerRadius ?? 0) * 0.4 + bossR);
  const positions: [number, number][] =
    model.lidClosure === "hinge"
      ? [
          [inset, inset],
          [model.width - inset, inset],
        ]
      : [
          [inset, inset],
          [model.width - inset, inset],
          [inset, model.depth - inset],
          [model.width - inset, model.depth - inset],
        ];
  return { magR, magDepth, bossR, positions };
}

/** Returns `true` when barrel-vaulted chest lid geometry is active. */
export function isDomedLidActive(model: EnclosureModel): boolean {
  if (!model.domedLid) return false;
  if (model.lidClosure !== "snap" && model.lidClosure !== "hinge") return false;
  if ((model.profileShape ?? "rounded") === "cylinder") return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  return model.width > 16 && model.depth > 16;
}

/** Returns shared corner-pivot swivel metrics (in mm) for a swivel enclosure & lid. */
export function getSwivelMetrics(model: EnclosureModel) {
  const { width, wallThickness, depth, cornerRadius = 0, profileShape } = model;
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const mode: SwivelMode = model.swivelMode ?? "screw";
  const isCyl = profileShape === "cylinder";
  const inset = r1(Math.max(wallThickness + 2.5, cornerRadius * 0.6 + 2.5));
  const R = Math.min(width, depth) / 2;
  const cylPivotR = Math.max(4, R - (wallThickness + 3.0));
  const px = isCyl ? r1(width / 2 - cylPivotR * Math.SQRT1_2) : inset;
  const py = isCyl ? r1(depth / 2 + cylPivotR * Math.SQRT1_2) : r1(depth - inset);
  const socketX = px;
  const socketY = r1(depth - py);
  const bossR = 4.2;
  const pinR = 2.0;
  const pinH = Math.max(0.8, lidT - 0.7);
  const snapHeadR = pinR + 0.35;
  const socketR = pinR + getLidClearance(model);
  const socketDepth = Math.max(0.6, Math.min(lidT - 0.6, pinH + 0.3));
  const detentX = isCyl ? r1(width / 2 + (R - wallThickness / 2) * Math.SQRT1_2) : r1(width - inset);
  const detentY = isCyl ? r1(depth / 2 - (R - wallThickness / 2) * Math.SQRT1_2) : r1(wallThickness / 2);
  const detentR = r1(Math.min(1.2, Math.max(0.5, wallThickness * 0.48)));
  const detentH = 0.6;
  return {
    mode,
    inset,
    px,
    py,
    socketX,
    socketY,
    bossR,
    pinR,
    pinH,
    snapHeadR,
    socketR,
    socketDepth,
    detentX,
    detentY,
    detentR,
    detentH,
  };
}

/** Returns the `[x, y]` position (in mm) of the optional locking screw on the sliding-lid entry wall. */
export function getSlideLockScrewPos(model: EnclosureModel): [number, number] {
  const entry = getSlideEntryWall(model);
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const inset = model.wallThickness + spec.bossRadius - 0.5;
  const ov = model.elementPositionOverrides?.["lid_slide_lock"];
  const minSpan = model.wallThickness + spec.bossRadius + 1;
  if (entry === "right") {
    const y = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.depth - minSpan)) : model.depth / 2;
    return [r1(model.width - inset), r1(y)];
  }
  if (entry === "left") {
    const y = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.depth - minSpan)) : model.depth / 2;
    return [r1(inset), r1(y)];
  }
  if (entry === "back") {
    const x = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.width - minSpan)) : model.width / 2;
    return [r1(x), r1(model.depth - inset)];
  }
  const x = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.width - minSpan)) : model.width / 2;
  return [r1(x), r1(inset)];
}

/** Computes the horizontal split Z plane (in mm) separating the lower base and upper shell of a clamshell box. */
export function getClamshellSplitZ(model: EnclosureModel): number {
  const minZ = model.floorThickness + 6;
  const maxZ = Math.max(minZ, model.height - 6);
  return Math.min(maxZ, Math.max(minZ, model.floorThickness + 8));
}

/**
 * Returns the downward threaded pillar height (mm) on a standard inverted-screw lid.
 * Spans the full inner height so screws enter flush at the bottom with zero box boss.
 */
export function getInvertedLidBossHeight(model: EnclosureModel): number {
  if (!(model.screwsInverted && model.lidClosure === "screws")) return 0;
  return Math.max(0, model.height - model.floorThickness);
}

/** Shared TPU/O-ring gasket groove & mating lid compression ridge dimensions (mm). */
export function getGasketGrooveMetrics(wallThickness: number): {
  supported: boolean;
  grooveW: number;
  grooveD: number;
  ridgeW: number;
  ridgeH: number;
  minInnerSpan: number;
} {
  const grooveW = clamp(wallThickness - 1.4, 1.2, 1.6);
  const ridgeW = Math.max(0.8, grooveW - 0.4);
  return {
    supported: wallThickness >= 2.8,
    grooveW,
    grooveD: 1.2,
    ridgeW,
    ridgeH: 0.8,
    minInnerSpan: 4,
  };
}
