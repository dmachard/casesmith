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

/** Computes resolved side-handle slot dimensions, wall position & Z center (auto-adapting to enclosure size when unset). */
export function getHandleMetrics(model: EnclosureModel, effectiveHeight = model.height, wall?: WallSide) {
  const { width, depth, wallThickness, floorThickness } = model;
  const ov = model.elementPositionOverrides;
  if (model.handleStyle === "frontNotch") {
    const maxW = Math.max(12, width - 2 * wallThickness - 10);
    const autoW = Math.min(36, Math.max(16, Math.round(width * 0.35)));
    const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
    const maxH = Math.max(6, effectiveHeight - floorThickness - 3);
    const autoH = Math.min(18, Math.max(8, Math.round(maxH * 0.45)));
    const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
    const handleZ = effectiveHeight - handleH / 2;
    const minX = wallThickness + 5 + handleW / 2;
    const maxX = Math.max(minX, width - wallThickness - 5 - handleW / 2);
    const rawPos = ov?.["__handles__"];
    const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minX, maxX) : width / 2;
    const valid = width >= 30 && maxH >= 6 && maxW >= 12;
    return { valid, handleW: r1(handleW), handleH: r1(handleH), handleZ, handlePos: r1(handlePos) };
  }
  const topClear =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + getSlideGrooveMetrics(model).topRail + 3
      : model.lidClosure === "slide" && model.slideOuter
        ? 5.5
        : 4.5;
  const isFrontBack = model.handlePlacement === "frontBack";
  const span = isFrontBack ? width : depth;
  const availH = effectiveHeight - floorThickness - topClear;
  const maxW = Math.max(10, span - 2 * wallThickness - 12);
  const autoW = Math.min(30, Math.max(14, Math.round(span * 0.35)));
  const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
  const maxH = Math.max(5, availH - 4);
  const autoH = Math.min(11, Math.max(6, Math.round(availH * 0.3)));
  const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
  const minPos = wallThickness + 6 + handleW / 2;
  const maxPos = Math.max(minPos, span - wallThickness - 6 - handleW / 2);
  const rawPos =
    model.handleLinked === false && wall ? (ov?.[`__handle_${wall}__`] ?? ov?.["__handles__"]) : ov?.["__handles__"];
  const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minPos, maxPos) : span / 2;
  const minZ = floorThickness + 2 + (handleH + 3) / 2;
  const maxZ = Math.max(minZ, effectiveHeight - topClear - (handleH + 3) / 2);
  const rawZ =
    model.handleLinked === false && wall
      ? (ov?.[`__handle_${wall}___z`] ?? ov?.["__handles___z"])
      : ov?.["__handles___z"];
  const handleZ = rawZ !== undefined && Number.isFinite(rawZ) ? clamp(rawZ, minZ, maxZ) : maxZ;
  const valid = span >= 36 && availH >= 12 && maxW >= 14;
  return { valid, handleW: r1(handleW), handleH: r1(handleH), handleZ: r1(handleZ), handlePos: r1(handlePos) };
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

/** Returns shared 4-corner snap-in feet positions and pocket/stem dimensions (in mm). */
export function getFeetMetrics(model: EnclosureModel) {
  const { width, depth, wallThickness, floorThickness, cornerRadius = 0, profileShape = "rounded" } = model;
  const footH = clamp(model.feetHeight ?? 4, 2, 12);
  const count = Math.round(clamp(model.feetCount ?? 4, 2, 8));
  const footR = clamp(model.feetDiameter ?? 10, 6, 25) / 2;
  const socketR = Math.min(3.2, r2(footR * 0.64));
  const stemR = r2(socketR - 0.15);
  const pocketDepth = Math.min(1.4, floorThickness * 0.6);
  let positions: [number, number][] = [];
  const hasBottomScrews = Boolean(
    model.screwsInverted &&
    (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)),
  );
  if (width >= 30 && depth >= 30 && pocketDepth >= 0.6) {
    if (profileShape === "cylinder") {
      const r = Math.min(width, depth) / 2 - wallThickness - 6;
      const angleOffset = hasBottomScrews ? Math.PI / 4 + Math.PI / count : Math.PI / 4;
      if (r >= 6) {
        for (let i = 0; i < count; i++) {
          const ang = (2 * Math.PI * i) / count + angleOffset;
          positions.push([r1(width / 2 + Math.cos(ang) * r), r1(depth / 2 + Math.sin(ang) * r)]);
        }
      }
    } else {
      const baseInset = Math.max(wallThickness + 5, cornerRadius + 4);
      let inset = baseInset;
      if (hasBottomScrews) {
        const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
        const screwInset = wallThickness + spec.bossRadius - 0.4;
        inset = Math.max(baseInset, screwInset + (footR + spec.counterboreRadius + 1.5) / Math.SQRT2);
      }
      if (width > 2 * inset + 6 && depth > 2 * inset + 6) {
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
        if (count === 2) positions = longMids;
        else if (count === 3) positions = [corners[0], corners[1], [r1(width / 2), r1(depth - inset)]];
        else if (count === 4) positions = corners;
        else if (count === 5) positions = [...corners, center];
        else if (count === 6) positions = [...corners, ...longMids];
        else if (count === 7) positions = [...corners, ...longMids, center];
        else positions = [...corners, ...longMids, ...shortMids];
      }
    }
  }
  const footIds: string[] = [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const unlinked = model.feetLinked === false;
  if (positions.length > 0 && profileShape !== "cylinder") {
    const margin = wallThickness + footR + 1;
    if (unlinked) {
      const shifted: [number, number][] = [];
      for (let i = 0; i < positions.length; i++) {
        const id = `__foot_${i}__`;
        if (excluded.has(id)) continue;
        const [bx, by] = positions[i];
        const ovX = model.elementPositionOverrides?.[`${id}_x`];
        const ovY = model.elementPositionOverrides?.[`${id}_y`];
        const fx = typeof ovX === "number" && Number.isFinite(ovX) ? clamp(ovX, margin, width - margin) : bx;
        const fy = typeof ovY === "number" && Number.isFinite(ovY) ? clamp(ovY, margin, depth - margin) : by;
        shifted.push([r1(fx), r1(fy)]);
        footIds.push(id);
      }
      positions = shifted;
    } else {
      const ovX = model.elementPositionOverrides?.["__feet___x"];
      const ovY = model.elementPositionOverrides?.["__feet___y"];
      if ((typeof ovX === "number" && Number.isFinite(ovX)) || (typeof ovY === "number" && Number.isFinite(ovY))) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const [fx, fy] of positions) {
          if (fx < minX) minX = fx;
          if (fx > maxX) maxX = fx;
          if (fy < minY) minY = fy;
          if (fy > maxY) maxY = fy;
        }
        const minDx = margin - minX;
        const maxDx = Math.max(minDx, width - margin - maxX);
        const minDy = margin - minY;
        const maxDy = Math.max(minDy, depth - margin - maxY);
        const rawDx = typeof ovX === "number" && Number.isFinite(ovX) ? ovX - width / 2 : 0;
        const rawDy = typeof ovY === "number" && Number.isFinite(ovY) ? ovY - depth / 2 : 0;
        const dx = clamp(rawDx, minDx, maxDx);
        const dy = clamp(rawDy, minDy, maxDy);
        positions = positions.map(([fx, fy]) => [r1(fx + dx), r1(fy + dy)]);
      }
      for (let i = 0; i < positions.length; i++) footIds.push("__feet__");
    }
  } else {
    for (let i = 0; i < positions.length; i++) footIds.push("__feet__");
  }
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
