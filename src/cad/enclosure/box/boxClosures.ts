import type { EnclosureBuildCtx } from "../enclosure";
import {
  getEffectiveFloorThickness,
  getFlushSlideMetrics,
  getHingeMetrics,
  getHingePositions,
  getMagnetMetrics,
  getOuterSlideMetrics,
  getScrewSpec,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  isMagnetClosureActive,
} from "../enclosureTypes";
import {
  boxAt,
  cylAt,
  insertEntryChamfer,
  diffAll,
  extrudeProfileRing,
  extrudeWallRail,
  getApi,
  makeHelicalThread,
  unionAll,
  xCylAt,
} from "../manifoldPrimitives";

export function addHingeParts(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, adds, cuts } = ctx;
  if (!(model.hollow && model.lidClosure === "hinge" && !isSloped && model.width >= 24)) return;
  const { width, depth, wallThickness } = model;
  const { barrelR, pinR, yOffset, latchW, pivotZ } = getHingeMetrics(model);
  const cy = depth + yOffset;
  const barrelZ = effectiveHeight + pivotZ;
  const bridgeD = yOffset + wallThickness * 0.5;
  const bridgeH = Math.max(1.0, barrelR - pivotZ);
  const socketDepth = 4.5;

  for (const { cx, barrelSpan } of getHingePositions(model)) {
    const barrel = xCylAt(cx - barrelSpan / 2, cy, barrelZ, barrelR, barrelR, barrelSpan, 24);
    const bridge = boxAt(
      cx,
      depth - wallThickness * 0.5 + bridgeD / 2,
      effectiveHeight - bridgeH,
      barrelSpan,
      bridgeD,
      bridgeH,
    );
    adds.push(barrel, bridge);
    if (model.hingeStop) {
      const stopAngle = Math.max(85, Math.min(145, model.hingeStopAngle ?? 95));
      const rad = (stopAngle * Math.PI) / 180;
      const s = yOffset + 2.0;
      const dY = -s * Math.cos(rad) + pivotZ * Math.sin(rad);
      const dZ = s * Math.sin(rad) + pivotZ * Math.cos(rad);
      const stopW = Math.max(6, barrelSpan * 0.5);
      const stopDepth = 1.6;
      const stopFrontY = cy + Math.max(pivotZ + 0.35, dY + 0.15);
      const stopTopZ = barrelZ + Math.max(1.2, dZ + 0.6);
      const stopH = Math.max(bridgeH + 1.0, stopTopZ - (effectiveHeight - bridgeH));
      const baseLen = stopFrontY - cy + stopDepth;
      adds.push(
        boxAt(cx, cy + baseLen / 2, effectiveHeight - bridgeH, stopW, baseLen, bridgeH),
        boxAt(cx, stopFrontY + stopDepth / 2, effectiveHeight - bridgeH, stopW, stopDepth, stopH),
      );
    }

    const xLeft = cx - barrelSpan / 2 - 0.5;
    const xRight = cx + barrelSpan / 2 + 0.5 - socketDepth;
    // Conical lead-in chamfers on both barrel ends for easy snap-in assembly
    cuts.push(
      xCylAt(xLeft, cy, barrelZ, pinR, pinR, socketDepth, 20),
      xCylAt(xRight, cy, barrelZ, pinR, pinR, socketDepth, 20),
      xCylAt(cx - barrelSpan / 2 - 0.1, cy, barrelZ, pinR + 0.6, pinR, 1.2, 20),
      xCylAt(cx + barrelSpan / 2 - 1.1, cy, barrelZ, pinR, pinR + 0.6, 1.2, 20),
    );
  }
  cuts.push(boxAt(width / 2, 0.35, effectiveHeight - 1.4, latchW + 1.6, 1.0, 1.4));
}

export function addSwivelParts(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, adds, cuts } = ctx;
  if (!(model.hollow && model.lidClosure === "swivel" && !isSloped && model.width >= 20 && model.depth >= 20)) return;
  const { mode, px, py, bossR, pinR, pinH, snapHeadR, detentX, detentY, detentR, detentH } = getSwivelMetrics(model);
  const bossH = effectiveHeight - model.floorThickness;
  if (mode === "snap" && bossH > 1.5) {
    const slotDepth = Math.min(4.0, Math.max(1.2, bossH - 1.5));
    const reliefR = pinR + 0.6;
    const headH = 0.65;
    let boss = cylAt(px, py, model.floorThickness, bossR, bossH, 24);
    const pocket = cylAt(px, py, effectiveHeight - slotDepth, reliefR, slotDepth + 0.5, 24);
    const stem = cylAt(px, py, effectiveHeight - slotDepth - 0.5, pinR, slotDepth + 0.5 + pinH - headH + 0.05, 24);
    const rawHead = getApi().Manifold.cylinder(headH, snapHeadR, pinR * 0.85, 24, false);
    const head = rawHead.translate([px, py, effectiveHeight + pinH - headH]);
    rawHead.delete();
    const slot = boxAt(px, py, effectiveHeight - slotDepth, 0.9, reliefR * 2 + 0.4, slotDepth + pinH + 0.6);
    boss = diffAll(boss, [pocket]);
    boss = unionAll(boss, [stem, head]);
    boss = diffAll(boss, [slot]);
    adds.push(boss);
  } else {
    if (bossH > 1) {
      adds.push(cylAt(px, py, model.floorThickness, bossR, bossH, 24));
    }
    if (mode === "snap") {
      adds.push(cylAt(px, py, effectiveHeight - 0.2, pinR, pinH + 0.2, 24));
      adds.push(cylAt(px, py, effectiveHeight + pinH - 0.55, snapHeadR, 0.55, 24));
      cuts.push(boxAt(px, py, effectiveHeight + 0.1, 0.9, snapHeadR * 2 + 0.6, pinH + 0.8));
    } else {
      const spec = getScrewSpec("M3", model.heatSetInserts);
      const holeDepth = Math.max(1, Math.min(9, bossH - 1));
      cuts.push(cylAt(px, py, effectiveHeight - holeDepth, spec.pilotRadius, holeDepth + 0.5, 20));
      if (model.heatSetInserts) cuts.push(insertEntryChamfer(px, py, effectiveHeight, spec.pilotRadius));
    }
  }
  // Small closure detent nub on opposite front-right wall rim
  adds.push(cylAt(detentX, detentY, effectiveHeight - 0.1, detentR, detentH + 0.1, 16));
}

export function addThreadNeck(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds } = ctx;
  const { width, depth } = model;
  if (!(model.hollow && model.lidClosure === "thread" && model.profileShape === "cylinder" && effectiveHeight >= 16)) {
    return;
  }
  const { threadDepth, pitch, turns, neckH, neckR, neckInnerR, halfRoot, halfCrest } = getThreadMetrics(model);
  if (neckInnerR < 4 || neckR <= neckInnerR + 0.8) return;
  const cx = width / 2;
  const cy = depth / 2;
  adds.push(
    extrudeProfileRing(
      cx,
      cy,
      neckR * 2,
      neckR * 2,
      neckInnerR * 2,
      neckInnerR * 2,
      neckR,
      neckInnerR,
      effectiveHeight - neckH - 0.5,
      neckH + 0.5,
      "cylinder",
      0,
    ),
    makeHelicalThread(
      cx,
      cy,
      effectiveHeight - neckH + 1.1,
      neckR - 0.15,
      threadDepth + 0.15,
      pitch,
      turns,
      halfRoot,
      halfCrest,
    ),
  );
}

export function addSlideGroove(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!(model.lidClosure === "slide" && innerW > 6 && innerD > 6 && innerH > 5)) return;

  const slideStyle = getSlideStyle(model);
  if (slideStyle === "flush") {
    const { clear, skirtThick, dropH, ribOut, ribH, entry, horiz, pocketLen } = getFlushSlideMetrics(model);
    const pocketD = skirtThick + clear;
    const grooveD = pocketD + ribOut + 0.08;
    const grooveH = ribH + clear;
    if (horiz) {
      const len = pocketLen + 1;
      const cx = entry === "right" ? width - (pocketLen - 1) / 2 : (pocketLen - 1) / 2;
      for (const wallY of [0, depth]) {
        const py = wallY === 0 ? (pocketD - 0.5) / 2 : depth - (pocketD - 0.5) / 2;
        const gy = wallY === 0 ? (grooveD - 0.5) / 2 : depth - (grooveD - 0.5) / 2;
        cuts.push(boxAt(cx, py, effectiveHeight - dropH - clear, len, pocketD + 0.5, dropH + clear + 0.6));
        cuts.push(boxAt(cx, gy, effectiveHeight - dropH - clear, len, grooveD + 0.5, grooveH));
      }
    } else {
      const len = pocketLen + 1;
      const cy = entry === "back" ? depth - (pocketLen - 1) / 2 : (pocketLen - 1) / 2;
      for (const wallX of [0, width]) {
        const px = wallX === 0 ? (pocketD - 0.5) / 2 : width - (pocketD - 0.5) / 2;
        const gx = wallX === 0 ? (grooveD - 0.5) / 2 : width - (grooveD - 0.5) / 2;
        cuts.push(boxAt(px, cy, effectiveHeight - dropH - clear, pocketD + 0.5, len, dropH + clear + 0.6));
        cuts.push(boxAt(gx, cy, effectiveHeight - dropH - clear, grooveD + 0.5, len, grooveH));
      }
    }
    return;
  }

  if (slideStyle === "outer") {
    const { railOut, railH, railTopLand, horiz, railSpan } = getOuterSlideMetrics(model);
    const axis = horiz ? "x" : "y";
    const centerAxis = horiz ? width / 2 : depth / 2;
    const farPos = horiz ? depth : width;
    adds.push(
      extrudeWallRail(
        [
          [0, -railH],
          [0, 0],
          [railOut, 0],
          [railOut, -railTopLand],
        ],
        railSpan,
        axis,
        centerAxis,
        farPos,
        effectiveHeight,
      ),
      extrudeWallRail(
        [
          [0, -railH],
          [-railOut, -railTopLand],
          [-railOut, 0],
          [0, 0],
        ],
        railSpan,
        axis,
        centerAxis,
        0,
        effectiveHeight,
      ),
    );
    return;
  }

  const { grooveH, topRail } = getSlideGrooveMetrics(model);
  const grooveZ = effectiveHeight - topRail - grooveH;
  const grooveInset = Math.min(1.0, wallThickness * 0.5);
  const entry = getSlideEntryWall(model);

  const gW = innerW + (entry === "left" || entry === "right" ? grooveInset : 2 * grooveInset);
  const gD = innerD + (entry === "front" || entry === "back" ? grooveInset : 2 * grooveInset);
  const gCx = width / 2 + (entry === "right" ? -grooveInset / 2 : entry === "left" ? grooveInset / 2 : 0);
  const gCy = depth / 2 + (entry === "back" ? -grooveInset / 2 : entry === "front" ? grooveInset / 2 : 0);
  cuts.push(boxAt(gCx, gCy, grooveZ, gW, gD, grooveH));

  const rCorner = model.cornerRadius ?? 0;
  const edgeMargin = Math.max(wallThickness, rCorner);
  const lipSpanD = Math.max(0, depth - 2 * edgeMargin);
  const lipSpanW = Math.max(0, width - 2 * edgeMargin);
  const fullOpenH = grooveH + topRail + 0.5;
  if (entry === "right") {
    cuts.push(
      boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, grooveH),
    );
    if (lipSpanD >= 8) {
      cuts.push(boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, lipSpanD, fullOpenH));
    }
  } else if (entry === "left") {
    cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, grooveH));
    if (lipSpanD >= 8) {
      cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, lipSpanD, fullOpenH));
    }
  } else if (entry === "back") {
    cuts.push(
      boxAt(width / 2, depth - wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, grooveH),
    );
    if (lipSpanW >= 8) {
      cuts.push(boxAt(width / 2, depth - wallThickness / 2, grooveZ, lipSpanW, wallThickness + 2, fullOpenH));
    }
  } else {
    cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, grooveH));
    if (lipSpanW >= 8) {
      cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, lipSpanW, wallThickness + 2, fullOpenH));
    }
  }

  // Locking screw post at the end of the slide groove (stops directly beneath the lid at grooveZ)
  if (
    model.slideLockScrew &&
    !(model.excludedElementIds ?? []).includes("lid_slide_lock") &&
    grooveZ > floorThickness + 3
  ) {
    const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
    const [sx, sy] = getSlideLockScrewPos(model);
    const bossH = grooveZ - floorThickness;
    const holeDepth = Math.min(10, bossH - 1);
    adds.push(cylAt(sx, sy, floorThickness, spec.bossRadius, bossH));
    if (holeDepth >= 2) {
      cuts.push(cylAt(sx, sy, grooveZ - holeDepth, spec.pilotRadius, holeDepth + 0.5));
      if (model.heatSetInserts) cuts.push(insertEntryChamfer(sx, sy, grooveZ, spec.pilotRadius));
    }
  }
}

export function addMagnetBosses(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds, cuts } = ctx;
  if (!isMagnetClosureActive(model)) return;
  const floorZ = getEffectiveFloorThickness(model);
  const { magR, magDepth, bossR, positions } = getMagnetMetrics(model);
  const bossH = effectiveHeight - floorZ;
  if (bossH <= magDepth + 1) return;
  for (const [mx, my] of positions) {
    adds.push(cylAt(mx, my, floorZ, bossR, bossH, 24));
    cuts.push(cylAt(mx, my, effectiveHeight - magDepth, magR, magDepth + 0.5, 24));
  }
}
