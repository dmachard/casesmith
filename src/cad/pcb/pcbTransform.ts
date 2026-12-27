import { isFaceUVFeature } from "../enclosure/featureRegistry";
import type { EnclosureModel, LidClosure, WallSide } from "../enclosure/enclosureTypes";
import type { PcbButton, PcbHole, PcbPort } from "../importers/pcbImport";

export const DEFAULT_PCB_THICKNESS_MM = 1.6;

/** Returns a PCB's substrate thickness in mm, defaulting to 1.6 mm FR-4. */
export function getPcbThickness(spec?: { thickness?: number }): number {
  return spec?.thickness && spec.thickness > 0 ? spec.thickness : DEFAULT_PCB_THICKNESS_MM;
}

export interface PcbSpec {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  /** Board substrate thickness in mm (defaults to 1.6 mm FR-4). */
  thickness?: number;
  holeInset: number;
  /** User rotation in 90° steps (0, 90, 180, 270) */
  rotationDeg?: number;
  /** Board flipped component-side down (horizontal mirror) */
  flippedFace?: boolean;
  holes?: PcbHole[];
  ports?: PcbPort[];
  buttons?: PcbButton[];
  /** Cropped photo (data URL) mapped onto the top 3D face (breakout photo import) */
  photoDataUrl?: string;
  /** Freeform absolute position (mm) chosen by the user in 3D */
  manualPos?: { x: number; y: number };
}

export type MultiLayout = "col" | "row" | "stack";
export type BoxForm = "box" | "round";
export type CornerStyle = "rounded" | "chamfer" | "square";
export type LidStyle = Exclude<LidClosure, "tower">;

export interface PcbPlacement {
  pcbId: string;
  name: string;
  x: number;
  y: number;
  z?: number;
  vertical?: boolean;
  /** In vertical mode: flips the PCB (top <-> bottom) to point ports upward */
  flipped?: boolean;
  width: number;
  depth: number;
}

export interface EnclosureProposal {
  model: EnclosureModel;
  placements: PcbPlacement[];
}

export interface BoxPadding {
  left: number;
  right: number;
  front: number;
  back: number;
}

/**
 * Clamps a PCB's (x, y) position inside the enclosure walls
 * and prevents overlap with other already-placed PCBs.
 */
export interface ClampPcbPositionOpts {
  x: number;
  y: number;
  pcbW: number;
  pcbD: number;
  boxW: number;
  boxD: number;
  wall: number;
  profileShape?: "rounded" | "cylinder";
  obstacles?: { x: number; y: number; width: number; depth: number }[];
  fallback?: { x: number; y: number };
  gap?: number;
}

export function clampPcbPosition({
  x,
  y,
  pcbW,
  pcbD,
  boxW,
  boxD,
  wall,
  profileShape = "rounded",
  obstacles,
  fallback,
  gap = 1.5,
}: ClampPcbPositionOpts): { x: number; y: number } {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const pad = wall + 0.5;
  const minX = pad;
  const maxX = Math.max(minX, boxW - pad - pcbW);
  const minY = pad;
  const maxY = Math.max(minY, boxD - pad - pcbD);
  const clampBox = (ax: number, ay: number): [number, number] => {
    let bx = Math.max(minX, Math.min(maxX, ax));
    let by = Math.max(minY, Math.min(maxY, ay));
    if (profileShape === "cylinder") {
      const R = Math.min(boxW, boxD) / 2 - pad;
      const halfDiag = Math.hypot(pcbW / 2, pcbD / 2);
      const maxCenterR = Math.max(0, R - halfDiag);
      const dx = bx + pcbW / 2 - boxW / 2;
      const dy = by + pcbD / 2 - boxD / 2;
      const dist = Math.hypot(dx, dy);
      if (dist > maxCenterR && dist > 1e-6) {
        bx = boxW / 2 + (dx / dist) * maxCenterR - pcbW / 2;
        by = boxD / 2 + (dy / dist) * maxCenterR - pcbD / 2;
      }
    }
    return [bx, by];
  };

  const [cx, cy] = clampBox(x, y);
  if (!obstacles || obstacles.length === 0) {
    return { x: r1(cx), y: r1(cy) };
  }

  const hitsAny = (ax: number, ay: number) =>
    obstacles.some(
      (o) =>
        ax < o.x + o.width + gap - 1e-4 &&
        ax + pcbW + gap - 1e-4 > o.x &&
        ay < o.y + o.depth + gap - 1e-4 &&
        ay + pcbD + gap - 1e-4 > o.y,
    );

  if (!hitsAny(cx, cy)) {
    return { x: r1(cx), y: r1(cy) };
  }

  // Find the position flush against a neighboring PCB edge closest to the cursor (smooth sliding)
  const candidates: [number, number][] = [];
  for (const o of obstacles) {
    const left = o.x - pcbW - gap;
    const right = o.x + o.width + gap;
    const below = o.y - pcbD - gap;
    const above = o.y + o.depth + gap;
    candidates.push(
      [left, cy],
      [right, cy],
      [cx, below],
      [cx, above],
      [left, below],
      [left, above],
      [right, below],
      [right, above],
    );
  }

  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (const [rawAx, rawAy] of candidates) {
    const [ax, ay] = clampBox(rawAx, rawAy);
    if (hitsAny(ax, ay)) continue;
    const d = Math.hypot(ax - cx, ay - cy);
    if (d < bestDist) {
      bestDist = d;
      best = [ax, ay];
    }
  }

  if (best) {
    return { x: r1(best[0]), y: r1(best[1]) };
  }
  if (fallback) {
    const [fx, fy] = clampBox(fallback.x, fallback.y);
    return { x: r1(fx), y: r1(fy) };
  }
  return { x: r1(cx), y: r1(cy) };
}

/**
 * Rotates a PCB by +90° (counter-clockwise): swaps W/D and rotates all its holes and ports.
 */
export function rotatePcbSpec90(pcb: PcbSpec): PcbSpec {
  const W = pcb.width;
  const D = pcb.depth;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const holes = pcb.holes?.map((h) => ({
    ...h,
    x: r1(D - h.y),
    y: r1(h.x),
  }));

  const ports = pcb.ports?.map((u) => {
    if (u.wall === "front") return { ...u, wall: "right" as WallSide, pos: r1(u.pos) };
    if (u.wall === "right") return { ...u, wall: "back" as WallSide, pos: r1(D - u.pos) };
    if (u.wall === "back") return { ...u, wall: "left" as WallSide, pos: r1(u.pos) };
    return { ...u, wall: "front" as WallSide, pos: r1(D - u.pos) };
  });

  const buttons = pcb.buttons?.map((b) => ({
    ...b,
    x: r1(D - b.y),
    y: r1(b.x),
    ...(b.shape === "rect" && b.capHeight !== undefined ? { capDiameter: b.capHeight, capHeight: b.capDiameter } : {}),
  }));

  const manualPos = pcb.manualPos
    ? {
        x: r1(pcb.manualPos.x + (W - D) / 2),
        y: r1(pcb.manualPos.y + (D - W) / 2),
      }
    : undefined;

  return {
    ...pcb,
    width: D,
    depth: W,
    rotationDeg: ((pcb.rotationDeg ?? 0) + 90) % 360,
    holes,
    ports,
    buttons,
    manualPos,
  };
}

/**
 * Orients a newly appended PCB (in 90° steps, preferring 0° then 180°) so its ports
 * face an exposed outer wall rather than an adjacent PCB in row/col layouts.
 */
export function orientPcbForAppend(pcb: PcbSpec, layout: MultiLayout): PcbSpec {
  const ports = pcb.ports ?? [];
  if (ports.length === 0 || layout === "stack" || pcb.rotationDeg !== undefined || pcb.manualPos) return pcb;
  const blocked: WallSide = layout === "col" ? "front" : "left";
  const countOpen = (candidate: PcbSpec) => (candidate.ports ?? []).filter((p) => p.wall !== blocked).length;
  const r90 = rotatePcbSpec90(pcb);
  const r180 = rotatePcbSpec90(r90);
  const r270 = rotatePcbSpec90(r180);
  let best = pcb;
  let bestOpen = countOpen(pcb);
  for (const candidate of [r180, r90, r270]) {
    const open = countOpen(candidate);
    if (open > bestOpen) {
      best = candidate;
      bestOpen = open;
    }
  }
  return best;
}

/**
 * Flips a PCB face-over (left <-> right mirror): mirrors hole X coordinates and ports.
 * Preserves canonical form (flipX then rotationDeg) via F ∘ R^k = R^(-k) ∘ F.
 */
export function flipPcbSpecX(pcb: PcbSpec): PcbSpec {
  const W = pcb.width;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const holes = pcb.holes?.map((h) => ({
    ...h,
    x: r1(W - h.x),
  }));

  const ports = pcb.ports?.map((u) => {
    if (u.wall === "left") return { ...u, wall: "right" as WallSide };
    if (u.wall === "right") return { ...u, wall: "left" as WallSide };
    return { ...u, pos: r1(W - u.pos) };
  });

  const buttons = pcb.buttons?.map((b) => ({
    ...b,
    x: r1(W - b.x),
  }));

  return {
    ...pcb,
    rotationDeg: (360 - ((pcb.rotationDeg ?? 0) % 360)) % 360,
    flippedFace: !pcb.flippedFace,
    holes,
    ports,
    buttons,
  };
}

/** Translates all internal PCB placements, standoffs, cradles, and wall/floor cutouts by `(dx, dy)` while resizing box `(dw, dd)`. */
export function shiftModelAndPlacements(
  model: EnclosureModel,
  placements: PcbPlacement[],
  dx: number,
  dy: number,
  dw: number,
  dd: number,
): { model: EnclosureModel; placements: PcbPlacement[] } {
  const nextModel: EnclosureModel = {
    ...model,
    width: Math.max(10, Math.round((model.width + dw) * 10) / 10),
    depth: Math.max(10, Math.round((model.depth + dd) * 10) / 10),
    pcbCradles: model.pcbCradles?.map((c) => ({
      ...c,
      x: Math.round((c.x + dx) * 10) / 10,
      y: Math.round((c.y + dy) * 10) / 10,
    })),
    features: model.features.map((f) => {
      if (f.kind === "wall-cutout") {
        const shift = f.wall === "front" || f.wall === "back" ? dx : dy;
        return { ...f, pos: Math.round((f.pos + shift) * 10) / 10 };
      }
      if (isFaceUVFeature(f)) {
        const du = f.face === "left" || f.face === "right" ? dy : dx;
        const dv = f.face === "lid" ? dy : 0;
        return {
          ...f,
          u: Math.round((f.u + du) * 10) / 10,
          v: Math.round((f.v + dv) * 10) / 10,
        };
      }
      return {
        ...f,
        x: Math.round((f.x + dx) * 10) / 10,
        y: Math.round((f.y + dy) * 10) / 10,
      };
    }),
  };
  const nextPlacements = placements.map((pl) => ({
    ...pl,
    x: Math.round((pl.x + dx) * 10) / 10,
    y: Math.round((pl.y + dy) * 10) / 10,
  }));
  return { model: nextModel, placements: nextPlacements };
}
