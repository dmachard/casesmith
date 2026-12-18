import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "../enclosureButtons";
import { LID_VENT_DEFAULTS } from "../enclosureElements";
import {
  getFlushSlideMetrics,
  getOuterSlideMetrics,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  type EnclosureModel,
  type LidOptions,
} from "../enclosureTypes";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeWallRail,
  makeProfile2D,
  safeDelete,
  unionAll,
} from "../manifoldPrimitives";
import {
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidVentIfEnabled,
  collectLidCutouts,
  LID,
  makeLidPlate,
} from "./lidHelpers";

export function addSlideThumbNotchIfEnabled(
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

export function buildSlideLid(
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
      const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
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
