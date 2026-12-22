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

function makeDividerElement(
  id: string,
  isX: boolean,
  label: string,
  pos: number,
  mid: number,
  len: number,
  elT: number,
  elH: number,
  floorThickness: number,
): BoxAutoElement {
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
  const labelPrefix = isX ? "Vertical divider" : "Horizontal divider";

  if (crossBreaks.length === 0) {
    const pos = r1(clamp(ctx.posOverrides[baseId] ?? linePos, ctx.wallThickness + 3, span - ctx.wallThickness - 3));
    const elH = getDivHeight(ctx, baseId);
    const elT = getDivThickness(ctx, baseId);
    ctx.out.push(
      makeDividerElement(
        baseId,
        isX,
        `${labelPrefix} #${idx + 1}`,
        pos,
        (cMin + cMax) / 2,
        cMax - cMin,
        elT,
        elH,
        ctx.floorThickness,
      ),
    );
    return;
  }

  const crossAxis = isX ? "y" : "x";
  const sorted = [...crossBreaks].filter((b) => b > cMin + 1 && b < cMax - 1).sort((a, b) => a - b);
  const pts = [cMin, ...sorted, cMax];
  for (let s = 0; s < pts.length - 1; s++) {
    const segId = `${baseId}_s${s}`;
    if (ctx.excluded.has(segId)) continue;
    const pos = r1(clamp(ctx.posOverrides[segId] ?? linePos, ctx.wallThickness + 3, span - ctx.wallThickness - 3));
    const startPt = s > 0 ? getCrossBound(ctx, crossAxis, idx, s - 1, crossSpan, pts[s], true) : pts[s];
    const endPt = s < pts.length - 2 ? getCrossBound(ctx, crossAxis, idx, s, crossSpan, pts[s + 1], false) : pts[s + 1];
    const a = startPt - (s > 0 ? ctx.divT / 2 : 0);
    const b = endPt + (s < pts.length - 2 ? ctx.divT / 2 : 0);
    if (b - a < 1) continue;
    const elH = getDivHeight(ctx, segId);
    const elT = getDivThickness(ctx, segId);
    ctx.out.push(
      makeDividerElement(
        segId,
        isX,
        `${labelPrefix} #${idx + 1} (${s + 1})`,
        pos,
        (a + b) / 2,
        b - a,
        elT,
        elH,
        ctx.floorThickness,
      ),
    );
  }
}

/**
 * Computes interior compartment divider walls (`div_x_*`, `div_y_*`),
 * excluding user-deleted IDs and respecting manual 3D position and per-divider size overrides.
 */
export function computeDividerElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.dividers || (model.slopeAngleDeg ?? 0) > 0.1) return [];
  const { width, depth, height, wallThickness } = model;
  const floorThickness = getEffectiveFloorThickness(model);
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  if (innerW < 10 || innerD < 10) return [];

  const topClear = computeDividerTopClear(model, shape, effectiveHeight);
  const maxDivH = effectiveHeight - topClear - floorThickness;
  if (maxDivH < 3) return [];
  const divH = model.dividerHeight != null ? r1(clamp(model.dividerHeight, 3, maxDivH)) : maxDivH;
  const divT = r1(clamp(model.dividerThickness ?? 1.5, 0.8, 4));
  const compartments = Math.round(clamp(model.dividerCount ?? 3, 2, 10));
  const wallCount = compartments - 1;
  const dir = model.dividerDir ?? "vertical";
  const posOverrides = model.elementPositionOverrides ?? {};

  const getLinePos = (axis: "x" | "y", idx: number): number => {
    const isX = axis === "x";
    const span = isX ? width : depth;
    const innerSpan = isX ? innerW : innerD;
    const rawPos = posOverrides[`div_${axis}_${idx}`] ?? wallThickness + innerSpan * ((idx + 1) / compartments);
    return r1(clamp(rawPos, wallThickness + 3, span - wallThickness - 3));
  };

  const ctx: DividerContext = {
    width,
    depth,
    wallThickness,
    floorThickness,
    shape,
    divH,
    maxDivH,
    divT,
    excluded: new Set(model.excludedElementIds ?? []),
    posOverrides,
    sizeOverrides: model.elementSizeOverrides ?? {},
    out: [],
  };

  const xLines =
    dir === "vertical" || dir === "both" ? Array.from({ length: wallCount }, (_, i) => getLinePos("x", i)) : [];
  const yLines =
    dir === "horizontal" || dir === "both" ? Array.from({ length: wallCount }, (_, i) => getLinePos("y", i)) : [];
  for (let i = 0; i < xLines.length; i++) pushDividerSpan(ctx, "x", i, xLines[i], dir === "both" ? yLines : []);
  for (let i = 0; i < yLines.length; i++) pushDividerSpan(ctx, "y", i, yLines[i], dir === "both" ? xLines : []);
  return ctx.out;
}
