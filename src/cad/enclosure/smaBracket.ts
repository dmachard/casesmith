import type { Manifold } from "manifold-3d";
import { getCylinderFlatSpec } from "./enclosureMetrics";
import type { EnclosureFeature, EnclosureModel, WallSide } from "./enclosureTypes";
import { boxAt, cylAt, extrude2D, getApi, makeProfile2D, safeDelete } from "./manifoldPrimitives";

export type SmaBracketFeature = Extract<EnclosureFeature, { kind: "sma-bracket" }>;

const SMA_BRACKET_DEFAULTS = {
  width: 13,
  depth: 13,
  thickness: 2.8,
  holeDiameter: 6.5,
  cableHoleDiameter: 4,
  gussetThickness: 2.0,
  wallOverlap: 0.6,
};

const FACE_DEFAULT_ANGLE_DEG: Record<WallSide, number> = {
  right: 0,
  back: 90,
  left: 180,
  front: -90,
};

function transformAndDispose(local: Manifold, fn: (m: Manifold) => Manifold): Manifold {
  try {
    return fn(local);
  } finally {
    safeDelete(local);
  }
}

/** Transforms a local solid (z=0 outer wall, -z outward, +y up) into enclosure world coordinates. */
function placeSmaOnWallWorld(local: Manifold, f: SmaBracketFeature, model: EnclosureModel): Manifold {
  const flat = model.profileShape === "cylinder" ? getCylinderFlatSpec(model) : null;
  const inset = flat?.sides.includes(f.face) ? flat.depth : 0;
  const isRoundWall = model.profileShape === "cylinder" && !flat?.sides.includes(f.face);
  if (isRoundWall) {
    const deg = f.angleDeg ?? FACE_DEFAULT_ANGLE_DEG[f.face];
    const rad = (deg * Math.PI) / 180;
    const R = Math.min(model.width, model.depth) / 2;
    const cx = model.width / 2 + Math.cos(rad) * R;
    const cy = model.depth / 2 + Math.sin(rad) * R;
    return transformAndDispose(local.rotate([90, 0, deg - 90]), (r) => r.translate([cx, cy, f.v]));
  }
  if (f.face === "front") return transformAndDispose(local.rotate([90, 0, 180]), (r) => r.translate([f.u, inset, f.v]));
  if (f.face === "back")
    return transformAndDispose(local.rotate([90, 0, 0]), (r) => r.translate([f.u, model.depth - inset, f.v]));
  if (f.face === "left") return transformAndDispose(local.rotate([90, 0, 90]), (r) => r.translate([inset, f.u, f.v]));
  return transformAndDispose(local.rotate([90, 0, -90]), (r) => r.translate([model.width - inset, f.u, f.v]));
}

/** Builds a single 45° right-triangle gusset beneath the shelf on the left or right edge. */
function makeSideGusset(xCenter: number, thickness: number, depth: number, yTop: number, overlap: number): Manifold {
  const { CrossSection, Manifold } = getApi();
  const cs = new CrossSection([
    [
      [-overlap, yTop - depth],
      [depth, yTop + 0.1],
      [-overlap, yTop + 0.1],
    ],
  ]);
  let extruded: Manifold | null = null;
  try {
    extruded = Manifold.extrude(cs, thickness, 1, 0, [1, 1], true);
    // In local frame: shelf projects along -Z, +Y is up, thickness along X.
    return transformAndDispose(extruded.rotate([0, 90, 0]), (r) => r.translate([xCenter, 0, 0]));
  } finally {
    safeDelete(cs, extruded);
  }
}

/** Computes the vertical span of a wall `sma-bracket` (shelf top at `f.v`, extending down through its gussets). */
export function getSmaBracketVerticalSpan(f: SmaBracketFeature): {
  width: number;
  depth: number;
  thickness: number;
  cornerR: number;
  gussetH: number;
  totalH: number;
  centerV: number;
} {
  const width = Math.max(10, f.width ?? SMA_BRACKET_DEFAULTS.width);
  const depth = Math.max(8, f.depth ?? SMA_BRACKET_DEFAULTS.depth);
  const thickness = Math.max(2, f.thickness ?? SMA_BRACKET_DEFAULTS.thickness);
  const cornerR = Math.min(width / 2 - 0.1, depth * 0.35, 4);
  const gussetH = Math.min(depth - cornerR, 9, Math.max(4, f.v - thickness - 1));
  const totalH = thickness + gussetH;
  return { width, depth, thickness, cornerR, gussetH, totalH, centerV: f.v - totalH / 2 };
}

/** Appends external SMA antenna shelves, 45° side gussets, vertical SMA holes, and coax pass-throughs. */
export function collectWallSmaBracketParts(model: EnclosureModel, adds: Manifold[], cuts: Manifold[]): void {
  const wallT = Math.max(1.2, model.wallThickness);
  for (const f of model.features) {
    if (f.kind !== "sma-bracket") continue;
    const { width, depth, thickness, cornerR, gussetH } = getSmaBracketVerticalSpan(f);
    const holeD = Math.max(2, f.holeDiameter ?? SMA_BRACKET_DEFAULTS.holeDiameter);
    const cableD = Math.max(0, f.cableHoleDiameter ?? SMA_BRACKET_DEFAULTS.cableHoleDiameter);
    const ov = SMA_BRACKET_DEFAULTS.wallOverlap;
    const gt = Math.min(SMA_BRACKET_DEFAULTS.gussetThickness, Math.max(1.6, (width - holeD) / 2 - 0.8));

    // Shelf top at local y = 0, projecting outward from z = +ov (flat inside wall) to z = -depth (rounded outside).
    // Extend the rounded back past the wall and clip to z <= ov so the wall junction stays crisp and square.
    const totalLen = depth + cornerR;
    const shelfProfile = makeProfile2D(width, totalLen, cornerR, "rounded");
    let shelfRaw: Manifold | null = null;
    let shelfRot: Manifold | null = null;
    let clipBox: Manifold | null = null;
    let shelfClipped: Manifold | null = null;
    try {
      shelfRaw = extrude2D(shelfProfile, thickness, 0);
      shelfRot = transformAndDispose(shelfRaw.rotate([90, 0, 0]), (r) => r.translate([0, 0, cornerR - totalLen / 2]));
      shelfRaw = null;
      clipBox = boxAt(0, -thickness / 2, -depth - 1, width + 2, thickness + 2, depth + ov + 1);
      shelfClipped = shelfRot.intersect(clipBox);
      adds.push(transformAndDispose(shelfClipped, (s) => placeSmaOnWallWorld(s, f, model)));
      shelfClipped = null;
    } finally {
      safeDelete(shelfProfile, shelfRaw, shelfRot, clipBox, shelfClipped);
    }

    // Two flush outer side gussets end cleanly where the front corner curve begins,
    // leaving the full center width open for the SMA hole, hex nut, and coax cable.
    const gussetX = width / 2 - gt / 2;
    for (const sign of [-1, 1] as const) {
      const g = makeSideGusset(sign * gussetX, gt, gussetH, -thickness, ov);
      adds.push(transformAndDispose(g, (s) => placeSmaOnWallWorld(s, f, model)));
    }

    // Vertical SMA mounting hole (along local Y axis, centered outward at z = -depth/2).
    const smaCut = transformAndDispose(cylAt(0, 0, -(thickness + 0.2), holeD / 2, thickness + 1.2, 28), (c) =>
      transformAndDispose(c.rotate([-90, 0, 0]), (r) => r.translate([0, 0, -depth / 2])),
    );
    cuts.push(transformAndDispose(smaCut, (c) => placeSmaOnWallWorld(c, f, model)));

    // Optional coax pass-through dropped low enough to clear the rigid heat-shrink sleeve under the SMA nut.
    if (cableD > 0.5) {
      const drop = Math.min(20, Math.max(cableD / 2 + 2, f.v - thickness - 3));
      const coaxY = -thickness - drop;
      const coaxCut = cylAt(0, coaxY, -2, cableD / 2, wallT + 6, 20);
      cuts.push(transformAndDispose(coaxCut, (c) => placeSmaOnWallWorld(c, f, model)));
    }
  }
}
