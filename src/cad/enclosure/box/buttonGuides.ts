import type { Manifold } from "manifold-3d";
import { getLidButtonMetrics, type LidButtonFeature } from "../enclosureButtons";
import { getCylinderFlatSpec } from "../enclosureMetrics";
import type { EnclosureModel } from "../enclosureTypes";
import { boxAt, cylAt, diffAll, getApi, safeDelete, unionAll } from "../manifoldPrimitives";

const GUIDE = {
  minPlungerLenMm: 8,
  radialClearanceMm: 0.35,
  ringWallMm: 1.4,
  plateThicknessMm: 2.6,
  wallOverlapMm: 0.6,
  topClearanceBelowLidMm: 6,
  minAboveSwitchMm: 5,
} as const;

interface AnchorTarget {
  wallX: number;
  wallY: number;
  armLen: number;
  angleRad: number;
}

function resolveNearestInnerWallAnchor(bx: number, by: number, model: EnclosureModel): AnchorTarget {
  const wallT = Math.max(1.2, model.wallThickness);
  const ov = GUIDE.wallOverlapMm;
  if (model.profileShape === "cylinder") {
    const cx = model.width / 2;
    const cy = model.depth / 2;
    const innerR = Math.max(2, Math.min(model.width, model.depth) / 2 - wallT);
    const dx = bx - cx;
    const dy = by - cy;
    const dist = Math.hypot(dx, dy);
    const angleRad = dist > 0.01 ? Math.atan2(dy, dx) : -Math.PI / 2;
    const targetR = innerR + ov;
    return {
      wallX: cx + Math.cos(angleRad) * targetR,
      wallY: cy + Math.sin(angleRad) * targetR,
      armLen: Math.max(0.5, targetR - dist),
      angleRad,
    };
  }
  const dLeft = bx - wallT;
  const dRight = model.width - wallT - bx;
  const dFront = by - wallT;
  const dBack = model.depth - wallT - by;
  const best = Math.min(dLeft, dRight, dFront, dBack);
  if (best === dLeft) return { wallX: wallT - ov, wallY: by, armLen: dLeft + ov, angleRad: Math.PI };
  if (best === dRight) return { wallX: model.width - wallT + ov, wallY: by, armLen: dRight + ov, angleRad: 0 };
  if (best === dFront) return { wallX: bx, wallY: wallT - ov, armLen: dFront + ov, angleRad: -Math.PI / 2 };
  return { wallX: bx, wallY: model.depth - wallT + ov, armLen: dBack + ov, angleRad: Math.PI / 2 };
}

/** Builds a 45° triangular support gusset beneath the arm so it prints without supports. */
function makeArmGusset(armLen: number, outerR: number, armW: number, z0: number, maxDrop: number): Manifold | null {
  const { CrossSection, Manifold } = getApi();
  const reach = Math.max(0, armLen - outerR * 0.6);
  const drop = Math.min(reach, maxDrop);
  if (reach < 2 || drop < 2) return null;
  const xWall = armLen;
  // CCW triangle in XZ: top edge tucked 0.1 mm inside arm bottom, diagonal rises to wall bottom.
  const cs = new CrossSection([
    [
      [xWall, z0 - drop],
      [xWall, z0 + 0.1],
      [xWall - reach, z0 + 0.1],
    ],
  ]);
  let raw: Manifold | null = null;
  try {
    raw = Manifold.extrude(cs, armW * 0.75, 1, 0, [1, 1], true);
    return raw.rotate([90, 0, 0]);
  } finally {
    safeDelete(cs, raw);
  }
}

function buildSingleButtonGuide(f: LidButtonFeature, model: EnclosureModel): Manifold | null {
  const m = getLidButtonMetrics(f, model);
  if (m.plungerLen < GUIDE.minPlungerLenMm) return null;
  const guideZ = Math.min(
    m.lidInnerWorldZ - m.collarT - GUIDE.topClearanceBelowLidMm,
    Math.max(f.contactZ + GUIDE.minAboveSwitchMm, f.contactZ + m.plungerLen * 0.45),
  );
  if (guideZ <= f.contactZ + 2 || guideZ >= m.lidInnerWorldZ - 2) return null;

  const holeR = m.plungerW / 2 + GUIDE.radialClearanceMm;
  const outerR = holeR + GUIDE.ringWallMm;
  const plateT = GUIDE.plateThicknessMm;
  const z0 = guideZ - plateT;
  const anchor = resolveNearestInnerWallAnchor(f.x, f.y, model);
  const armW = Math.max(3, outerR * 1.4);

  const parts: Manifold[] = [];
  let ring: Manifold | null = null;
  let arm: Manifold | null = null;
  let hole: Manifold | null = null;
  let clipCyl: Manifold | null = null;
  try {
    ring = cylAt(f.x, f.y, z0, outerR, plateT, 24);
    const armRaw = boxAt(anchor.armLen / 2, 0, z0, anchor.armLen, armW, plateT);
    const maxDrop = Math.max(0, z0 - (model.floorThickness + 1));
    const gusset = makeArmGusset(anchor.armLen, outerR, armW, z0, maxDrop);
    const combinedArm = gusset ? unionAll(armRaw, [gusset]) : armRaw;
    const armRot = combinedArm.rotate([0, 0, (anchor.angleRad * 180) / Math.PI]);
    safeDelete(combinedArm);
    arm = armRot.translate([f.x, f.y, 0]);
    safeDelete(armRot);
    parts.push(arm);
    arm = null;

    const merged = unionAll(ring, parts);
    ring = null;
    parts.length = 0;

    hole = cylAt(f.x, f.y, z0 - 0.5, holeR, plateT + 1, 24);
    let guide = diffAll(merged, [hole]);
    hole = null;

    if (model.profileShape === "cylinder") {
      const innerR = Math.max(2, Math.min(model.width, model.depth) / 2 - model.wallThickness + GUIDE.wallOverlapMm);
      const flat = getCylinderFlatSpec(model);
      if (!flat) {
        clipCyl = cylAt(model.width / 2, model.depth / 2, 0, innerR, model.height, 64);
        const clipped = guide.intersect(clipCyl);
        safeDelete(guide, clipCyl);
        clipCyl = null;
        guide = clipped;
      }
    }
    return guide;
  } finally {
    safeDelete(ring, arm, hole, clipCyl, ...parts);
  }
}

/** Appends wall-anchored horizontal button guide rings for tall `lid-button` stems (`plungerLen >= 8 mm`). */
export function collectWallButtonGuideParts(model: EnclosureModel, adds: Manifold[]): void {
  if (!model.hollow || model.lidClosure === "clamshell") return;
  for (const f of model.features) {
    if (f.kind !== "lid-button" || f.width <= 0 || f.height <= 0) continue;
    const guide = buildSingleButtonGuide(f, model);
    if (guide) adds.push(guide);
  }
}
