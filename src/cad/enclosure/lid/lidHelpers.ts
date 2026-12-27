import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "../enclosureButtons";
import { LID_VENT_DEFAULTS, makeLidVentCutters } from "../enclosureElements";
import { type EnclosureModel, type ProfileShape } from "../enclosureTypes";
import { getCylinderFlatSpec, isDomedLidActive } from "../enclosureMetrics";
import {
  cylAt,
  diffAll,
  extrude2D,
  extrudeChamferedBase,
  getApi,
  makeProfile2D,
  safeDelete,
  unionAll,
} from "../manifoldPrimitives";
import { makeSvgCutters, makeTextCutters } from "../faceCutters";
import { collectLidScreenClampParts } from "../screenClamp";
import { addLidBorderIfEnabled, addLidPatternIfEnabled, addLidRibsIfEnabled } from "./lidSurfaceFinish";
export {
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidRibsIfEnabled,
  getSplitRibPinPositions,
} from "./lidSurfaceFinish";

export const LID = {
  /** Minimum lid plate thickness (mm) and default thickness (mm). */
  minThicknessMm: 1.2,
  defaultThicknessMm: 2.4,
  defaultLipHeightMm: 2,
  /** Extra cut depth (mm) for through-holes and lid cutouts. */
  cutOvertravelMm: 3,
  clamshellCutOvertravelMm: 4,
  throughHolePadMm: 2,
  /** Slide lid geometry: groove inset cap, extra lateral play, corner radius, vent margins, lock counterbore. */
  maxSlideGrooveInsetMm: 1.0,
  slideExtraPlayMm: 0.05,
  slideCornerRadiusMm: 1.2,
  slideVentWidthMarginMm: 22,
  slideVentDepthMarginMm: 18,
  slideVentMaxLenMm: 30,
  slideLockMaxCounterboreMm: 1.2,
  slideLockCounterboreFactor: 0.45,
  slideLockCounterborePadMm: 0.3,
  /** Clamshell upper half-shell: min top height pad, cavity guard, lip dimensions, wall-cutout overlap. */
  clamshellMinTopPadMm: 2,
  clamshellMinCavitySpanMm: 0.5,
  clamshellLipHeightMm: 1.6,
  clamshellLipWallMm: 1.4,
  clamshellLipMinSpanMm: 2,
  clamshellCutoutOverlapZMm: 2,
  /** Standard screw lid counterbore depth (mm) and gasket compression ridge parameters. */
  screwCounterboreDepthMm: 1.2,
  /** Minimum slope angle (deg) to build a sloped console lid. */
  minSlopeAngleDeg: 0.1,
} as const;

export function makeLidPlate(
  model: EnclosureModel,
  opts: {
    w: number;
    d: number;
    h: number;
    r: number;
    shape: ProfileShape;
    angleDeg: number;
    cx: number;
    cy: number;
    mirrorY?: boolean;
  },
): Manifold {
  const { w, d, h, r, shape, angleDeg, cx, cy, mirrorY = true } = opts;
  const flat = getCylinderFlatSpec(model, mirrorY);
  if (model.lidChamfer && h > 1 && w > 4 && d > 4) {
    const c = Math.max(0.2, Math.min(2, h * 0.5, model.lidChamferSize ?? 0.6));
    return extrudeChamferedBase({ w, d, h, r, shape, angleDeg, c, cx, cy, flat });
  }
  return extrude2D(makeProfile2D(w, d, r, shape, angleDeg, flat), h, 0, [cx, cy]);
}

function getInnerLidPocketDepthAt(model: EnclosureModel, x: number, y: number, thickness: number): number {
  let maxDepth = 0;
  for (const f of model.features) {
    if (f.kind !== "lid-cutout" || f.side !== "inner" || !(f.depth && f.depth > 0)) continue;
    if (Math.abs(x - f.x) <= f.width / 2 + 0.5 && Math.abs(y - f.y) <= f.height / 2 + 0.5) {
      maxDepth = Math.max(maxDepth, Math.max(0.3, Math.min(thickness - 0.4, f.depth)));
    }
  }
  return maxDepth;
}

/** Appends manual `standoff` features placed on the lid (inner or outer face). */
export function collectLidStandoffs(
  model: EnclosureModel,
  thickness: number,
  mirrorY: boolean,
  adds: Manifold[],
  cuts: Manifold[],
): void {
  const overlap = 0.2;
  for (const f of model.features) {
    if (f.kind !== "standoff" || (!f.onLid && f.face !== "lid") || !(f.outerDiameter > 0 && f.height > 0)) continue;
    const ly = mirrorY ? model.depth - f.y : f.y;
    const isOuter = f.side === "outer";
    const pocketDepth = isOuter ? 0 : getInnerLidPocketDepthAt(model, f.x, f.y, thickness);
    const plusZ = mirrorY ? !isOuter : isOuter;
    const totalH = f.height + pocketDepth + overlap;
    const z0 = plusZ ? thickness - pocketDepth - overlap : -(f.height + pocketDepth);
    adds.push(cylAt(f.x, ly, z0, f.outerDiameter / 2, totalH, 24));
    if (f.holeDiameter > 0 && f.holeDiameter < f.outerDiameter) {
      const holeDepth = Math.max(0.6, f.height - 0.1);
      const holeZ0 = plusZ ? thickness + f.height - holeDepth : -(f.height + pocketDepth) - 0.1;
      cuts.push(cylAt(f.x, ly, holeZ0, f.holeDiameter / 2, holeDepth + 0.3, 20));
    }
  }
}

/** Applies manual lid standoffs AFTER lid pockets are subtracted so pockets never slice off their bases. */
export function applyLidStandoffs(lid: Manifold, model: EnclosureModel, thickness: number, mirrorY: boolean): Manifold {
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  collectLidStandoffs(model, thickness, mirrorY, adds, cuts);
  if (adds.length === 0 && cuts.length === 0) return lid;
  let out = lid;
  try {
    if (adds.length > 0) out = unionAll(out, adds);
    if (cuts.length > 0) out = diffAll(out, cuts);
    return out;
  } catch (err) {
    safeDelete(...adds, ...cuts);
    throw err;
  }
}

function makeCutoutProfile2D(f: Extract<EnclosureModel["features"][number], { kind: "lid-cutout" }>) {
  if (f.shape === "round") return getApi().CrossSection.circle(f.width / 2, 32);
  if (f.shape === "slot") return makeProfile2D(f.width, f.height, Math.min(f.width, f.height) / 2 - 0.1);
  return getApi().CrossSection.square([f.width, f.height], true);
}

function appendLidCutoutSolid(
  f: Extract<EnclosureModel["features"][number], { kind: "lid-cutout" }>,
  model: EnclosureModel,
  thickness: number,
  depthCut: number,
  mirrorY: boolean,
  out: Manifold[],
  adds?: Manifold[],
): void {
  const ly = mirrorY ? model.depth - f.y : f.y;
  const prof = makeCutoutProfile2D(f);
  const mode = f.mode ?? (f.depth && f.depth > 0 ? "pocket" : "cutout");
  const fromPlusZ = mirrorY ? f.side === "inner" : f.side !== "inner";
  if (mode === "emboss" && adds) {
    const reliefH = Math.max(0.3, Math.min(20, f.depth ?? 1));
    adds.push(extrude2D(prof, reliefH + 0.2, fromPlusZ ? thickness - 0.2 : -reliefH, [f.x, ly]));
  } else if (mode === "pocket" && f.depth && f.depth > 0) {
    const pocketD = Math.max(0.3, Math.min(thickness - 0.4, f.depth));
    out.push(extrude2D(prof, pocketD + 0.5, fromPlusZ ? thickness - pocketD : -0.5, [f.x, ly]));
  } else {
    out.push(extrude2D(prof, depthCut, -1, [f.x, ly]));
  }
}

function routeLidOverlaySolids(solids: Manifold[], mode: string | undefined, out: Manifold[], adds?: Manifold[]): void {
  if (mode !== "emboss") out.push(...solids);
  else if (adds) adds.push(...solids);
  else safeDelete(...solids);
}

export function collectLidCutouts(
  model: EnclosureModel,
  thickness: number,
  depthCut: number,
  mirrorY: boolean,
  skipText: boolean,
  adds?: Manifold[],
): Manifold[] {
  const out: Manifold[] = [];
  for (const f of model.features) {
    if (f.kind === "lid-cutout" && f.width > 0 && f.height > 0) {
      appendLidCutoutSolid(f, model, thickness, depthCut, mirrorY, out, adds);
    } else if (!skipText && (f.kind === "text" || f.kind === "svg") && f.face === "lid") {
      const opts = { lidThickness: thickness, mirrorLidY: mirrorY };
      const solids = f.kind === "text" ? makeTextCutters(f, model, opts) : makeSvgCutters(f, model, opts);
      routeLidOverlaySolids(solids, f.mode, out, adds);
    }
  }
  if (adds) collectLidScreenClampParts(model, thickness, mirrorY, adds, out);
  return out;
}

/**
 * Appends an inward alignment/snap lip ring onto `adds` when the inner cavity
 * leaves enough span for `lipWall` on both axes.
 */
export function addLidVentIfEnabled(
  model: EnclosureModel,
  cuts: Manifold[],
  opts: {
    cx: number;
    cy: number;
    availW: number;
    availD: number;
    thickness: number;
    mirrorY: boolean;
    defaultMaxLen?: number;
  },
): void {
  const { cx, cy, availW, availD, thickness, mirrorY, defaultMaxLen = LID_VENT_DEFAULTS.maxSlotLenMm } = opts;
  if ((model.excludedElementIds ?? []).includes("vent_lid")) return;
  if ((model.ventilation === "lid" || model.ventilation === "both") && !isDomedLidActive(model)) {
    const slotLen = Math.max(6, Math.min(model.lidVentLength ?? defaultMaxLen, availD));
    cuts.push(...makeLidVentCutters(model, cx, cy, availW, slotLen, thickness, mirrorY));
  }
}

/** Applies the standard mirrored-Y lid vent cutout centered on the plate. */
export function addCenteredLidVent(model: EnclosureModel, cuts: Manifold[], thickness: number): void {
  addLidVentIfEnabled(model, cuts, {
    cx: model.width / 2,
    cy: model.depth / 2,
    availW: model.width - LID_VENT_DEFAULTS.widthMarginMm,
    availD: Math.max(0, model.depth - LID_VENT_DEFAULTS.depthMarginMm),
    thickness,
    mirrorY: true,
  });
}

/**
 * Applies the common lid surface finishes (cutouts, optional buttons, pattern, border, optional ribs).
 * Preserves the exact CSG order used across slide, swivel, hinge, and standard lids.
 */
export function addLidSurfaceFinish(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  thickness: number,
  skipText: boolean,
  options: { cutDepth?: number; buttons?: boolean; ribs?: boolean } = {},
): void {
  const { width, depth } = model;
  const cutDepth = options.cutDepth ?? thickness + LID.cutOvertravelMm;
  cuts.push(...collectLidCutouts(model, thickness, cutDepth, true, skipText, adds));
  if (options.buttons) {
    collectLidButtonParts(model, thickness, thickness + LID.cutOvertravelMm, true, adds, cuts);
    collectLidStandoffs(model, thickness, true, adds, cuts);
  }
  addLidPatternIfEnabled(model, adds, cuts, thickness, true);
  const geom = { plateW: width, plateD: depth, cx: width / 2, cy: depth / 2, thickness, mirrorY: true };
  addLidBorderIfEnabled(model, adds, cuts, geom);
  if (options.ribs) {
    addLidRibsIfEnabled(model, adds, geom);
  }
}
