import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "./enclosureButtons";
import { isSplitSnapLid, LID_VENT_DEFAULTS } from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getCylinderFlatSpec,
  getGasketGrooveMetrics,
  getHingeMetrics,
  getHingePositions,
  hasPinHinge,
  getInvertedLidBossHeight,
  getLidClearance,
  getLidScrewPositions,
  getMagnetMetrics,
  getScrewSpec,
  getSwivelMetrics,
  getThreadMetrics,
  isMagnetClosureActive,
  type EnclosureModel,
  type LidOptions,
  type ProfileShape,
  type WallSide,
} from "./enclosureTypes";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  extrudeProfileRing,
  insertEntryChamfer,
  makeHelicalThread,
  makeProfile2D,
  makeWallCutoutSolid,
  safeDelete,
  unionAll,
  xCylAt,
} from "./manifoldPrimitives";

import {
  addInnerLip,
  addLidBorderIfEnabled,
  addLidPatternIfEnabled,
  addLidRibsIfEnabled,
  addLidVentIfEnabled,
  addSnapLatchesToLip,
  collectLidCutouts,
  getSplitRibPinPositions,
  LID,
  makeLidPlate,
} from "./lid/lidHelpers";
import { addSlideThumbNotchIfEnabled, buildSlideLid } from "./lid/slideLid";

function addSplitRibPinHolesIfNeeded(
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
  )
    return;
  for (const [px, py] of getSplitRibPinPositions(model, plateW, plateD)) {
    cuts.push(cylAt(px, py, thickness - 1.0, 1.0, 1.5, 20));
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
    addLidRibsIfEnabled(model, adds, R * 2, R * 2, width / 2, depth / 2, opts.thickness, true);
    addSplitRibPinHolesIfNeeded(model, cuts, R * 2, R * 2, opts.thickness);
    collectLidButtonParts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, adds, cuts);

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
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
    if (model.clamshellScrews && innerW > 12 && innerD > 12 && topH > opts.thickness + 1) {
      const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
      const bossH = topH - opts.thickness + 0.1;
      for (const [sx, sy] of getLidScrewPositions(model)) {
        const ly = depth - sy;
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
    addLidRibsIfEnabled(model, buttonAdds, width, depth, width / 2, depth / 2, opts.thickness, true);
    addSplitRibPinHolesIfNeeded(model, buttonCuts, width, depth, opts.thickness);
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
    addLidRibsIfEnabled(model, adds, width, depth, width / 2, depth / 2, opts.thickness, true);
    addSplitRibPinHolesIfNeeded(model, cuts, width, depth, opts.thickness);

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
  const {
    hingeStyle,
    hingeLatchStyle,
    hingeLatchEdge,
    barrelR,
    pinHoleR,
    clipPinR,
    clipArmW,
    pegBaseR,
    pegTipR,
    pegLen,
    armThick,
    armGap,
    yOffset,
    latchW,
    latchCatchW,
    latchCatchD,
    latchCatchH,
    latchTopOffsetZ,
    latchTabT,
    latchTabW,
    latchTabDrop,
    latchPocketW,
    latchPocketD,
    latchPocketWall,
    pivotZ,
    earR,
  } = getHingeMetrics(model);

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
    const bridgeLen = 2 + yOffset;
    if (hingeStyle === "clip") {
      // Match outer ear radius to C-cradle barrelR for a continuous, uniform cylinder silhouette
      const bracketEarR = barrelR;
      const chamfer = 0.35;
      for (const { cx, barrelSpan } of getHingePositions(model)) {
        const armHalfSpan = barrelSpan / 2 + armGap + clipArmW / 2;
        for (const sign of [-1, 1] as const) {
          const armX = cx + sign * armHalfSpan;
          const xStart = armX - clipArmW / 2;
          const xEnd = armX + clipArmW / 2;
          adds.push(extrude2D(makeProfile2D(clipArmW, bridgeLen, 0.8), opts.thickness, 0, [armX, (2 - yOffset) / 2]));
          // Chamfered outer end on each bracket ear for a clean finished look
          if (sign === -1) {
            adds.push(
              xCylAt(xStart, -yOffset, pivotZ, bracketEarR - chamfer, bracketEarR, chamfer, 32),
              xCylAt(xStart + chamfer, -yOffset, pivotZ, bracketEarR, bracketEarR, clipArmW - chamfer, 32),
            );
          } else {
            adds.push(
              xCylAt(xStart, -yOffset, pivotZ, bracketEarR, bracketEarR, clipArmW - chamfer, 32),
              xCylAt(xEnd - chamfer, -yOffset, pivotZ, bracketEarR, bracketEarR - chamfer, chamfer, 32),
            );
          }
        }
        // Integral cylindrical bar running between the 2 brackets; snaps into the box C-cradle
        const barLen = barrelSpan + 2 * (armGap + 0.4);
        adds.push(xCylAt(cx - barLen / 2, -yOffset, pivotZ, clipPinR, clipPinR, barLen, 28));
      }
    } else if (hingeStyle === "pin") {
      for (const { cx, barrelSpan } of getHingePositions(model)) {
        // Center knuckle fitting between the 2 outer base knuckles with armGap clearance on each side
        adds.push(extrude2D(makeProfile2D(barrelSpan, bridgeLen, 0.8), opts.thickness, 0, [cx, (2 - yOffset) / 2]));
        adds.push(xCylAt(cx - barrelSpan / 2, -yOffset, pivotZ, barrelR, barrelR, barrelSpan, 24));
        cuts.push(xCylAt(cx - barrelSpan / 2 - 0.2, -yOffset, pivotZ, pinHoleR, pinHoleR, barrelSpan + 0.4, 24));
      }
    } else {
      for (const { cx, barrelSpan } of getHingePositions(model)) {
        const armHalfSpan = barrelSpan / 2 + armGap + armThick / 2;
        for (const sign of [-1, 1] as const) {
          const armX = cx + sign * armHalfSpan;
          // Flat bridge from lid back edge to pivot axis (z in [0, opts.thickness], flush top & bottom)
          adds.push(extrude2D(makeProfile2D(armThick, bridgeLen, 0.8), opts.thickness, 0, [armX, (2 - yOffset) / 2]));
          // Rounded ear centered at lid mid-plane so both top (z=0) and bottom (z=opts.thickness) sit flat
          adds.push(xCylAt(armX - armThick / 2, -yOffset, pivotZ, earR, earR, armThick, 24));
          // Short tapered snap-in peg along X centered at pivotZ (inside [0, opts.thickness])
          const pegStartX = armX - sign * (armThick / 2 - 0.2);
          adds.push(xCylAt(pegStartX, -yOffset, pivotZ, pegBaseR, pegTipR, sign === -1 ? pegLen : -pegLen, 20));
        }
      }
    }
    const latchShape: ProfileShape = hingeLatchEdge === "chamfer" ? "octagon" : "rounded";
    const latchRadius = (rVal: number) => (hingeLatchEdge === "square" ? 0 : rVal);
    if (model.hingeLatch && hingeLatchStyle === "pocket") {
      // Protective outer latch block on the lid edge + inner flexible tongue dropping into the box pocket
      const gapY = 0.3;
      const blockW = latchPocketW;
      const blockD = latchPocketD;
      const blockH = opts.thickness + latchTopOffsetZ - 0.35; // stops cleanly above box pocket top
      // Top bridge tying the latch block into the lid front edge (strictly inside [0, opts.thickness] to clear box rim)
      adds.push(
        extrude2D(makeProfile2D(blockW, blockD + 0.5, latchRadius(1.0), latchShape), opts.thickness, 0, [
          width / 2,
          depth - 0.5 + (blockD + 0.5) / 2,
        ]),
      );
      // Subtract the recess ONLY from the outer housing block so the inner spring tongue stays solidly attached
      const cavityW = Math.max(2, blockW - 2 * latchPocketWall);
      const cavityD = Math.max(1.2, blockD - latchPocketWall - gapY);
      const housingRaw = extrude2D(makeProfile2D(blockW, blockD - gapY, latchRadius(1.0), latchShape), blockH, 0, [
        width / 2,
        depth + gapY + (blockD - gapY) / 2,
      ]);
      const cavityCut = extrude2D(makeProfile2D(cavityW, cavityD, latchRadius(0.6), latchShape), blockH, 0.8, [
        width / 2,
        depth + gapY + cavityD / 2,
      ]);
      adds.push(diffAll(housingRaw, [cavityCut]));
      // Flexible spring tongue rooted solidly in the block roof (z_lid = 0) and descending into the box socket
      const tongueW = Math.max(2, cavityW - 1.2);
      const tongueT = 1.2;
      const tongueY = depth + gapY + tongueT / 2 + 0.15;
      const tongueTotalH = opts.thickness + latchTopOffsetZ + 3.0;
      adds.push(boxAt(width / 2, tongueY, 0, tongueW, tongueT, tongueTotalH));
      // Small outward snap nib near the tongue tip
      adds.push(
        boxAt(width / 2, depth + gapY + tongueT + 0.25, opts.thickness + latchTopOffsetZ + 1.4, tongueW, 0.5, 1.1),
      );
    } else if (model.hingeLatch) {
      // Cantilever front latch tab with window catching over the box's 45° front ramp
      const gapY = 0.35;
      const tabY0 = depth + gapY;
      const bridgeDepth = gapY + latchTabT + 0.5;
      const tabH = opts.thickness + latchTabDrop;
      // Top bridge tying the latch tab into the lid front edge
      adds.push(
        extrude2D(makeProfile2D(latchTabW, bridgeDepth, latchRadius(0.8), latchShape), opts.thickness, 0, [
          width / 2,
          depth - 0.5 + bridgeDepth / 2,
        ]),
      );
      // Vertical frame facing outward (rotateX(-90°): local Z -> +Y, local Y -> -Z)
      const tabRaw = extrude2D(makeProfile2D(latchTabW, tabH, latchRadius(2.0), latchShape), latchTabT, 0);
      const tabOuter = tabRaw.rotate([-90, 0, 0]).translate([width / 2, tabY0, tabH / 2]);
      tabRaw.delete();
      const winZ0 = opts.thickness + latchTopOffsetZ - 0.35;
      const winH = latchCatchH + latchCatchD + 0.7;
      const winRaw = extrude2D(
        makeProfile2D(latchCatchW + 0.8, winH, latchRadius(0.8), latchShape),
        latchTabT + 0.8,
        0,
      );
      const winCut = winRaw.rotate([-90, 0, 0]).translate([width / 2, tabY0 - 0.4, winZ0 + winH / 2]);
      winRaw.delete();
      adds.push(diffAll(tabOuter, [winCut]));
    } else {
      // Flush front thumb tab (z in [0, opts.thickness], no downward protrusion so lid prints flat face-up)
      adds.push(extrude2D(makeProfile2D(latchW, 3.8, 1.0), opts.thickness, 0, [width / 2, depth + 0.9]));
    }
    addMagnetLidPockets(model, adds, cuts, opts.thickness);

    addSlideThumbNotchIfEnabled(model, cuts, width, depth, opts.thickness, true);
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + LID.cutOvertravelMm, true, skipText, adds));
    addLidPatternIfEnabled(model, adds, cuts, opts.thickness, true);
    addLidBorderIfEnabled(model, adds, cuts, width, depth, width / 2, depth / 2, opts.thickness, true);
    addLidRibsIfEnabled(model, adds, width, depth, width / 2, depth / 2, opts.thickness, true);
    if (isSplitSnapLid(model) && opts.thickness >= 1.6) {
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

function addMagnetLidPockets(model: EnclosureModel, adds: Manifold[], cuts: Manifold[], thickness: number): void {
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
      addLidRibsIfEnabled(model, adds, width, depth, width / 2, depth / 2, opts.thickness, true);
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

/**
 * Builds printable hinge pin(s) laid flat on Z = 0 for external pin/knuckle hinges.
 * Each pin has a small stop head on one end, a tapered lead-in chamfer on the other,
 * and a tiny bottom flat for reliable FDM bed adhesion.
 */
export function buildHingePinExport(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  if (!hasPinHinge(model)) return null;
  const { pinR, pinKnuckleW, armGap } = getHingeMetrics(model);
  const headR = Math.round((pinR + 0.6) * 100) / 100;
  const headLen = 1.2;
  const chamferLen = 0.8;
  const flatCut = 0.1;
  const positions = getHingePositions(model);
  const spacingY = headR * 2 + 4.0;
  const pins: Manifold[] = [];
  const cuts: Manifold[] = [];

  for (let i = 0; i < positions.length; i++) {
    const { barrelSpan } = positions[i]!;
    const shaftLen = Math.round((barrelSpan + 2 * (armGap + pinKnuckleW) + 0.8) * 100) / 100;
    const y = i * spacingY;
    // Place shaft axis at z = pinR - flatCut so both shaft and stop head rest flat on Z = 0 (support-free FDM print)
    const zCenter = pinR - flatCut;
    const head = xCylAt(0, y, zCenter, headR, headR, headLen, 24);
    const shaft = xCylAt(headLen, y, zCenter, pinR, pinR, shaftLen - chamferLen, 24);
    const tip = xCylAt(headLen + shaftLen - chamferLen, y, zCenter, pinR, Math.max(0.3, pinR * 0.72), chamferLen, 24);
    pins.push(head, shaft, tip);
  }
  const totalMaxLen = Math.max(...positions.map((p) => headLen + p.barrelSpan + 2 * (armGap + pinKnuckleW) + 2.0));
  const merged = unionAll(pins[0]!, pins.slice(1));
  // Clip bottom below Z = 0 so the entire pin (shaft + stop head) sits flush on the build plate
  cuts.push(
    boxAt(
      totalMaxLen / 2,
      ((positions.length - 1) * spacingY) / 2,
      -2.0,
      totalMaxLen + 4,
      positions.length * spacingY + headR * 4 + 4,
      2.0,
    ),
  );
  const solid = diffAll(merged, cuts);
  return { solid, volume: solid.volume() };
}
