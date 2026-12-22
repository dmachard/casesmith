import type { CrossSection } from "manifold-3d";
import type { VentPattern } from "../enclosureTypes";
import { getApi, makeProfile2D, safeDelete } from "../manifoldPrimitives";

type CellAllowedFn = (dx: number, dy: number, halfSpan: number) => boolean;

function appendHexOrDots(
  parts: CrossSection[],
  pattern: "hex" | "dots",
  spanW: number,
  spanH: number,
  isCellAllowed?: CellAllowedFn,
): void {
  const { CrossSection } = getApi();
  const r = pattern === "hex" ? 1.6 : 1.35;
  const segs = pattern === "hex" ? 6 : 20;
  const dx = pattern === "hex" ? 4.2 : 3.9;
  const dy = pattern === "hex" ? 3.6 : 3.4;
  const maxX = spanW / 2 - r;
  const maxY = spanH / 2 - r;
  if (maxX < 0 || maxY < 0) return;
  const rows = Math.floor(maxY / dy);
  for (let row = -rows; row <= rows; row++) {
    const cy = row * dy;
    const xOff = Math.abs(row) % 2 === 1 ? dx / 2 : 0;
    const cols = Math.floor((maxX + Math.abs(xOff)) / dx);
    for (let col = -cols; col <= cols; col++) {
      const cx = col * dx + xOff;
      if (Math.abs(cx) > maxX + 1e-6) continue;
      if (isCellAllowed && !isCellAllowed(cx, cy, r)) continue;
      const c = CrossSection.circle(r, segs);
      const moved = c.translate([cx, cy]);
      c.delete();
      parts.push(moved);
    }
  }
}

function appendGrid(parts: CrossSection[], spanW: number, spanH: number, isCellAllowed?: CellAllowedFn): void {
  const cell = 2.6;
  const pitch = 3.9;
  const half = cell / 2;
  const maxX = spanW / 2 - half;
  const maxY = spanH / 2 - half;
  if (maxX < 0 || maxY < 0) return;
  const cols = Math.floor(maxX / pitch);
  const rows = Math.floor(maxY / pitch);
  for (let row = -rows; row <= rows; row++) {
    for (let col = -cols; col <= cols; col++) {
      const cx = col * pitch;
      const cy = row * pitch;
      if (isCellAllowed && !isCellAllowed(cx, cy, half)) continue;
      const sq = makeProfile2D(cell, cell, 0.45);
      const moved = sq.translate([cx, cy]);
      sq.delete();
      parts.push(moved);
    }
  }
}

function appendDiagonal(parts: CrossSection[], spanW: number, spanH: number, isCellAllowed?: CellAllowedFn): void {
  const slotW = 2.0;
  const pitch = 4.2;
  const hw = spanW / 2 - slotW / 2;
  const hh = spanH / 2 - slotW / 2;
  if (hw <= 0 || hh <= 0) return;
  const diagPitch = pitch * Math.SQRT2;
  const steps = Math.floor((hw + hh) / diagPitch);
  for (let k = -steps; k <= steps; k++) {
    const c = k * diagPitch;
    const tMin = Math.max(-hw - c / 2, -hh + c / 2) * Math.SQRT2;
    const tMax = Math.min(hw - c / 2, hh + c / 2) * Math.SQRT2;
    const len = tMax - tMin;
    if (len < 2.6) continue;
    const tMid = (tMin + tMax) / 2;
    const cx = c / 2 + tMid / Math.SQRT2;
    const cy = -c / 2 + tMid / Math.SQRT2;
    if (isCellAllowed && !isCellAllowed(cx, cy, slotW / 2)) continue;
    const slot = makeProfile2D(slotW, len, 0.9);
    const rot = slot.rotate(-45);
    slot.delete();
    const moved = rot.translate([cx, cy]);
    rot.delete();
    parts.push(moved);
  }
}

/**
 * Builds a unioned 2D CrossSection for non-slot ventilation patterns (`hex`, `dots`, `grid`, `diagonal`)
 * centered at (0, 0) within `spanW × spanH`, optionally skipping cells that fail `isCellAllowed`.
 */
export function buildVentPatternCrossSection(
  pattern: Exclude<VentPattern, "slots">,
  spanW: number,
  spanH: number,
  isCellAllowed?: CellAllowedFn,
): CrossSection | null {
  const { CrossSection } = getApi();
  const parts: CrossSection[] = [];
  try {
    if (pattern === "hex" || pattern === "dots") appendHexOrDots(parts, pattern, spanW, spanH, isCellAllowed);
    else if (pattern === "grid") appendGrid(parts, spanW, spanH, isCellAllowed);
    else appendDiagonal(parts, spanW, spanH, isCellAllowed);
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts.pop()!;
    return CrossSection.union(parts);
  } finally {
    safeDelete(...parts);
  }
}
