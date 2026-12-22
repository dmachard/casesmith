import { clamp, r1, r2 } from "../math";
import { getScrewSpec, type CylinderFlatSpec, type EnclosureModel, type WallSide } from "./enclosureTypes";
import { getSlideGrooveMetrics, hasLid, isDomedLidActive } from "./lidMetrics";

export { clamp, r1 };
export {
  DEFAULT_LID_CLEARANCE,
  getClamshellSplitZ,
  getFlushSlideMetrics,
  getGasketGrooveMetrics,
  getInvertedLidBossHeight,
  getLidClearance,
  getMagnetMetrics,
  getOuterSlideMetrics,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  hasLid,
  isDomedLidActive,
  isMagnetClosureActive,
} from "./lidMetrics";
export { featureFromSurfaceHit, svgFeatureFromSurfaceHit, textFeatureFromSurfaceHit } from "./surfaceHit";

export const STACKABLE = {
  stepHeightMm: 1.8,
  clearanceMm: 0.25,
  dividerTopMarginMm: 0.4,
} as const;

function getFrontNotchHandleMetrics(model: EnclosureModel, effectiveHeight: number) {
  const { width, wallThickness, floorThickness } = model;
  const maxW = Math.max(12, width - 2 * wallThickness - 10);
  const autoW = Math.min(36, Math.max(16, Math.round(width * 0.35)));
  const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
  const maxH = Math.max(6, effectiveHeight - floorThickness - 3);
  const autoH = Math.min(18, Math.max(8, Math.round(maxH * 0.45)));
  const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
  const minX = wallThickness + 5 + handleW / 2;
  const maxX = Math.max(minX, width - wallThickness - 5 - handleW / 2);
  const rawPos = model.elementPositionOverrides?.["__handles__"];
  const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minX, maxX) : width / 2;
  return {
    valid: width >= 30 && maxH >= 6 && maxW >= 12,
    handleW: r1(handleW),
    handleH: r1(handleH),
    handleZ: effectiveHeight - handleH / 2,
    handlePos: r1(handlePos),
  };
}

function getHandleTopClear(model: EnclosureModel): number {
  if (model.lidClosure !== "slide") return 4.5;
  if (model.slideOuter) return 5.5;
  const gm = getSlideGrooveMetrics(model);
  return gm.grooveH + gm.topRail + 3;
}

function readHandleOverride(model: EnclosureModel, wall: WallSide | undefined, suffix: "" | "_z"): number | undefined {
  const ov = model.elementPositionOverrides;
  if (model.handleLinked === false && wall) return ov?.[`__handle_${wall}__${suffix}`] ?? ov?.[`__handles__${suffix}`];
  return ov?.[`__handles__${suffix}`];
}

/** Computes resolved side-handle slot dimensions, wall position & Z center (auto-adapting to enclosure size when unset). */
export function getHandleMetrics(model: EnclosureModel, effectiveHeight = model.height, wall?: WallSide) {
  if (model.handleStyle === "frontNotch") return getFrontNotchHandleMetrics(model, effectiveHeight);
  const { width, depth, wallThickness, floorThickness } = model;
  const topClear = getHandleTopClear(model);
  const span = model.handlePlacement === "frontBack" ? width : depth;
  const availH = effectiveHeight - floorThickness - topClear;
  const maxW = Math.max(10, span - 2 * wallThickness - 12);
  const autoW = Math.min(30, Math.max(14, Math.round(span * 0.35)));
  const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
  const maxH = Math.max(5, availH - 4);
  const autoH = Math.min(11, Math.max(6, Math.round(availH * 0.3)));
  const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
  const minPos = wallThickness + 6 + handleW / 2;
  const maxPos = Math.max(minPos, span - wallThickness - 6 - handleW / 2);
  const rawPos = readHandleOverride(model, wall, "");
  const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minPos, maxPos) : span / 2;
  const minZ = floorThickness + 2 + (handleH + 3) / 2;
  const maxZ = Math.max(minZ, effectiveHeight - topClear - (handleH + 3) / 2);
  const rawZ = readHandleOverride(model, wall, "_z");
  const handleZ = rawZ !== undefined && Number.isFinite(rawZ) ? clamp(rawZ, minZ, maxZ) : maxZ;
  return {
    valid: span >= 36 && availH >= 12 && maxW >= 14,
    handleW: r1(handleW),
    handleH: r1(handleH),
    handleZ: r1(handleZ),
    handlePos: r1(handlePos),
  };
}

/** Returns `true` when interlocking stacking geometry is active and geometrically valid. */
export function isStackableActive(model: EnclosureModel): boolean {
  if (!model.stackable || !model.hollow || model.feet || model.lidClosure === "tower") return false;
  if (hasLid(model) && isDomedLidActive(model)) return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  const inset = model.wallThickness + STACKABLE.clearanceMm;
  return model.width - 2 * inset > 8 && model.depth - 2 * inset > 8;
}

/** Returns the cylinder flat-side clipping spec if enabled and compatible (non-threaded), else `undefined`. */
export function getCylinderFlatSpec(model: EnclosureModel, mirrorY = false): CylinderFlatSpec | undefined {
  if (model.profileShape !== "cylinder" || model.lidClosure === "thread") return undefined;
  const sides = model.cylinderFlatSides;
  if (!sides || sides.length === 0) return undefined;
  const depth = clamp(model.cylinderFlatDepth ?? 4, 2, Math.max(2, Math.min(model.width, model.depth) * 0.375));
  return { sides, depth, mirrorY };
}

/** Returns the effective inner floor Z height, ensuring a solid base when `stackable` is enabled. */
export function getEffectiveFloorThickness(model: EnclosureModel): number {
  return isStackableActive(model) ? Math.max(model.floorThickness, STACKABLE.stepHeightMm + 1.2) : model.floorThickness;
}

function computeCylinderFootPositions(
  width: number,
  depth: number,
  wallThickness: number,
  count: number,
  hasBottomScrews: boolean,
): [number, number][] {
  const r = Math.min(width, depth) / 2 - wallThickness - 6;
  if (r < 6) return [];
  const angleOffset = hasBottomScrews ? Math.PI / 4 + Math.PI / count : Math.PI / 4;
  return Array.from({ length: count }, (_, i) => {
    const ang = (2 * Math.PI * i) / count + angleOffset;
    return [r1(width / 2 + Math.cos(ang) * r), r1(depth / 2 + Math.sin(ang) * r)] as [number, number];
  });
}

function computeRectFootPositions(
  model: EnclosureModel,
  count: number,
  footR: number,
  hasBottomScrews: boolean,
): [number, number][] {
  const { width, depth, wallThickness, cornerRadius = 0 } = model;
  const baseInset = Math.max(wallThickness + 5, cornerRadius + 4);
  const spec = hasBottomScrews ? getScrewSpec(model.screwSize, model.heatSetInserts) : null;
  const inset = spec
    ? Math.max(baseInset, wallThickness + spec.bossRadius - 0.4 + (footR + spec.counterboreRadius + 1.5) / Math.SQRT2)
    : baseInset;
  if (width <= 2 * inset + 6 || depth <= 2 * inset + 6) return [];
  const corners: [number, number][] = [
    [r1(inset), r1(inset)],
    [r1(width - inset), r1(inset)],
    [r1(inset), r1(depth - inset)],
    [r1(width - inset), r1(depth - inset)],
  ];
  const midX: [number, number][] = [
    [r1(width / 2), r1(inset)],
    [r1(width / 2), r1(depth - inset)],
  ];
  const midY: [number, number][] = [
    [r1(inset), r1(depth / 2)],
    [r1(width - inset), r1(depth / 2)],
  ];
  const longMids = width >= depth ? midX : midY;
  const shortMids = width >= depth ? midY : midX;
  const center: [number, number] = [r1(width / 2), r1(depth / 2)];
  const map: Record<number, [number, number][]> = {
    2: longMids,
    3: [corners[0], corners[1], [r1(width / 2), r1(depth - inset)]],
    4: corners,
    5: [...corners, center],
    6: [...corners, ...longMids],
    7: [...corners, ...longMids, center],
  };
  return map[count] ?? [...corners, ...longMids, ...shortMids];
}

function applyUnlinkedFootOverrides(
  positions: [number, number][],
  model: EnclosureModel,
  margin: number,
): { positions: [number, number][]; footIds: string[] } {
  const excluded = new Set(model.excludedElementIds ?? []);
  const shifted: [number, number][] = [];
  const footIds: string[] = [];
  for (let i = 0; i < positions.length; i++) {
    const id = `__foot_${i}__`;
    if (excluded.has(id)) continue;
    const [bx, by] = positions[i];
    const ovX = model.elementPositionOverrides?.[`${id}_x`];
    const ovY = model.elementPositionOverrides?.[`${id}_y`];
    const fx = typeof ovX === "number" && Number.isFinite(ovX) ? clamp(ovX, margin, model.width - margin) : bx;
    const fy = typeof ovY === "number" && Number.isFinite(ovY) ? clamp(ovY, margin, model.depth - margin) : by;
    shifted.push([r1(fx), r1(fy)]);
    footIds.push(id);
  }
  return { positions: shifted, footIds };
}

function applyLinkedFeetOffset(
  positions: [number, number][],
  model: EnclosureModel,
  margin: number,
): [number, number][] {
  const ovX = model.elementPositionOverrides?.["__feet___x"];
  const ovY = model.elementPositionOverrides?.["__feet___y"];
  const hasOvX = typeof ovX === "number" && Number.isFinite(ovX);
  const hasOvY = typeof ovY === "number" && Number.isFinite(ovY);
  if (!hasOvX && !hasOvY) return positions;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [fx, fy] of positions) {
    minX = Math.min(minX, fx);
    maxX = Math.max(maxX, fx);
    minY = Math.min(minY, fy);
    maxY = Math.max(maxY, fy);
  }
  const minDx = margin - minX;
  const maxDx = Math.max(minDx, model.width - margin - maxX);
  const minDy = margin - minY;
  const maxDy = Math.max(minDy, model.depth - margin - maxY);
  const dx = clamp(hasOvX ? ovX - model.width / 2 : 0, minDx, maxDx);
  const dy = clamp(hasOvY ? ovY - model.depth / 2 : 0, minDy, maxDy);
  return positions.map(([fx, fy]) => [r1(fx + dx), r1(fy + dy)]);
}

function resolveFootPositionsAndIds(
  basePositions: [number, number][],
  model: EnclosureModel,
  footR: number,
): { positions: [number, number][]; footIds: string[] } {
  const profileShape = model.profileShape ?? "rounded";
  if (basePositions.length === 0 || profileShape === "cylinder") {
    return { positions: basePositions, footIds: basePositions.map(() => "__feet__") };
  }
  const margin = model.wallThickness + footR + 1;
  if (model.feetLinked === false) {
    return applyUnlinkedFootOverrides(basePositions, model, margin);
  }
  const positions = applyLinkedFeetOffset(basePositions, model, margin);
  return { positions, footIds: positions.map(() => "__feet__") };
}

/** Returns shared 4-corner snap-in feet positions and pocket/stem dimensions (in mm). */
export function getFeetMetrics(model: EnclosureModel) {
  const { width, depth, wallThickness, floorThickness, profileShape = "rounded" } = model;
  const footH = clamp(model.feetHeight ?? 4, 2, 12);
  const count = Math.round(clamp(model.feetCount ?? 4, 2, 8));
  const footR = clamp(model.feetDiameter ?? 10, 6, 25) / 2;
  const socketR = Math.min(3.2, r2(footR * 0.64));
  const stemR = r2(socketR - 0.15);
  const pocketDepth = Math.min(1.4, floorThickness * 0.6);
  const hasBottomScrews = Boolean(
    model.screwsInverted &&
    (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)),
  );
  const canFit = width >= 30 && depth >= 30 && pocketDepth >= 0.6;
  const basePositions = !canFit
    ? []
    : profileShape === "cylinder"
      ? computeCylinderFootPositions(width, depth, wallThickness, count, hasBottomScrews)
      : computeRectFootPositions(model, count, footR, hasBottomScrews);
  const { positions, footIds } = resolveFootPositionsAndIds(basePositions, model, footR);
  const sizeOv = model.elementSizeOverrides;
  const footRadii = footIds.map((id) => {
    const ov = sizeOv?.[id];
    return typeof ov === "number" && Number.isFinite(ov) ? clamp(ov, 6, 25) / 2 : footR;
  });
  return { positions, footIds, socketR, stemR, footR, footRadii, pocketDepth, footH };
}

/** Computes clamped tilt angle (0–35°), front/back wall heights, and inclined lid length for a sloped console box. */
export function getConsoleSlopeMetrics(model: EnclosureModel): {
  angleDeg: number;
  frontH: number;
  backH: number;
  slopeLen: number;
} {
  const angleDeg = clamp(model.slopeAngleDeg ?? 0, 0, 35);
  const rad = (angleDeg * Math.PI) / 180;
  const frontH = model.height;
  const backH = frontH + model.depth * Math.tan(rad);
  const slopeLen = model.depth / Math.cos(rad);
  return { angleDeg, frontH, backH, slopeLen };
}

/** Computes default `[x, y]` lid screw boss positions before user exclusions or manual overrides. */
export function getBaseLidScrewPositions(model: EnclosureModel): [number, number][] {
  if (model.screwPositions && model.screwPositions.length > 0) {
    return model.screwPositions;
  }
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const count = model.screwCount ?? 4;

  if (model.profileShape === "cylinder") {
    const R = Math.min(model.width, model.depth) / 2;
    const rScrew = Math.max(4, R - model.wallThickness - spec.bossRadius + 0.2);
    const rotRad = ((model.profileAngleDeg ?? 0) * Math.PI) / 180;
    const startAngle = (count === 4 ? Math.PI / 4 : 0) + rotRad;
    const pts: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      const a = startAngle + (i * 2 * Math.PI) / count;
      pts.push([r1(model.width / 2 + Math.cos(a) * rScrew), r1(model.depth / 2 + Math.sin(a) * rScrew)]);
    }
    return pts;
  }

  if (model.profileShape === "octagon") {
    const inset = model.wallThickness + spec.bossRadius - 0.3;
    const extra = Math.min(model.width, model.depth) * 0.14;
    const ix = Math.min(model.width / 2 - 4, inset + extra);
    const iy = Math.min(model.depth / 2 - 4, inset + extra);
    if (count === 2) {
      return [
        [ix, iy],
        [model.width - ix, model.depth - iy],
      ];
    }
    return [
      [ix, iy],
      [model.width - ix, iy],
      [ix, model.depth - iy],
      [model.width - ix, model.depth - iy],
    ];
  }

  const inset = model.wallThickness + spec.bossRadius - 0.4;
  if (count === 2) {
    return [
      [inset, inset],
      [model.width - inset, model.depth - inset],
    ];
  }
  if (count === 6) {
    const midX = model.width / 2;
    return [
      [inset, inset],
      [midX, inset],
      [model.width - inset, inset],
      [inset, model.depth - inset],
      [midX, model.depth - inset],
      [model.width - inset, model.depth - inset],
    ];
  }
  return [
    [inset, inset],
    [model.width - inset, inset],
    [inset, model.depth - inset],
    [model.width - inset, model.depth - inset],
  ];
}

/**
 * Resolves active lid mounting screws (`lid_screw_<i>`), filtering out user-suppressed IDs
 * and clamping any manual X/Y position overrides within safe wall/boss margins.
 */
export function resolveLidScrews(model: EnclosureModel): { id: string; index: number; x: number; y: number }[] {
  const base = getBaseLidScrewPositions(model);
  const excluded = new Set(model.excludedElementIds ?? []);
  const overrides = model.elementPositionOverrides;
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const minMargin = model.wallThickness + spec.bossRadius - 0.5;
  const out: { id: string; index: number; x: number; y: number }[] = [];
  for (let i = 0; i < base.length; i++) {
    const id = `lid_screw_${i}`;
    if (excluded.has(id)) continue;
    let [sx, sy] = base[i];
    if (overrides) {
      if (overrides[`${id}_x`] !== undefined) {
        sx = r1(clamp(overrides[`${id}_x`], minMargin, Math.max(minMargin, model.width - minMargin)));
      }
      if (overrides[`${id}_y`] !== undefined) {
        sy = r1(clamp(overrides[`${id}_y`], minMargin, Math.max(minMargin, model.depth - minMargin)));
      }
    }
    out.push({ id, index: i, x: sx, y: sy });
  }
  return out;
}

/** Returns `[x, y]` coordinates (in mm) of all active lid mounting screws. */
export function getLidScrewPositions(model: EnclosureModel): [number, number][] {
  return resolveLidScrews(model).map(({ x, y }) => [x, y]);
}
