import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "./enclosureButtons";
import { LID_VENT_DEFAULTS, makeLidVentCutters } from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getFlushSlideMetrics,
  getGasketGrooveMetrics,
  getHingeMetrics,
  getInvertedLidBossHeight,
  getLidClearance,
  getLidScrewPositions,
  getOuterSlideMetrics,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  type EnclosureModel,
  type LidOptions,
  type ProfileShape,
  type WallSide,
} from "./enclosureTypes";
import { buildWallPattern2D } from "./wallPatterns";
import { getTextExclusionSize } from "./strokeFont";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeChamferedBase,
  extrudeProfileRing,
  extrudeWallRail,
  getApi,
  makeHelicalThread,
  makeProfile2D,
  makeTextCutters,
  makeWallCutoutSolid,
  safeDelete,
  unionAll,
  xCylAt,
} from "./manifoldPrimitives";

const LID = {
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

function addLidPatternIfEnabled(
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
  const margin = Math.max(wallThickness + 3, cornerRadius + 3);
  const availW = isCyl ? (Math.min(width, depth) / 2 - wallThickness - 3) * Math.SQRT2 : width - 2 * margin;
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
  const pat2d = buildWallPattern2D(availW, availD, model.lidPattern ?? "flutes", exclusions);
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

function addLidBorderIfEnabled(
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

function makeLidPlate(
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

function collectLidCutouts(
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
function addInnerLip(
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

function addLidVentIfEnabled(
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

function buildThreadLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const { R, clear, threadDepth, pitch, turns, neckH, neckR, halfRoot, halfCrest } = getThreadMetrics(model);
  let lid = makeLidPlate(model, R * 2, R * 2, opts.thickness, 0, "cylinder", 0, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      R * 2 - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, R * 2 - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    const skirtInnerR = neckR + clear;
    if (R > skirtInnerR + 0.6) {
      adds.push(
        extrudeProfileRing(
          width / 2,
          depth / 2,
          R * 2,
          R * 2,
          skirtInnerR * 2,
          skirtInnerR * 2,
          R,
          skirtInnerR,
          opts.thickness - 0.2,
          neckH,
          "cylinder",
          0,
        ),
      );
      const zStartLid = opts.thickness + neckH - 1.1 - turns * pitch;
      cuts.push(
        makeHelicalThread(
          width / 2,
          depth / 2,
          zStartLid,
          skirtInnerR - 0.15,
          threadDepth + clear * 1.5 + 0.15,
          pitch,
          turns,
          halfRoot + clear * 0.7,
          halfCrest + clear * 0.7,
        ),
      );
    }
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, R * 2, R * 2, width / 2, depth / 2, opts.thickness, true);
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function addSlideThumbNotchIfEnabled(
  model: EnclosureModel,
  cuts: Manifold[],
  plateW: number,
  plateD: number,
  thickness: number,
  mirrorY: boolean,
): void {
  if (!model.slideThumbNotch) return;
  const { width, depth } = model;
  const entry = getSlideEntryWall(model);
  const horiz = entry === "left" || entry === "right";
  const crossSpan = horiz ? plateD : plateW;
  const alongSpan = horiz ? plateW : plateD;
  const entryDist = model.slideLockScrew && getSlideStyle(model) === "inner" ? 13 : 6;
  if (crossSpan < 22 || alongSpan < entryDist + 8) return;
  const notchDepth = Math.min(0.9, thickness * 0.4);
  const gripSpan = Math.min(16, crossSpan - 12);
  const gripThick = 5.5;
  const nx = entry === "right" ? width - entryDist : entry === "left" ? entryDist : width / 2;
  const worldY = entry === "back" ? depth - entryDist : entry === "front" ? entryDist : depth / 2;
  const ny = mirrorY ? depth - worldY : worldY;
  const z0 = mirrorY ? -0.5 : thickness - notchDepth;
  cuts.push(
    extrude2D(makeProfile2D(horiz ? gripThick : gripSpan, horiz ? gripSpan : gripThick, 2.5), notchDepth + 0.5, z0, [
      nx,
      ny,
    ]),
  );
}

function buildFlushSlideLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const { skirtThick, dropH, ribOut, ribH, entry, horiz, entryInset, skirtLen } = getFlushSlideMetrics(model);

  let lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    if (horiz) {
      const cx = entry === "right" ? width - entryInset - skirtLen / 2 : entryInset + skirtLen / 2;
      for (const wallY of [0, depth]) {
        const sy = wallY === 0 ? skirtThick / 2 : depth - skirtThick / 2;
        const ry = wallY === 0 ? skirtThick + ribOut / 2 - 0.1 : depth - skirtThick - ribOut / 2 + 0.1;
        adds.push(boxAt(cx, sy, opts.thickness - 0.2, skirtLen, skirtThick, dropH + 0.2));
        adds.push(boxAt(cx, ry, opts.thickness + dropH - ribH, skirtLen, ribOut + 0.2, ribH));
      }
    } else {
      // mirrorY=true flips lid Y relative to box Y
      const cy = entry === "back" ? entryInset + skirtLen / 2 : depth - entryInset - skirtLen / 2;
      for (const wallX of [0, width]) {
        const sx = wallX === 0 ? skirtThick / 2 : width - skirtThick / 2;
        const rx = wallX === 0 ? skirtThick + ribOut / 2 - 0.1 : width - skirtThick - ribOut / 2 + 0.1;
        adds.push(boxAt(sx, cy, opts.thickness - 0.2, skirtThick, skirtLen, dropH + 0.2));
        adds.push(boxAt(rx, cy, opts.thickness + dropH - ribH, ribOut + 0.2, skirtLen, ribH));
      }
    }
    addSlideThumbNotchIfEnabled(model, cuts, width, depth, opts.thickness, true);
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildOuterSlideLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const { railOut, railH, railTopLand, clear, capPad, skirtDrop, horiz, railSpan } = getOuterSlideMetrics(model);

  let lid = makeLidPlate(
    model,
    width + 2 * capPad,
    depth + 2 * capPad,
    opts.thickness,
    r + capPad,
    shape,
    angleDeg,
    width / 2,
    depth / 2,
  );
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    // In lid local coords (flipped around X when closed): Y_lid = depth - Y_box
    // For horiz ("left"|"right"), rail walls are box Y=0 (lid Y=depth) and box Y=depth (lid Y=0)
    // For !horiz ("front"|"back"), rail walls are box X=0 and box X=width
    const axis = horiz ? "x" : "y";
    const centerAxis = horiz ? width / 2 : depth / 2;
    const farPos = horiz ? depth : width;
    // Far side (+out) and near side (-out) 45-deg hook rails matching box dovetails with `clear` gap
    adds.push(
      extrudeWallRail(
        [
          [clear, railH + clear],
          [railOut + clear, railTopLand + clear],
          [railOut + clear, 0],
          [capPad, 0],
          [capPad, skirtDrop],
          [clear, skirtDrop],
        ],
        railSpan,
        axis,
        centerAxis,
        farPos,
        opts.thickness,
      ),
      extrudeWallRail(
        [
          [-capPad, 0],
          [-(railOut + clear), 0],
          [-(railOut + clear), railTopLand + clear],
          [-clear, railH + clear],
          [-clear, skirtDrop],
          [-capPad, skirtDrop],
        ],
        railSpan,
        axis,
        centerAxis,
        0,
        opts.thickness,
      ),
    );
    addSlideThumbNotchIfEnabled(model, cuts, width, depth, opts.thickness, true);
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildSlideLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const style = getSlideStyle(model);
  if (style === "outer") return buildOuterSlideLid(model, opts, skipText);
  if (style === "flush") return buildFlushSlideLid(model, opts, skipText);
  const { width, depth, wallThickness } = model;
  const entry = getSlideEntryWall(model);
  const grooveInset = Math.min(LID.maxSlideGrooveInsetMm, wallThickness * 0.5);
  // Lateral play = fit clearance + 0.05 mm (0.25 mm at the default fit)
  const slideClear = opts.clearance + LID.slideExtraPlayMm;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const plateW =
    entry === "left" || entry === "right"
      ? width - wallThickness + grooveInset - slideClear
      : innerW + 2 * (grooveInset - slideClear);
  const plateD =
    entry === "front" || entry === "back"
      ? depth - wallThickness + grooveInset - slideClear
      : innerD + 2 * (grooveInset - slideClear);
  let cx = width / 2;
  let cy = depth / 2;
  if (entry === "right") cx = width - plateW / 2;
  else if (entry === "left") cx = plateW / 2;
  else if (entry === "back") cy = depth - plateD / 2;
  else cy = plateD / 2;

  const boxR = model.cornerRadius ?? 0;
  const edgeInset = wallThickness - grooveInset + slideClear;
  const slideR = boxR > 0 ? Math.max(LID.slideCornerRadiusMm, boxR - edgeInset) : 0;
  let lid = makeLidPlate(model, plateW, plateD, opts.thickness, slideR, "rounded", 0, cx, cy);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      cx,
      cy,
      plateW - LID.slideVentWidthMarginMm,
      Math.max(0, plateD - LID.slideVentDepthMarginMm),
      opts.thickness,
      false,
      LID.slideVentMaxLenMm,
    );
    if (model.slideLockScrew && !(model.excludedElementIds ?? []).includes("lid_slide_lock")) {
      const spec = getScrewSpec(model.screwSize);
      const [sx, sy] = getSlideLockScrewPos(model);
      cuts.push(cylAt(sx, sy, -1, spec.throughRadius, opts.thickness + LID.throughHolePadMm));
      const cbDepth = Math.min(LID.slideLockMaxCounterboreMm, opts.thickness * LID.slideLockCounterboreFactor);
      cuts.push(
        cylAt(sx, sy, opts.thickness - cbDepth, spec.counterboreRadius, cbDepth + LID.slideLockCounterborePadMm),
      );
    }
    addSlideThumbNotchIfEnabled(model, cuts, plateW, plateD, opts.thickness, false);
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, false, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, false);
    addLidBorderIfEnabled(model, adds, cuts, plateW, plateD, cx, cy, opts.thickness, false);
    // Flush entry-edge rim so all 4 box walls appear continuous when the sliding lid is closed
    const { topRail } = getSlideGrooveMetrics(model);
    const entryLipH = topRail + (opts.clearance + 0.1) / 2;
    const edgeMargin = Math.max(wallThickness, boxR);
    const lipSpanD = depth - 2 * edgeMargin - 2 * slideClear;
    const lipSpanW = width - 2 * edgeMargin - 2 * slideClear;
    if (entry === "right" && lipSpanD >= 6) {
      adds.push(boxAt(width - wallThickness / 2, cy, opts.thickness - 0.1, wallThickness, lipSpanD, entryLipH + 0.1));
    } else if (entry === "left" && lipSpanD >= 6) {
      adds.push(boxAt(wallThickness / 2, cy, opts.thickness - 0.1, wallThickness, lipSpanD, entryLipH + 0.1));
    } else if (entry === "back" && lipSpanW >= 6) {
      adds.push(boxAt(cx, depth - wallThickness / 2, opts.thickness - 0.1, lipSpanW, wallThickness, entryLipH + 0.1));
    } else if (entry === "front" && lipSpanW >= 6) {
      adds.push(boxAt(cx, wallThickness / 2, opts.thickness - 0.1, lipSpanW, wallThickness, entryLipH + 0.1));
    }
    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    if (boxR > 0) {
      const outerClip = extrude2D(
        makeProfile2D(width, depth, boxR, model.profileShape ?? "rounded", model.profileAngleDeg ?? 0),
        opts.thickness + entryLipH + 4,
        -1,
        [width / 2, depth / 2],
      );
      const clipped = lid.intersect(outerClip);
      outerClip.delete();
      lid.delete();
      lid = clipped;
    }
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildClamshellLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth, height, wallThickness } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const splitZ = getClamshellSplitZ(model);
  const topH = Math.max(opts.thickness + LID.clamshellMinTopPadMm, height - splitZ);
  let shell = makeLidPlate(model, width, depth, topH, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  const buttonAdds: Manifold[] = [];
  const buttonCuts: Manifold[] = [];
  try {
    const innerW = width - 2 * wallThickness;
    const innerD = depth - 2 * wallThickness;
    const hasCavity =
      innerW > LID.clamshellMinCavitySpanMm &&
      innerD > LID.clamshellMinCavitySpanMm &&
      topH > opts.thickness + LID.clamshellMinCavitySpanMm;
    if (hasCavity) {
      // Subtract the cavity before adding the mating lip bridge and screw bosses so it does not carve them away
      const cavity = extrude2D(
        makeProfile2D(innerW, innerD, Math.max(0, r - wallThickness), shape, angleDeg),
        topH - opts.thickness + 1,
        opts.thickness,
        [width / 2, depth / 2],
      );
      shell = diffAll(shell, [cavity]);
    }
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    const lipOuterW = width - 2 * (wallThickness + opts.clearance);
    const lipOuterD = depth - 2 * (wallThickness + opts.clearance);
    if (
      lipOuterW > LID.clamshellLipWallMm * 2 + LID.clamshellLipMinSpanMm &&
      lipOuterD > LID.clamshellLipWallMm * 2 + LID.clamshellLipMinSpanMm
    ) {
      if (hasCavity) {
        // Bridge the inner face of the outer wall to the inner lip inside the upper cavity so the lip is anchored
        const bridgeH = Math.min(1.5, Math.max(0.4, topH - opts.thickness - 0.1));
        const bridgeInnerW = lipOuterW - 2 * LID.clamshellLipWallMm;
        const bridgeInnerD = lipOuterD - 2 * LID.clamshellLipWallMm;
        const bridgeOuterR = Math.max(0, r - wallThickness);
        const bridgeInnerR = Math.max(0, r - wallThickness - opts.clearance - LID.clamshellLipWallMm);
        adds.push(
          extrudeProfileRing(
            width / 2,
            depth / 2,
            innerW + 0.2,
            innerD + 0.2,
            bridgeInnerW,
            bridgeInnerD,
            bridgeOuterR,
            bridgeInnerR,
            topH - bridgeH,
            bridgeH,
            shape,
            angleDeg,
          ),
        );
      }
      addInnerLip(adds, {
        plateW: width,
        plateD: depth,
        wallX: wallThickness,
        wallY: wallThickness,
        clearance: opts.clearance,
        cornerRadius: r,
        z0: topH - 0.05,
        lipHeight: LID.clamshellLipHeightMm + 0.05,
        lipWall: LID.clamshellLipWallMm,
        minSpan: LID.clamshellLipMinSpanMm,
        shape,
        angleDeg,
      });
    }
    if (model.clamshellScrews && innerW > 12 && innerD > 12 && topH > opts.thickness + 1) {
      const spec = getScrewSpec(model.screwSize);
      const bossH = topH - opts.thickness + 0.1;
      for (const [sx, sy] of getLidScrewPositions(model)) {
        const ly = depth - sy;
        adds.push(cylAt(sx, ly, opts.thickness - 0.1, spec.bossRadius, bossH));
        if (model.screwsInverted) {
          const pilotDepth = Math.min(12, topH - 0.6);
          if (pilotDepth > 0.4) cuts.push(cylAt(sx, ly, topH - pilotDepth, spec.pilotRadius, pilotDepth + 1));
        } else {
          cuts.push(cylAt(sx, ly, -0.2, spec.throughRadius, topH + 1));
          cuts.push(cylAt(sx, ly, -0.2, spec.counterboreRadius, LID.screwCounterboreDepthMm));
        }
      }
    }
    for (const f of model.features) {
      if (f.kind !== "wall-cutout") continue;
      if (f.z + f.height / 2 <= splitZ - LID.clamshellCutoutOverlapZMm) continue;
      const lidWall: WallSide = f.wall === "front" ? "back" : f.wall === "back" ? "front" : f.wall;
      const lidPos = f.wall === "left" || f.wall === "right" ? depth - f.pos : f.pos;
      const lidZ = height - f.z;
      cuts.push(makeWallCutoutSolid({ ...f, wall: lidWall, pos: lidPos, z: lidZ }, width, depth, wallThickness + 2));
    }
    cuts.push(
      ...collectLidCutouts(model, opts.thickness, opts.thickness + LID.clamshellCutOvertravelMm, true, skipText, adds),
    );
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    shell = unionAll(shell, adds);
    shell = diffAll(shell, cuts);
    // Add lid-button guide sleeves after subtracting the clamshell cavity so the cavity cut does not carve them away
    collectLidButtonParts(
      model,
      opts.thickness,
      opts.thickness + LID.clamshellCutOvertravelMm,
      true,
      buttonAdds,
      buttonCuts,
    );
    if (buttonAdds.length > 0) shell = unionAll(shell, buttonAdds);
    if (buttonCuts.length > 0) shell = diffAll(shell, buttonCuts);
    return { solid: shell, volume: shell.volume() };
  } catch (err) {
    safeDelete(shell, ...adds, ...cuts, ...buttonAdds, ...buttonCuts);
    throw err;
  }
}

function buildSwivelLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const { socketX, socketY, socketR } = getSwivelMetrics({ ...model, lidThickness: opts.thickness });

  let lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    const { mode, snapHeadR, detentX, detentY, detentR, detentH } = getSwivelMetrics({
      ...model,
      lidThickness: opts.thickness,
    });
    const clearance = getLidClearance(model);
    if (mode === "snap") {
      // Narrow neck at bottom (lz near opts.thickness) + wider top recess for split mushroom head
      cuts.push(cylAt(socketX, socketY, -0.5, socketR, opts.thickness + 1, 24));
      const recessH = Math.max(0.6, opts.thickness - 0.7);
      cuts.push(cylAt(socketX, socketY, -0.5, snapHeadR + clearance, recessH + 0.5, 24));
    } else {
      // M3 clearance pivot hole + top counterbore (lz=0 is top after Rx(180))
      const spec = getScrewSpec("M3");
      cuts.push(cylAt(socketX, socketY, -0.5, spec.throughRadius, opts.thickness + 1, 24));
      const cbDepth = Math.min(opts.thickness - 0.8, 1.4);
      if (cbDepth > 0.3) {
        cuts.push(cylAt(socketX, socketY, -0.5, spec.counterboreRadius, cbDepth + 0.5, 24));
      }
    }
    // Detent pocket on bottom face matching box front-right rim nub
    cuts.push(
      cylAt(detentX, depth - detentY, opts.thickness - (detentH + 0.2), detentR + clearance, detentH + 0.7, 16),
    );
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildHingeLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const { pegBaseR, pegTipR, pegLen, armThick, armGap, yOffset, barrelSpan, latchW, pivotZ, earR } =
    getHingeMetrics(model);

  let lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );
    const armHalfSpan = barrelSpan / 2 + armGap + armThick / 2;
    const bridgeLen = 2 + yOffset;
    for (const sign of [-1, 1] as const) {
      const armX = width / 2 + sign * armHalfSpan;
      // Flat bridge from lid back edge to pivot axis (z in [0, opts.thickness], flush top & bottom)
      adds.push(extrude2D(makeProfile2D(armThick, bridgeLen, 0.8), opts.thickness, 0, [armX, (2 - yOffset) / 2]));
      // Rounded ear centered at lid mid-plane so both top (z=0) and bottom (z=opts.thickness) sit flat
      adds.push(xCylAt(armX - armThick / 2, -yOffset, pivotZ, earR, earR, armThick, 24));
      // Short tapered snap-in peg along X centered at pivotZ (inside [0, opts.thickness])
      const pegStartX = armX - sign * (armThick / 2 - 0.2);
      adds.push(xCylAt(pegStartX, -yOffset, pivotZ, pegBaseR, pegTipR, sign === -1 ? pegLen : -pegLen, 20));
    }
    // Flush front thumb tab (z in [0, opts.thickness], no downward protrusion so lid prints flat face-up)
    adds.push(extrude2D(makeProfile2D(latchW, 3.8, 1.0), opts.thickness, 0, [width / 2, depth + 0.9]));

    addSlideThumbNotchIfEnabled(model, cuts, width, depth, opts.thickness, true);
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildSlopedLid(
  model: EnclosureModel,
  opts: LidOptions,
  slope: ReturnType<typeof getConsoleSlopeMetrics>,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, wallThickness } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const rad = (slope.angleDeg * Math.PI) / 180;
  const plateD = slope.slopeLen;
  let lid = extrude2D(makeProfile2D(width, plateD, r, shape, 0), opts.thickness, 0, [width / 2, plateD / 2]);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addInnerLip(adds, {
      plateW: width,
      plateD,
      wallX: wallThickness,
      wallY: wallThickness / Math.cos(rad),
      clearance: opts.clearance,
      cornerRadius: r,
      z0: opts.thickness,
      lipHeight: opts.lipHeight,
      shape,
    });
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      plateD / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, plateD - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      false,
    );
    cuts.push(
      ...collectLidCutouts(
        model,
        opts.thickness,
        opts.thickness + opts.lipHeight + LID.cutOvertravelMm,
        true,
        skipText,
        adds,
      ),
    );
    addLidBorderIfEnabled(model, adds, cuts, width, plateD, width / 2, plateD / 2, opts.thickness, true);
    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

function buildStandardLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth, wallThickness } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  let lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    // Compression rib pressing against the TPU/O-ring gasket (outdoor enclosure)
    const gasket = getGasketGrooveMetrics(wallThickness);
    if (model.gasketGroove && gasket.supported) {
      const { ridgeW, ridgeH, minInnerSpan } = gasket;
      const rInnerW = width - wallThickness - ridgeW;
      const rInnerD = depth - wallThickness - ridgeW;
      if (rInnerW > minInnerSpan && rInnerD > minInnerSpan) {
        adds.push(
          extrudeProfileRing(
            width / 2,
            depth / 2,
            width - wallThickness + ridgeW,
            depth - wallThickness + ridgeW,
            rInnerW,
            rInnerD,
            Math.max(0, r - (wallThickness - ridgeW) / 2),
            Math.max(0, r - (wallThickness + ridgeW) / 2),
            opts.thickness,
            ridgeH,
            shape,
            angleDeg,
          ),
        );
      }
    }

    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      depth / 2,
      width - LID_VENT_DEFAULTS.widthMarginMm,
      Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      opts.thickness,
      true,
    );

    if (model.lidClosure === "screws") {
      const spec = getScrewSpec(model.screwSize);
      const lidBossH = getInvertedLidBossHeight(model);
      const lidBossR = Math.max(spec.pilotRadius + 0.8, spec.bossRadius - 0.5);
      for (const [sx, sy] of getLidScrewPositions(model)) {
        const ly = depth - sy;
        if (model.screwsInverted) {
          if (lidBossH > 0) adds.push(cylAt(sx, ly, opts.thickness - 0.1, lidBossR, lidBossH + 0.1));
          const pilotDepth = Math.min(10, opts.thickness + lidBossH - 0.6);
          if (pilotDepth > 0.4) {
            cuts.push(cylAt(sx, ly, opts.thickness + lidBossH - pilotDepth, spec.pilotRadius, pilotDepth + 1));
          }
        } else {
          cuts.push(cylAt(sx, ly, -1, spec.throughRadius, opts.thickness + LID.throughHolePadMm));
          cuts.push(cylAt(sx, ly, -0.2, spec.counterboreRadius, LID.screwCounterboreDepthMm));
        }
      }
      cuts.push(
        ...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds),
      );
      addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
      addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
      collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);
      addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
      addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    } else {
      addInnerLip(adds, {
        plateW: width,
        plateD: depth,
        wallX: wallThickness,
        wallY: wallThickness,
        clearance: opts.clearance,
        cornerRadius: r,
        z0: opts.thickness,
        lipHeight: opts.lipHeight,
        shape,
        angleDeg,
      });
      cuts.push(
        ...collectLidCutouts(
          model,
          opts.thickness,
          opts.thickness + opts.lipHeight + LID.cutOvertravelMm,
          true,
          skipText,
          adds,
        ),
      );
      collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);
      addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
      addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    }

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

/** Builds the 3D lid solid (slide, clamshell, sloped console, or standard snap/screw lid) and its volume in mm³. */
export function buildLid(
  model: EnclosureModel,
  opts?: Partial<LidOptions>,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const resolvedOpts: LidOptions = {
    thickness: Math.max(LID.minThicknessMm, opts?.thickness ?? model.lidThickness ?? LID.defaultThicknessMm),
    lipHeight: opts?.lipHeight ?? LID.defaultLipHeightMm,
    clearance: opts?.clearance ?? getLidClearance(model),
  };
  const skipText = Boolean(buildOpts?.skipText);

  if (model.lidClosure === "slide") return buildSlideLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "clamshell") return buildClamshellLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "hinge") return buildHingeLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "swivel") return buildSwivelLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "thread") return buildThreadLid(model, resolvedOpts, skipText);
  const slope = getConsoleSlopeMetrics(model);
  if (slope.angleDeg > LID.minSlopeAngleDeg) return buildSlopedLid(model, resolvedOpts, slope, skipText);
  return buildStandardLid(model, resolvedOpts, skipText);
}
