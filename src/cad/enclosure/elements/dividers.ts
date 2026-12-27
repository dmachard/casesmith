import type { BoxAutoElement, EnclosureModel } from "../enclosureTypes";
import {
  clamp,
  getClamshellSplitZ,
  getEffectiveFloorThickness,
  getSlideGrooveMetrics,
  getThreadMetrics,
  isStackableActive,
  r1,
  STACKABLE,
} from "../enclosureMetrics";

function computeDividerTopClear(model: EnclosureModel, shape: string, effectiveHeight: number): number {
  let topClear = 1.0;
  if (model.lidClosure === "slide" && !model.slideOuter) {
    const gm = getSlideGrooveMetrics(model);
    topClear = gm.grooveH + gm.topRail + 0.6;
  } else if (model.lidClosure === "thread" && shape === "cylinder" && effectiveHeight >= 16) {
    topClear = getThreadMetrics(model).neckH + 1.0;
  } else if (model.lidClosure === "snap") {
    topClear = 2.4;
  } else if (model.lidClosure === "clamshell") {
    topClear = 2.2;
  }
  if (isStackableActive(model) && model.lidClosure === "open") {
    topClear = Math.max(topClear, STACKABLE.stepHeightMm + STACKABLE.dividerTopMarginMm);
  }
  return topClear;
}

function computeChordBounds(
  shape: string,
  linePos: number,
  width: number,
  depth: number,
  wallThickness: number,
  span: number,
  crossSpan: number,
): [number, number] | null {
  if (shape !== "cylinder") return [wallThickness - 0.3, crossSpan - wallThickness + 0.3];
  const R = Math.min(width, depth) / 2 - wallThickness + 0.3;
  const offset = Math.abs(linePos - span / 2);
  if (offset >= R - 2) return null;
  const halfChord = Math.sqrt(R * R - offset * offset);
  return [crossSpan / 2 - halfChord, crossSpan / 2 + halfChord];
}

interface DividerContext {
  width: number;
  depth: number;
  wallThickness: number;
  floorThickness: number;
  shape: string;
  divH: number;
  maxDivH: number;
  divT: number;
  excluded: Set<string>;
  posOverrides: Record<string, number>;
  sizeOverrides: Record<string, number>;
  out: BoxAutoElement[];
}

function getDivHeight(ctx: DividerContext, id: string): number {
  const ov = ctx.sizeOverrides[`${id}_h`];
  return ov != null ? r1(clamp(ov, 3, ctx.maxDivH)) : ctx.divH;
}

function getDivThickness(ctx: DividerContext, id: string): number {
  const ov = ctx.sizeOverrides[`${id}_t`];
  return ov != null ? r1(clamp(ov, 0.8, 4)) : ctx.divT;
}

function makeDividerElement(opts: {
  id: string;
  isX: boolean;
  label: string;
  pos: number;
  mid: number;
  len: number;
  elT: number;
  elH: number;
  floorThickness: number;
}): BoxAutoElement {
  const { id, isX, label, pos, mid, len, elT, elH, floorThickness } = opts;
  return {
    id,
    kind: "rib",
    label,
    faceLabel: "Floor",
    sizeText: `${elT}×${Math.round(elH)} mm`,
    box: isX
      ? { cx: pos, cy: mid, z0: floorThickness, w: elT, d: len, h: elH }
      : { cx: mid, cy: pos, z0: floorThickness, w: len, d: elT, h: elH },
  };
}

function getCrossBound(
  ctx: DividerContext,
  crossAxis: "x" | "y",
  idx: number,
  crossIdx: number,
  crossSpan: number,
  fallback: number,
  pickMin: boolean,
): number {
  const cBase = `div_${crossAxis}_${crossIdx}`;
  if (ctx.excluded.has(cBase)) return fallback;
  const vals: number[] = [];
  for (const segIdx of [idx, idx + 1]) {
    const cSeg = `${cBase}_s${segIdx}`;
    if (!ctx.excluded.has(cSeg)) {
      vals.push(
        r1(clamp(ctx.posOverrides[cSeg] ?? fallback, ctx.wallThickness + 3, crossSpan - ctx.wallThickness - 3)),
      );
    }
  }
  if (vals.length === 0) return fallback;
  return pickMin ? Math.min(...vals) : Math.max(...vals);
}

function getCrossHalfThickness(ctx: DividerContext, crossAxis: "x" | "y", idx: number, crossIdx: number): number {
  const cBase = `div_${crossAxis}_${crossIdx}`;
  if (ctx.excluded.has(cBase)) return 0;
  const thicknesses: number[] = [];
  for (const segIdx of [idx, idx + 1]) {
    const cSeg = `${cBase}_s${segIdx}`;
    if (!ctx.excluded.has(cSeg)) {
      thicknesses.push(getDivThickness(ctx, cSeg));
    }
  }
  return (thicknesses.length > 0 ? Math.max(...thicknesses) : ctx.divT) / 2;
}

function pushSegmentedDivider(opts: {
  ctx: DividerContext;
  baseId: string;
  axis: "x" | "y";
  idx: number;
  linePos: number;
  span: number;
  crossSpan: number;
  cMin: number;
  cMax: number;
  crossBreaks: number[];
}): void {
  const { ctx, baseId, axis, idx, linePos, span, crossSpan, cMin, cMax, crossBreaks } = opts;
  const isX = axis === "x";
  const labelPrefix = isX ? "Vertical divider" : "Horizontal divider";
  const crossAxis = isX ? "y" : "x";
  const sorted = [...crossBreaks].filter((b) => b > cMin + 1 && b < cMax - 1).sort((a, b) => a - b);
  const pts = [cMin, ...sorted, cMax];
  for (let s = 0; s < pts.length - 1; s++) {
    const segId = `${baseId}_s${s}`;
    if (ctx.excluded.has(segId)) continue;
    const pos = r1(clamp(ctx.posOverrides[segId] ?? linePos, ctx.wallThickness + 3, span - ctx.wallThickness - 3));
    const startPt = s > 0 ? getCrossBound(ctx, crossAxis, idx, s - 1, crossSpan, pts[s], true) : pts[s];
    const endPt = s < pts.length - 2 ? getCrossBound(ctx, crossAxis, idx, s, crossSpan, pts[s + 1], false) : pts[s + 1];
    const a = startPt - (s > 0 ? getCrossHalfThickness(ctx, crossAxis, idx, s - 1) : 0);
    const b = endPt + (s < pts.length - 2 ? getCrossHalfThickness(ctx, crossAxis, idx, s) : 0);
    if (b - a < 1) continue;
    ctx.out.push(
      makeDividerElement({
        id: segId,
        isX,
        label: `${labelPrefix} #${idx + 1} (${s + 1})`,
        pos,
        mid: (a + b) / 2,
        len: b - a,
        elT: getDivThickness(ctx, segId),
        elH: getDivHeight(ctx, segId),
        floorThickness: ctx.floorThickness,
      }),
    );
  }
}

function pushDividerSpan(
  ctx: DividerContext,
  axis: "x" | "y",
  idx: number,
  linePos: number,
  crossBreaks: number[],
): void {
  const baseId = `div_${axis}_${idx}`;
  if (ctx.excluded.has(baseId)) return;
  const isX = axis === "x";
  const span = isX ? ctx.width : ctx.depth;
  const crossSpan = isX ? ctx.depth : ctx.width;
  const bounds = computeChordBounds(ctx.shape, linePos, ctx.width, ctx.depth, ctx.wallThickness, span, crossSpan);
  if (!bounds) return;
  const [cMin, cMax] = bounds;
  if (crossBreaks.length > 0) {
    pushSegmentedDivider({ ctx, baseId, axis, idx, linePos, span, crossSpan, cMin, cMax, crossBreaks });
    return;
  }
  const pos = r1(clamp(ctx.posOverrides[baseId] ?? linePos, ctx.wallThickness + 3, span - ctx.wallThickness - 3));
  ctx.out.push(
    makeDividerElement({
      id: baseId,
      isX,
      label: `${isX ? "Vertical divider" : "Horizontal divider"} #${idx + 1}`,
      pos,
      mid: (cMin + cMax) / 2,
      len: cMax - cMin,
      elT: getDivThickness(ctx, baseId),
      elH: getDivHeight(ctx, baseId),
      floorThickness: ctx.floorThickness,
    }),
  );
}

function computeDividerLinePositions(opts: {
  axis: "x" | "y";
  dir: string;
  wallCount: number;
  compartments: number;
  wallThickness: number;
  span: number;
  innerSpan: number;
  posOverrides: Record<string, number>;
}): number[] {
  const { axis, dir, wallCount, compartments, wallThickness, span, innerSpan, posOverrides } = opts;
  const active = axis === "x" ? dir === "vertical" || dir === "both" : dir === "horizontal" || dir === "both";
  if (!active) return [];
  return Array.from({ length: wallCount }, (_, i) => {
    const rawPos = posOverrides[`div_${axis}_${i}`] ?? wallThickness + innerSpan * ((i + 1) / compartments);
    return r1(clamp(rawPos, wallThickness + 3, span - wallThickness - 3));
  });
}

function createDividerContext(model: EnclosureModel): DividerContext | null {
  if (!model.hollow || !model.dividers || (model.slopeAngleDeg ?? 0) > 0.1) return null;
  const { width, depth, height, wallThickness } = model;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  if (innerW < 10 || innerD < 10) return null;
  const floorThickness = getEffectiveFloorThickness(model);
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const maxDivH = effectiveHeight - computeDividerTopClear(model, shape, effectiveHeight) - floorThickness;
  if (maxDivH < 3) return null;
  return {
    width,
    depth,
    wallThickness,
    floorThickness,
    shape,
    divH: model.dividerHeight != null ? r1(clamp(model.dividerHeight, 3, maxDivH)) : maxDivH,
    maxDivH,
    divT: r1(clamp(model.dividerThickness ?? 1.5, 0.8, 4)),
    excluded: new Set(model.excludedElementIds ?? []),
    posOverrides: model.elementPositionOverrides ?? {},
    sizeOverrides: model.elementSizeOverrides ?? {},
    out: [],
  };
}

/**
 * Computes interior compartment divider walls (`div_x_*`, `div_y_*`),
 * excluding user-deleted IDs and respecting manual 3D position and per-divider size overrides.
 */
export function computeDividerElements(model: EnclosureModel): BoxAutoElement[] {
  const ctx = createDividerContext(model);
  if (!ctx) return [];
  const compartments = Math.round(clamp(model.dividerCount ?? 3, 2, 10));
  const wallCount = compartments - 1;
  const dir = model.dividerDir ?? "vertical";
  const innerW = ctx.width - 2 * ctx.wallThickness;
  const innerD = ctx.depth - 2 * ctx.wallThickness;
  const xLines = computeDividerLinePositions({
    axis: "x",
    dir,
    wallCount,
    compartments,
    wallThickness: ctx.wallThickness,
    span: ctx.width,
    innerSpan: innerW,
    posOverrides: ctx.posOverrides,
  });
  const yLines = computeDividerLinePositions({
    axis: "y",
    dir,
    wallCount,
    compartments,
    wallThickness: ctx.wallThickness,
    span: ctx.depth,
    innerSpan: innerD,
    posOverrides: ctx.posOverrides,
  });
  for (let i = 0; i < xLines.length; i++) pushDividerSpan(ctx, "x", i, xLines[i], dir === "both" ? yLines : []);
  for (let i = 0; i < yLines.length; i++) pushDividerSpan(ctx, "y", i, yLines[i], dir === "both" ? xLines : []);
  return ctx.out;
}
