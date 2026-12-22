import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "./enclosureButtons";
import { applyLidStandoffs } from "./lid/lidHelpers";
import { isSplitSnapLid, LID_VENT_DEFAULTS } from "./enclosureElements";
import { getScrewSpec, type EnclosureModel, type LidOptions } from "./enclosureTypes";
import {
  getConsoleSlopeMetrics,
  getCylinderFlatSpec,
  getGasketGrooveMetrics,
  getInvertedLidBossHeight,
  getLidClearance,
  getLidScrewPositions,
  getMagnetMetrics,
  getSwivelMetrics,
  getThreadMetrics,
  isMagnetClosureActive,
} from "./enclosureMetrics";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeProfileRing,
  insertEntryChamfer,
  makeProfile2D,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";
import { makeHelicalThread } from "./helicalThread";

import {
  addCenteredLidVent,
  addInnerLip,
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidRibsIfEnabled,
  addLidSurfaceFinish,
  addLidVentIfEnabled,
  addSnapLatchesToLip,
  collectLidCutouts,
  finalizeLid,
  getSplitRibPinPositions,
  LID,
  makeLidPlate,
} from "./lid/lidHelpers";
import { addMagnetLidPockets, getSplitLidPinPositions } from "./lid/lidPockets";
import { buildHingeLid, buildHingePinExport } from "./lid/hingeLid";
export { buildHingePinExport };
import { buildSlideLid } from "./lid/slideLid";
import { buildClamshellLid, addSplitRibPinHolesIfNeeded } from "./lid/clamshellLid";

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
    addLidRibsIfEnabled(model, adds, R * 2, R * 2, width / 2, depth / 2, opts.thickness, true);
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

  const lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addCenteredLidVent(model, cuts, opts.thickness);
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
    addLidSurfaceFinish(model, adds, cuts, opts.thickness, skipText, { buttons: true, ribs: true });
    addSplitRibPinHolesIfNeeded(model, cuts, width, depth, opts.thickness);

    const built = finalizeLid(lid, adds, cuts);
    const solid = applyLidStandoffs(built.solid, model, opts.thickness, true);
    return { solid, volume: solid.volume() };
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
    if (!isSplitSnapLid(model)) {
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
    } else if (isSplitSnapLid(model) && opts.thickness >= 1.6) {
      for (const [px, py] of getSplitLidPinPositions(
        width,
        plateD,
        wallThickness,
        wallThickness / Math.cos(rad),
        opts.clearance,
        shape,
      )) {
        cuts.push(cylAt(px, py, opts.thickness - 1.0, 0.85, 1.5, 20));
      }
    }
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
    addLidRibsIfEnabled(model, adds, width, plateD, width / 2, plateD / 2, opts.thickness, true);
    addSplitRibPinHolesIfNeeded(model, cuts, width, plateD, opts.thickness);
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
  const lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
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
      const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
      const lidBossH = getInvertedLidBossHeight(model);
      const lidBossR = model.heatSetInserts ? spec.bossRadius : Math.max(spec.pilotRadius + 0.8, spec.bossRadius - 0.5);
      for (const [sx, sy] of getLidScrewPositions(model)) {
        const ly = depth - sy;
        if (model.screwsInverted) {
          if (lidBossH > 0) adds.push(cylAt(sx, ly, opts.thickness - 0.1, lidBossR, lidBossH + 0.1));
          const pilotDepth = Math.min(10, opts.thickness + lidBossH - 0.6);
          if (pilotDepth > 0.4) {
            cuts.push(cylAt(sx, ly, opts.thickness + lidBossH - pilotDepth, spec.pilotRadius, pilotDepth + 1));
            if (model.heatSetInserts) {
              cuts.push(insertEntryChamfer(sx, ly, opts.thickness + lidBossH, spec.pilotRadius));
            }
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
      addLidRibsIfEnabled(model, adds, width, depth, width / 2, depth / 2, opts.thickness, true);
      addSplitRibPinHolesIfNeeded(model, cuts, width, depth, opts.thickness);
    } else if (!isSplitSnapLid(model)) {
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
        flat: getCylinderFlatSpec(model, true),
      });
      if (model.lidClosure === "snap") {
        addSnapLatchesToLip(adds, cuts, {
          model,
          plateW: width,
          plateD: depth,
          wallX: wallThickness,
          clearance: opts.clearance,
          z0: opts.thickness,
          lipHeight: opts.lipHeight,
        });
      }
      if (isMagnetClosureActive(model)) {
        const { bossR, positions } = getMagnetMetrics(model);
        const cornerCuts = positions.map(([mx, my]) =>
          cylAt(mx, depth - my, opts.thickness - 0.1, bossR + opts.clearance, opts.lipHeight + 0.5, 24),
        );
        const lastLip = adds.pop();
        if (lastLip) {
          adds.push(diffAll(lastLip, cornerCuts));
        } else {
          for (const c of cornerCuts) c.delete();
        }
        addMagnetLidPockets(model, adds, cuts, opts.thickness);
      }
    } else if (isSplitSnapLid(model) && opts.thickness >= 1.6) {
      for (const [px, py] of getSplitLidPinPositions(
        width,
        depth,
        model.wallThickness,
        model.wallThickness,
        opts.clearance,
        shape,
      )) {
        cuts.push(cylAt(px, py, opts.thickness - 1.0, 0.85, 1.5, 20));
      }
    }
    if (model.lidClosure !== "screws") {
      addLidSurfaceFinish(model, adds, cuts, opts.thickness, skipText, {
        cutDepth: opts.thickness + opts.lipHeight + LID.cutOvertravelMm,
        buttons: true,
        ribs: true,
      });
    }

    const built = finalizeLid(lid, adds, cuts);
    const solid = applyLidStandoffs(built.solid, model, opts.thickness, true);
    return { solid, volume: solid.volume() };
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

/** Builds a standalone 3D-printable snap-fit lip ring laid flat on Z = 0 when `splitLid` is enabled. */
export function buildLidLipExport(
  model: EnclosureModel,
  options?: Partial<LidOptions>,
): { solid: Manifold; volume: number } {
  const { width, depth, wallThickness } = model;
  const lidT = Math.max(LID.minThicknessMm, options?.thickness ?? model.lidThickness ?? LID.defaultThicknessMm);
  const lipHeight = options?.lipHeight ?? LID.defaultLipHeightMm;
  const clearance = options?.clearance ?? getLidClearance(model);
  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const slope = getConsoleSlopeMetrics(model);
  const isSloped = slope.angleDeg > LID.minSlopeAngleDeg;
  const rad = (slope.angleDeg * Math.PI) / 180;
  const plateD = isSloped ? slope.slopeLen : depth;
  const wallY = isSloped ? wallThickness / Math.cos(rad) : wallThickness;
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  if (model.lidClosure === "snap" || model.lidClosure === "hinge") {
    addInnerLip(adds, {
      plateW: width,
      plateD,
      wallX: wallThickness,
      wallY,
      clearance,
      cornerRadius: r,
      z0: 0,
      lipHeight,
      shape,
      angleDeg: model.profileAngleDeg ?? 0,
    });
    if (model.lidClosure === "hinge") {
      // Open rear edge (y_lip near plateD, which maps to y_lid = 0) so the U-guide clears the rear hinge swing
      const rearCutD = wallY + clearance + 4;
      cuts.push(boxAt(width / 2, plateD - rearCutD / 2 + 0.5, -1, width + 2, rearCutD + 1, lipHeight + 2));
    } else if (!isSloped) {
      addSnapLatchesToLip(adds, cuts, {
        model,
        plateW: width,
        plateD,
        wallX: wallThickness,
        clearance,
        z0: 0,
        lipHeight,
      });
    }
    if (model.lidRibs) {
      addLidRibsIfEnabled(model, adds, width, plateD, width / 2, plateD / 2, 0, true, false, 0);
    }
    if (lidT >= 1.6) {
      for (const [px, py] of getSplitLidPinPositions(width, plateD, wallThickness, wallY, clearance, shape)) {
        const ly = plateD - py;
        adds.push(cylAt(px, ly, lipHeight - 0.1, 0.7, 0.9, 20));
      }
    }
  } else if (model.lidRibs) {
    const ribH = 2.0;
    addLidRibsIfEnabled(model, adds, width, plateD, width / 2, plateD / 2, 0, true, false, 0);
    if (lidT >= 1.6) {
      for (const [px, py] of getSplitRibPinPositions(model, width, plateD)) {
        const ly = plateD - py;
        adds.push(cylAt(px, ly, ribH - 0.1, 0.8, 0.9, 20));
      }
    }
  }
  const unioned = unionAll(adds[0]!, adds.slice(1));
  const solid = cuts.length > 0 ? diffAll(unioned, cuts) : unioned;
  return { solid, volume: solid.volume() };
}
