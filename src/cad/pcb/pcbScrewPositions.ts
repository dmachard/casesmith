import { getLidButtonMetrics } from "../enclosure/enclosureButtons";
import {
  getScrewSpec,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type WallSide,
} from "../enclosure/enclosureTypes";
import { shiftModelAndPlacements, type BoxPadding, type PcbPlacement } from "./pcbTransform";

function hitsLidButton(
  f: Extract<EnclosureFeature, { kind: "lid-button" }>,
  sx: number,
  sy: number,
  model: EnclosureModel,
  bossRadius: number,
): boolean {
  const m = getLidButtonMetrics(f, model);
  const minBtnDist = bossRadius + 1.0;
  if (f.shape === "round") return Math.hypot(sx - f.x, sy - f.y) < m.sleeveOutW / 2 + minBtnDist;
  return Math.abs(sx - f.x) < m.sleeveOutW / 2 + minBtnDist && Math.abs(sy - f.y) < m.sleeveOutH / 2 + minBtnDist;
}

function hitsWallPort(
  f: Extract<EnclosureFeature, { kind: "wall-cutout" }>,
  sx: number,
  sy: number,
  model: EnclosureModel,
  bossRadius: number,
  nearWall: number,
): boolean {
  const minPortDist = f.width / 2 + bossRadius + 1.5;
  if (f.wall === "left") return sx <= nearWall && Math.abs(sy - f.pos) < minPortDist;
  if (f.wall === "right") return sx >= model.width - nearWall && Math.abs(sy - f.pos) < minPortDist;
  if (f.wall === "front") return sy <= nearWall && Math.abs(sx - f.pos) < minPortDist;
  return sy >= model.depth - nearWall && Math.abs(sx - f.pos) < minPortDist;
}

function isScrewSpotClear(
  sx: number,
  sy: number,
  model: EnclosureModel,
  placements: PcbPlacement[],
  chosen: [number, number][],
  bossRadius: number,
): boolean {
  const minPcbDist = bossRadius + 2.2;
  for (const pl of placements) {
    const cx = Math.max(pl.x, Math.min(sx, pl.x + pl.width));
    const cy = Math.max(pl.y, Math.min(sy, pl.y + pl.depth));
    if (Math.hypot(sx - cx, sy - cy) < minPcbDist) return false;
  }
  const nearWall = model.wallThickness + bossRadius + 3.5;
  for (const f of model.features) {
    if (f.kind === "lid-button" && hitsLidButton(f, sx, sy, model, bossRadius)) return false;
    if (f.kind === "wall-cutout" && hitsWallPort(f, sx, sy, model, bossRadius, nearWall)) return false;
  }
  return chosen.every(([ox, oy]) => Math.hypot(sx - ox, sy - oy) >= 14);
}

function r1p(x: number, y: number): [number, number] {
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

interface CornerSpotOpts {
  c: { x: number; y: number; dx: number; dy: number };
  inset: number;
  maxX: number;
  maxY: number;
  model: EnclosureModel;
  placements: PcbPlacement[];
  chosen: [number, number][];
  bossRadius: number;
}

function findCornerSpot({
  c,
  inset,
  maxX,
  maxY,
  model,
  placements,
  chosen,
  bossRadius,
}: CornerSpotOpts): [number, number] | null {
  if (isScrewSpotClear(c.x, c.y, model, placements, chosen, bossRadius)) return r1p(c.x, c.y);
  const maxStep = Math.max(model.width, model.depth);
  for (let step = 3; step <= maxStep; step += 3) {
    const cand1X = c.x + c.dx * step;
    if (cand1X >= inset && cand1X <= maxX && isScrewSpotClear(cand1X, c.y, model, placements, chosen, bossRadius)) {
      return r1p(cand1X, c.y);
    }
    const cand2Y = c.y + c.dy * step;
    if (cand2Y >= inset && cand2Y <= maxY && isScrewSpotClear(c.x, cand2Y, model, placements, chosen, bossRadius)) {
      return r1p(c.x, cand2Y);
    }
  }
  return null;
}

interface PerimeterSpotsOpts {
  chosen: [number, number][];
  targetCount: number;
  inset: number;
  maxX: number;
  maxY: number;
  model: EnclosureModel;
  placements: PcbPlacement[];
  bossRadius: number;
}

function fillPerimeterSpots({
  chosen,
  targetCount,
  inset,
  maxX,
  maxY,
  model,
  placements,
  bossRadius,
}: PerimeterSpotsOpts): void {
  const candidates: [number, number][] = [];
  for (let x = inset; x <= maxX; x += 3) candidates.push(r1p(x, inset), r1p(x, maxY));
  for (let y = inset; y <= maxY; y += 3) candidates.push(r1p(inset, y), r1p(maxX, y));
  while (chosen.length < targetCount) {
    let best: [number, number] | null = null;
    let bestDist = -1;
    for (const [cx, cy] of candidates) {
      if (!isScrewSpotClear(cx, cy, model, placements, chosen, bossRadius)) continue;
      const minD = chosen.length === 0 ? Infinity : Math.min(...chosen.map(([ox, oy]) => Math.hypot(cx - ox, cy - oy)));
      if (minD > bestDist) {
        bestDist = minD;
        best = [cx, cy];
      }
    }
    if (!best) break;
    chosen.push(best);
  }
}

/**
 * Finds N positions (2, 4, or 6) for screw posts along the interior walls
 * while avoiding all PCBs and ports.
 */
export function findSmartScrewPositions(
  model: EnclosureModel,
  placements: PcbPlacement[],
  targetCount: 2 | 4 | 6 = model.screwCount ?? 4,
): [number, number][] {
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const inset = model.wallThickness + spec.bossRadius - 0.4;
  const maxX = model.width - inset;
  const maxY = model.depth - inset;
  if (maxX <= inset + 8 || maxY <= inset + 8) return [];

  const corners =
    targetCount === 2
      ? [
          { x: inset, y: inset, dx: 1, dy: 1 },
          { x: maxX, y: maxY, dx: -1, dy: -1 },
        ]
      : [
          { x: inset, y: inset, dx: 1, dy: 1 },
          { x: maxX, y: inset, dx: -1, dy: 1 },
          { x: inset, y: maxY, dx: 1, dy: -1 },
          { x: maxX, y: maxY, dx: -1, dy: -1 },
        ];

  const chosen: [number, number][] = [];
  for (const c of corners) {
    const spot = findCornerSpot({ c, inset, maxX, maxY, model, placements, chosen, bossRadius: spec.bossRadius });
    if (spot) chosen.push(spot);
  }
  if (chosen.length < targetCount) {
    fillPerimeterSpots({ chosen, targetCount, inset, maxX, maxY, model, placements, bossRadius: spec.bossRadius });
  }
  return chosen;
}

function countAxisPorts(model: EnclosureModel): { xPorts: number; yPorts: number } {
  let xPorts = 0;
  let yPorts = 0;
  for (const f of model.features) {
    if (f.kind !== "wall-cutout") continue;
    if (f.wall === "left" || f.wall === "right") xPorts++;
    else yPorts++;
  }
  return { xPorts, yPorts };
}

function mergePadding(prev: BoxPadding | null, pad: BoxPadding): BoxPadding | null {
  const total: BoxPadding = {
    left: (prev?.left ?? 0) + pad.left,
    right: (prev?.right ?? 0) + pad.right,
    front: (prev?.front ?? 0) + pad.front,
    back: (prev?.back ?? 0) + pad.back,
  };
  return total.left + total.right + total.front + total.back > 0 ? total : null;
}

function adjustForScrews(
  model: EnclosureModel,
  placements: PcbPlacement[],
  prevPad: BoxPadding | null,
): { model: EnclosureModel; placements: PcbPlacement[]; appliedPad: BoxPadding | null } {
  const targetCount = model.screwCount ?? 4;
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  if (placements.length === 0) {
    return { model: { ...model, lidClosure: "screws", screwPositions: undefined }, placements, appliedPad: prevPad };
  }
  const direct = findSmartScrewPositions(model, placements, targetCount);
  if (direct.length === targetCount) {
    return { model: { ...model, lidClosure: "screws", screwPositions: direct }, placements, appliedPad: prevPad };
  }
  const usedWalls = new Set<WallSide>(model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall));
  const minX = Math.min(...placements.map((p) => p.x));
  const minY = Math.min(...placements.map((p) => p.y));
  const maxX = Math.max(...placements.map((p) => p.x + p.width));
  const maxY = Math.max(...placements.map((p) => p.y + p.depth));
  const req = model.wallThickness + spec.minPcbMargin;

  let left = usedWalls.has("left") ? 0 : Math.max(0, Math.ceil(req - minX));
  let right = usedWalls.has("right") ? 0 : Math.max(0, Math.ceil(maxX + req - model.width));
  let front = usedWalls.has("front") ? 0 : Math.max(0, Math.ceil(req - minY));
  let back = usedWalls.has("back") ? 0 : Math.max(0, Math.ceil(maxY + req - model.depth));

  let shifted = shiftModelAndPlacements(model, placements, left, front, left + right, front + back);
  let spots = findSmartScrewPositions(shifted.model, shifted.placements, targetCount);
  if (spots.length < targetCount) {
    const { xPorts, yPorts } = countAxisPorts(model);
    if (xPorts > yPorts) {
      front = Math.max(front, Math.ceil(req - minY));
      back = Math.max(back, Math.ceil(maxY + req - model.depth));
    } else {
      left = Math.max(left, Math.ceil(req - minX));
      right = Math.max(right, Math.ceil(maxX + req - model.width));
    }
    shifted = shiftModelAndPlacements(model, placements, left, front, left + right, front + back);
    spots = findSmartScrewPositions(shifted.model, shifted.placements, targetCount);
  }
  return {
    model: {
      ...shifted.model,
      lidClosure: "screws",
      screwPositions: spots.length === targetCount ? spots : undefined,
    },
    placements: shifted.placements,
    appliedPad: mergePadding(prevPad, { left, right, front, back }),
  };
}

/**
 * Adapts the enclosure to the chosen lid closure style:
 * - "screws": places M3 posts in free zones without pushing ports away when possible,
 *   expanding only portless walls when needed.
 * - other modes ("snap", "slide", "clamshell", "open"): restores the original compact size.
 */
export function adjustLayoutForLidClosure(
  model: EnclosureModel,
  placements: PcbPlacement[],
  target: LidClosure,
  prevPad: BoxPadding | null = null,
): { model: EnclosureModel; placements: PcbPlacement[]; appliedPad: BoxPadding | null } {
  if (target === "screws") return adjustForScrews(model, placements, prevPad);
  if (prevPad && (prevPad.left || prevPad.right || prevPad.front || prevPad.back)) {
    const shifted = shiftModelAndPlacements(
      model,
      placements,
      -prevPad.left,
      -prevPad.front,
      -(prevPad.left + prevPad.right),
      -(prevPad.front + prevPad.back),
    );
    return {
      model: { ...shifted.model, lidClosure: target, screwPositions: undefined },
      placements: shifted.placements,
      appliedPad: null,
    };
  }
  return { model: { ...model, lidClosure: target, screwPositions: undefined }, placements, appliedPad: null };
}
