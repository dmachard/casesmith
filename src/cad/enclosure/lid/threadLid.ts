import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "../enclosureButtons";
import { LID_VENT_DEFAULTS } from "../enclosureElements";
import { getThreadMetrics } from "../enclosureMetrics";
import type { EnclosureModel, LidOptions } from "../enclosureTypes";
import { makeHelicalThread } from "../helicalThread";
import { diffAll, extrudeProfileRing, safeDelete, unionAll } from "../manifoldPrimitives";
import { addSplitRibPinHolesIfNeeded } from "./clamshellLid";
import {
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidRibsIfEnabled,
  addLidVentIfEnabled,
  applyLidStandoffs,
  collectLidCutouts,
  LID,
  makeLidPlate,
} from "./lidHelpers";

export function buildThreadLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth } = model;
  const { R, clear, threadDepth, pitch, turns, neckH, neckR, halfRoot, halfCrest } = getThreadMetrics(model);
  let lid = makeLidPlate(model, {
    w: R * 2,
    d: R * 2,
    h: opts.thickness,
    r: 0,
    shape: "cylinder",
    angleDeg: 0,
    cx: width / 2,
    cy: depth / 2,
  });
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(model, cuts, {
      cx: width / 2,
      cy: depth / 2,
      availW: R * 2 - LID_VENT_DEFAULTS.widthMarginMm,
      availD: Math.max(0, R * 2 - LID_VENT_DEFAULTS.depthMarginMm),
      thickness: opts.thickness,
      mirrorY: true,
    });
    const skirtInnerR = neckR + clear;
    if (R > skirtInnerR + 0.6) {
      adds.push(
        extrudeProfileRing({
          cx: width / 2,
          cy: depth / 2,
          outerW: R * 2,
          outerD: R * 2,
          innerW: skirtInnerR * 2,
          innerD: skirtInnerR * 2,
          rOut: R,
          rIn: skirtInnerR,
          z0: opts.thickness - 0.2,
          height: neckH,
          shape: "cylinder",
          angleDeg: 0,
        }),
      );
      const zStartLid = opts.thickness + neckH - 1.1 - turns * pitch;
      cuts.push(
        makeHelicalThread({
          cx: width / 2,
          cy: depth / 2,
          zStart: zStartLid,
          rRoot: skirtInnerR - 0.15,
          depth: threadDepth + clear * 1.5 + 0.15,
          pitch,
          turns,
          halfRoot: halfRoot + clear * 0.7,
          halfCrest: halfCrest + clear * 0.7,
        }),
      );
    }
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    const geom = {
      plateW: R * 2,
      plateD: R * 2,
      cx: width / 2,
      cy: depth / 2,
      thickness: opts.thickness,
      mirrorY: true,
    };
    addLidBorderIfEnabled(model, adds, cuts, geom);
    addLidRibsIfEnabled(model, adds, geom);
    addSplitRibPinHolesIfNeeded(model, cuts, R * 2, R * 2, opts.thickness);
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    lid = applyLidStandoffs(lid, model, opts.thickness, true);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}
