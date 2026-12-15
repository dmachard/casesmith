import type { Manifold } from "manifold-3d";
import { computeVentElements, isSplitSnapLid, LID_VENT_DEFAULTS, makeLidVentCutters } from "../enclosureElements";
import { getLidScrewPositions, getThreadMetrics, type EnclosureModel, type ProfileShape } from "../enclosureTypes";
import { buildWallPattern2D } from "../wallPatterns";
import { getTextExclusionSize } from "../strokeFont";
import {
  extrude2D,
  extrudeChamferedBase,
  extrudeProfileRing,
  getApi,
  makeProfile2D,
  makeTextCutters,
  safeDelete,
} from "../manifoldPrimitives";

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

export function addLidPatternIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  thickness: number,
  mirrorY = true,
): void {
  if (!model.lidFlutes) return;
  const grooveDepth = Math.min(0.6, thickness * 0.25);
  if (grooveDepth < 0.15) return;
  const { width, depth, wallThickness, cornerRadius = 0, profileShape = "rounded" } = model;
  const isCyl = profileShape === "cylinder";
  const margin = isCyl ? wallThickness + 2.5 : Math.max(wallThickness + 3, cornerRadius + 3);
  const availW = isCyl ? (Math.min(width, depth) / 2 - margin) * 2 : width - 2 * margin;
  const availD = isCyl ? availW : depth - 2 * margin;
  if (availW < 10 || availD < 10) return;

  const cx = width / 2;
  const cy = depth / 2;
  const exclusions: { cx: number; cy: number; w: number; h: number }[] = [];
  for (const f of model.features) {
    if (f.kind === "lid-cutout" || f.kind === "lid-button") {
      exclusions.push({ cx: f.x - cx, cy: depth - f.y - cy, w: f.width + 4, h: f.height + 4 });
    } else if (f.kind === "text" && f.face === "lid") {
      const { w, h } = getTextExclusionSize(f);
      exclusions.push({
        cx: f.u - cx,
        cy: depth - f.v - cy,
        w,
        h,
      });
    }
  }
  if (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) {
    for (const [sx, sy] of getLidScrewPositions(model)) {
      exclusions.push({ cx: sx - cx, cy: depth - sy - cy, w: 9, h: 9 });
    }
  }
  const lidVent = computeVentElements(model).find((v) => v.id === "vent_lid");
  if (lidVent) {
    exclusions.push({
      cx: lidVent.box.cx - cx,
      cy: depth - lidVent.box.cy - cy,
      w: lidVent.box.w + 4,
      h: lidVent.box.d + 4,
    });
  }
  const clipProfile = makeProfile2D(availW, availD, isCyl ? 0 : Math.max(0, cornerRadius - margin), profileShape);
  let pat2d;
  try {
    pat2d = buildWallPattern2D(availW, availD, model.lidPattern ?? "flutes", exclusions, clipProfile);
  } finally {
    safeDelete(clipProfile);
  }
  if (!pat2d) return;
  const mode = model.lidPatternMode ?? "engrave";
  if (mode === "emboss") {
    adds.push(extrude2D(pat2d, grooveDepth + 0.2, mirrorY ? -grooveDepth : thickness - 0.2, [cx, cy]));
  } else if (mode === "cutout") {
    cuts.push(extrude2D(pat2d, thickness + 2, -1, [cx, cy]));
  } else {
    cuts.push(extrude2D(pat2d, grooveDepth * 2, -grooveDepth, [cx, cy]));
  }
}

export function addLidBorderIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  plateW: number,
  plateD: number,
  cx: number,
  cy: number,
  thickness: number,
  mirrorY: boolean,
): void {
  if (!model.lidBorder) return;
  const inset = Math.max(2.5, (model.lidChamfer ? (model.lidChamferSize ?? 0.6) : 0) + 2.2);
  const rimW = 1.2;
  const rimH = 0.6;
  const outerW = plateW - 2 * inset;
  const outerD = plateD - 2 * inset;
  const innerW = outerW - 2 * rimW;
  const innerD = outerD - 2 * rimW;
  if (innerW < 6 || innerD < 6) return;
  const rOut = Math.max(0, (model.cornerRadius ?? 0) - inset);
  const rIn = Math.max(0, rOut - rimW);
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const engrave = model.lidBorderMode === "engrave";
  const z0 = engrave ? (mirrorY ? -0.2 : thickness - rimH) : mirrorY ? -rimH : thickness - 0.2;
  const target = engrave ? cuts : adds;
  target.push(extrudeProfileRing(cx, cy, outerW, outerD, innerW, innerD, rOut, rIn, z0, rimH + 0.2, shape, angleDeg));
}

function getRibLayout(model: EnclosureModel, plateW: number, plateD: number) {
  const wall = model.wallThickness ?? 2;
  const needsExtraInset =
    model.lidClosure === "snap" || model.lidClosure === "clamshell" || model.lidClosure === "screws";
  const margin = wall + (needsExtraInset ? 6 : 4);
  const spanW = plateW - 2 * margin;
  const spanD = plateD - 2 * margin;
  return { spanW, spanD };
}

/** Returns alignment pin positions (4 intersections on `#` grid, 2 on `+` / `H`) for split-rib assembly. */
export function getSplitRibPinPositions(
  model: EnclosureModel,
  plateW: number,
  plateD: number,
  cx = plateW / 2,
  cy = plateD / 2,
): [number, number][] {
  const { spanW, spanD } = getRibLayout(model, plateW, plateD);
  if (spanW < 16 || spanD < 16) return [];
  if (model.profileShape === "cylinder") {
    const maxLen =
      model.lidClosure === "thread"
        ? Math.max(0, (getThreadMetrics(model).neckInnerR - 1.5) * 2)
        : Math.min(spanW, spanD);
    if (maxLen < 16) return [];
    return [
      [cx - maxLen * 0.3, cy],
      [cx + maxLen * 0.3, cy],
    ];
  }
  if (spanW >= 90 && spanD >= 90) {
    const dx = spanW * 0.22;
    const dy = spanD * 0.22;
    return [
      [cx - dx, cy - dy],
      [cx + dx, cy - dy],
      [cx - dx, cy + dy],
      [cx + dx, cy + dy],
    ];
  }
  const dy = spanD >= 90 ? spanD * 0.22 : 0;
  return [
    [cx - spanW * 0.3, cy + dy],
    [cx + spanW * 0.3, cy - dy],
  ];
}

/** Adds underside stiffening ribs (1.8×2.0 mm) inset inside the cavity so they clear walls, lips, and corner posts. */
export function addLidRibsIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  plateW: number,
  plateD: number,
  cx: number,
  cy: number,
  thickness: number,
  mirrorY = true,
  skipWhenSplit = true,
  standaloneZ0?: number,
): void {
  if (!model.lidRibs || model.lidClosure === "open" || model.lidClosure === "slide") return;
  if (skipWhenSplit && isSplitSnapLid(model)) return;
  const { spanW, spanD } = getRibLayout(model, plateW, plateD);
  if (spanW < 8 || spanD < 8) return;

  const ribW = 1.8;
  const ribH = 2.0;
  const z0 = standaloneZ0 !== undefined ? standaloneZ0 : mirrorY ? thickness - 0.2 : -ribH;
  const h = standaloneZ0 !== undefined ? ribH : ribH + 0.2;
  const { CrossSection } = getApi();
  const pushRib = (w: number, d: number, x: number, y: number) => {
    adds.push(extrude2D(CrossSection.square([w, d], true), h, z0, [x, y]));
  };

  if (model.profileShape === "cylinder") {
    const maxLen =
      model.lidClosure === "thread"
        ? Math.max(0, (getThreadMetrics(model).neckInnerR - 1.5) * 2)
        : Math.min(spanW, spanD);
    if (maxLen < 8) return;
    pushRib(maxLen, ribW, cx, cy);
    pushRib(ribW, maxLen, cx, cy);
    return;
  }

  const yOffsets = spanD >= 90 ? [-spanD * 0.22, spanD * 0.22] : [0];
  for (const dy of yOffsets) pushRib(spanW, ribW, cx, cy + dy);

  const xOffsets = spanW >= 90 ? [-spanW * 0.22, spanW * 0.22] : [0];
  for (const dx of xOffsets) pushRib(ribW, spanD, cx + dx, cy);
}

export function makeLidPlate(
  model: EnclosureModel,
  w: number,
  d: number,
  h: number,
  r: number,
  shape: ProfileShape,
  angleDeg: number,
  cx: number,
  cy: number,
): Manifold {
  if (model.lidChamfer && h > 1 && w > 4 && d > 4) {
    const c = Math.max(0.2, Math.min(2, h * 0.5, model.lidChamferSize ?? 0.6));
    return extrudeChamferedBase(w, d, h, r, shape, angleDeg, c, cx, cy);
  }
  return extrude2D(makeProfile2D(w, d, r, shape, angleDeg), h, 0, [cx, cy]);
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
      const ly = mirrorY ? model.depth - f.y : f.y;
      const prof =
        f.shape === "round"
          ? getApi().CrossSection.circle(f.width / 2, 32)
          : f.shape === "slot"
            ? makeProfile2D(f.width, f.height, Math.min(f.width, f.height) / 2 - 0.1)
            : getApi().CrossSection.square([f.width, f.height], true);
      out.push(extrude2D(prof, depthCut, -1, [f.x, ly]));
    } else if (!skipText && f.kind === "text" && f.face === "lid") {
      const solids = makeTextCutters(f, model, { lidThickness: thickness, mirrorLidY: mirrorY });
      if (f.mode === "emboss" && adds) adds.push(...solids);
      else if (f.mode !== "emboss") out.push(...solids);
      else for (const s of solids) s.delete();
    }
  }
  return out;
}

/**
 * Appends an inward alignment/snap lip ring onto `adds` when the inner cavity
 * leaves enough span for `lipWall` on both axes.
 */
export function addInnerLip(
  adds: Manifold[],
  params: {
    plateW: number;
    plateD: number;
    wallX: number;
    wallY: number;
    clearance: number;
    cornerRadius: number;
    z0: number;
    lipHeight: number;
    lipWall?: number;
    minSpan?: number;
    shape?: ProfileShape;
    angleDeg?: number;
  },
): void {
  if (params.lipHeight <= 0) return;
  const lipWall = params.lipWall ?? 1.6;
  const minSpan = params.minSpan ?? 1;
  const lipOuterW = params.plateW - 2 * (params.wallX + params.clearance);
  const lipOuterD = params.plateD - 2 * (params.wallY + params.clearance);
  if (lipOuterW <= lipWall * 2 + minSpan || lipOuterD <= lipWall * 2 + minSpan) return;
  const lipR = Math.max(0, params.cornerRadius - params.wallX - params.clearance);
  adds.push(
    extrudeProfileRing(
      params.plateW / 2,
      params.plateD / 2,
      lipOuterW,
      lipOuterD,
      lipOuterW - 2 * lipWall,
      lipOuterD - 2 * lipWall,
      lipR,
      Math.max(0, lipR - lipWall),
      params.z0,
      params.lipHeight,
      params.shape ?? "rounded",
      params.angleDeg ?? 0,
    ),
  );
}

export function addLidVentIfEnabled(
  model: EnclosureModel,
  cuts: Manifold[],
  cx: number,
  cy: number,
  availW: number,
  availD: number,
  thickness: number,
  mirrorY: boolean,
  defaultMaxLen: number = LID_VENT_DEFAULTS.maxSlotLenMm,
): void {
  if ((model.excludedElementIds ?? []).includes("vent_lid")) return;
  if (model.ventilation === "lid" || model.ventilation === "both") {
    const slotLen = Math.max(6, Math.min(model.lidVentLength ?? defaultMaxLen, availD));
    cuts.push(...makeLidVentCutters(model, cx, cy, availW, slotLen, thickness, mirrorY));
  }
}
