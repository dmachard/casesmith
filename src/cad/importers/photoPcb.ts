import { CadError } from "../errors";
import type { PcbHole } from "./pcbImport";
import type { PcbSpec } from "../pcb/pcbLayout";

export interface PhotoCrop {
  /** Normalized 0..1 coordinates on the source image (top-left origin) */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotoHoleClick {
  /** Normalized 0..1 position within the cropped rectangle (u: left->right, v: top->bottom) */
  u: number;
  v: number;
  /** Mounting hole diameter in mm (default 3.2 mm for M3) */
  diameter?: number;
}

export interface PhotoPcbOptions {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  holes: PhotoHoleClick[];
  photoDataUrl: string;
}

/** Normalizes two arbitrary `[0..1]` drag corners into a clamped `{ x, y, w, h }` crop rectangle (minimum 2% span). */
export function normalizeCrop(x0: number, y0: number, x1: number, y1: number): PhotoCrop {
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  const ax = clamp(Math.min(x0, x1));
  const ay = clamp(Math.min(y0, y1));
  const bx = clamp(Math.max(x0, x1));
  const by = clamp(Math.max(y0, y1));
  return {
    x: ax,
    y: ay,
    w: Math.max(0.02, bx - ax),
    h: Math.max(0.02, by - ay),
  };
}

/**
 * Converts a normalized (u, v) click on the full image into normalized coordinates within the crop rectangle.
 * Returns null if the click falls outside the crop.
 */
export function imagePointToCropUV(imgU: number, imgV: number, crop: PhotoCrop): { u: number; v: number } | null {
  if (imgU < crop.x || imgU > crop.x + crop.w || imgV < crop.y || imgV > crop.y + crop.h) {
    return null;
  }
  return {
    u: (imgU - crop.x) / crop.w,
    v: (imgV - crop.y) / crop.h,
  };
}

/**
 * Builds a complete PcbSpec from a calibrated photo (W×D×H dimensions + clicked screw holes).
 * Converts image space (v=0 at top) -> 3D PCB space (y=0 at bottom/front).
 */
export function buildPcbFromPhoto(opts: PhotoPcbOptions): PcbSpec {
  const width = Math.round(opts.width * 10) / 10;
  const depth = Math.round(opts.depth * 10) / 10;
  const height = Math.round(opts.height * 10) / 10;
  if (!(width >= 5 && depth >= 5 && height >= 1.6)) {
    throw new CadError("ERR_PHOTO_DIMS", "Invalid dimensions (minimum 5 × 5 × 1.6 mm).");
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const holes: PcbHole[] = opts.holes
    .filter((h) => h.u >= 0 && h.u <= 1 && h.v >= 0 && h.v <= 1)
    .map((h) => ({
      x: r1(h.u * width),
      y: r1((1 - h.v) * depth),
      diameter: r1(h.diameter ?? 3.2),
    }));

  return {
    id: opts.id,
    name: opts.name.trim() || "Breakout",
    width,
    depth,
    height,
    holeInset: 0,
    holes,
    ports: [],
    photoDataUrl: opts.photoDataUrl,
  };
}

/**
 * Reverses user rotation (0/90/180/270°) of a hole to place it back in the unrotated local PCB frame.
 */
export function unrotateHolePoint(
  x: number,
  y: number,
  origW: number,
  origD: number,
  rotDeg: number,
): { x: number; y: number } {
  const deg = ((rotDeg % 360) + 360) % 360;
  if (deg === 90) return { x: y, y: origD - x };
  if (deg === 180) return { x: origW - x, y: origD - y };
  if (deg === 270) return { x: origW - y, y: x };
  return { x, y };
}

/**
 * Generates a unique `<prefix>_<n>` ID that never collides with `existingIds`.
 */
export function nextUniqueId(
  prefix: string,
  existingIds: Iterable<string>,
  currentSeq: number,
): { id: string; nextSeq: number } {
  const used = new Set(existingIds);
  let seq = currentSeq;
  let id = `${prefix}_${++seq}`;
  while (used.has(id)) {
    id = `${prefix}_${++seq}`;
  }
  return { id, nextSeq: seq };
}
