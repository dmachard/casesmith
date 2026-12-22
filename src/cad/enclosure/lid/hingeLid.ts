import type { Manifold } from "manifold-3d";
import { collectLidButtonParts } from "../enclosureButtons";
import { applyLidStandoffs } from "./lidHelpers";
import { isSplitSnapLid } from "../enclosureElements";
import { type EnclosureModel, type LidOptions, type ProfileShape } from "../enclosureTypes";
import { getHingeMetrics, getHingePositions, hasPinHinge } from "../hingeMetrics";
import { addMagnetLidPockets, getSplitLidPinPositions } from "./lidPockets";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  makeProfile2D,
  rotateAndTranslate,
  safeDelete,
  unionAll,
  xCylAt,
} from "../manifoldPrimitives";
import { addCenteredLidVent, addLidSurfaceFinish, finalizeLid, LID, makeLidPlate } from "./lidHelpers";
import { addSlideThumbNotchIfEnabled } from "./slideLid";

export function buildHingeLid(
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

  const lid = makeLidPlate(model, width, depth, opts.thickness, r, shape, angleDeg, width / 2, depth / 2);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    addCenteredLidVent(model, cuts, opts.thickness);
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
      const tabOuter = rotateAndTranslate(tabRaw, [-90, 0, 0], [width / 2, tabY0, tabH / 2]);
      const winZ0 = opts.thickness + latchTopOffsetZ - 0.35;
      const winH = latchCatchH + latchCatchD + 0.7;
      const winRaw = extrude2D(
        makeProfile2D(latchCatchW + 0.8, winH, latchRadius(0.8), latchShape),
        latchTabT + 0.8,
        0,
      );
      const winCut = rotateAndTranslate(winRaw, [-90, 0, 0], [width / 2, tabY0 - 0.4, winZ0 + winH / 2]);
      adds.push(diffAll(tabOuter, [winCut]));
    } else {
      // Flush front thumb tab (z in [0, opts.thickness], no downward protrusion so lid prints flat face-up)
      adds.push(extrude2D(makeProfile2D(latchW, 3.8, 1.0), opts.thickness, 0, [width / 2, depth + 0.9]));
    }
    addMagnetLidPockets(model, adds, cuts, opts.thickness);

    addSlideThumbNotchIfEnabled(model, cuts, width, depth, opts.thickness, true);
    addLidSurfaceFinish(model, adds, cuts, opts.thickness, skipText, { ribs: true });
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

    const built = finalizeLid(lid, adds, cuts);
    const solid = applyLidStandoffs(built.solid, model, opts.thickness, true);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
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
