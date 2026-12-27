import type { Manifold } from "manifold-3d";
import { isSplitSnapLid, LID_VENT_DEFAULTS } from "../enclosureElements";
import { getScrewSpec, type EnclosureModel, type LidOptions, type WallSide } from "../enclosureTypes";
import { getClamshellSplitZ, getCylinderFlatSpec, getLidScrewPositions } from "../enclosureMetrics";
import {
  cylAt,
  diffAll,
  extrude2D,
  extrudeProfileRing,
  insertEntryChamfer,
  makeProfile2D,
  makeWallCutoutSolid,
  safeDelete,
  unionAll,
} from "../manifoldPrimitives";
import {
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidRibsIfEnabled,
  addLidVentIfEnabled,
  collectLidCutouts,
  collectLidStandoffs,
  getSplitRibPinPositions,
  LID,
  makeLidPlate,
} from "./lidHelpers";
import { addInnerLip } from "./lidSnapAndFinish";
import { collectLidButtonParts } from "../enclosureButtons";
import { getSplitLidPinPositions } from "./lidPockets";

export function addSplitRibPinHolesIfNeeded(
  model: EnclosureModel,
  cuts: Manifold[],
  plateW: number,
  plateD: number,
  thickness: number,
): void {
  if (
    !isSplitSnapLid(model) ||
    !model.lidRibs ||
    model.lidClosure === "snap" ||
    model.lidClosure === "hinge" ||
    thickness < 1.6
  ) {
    return;
  }
  for (const [px, py] of getSplitRibPinPositions(model, plateW, plateD)) {
    cuts.push(cylAt(px, py, thickness - 1.0, 1.0, 1.5, 20));
  }
}

function addClamshellLipOrPins(
  model: EnclosureModel,
  opts: LidOptions,
  topH: number,
  hasCavity: boolean,
  adds: Manifold[],
  cuts: Manifold[],
): void {
  const { width, depth, wallThickness } = model;
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const flat = getCylinderFlatSpec(model, true);
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const lipOuterW = width - 2 * (wallThickness + opts.clearance);
  const lipOuterD = depth - 2 * (wallThickness + opts.clearance);
  const minLip = LID.clamshellLipWallMm * 2 + LID.clamshellLipMinSpanMm;
  if (lipOuterW > minLip && lipOuterD > minLip) {
    if (hasCavity) {
      const bridgeH = Math.min(1.5, Math.max(0.4, topH - opts.thickness - 0.1));
      adds.push(
        extrudeProfileRing({
          cx: width / 2,
          cy: depth / 2,
          outerW: innerW + 0.2,
          outerD: innerD + 0.2,
          innerW: lipOuterW - 2 * LID.clamshellLipWallMm,
          innerD: lipOuterD - 2 * LID.clamshellLipWallMm,
          rOut: Math.max(0, r - wallThickness),
          rIn: Math.max(0, r - wallThickness - opts.clearance - LID.clamshellLipWallMm),
          z0: topH - bridgeH,
          height: bridgeH,
          shape,
          angleDeg,
          flat,
        }),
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
      flat,
    });
    return;
  }
  if (isSplitSnapLid(model) && opts.thickness >= 1.6) {
    for (const [px, py] of getSplitLidPinPositions(width, depth, wallThickness, wallThickness, opts.clearance, shape)) {
      cuts.push(cylAt(px, py, opts.thickness - 1.0, 0.85, 1.5, 20));
    }
  }
}

function addClamshellScrewBosses(
  model: EnclosureModel,
  opts: LidOptions,
  topH: number,
  adds: Manifold[],
  cuts: Manifold[],
): void {
  const innerW = model.width - 2 * model.wallThickness;
  const innerD = model.depth - 2 * model.wallThickness;
  if (!model.clamshellScrews || innerW <= 12 || innerD <= 12 || topH <= opts.thickness + 1) return;
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const bossH = topH - opts.thickness + 0.1;
  for (const [sx, sy] of getLidScrewPositions(model)) {
    const ly = model.depth - sy;
    adds.push(cylAt(sx, ly, opts.thickness - 0.1, spec.bossRadius, bossH));
    if (model.screwsInverted) {
      const pilotDepth = Math.min(12, topH - 0.6);
      if (pilotDepth > 0.4) {
        cuts.push(cylAt(sx, ly, topH - pilotDepth, spec.pilotRadius, pilotDepth + 1));
        if (model.heatSetInserts) cuts.push(insertEntryChamfer(sx, ly, topH, spec.pilotRadius));
      }
    } else {
      cuts.push(cylAt(sx, ly, -0.2, spec.throughRadius, topH + 1));
      cuts.push(cylAt(sx, ly, -0.2, spec.counterboreRadius, LID.screwCounterboreDepthMm));
    }
  }
}

function appendClamshellWallCutouts(model: EnclosureModel, splitZ: number, cuts: Manifold[]): void {
  const { width, depth, height, wallThickness } = model;
  for (const f of model.features) {
    if (f.kind !== "wall-cutout" || f.z + f.height / 2 <= splitZ - LID.clamshellCutoutOverlapZMm) continue;
    const lidWall: WallSide = f.wall === "front" ? "back" : f.wall === "back" ? "front" : f.wall;
    const lidPos = f.wall === "left" || f.wall === "right" ? depth - f.pos : f.pos;
    cuts.push(
      makeWallCutoutSolid({ ...f, wall: lidWall, pos: lidPos, z: height - f.z }, width, depth, wallThickness + 2),
    );
  }
}

export function buildClamshellLid(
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
  let shell = makeLidPlate(model, { w: width, d: depth, h: topH, r, shape, angleDeg, cx: width / 2, cy: depth / 2 });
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
      const flat = getCylinderFlatSpec(model, true);
      const cavity = extrude2D(
        makeProfile2D(innerW, innerD, Math.max(0, r - wallThickness), shape, angleDeg, flat),
        topH - opts.thickness + 1,
        opts.thickness,
        [width / 2, depth / 2],
      );
      shell = diffAll(shell, [cavity]);
    }
    addLidVentIfEnabled(model, cuts, {
      cx: width / 2,
      cy: depth / 2,
      availW: width - LID_VENT_DEFAULTS.widthMarginMm,
      availD: Math.max(0, depth - LID_VENT_DEFAULTS.depthMarginMm),
      thickness: opts.thickness,
      mirrorY: true,
    });
    addClamshellLipOrPins(model, opts, topH, hasCavity, adds, cuts);
    addClamshellScrewBosses(model, opts, topH, adds, cuts);
    appendClamshellWallCutouts(model, splitZ, cuts);
    cuts.push(
      ...collectLidCutouts(model, opts.thickness, opts.thickness + LID.clamshellCutOvertravelMm, true, skipText, adds),
    );
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    const geom = {
      plateW: width,
      plateD: depth,
      cx: width / 2,
      cy: depth / 2,
      thickness: opts.thickness,
      mirrorY: true,
    };
    addLidBorderIfEnabled(model, adds, cuts, geom);
    shell = unionAll(shell, adds);
    shell = diffAll(shell, cuts);
    // Add lid-button guide sleeves after subtracting the clamshell cavity so the cavity cut does not carve them away
    addLidRibsIfEnabled(model, buttonAdds, geom);
    addSplitRibPinHolesIfNeeded(model, buttonCuts, width, depth, opts.thickness);
    collectLidButtonParts(
      model,
      opts.thickness,
      opts.thickness + LID.clamshellCutOvertravelMm,
      true,
      buttonAdds,
      buttonCuts,
    );
    collectLidStandoffs(model, opts.thickness, true, buttonAdds, buttonCuts);
    if (buttonAdds.length > 0) shell = unionAll(shell, buttonAdds);
    if (buttonCuts.length > 0) shell = diffAll(shell, buttonCuts);
    return { solid: shell, volume: shell.volume() };
  } catch (err) {
    safeDelete(shell, ...adds, ...cuts, ...buttonAdds, ...buttonCuts);
    throw err;
  }
}
