import type { Manifold } from "manifold-3d";
import { getMagnetMetrics, isMagnetClosureActive } from "../enclosureMetrics";
import type { EnclosureModel, ProfileShape } from "../enclosureTypes";
import { cylAt } from "../manifoldPrimitives";

/** Adds magnet boss pads (if lid is thin) and cylindrical pockets into the lid part lists. */
export function addMagnetLidPockets(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  thickness: number,
): void {
  if (!isMagnetClosureActive(model)) return;
  const { magR, magDepth, bossR, positions } = getMagnetMetrics(model);
  const extraPad = Math.max(0, magDepth + 0.6 - thickness);
  for (const [mx, my] of positions) {
    const ly = model.depth - my;
    if (extraPad > 0) {
      adds.push(cylAt(mx, ly, -extraPad, bossR, extraPad + 0.2, 24));
    }
    cuts.push(cylAt(mx, ly, thickness - magDepth, magR, magDepth + 0.5, 24));
  }
}

/** Computes alignment pin coordinates for a split snap-fit lid lip ring. */
export function getSplitLidPinPositions(
  plateW: number,
  plateD: number,
  wallX: number,
  wallY: number,
  clearance: number,
  shape: ProfileShape,
): [number, number][] {
  const lipWall = 1.6;
  const innerW = plateW - 2 * (wallX + clearance + lipWall);
  const innerD = plateD - 2 * (wallY + clearance + lipWall);
  if (Math.min(innerW, innerD) < 16) return [];
  const cx = plateW / 2;
  const cy = plateD / 2;
  if (shape === "cylinder") {
    const rp = Math.min(innerW, innerD) / 2 - 0.8;
    const d = rp * Math.SQRT1_2;
    return [
      [cx - d, cy + d],
      [cx + d, cy + d],
      [cx - d, cy - d],
      [cx + d, cy - d],
    ];
  }
  const wallMidX = wallX + clearance + lipWall / 2;
  const wallMidY = wallY + clearance + lipWall / 2;
  const pins: [number, number][] = [];
  const sideYs = innerD >= 36 ? [cy - innerD * 0.25, cy + innerD * 0.25] : [cy];
  for (const py of sideYs) {
    pins.push([wallMidX, py], [plateW - wallMidX, py]);
  }
  const frontXs = innerW >= 36 ? [cx - innerW * 0.25, cx + innerW * 0.25] : [cx];
  for (const px of frontXs) {
    pins.push([px, plateD - wallMidY]);
  }
  return pins;
}
