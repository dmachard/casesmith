import type { EnclosureBuildCtx } from "../enclosure";
import { getScrewSpec } from "../enclosureTypes";
import {
  getEffectiveFloorThickness,
  getFlushSlideMetrics,
  getMagnetMetrics,
  getOuterSlideMetrics,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  getThreadMetrics,
  isMagnetClosureActive,
} from "../enclosureMetrics";
import { getHingeMetrics, getHingePositions } from "../hingeMetrics";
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

function addHingeFrontLatchBox(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds, cuts } = ctx;
  const {
    hingeLatchStyle,
    latchW,
    latchCatchW,
    latchCatchD,
    latchCatchH,
    latchTopOffsetZ,
    latchPocketW,
    latchPocketD,
    latchPocketWall,
    latchPocketH,
    latchPocketCavityD,
  } = getHingeMetrics(model);
  const cx = model.width / 2;
  if (!model.hingeLatch) {
    cuts.push(boxAt(cx, 0.35, effectiveHeight - 1.4, latchW + 1.6, 1.0, 1.4));
    return;
  }
  const topZ = effectiveHeight - latchTopOffsetZ;
  if (hingeLatchStyle === "pocket") {
    const botFrontZ = topZ - latchPocketH;
    const botSlopeZ = botFrontZ - latchPocketD; // 45° support-free slope back into wall
    const api = getApi();
    // CCW winding in (u = -z, v = y) rotated [0, 90, 0] -> (x, y, z)
    const cs = new api.CrossSection([
      [-topZ, 0.4],
      [-topZ, -latchPocketD],
      [-botFrontZ, -latchPocketD],
      [-botSlopeZ, 0.4],
    ]);
    const rawHousing = cs.extrude(latchPocketW);
    cs.delete();
    const housing = rawHousing.rotate([0, 90, 0]).translate([cx - latchPocketW / 2, 0, 0]);
    rawHousing.delete();
    adds.push(housing);
    // Open-top hollow rectangular socket cavity receiving the lid's spring tongue
    const cavityW = Math.max(2, latchPocketW - 2 * latchPocketWall);
    const cavityD = Math.max(1.2, latchPocketD - latchPocketWall);
    cuts.push(boxAt(cx, -cavityD / 2 - 0.05, topZ - latchPocketCavityD, cavityW, cavityD, latchPocketCavityD + 0.6));
    return;
  }
  const botFlatZ = topZ - latchCatchH;
  const botSlopeZ = botFlatZ - latchCatchD; // 45° ramp facing downward for support-free printing
  const api = getApi();
  // Under rotate([0, 90, 0]): (u, v, w) -> (w, v, -u), so pick u = -z, v = y, w in [0, latchCatchW]
  // CCW winding required by Manifold CrossSection
  const cs = new api.CrossSection([
    [-topZ, 0.4],
    [-topZ, -latchCatchD],
    [-botFlatZ, -latchCatchD],
    [-botSlopeZ, 0.4],
  ]);
  const rawCatch = cs.extrude(latchCatchW);
  cs.delete();
  const catchSolid = rawCatch.rotate([0, 90, 0]).translate([cx - latchCatchW / 2, 0, 0]);
  rawCatch.delete();
  adds.push(catchSolid);
}

/**
 * Builds a sleek 45° tapered support-free mounting gusset connecting a rear hinge
 * knuckle/cradle to the outer back wall (`y = depth`).
 * Above `effectiveHeight` it stays strictly at `y >= depth` so the closed lid
 * never collides with the gusset.
 */
function makeWallKnuckleGusset(
  cx: number,
  spanX: number,
  depth: number,
  yOffset: number,
  effectiveHeight: number,
  pivotZ: number,
  barrelR: number,
) {
  const cy = depth + yOffset;
  const barrelZ = effectiveHeight + pivotZ;
  const topZ = effectiveHeight + pivotZ;
  const botTangZ = barrelZ - barrelR;
  const wallBotZ = botTangZ - yOffset; // exact 45° ramp to cylinder bottom tangent
  const api = getApi();
  // Under rotate([0, 90, 0]): (u, v, w) -> (w, v, -u); CCW winding in (u, v)
  const cs = new api.CrossSection([
    [-topZ, depth],
    [-effectiveHeight, depth],
    [-effectiveHeight, depth - 0.5],
    [-wallBotZ, depth - 0.5],
    [-botTangZ, cy],
    [-topZ, cy],
  ]);
  const raw = cs.extrude(spanX);
  cs.delete();
  const solid = raw.rotate([0, 90, 0]).translate([cx - spanX / 2, 0, 0]);
  raw.delete();
  return solid;
}

/**
 * Builds an angled travel-stop bumper behind a rear hinge barrel.
 * Its contact face is oriented at the exact `hingeStopAngle` (85°–145°) and
 * rooted inside the barrel cylinder so it stays solidly fused at every angle.
 */
function makeHingeTravelStop(
  cx: number,
  barrelSpan: number,
  stopAngleRaw: number | undefined,
  cy: number,
  effectiveHeight: number,
  _bridgeH: number,
  yOffset: number,
  pivotZ: number,
  barrelR: number,
) {
  const barrelZ = effectiveHeight + pivotZ;
  const stopAngle = Math.max(85, Math.min(145, stopAngleRaw ?? 95));
  const rad = (stopAngle * Math.PI) / 180;
  // Direction along the opened lid plane from pivot, and outward normal toward the stop side
  const uy = -Math.cos(rad);
  const uz = Math.sin(rad);
  const ny = Math.sin(rad);
  const nz = Math.cos(rad);

  const stopW = Math.min(barrelSpan, Math.max(5.0, Math.min(14, barrelSpan * 0.48)));
  const gap = 0.25;
  const thick = 2.0;
  const innerN = pivotZ + gap;
  const outerN = innerN + thick;
  const reachU = barrelR + yOffset * 0.65 + 1.2;
  const rootU = 0;

  // Convex 4-corner stop arm in (y, z) transformed to (u = -z, v = y) for rotate([0, 90, 0])
  const pt = (uDist: number, nDist: number): [number, number] => {
    const py = cy + uDist * uy + nDist * ny;
    const pz = barrelZ + uDist * uz + nDist * nz;
    return [-pz, py];
  };
  // Root deeply inside the barrel cylinder on the pivot side (n = 0) so stop never detaches
  const rawPts: [number, number][] = [
    pt(rootU, 0),
    pt(rootU, outerN),
    pt(reachU, outerN - 0.35), // slight chamfered taper toward the tip
    pt(reachU, innerN),
    pt(barrelR * 0.55, innerN),
    pt(barrelR * 0.55, 0),
  ];
  // Compute signed area in (u, v) and ensure CCW winding for Manifold CrossSection
  let area2 = 0;
  for (let i = 0; i < rawPts.length; i++) {
    const [x1, y1] = rawPts[i]!;
    const [x2, y2] = rawPts[(i + 1) % rawPts.length]!;
    area2 += x1 * y2 - x2 * y1;
  }
  const poly = area2 < 0 ? rawPts.reverse() : rawPts;
  const api = getApi();
  const cs = new api.CrossSection(poly);
  const raw = cs.extrude(stopW);
  cs.delete();
  const solid = raw.rotate([0, 90, 0]).translate([cx - stopW / 2, 0, 0]);
  raw.delete();
  return solid;
}

export function addHingeParts(ctx: EnclosureBuildCtx): void {
  const { model, isSloped, effectiveHeight, adds, cuts } = ctx;
  if (!(model.hollow && model.lidClosure === "hinge" && !isSloped && model.width >= 24)) return;
  const { depth, wallThickness } = model;
  const { hingeStyle, barrelR, pinR, pinHoleR, pinKnuckleW, clipHoleR, clipSlotH, armGap, yOffset, pivotZ } =
    getHingeMetrics(model);
  const cy = depth + yOffset;
  const barrelZ = effectiveHeight + pivotZ;
  const bridgeD = yOffset + wallThickness * 0.5;
  const bridgeH = Math.max(1.0, barrelR - pivotZ);
  const socketDepth = 4.5;

  if (hingeStyle === "clip") {
    for (const { cx, barrelSpan } of getHingePositions(model)) {
      adds.push(
        xCylAt(cx - barrelSpan / 2, cy, barrelZ, barrelR, barrelR, barrelSpan, 32),
        makeWallKnuckleGusset(cx, barrelSpan, depth, yOffset, effectiveHeight, pivotZ, barrelR),
      );
      cuts.push(
        xCylAt(cx - barrelSpan / 2 - 0.2, cy, barrelZ, clipHoleR, clipHoleR, barrelSpan + 0.4, 28),
        // Outward (+Y) snap-in slot narrower than integral lid bar for retention
        boxAt(cx, cy + barrelR * 0.65, barrelZ - clipSlotH / 2, barrelSpan + 0.4, barrelR * 1.4, clipSlotH),
      );
    }
    addHingeFrontLatchBox(ctx);
    return;
  }

  if (hingeStyle === "pin") {
    for (const { cx, barrelSpan } of getHingePositions(model)) {
      const knuckleOffset = barrelSpan / 2 + armGap + pinKnuckleW / 2;
      for (const sign of [-1, 1] as const) {
        const kx = cx + sign * knuckleOffset;
        adds.push(
          xCylAt(kx - pinKnuckleW / 2, cy, barrelZ, barrelR, barrelR, pinKnuckleW, 32),
          makeWallKnuckleGusset(kx, pinKnuckleW, depth, yOffset, effectiveHeight, pivotZ, barrelR),
        );
        if (model.hingeStop) {
          adds.push(
            makeHingeTravelStop(
              kx,
              pinKnuckleW,
              model.hingeStopAngle,
              cy,
              effectiveHeight,
              bridgeH,
              yOffset,
              pivotZ,
              barrelR,
            ),
          );
        }
        cuts.push(xCylAt(kx - pinKnuckleW / 2 - 0.2, cy, barrelZ, pinHoleR, pinHoleR, pinKnuckleW + 0.4, 28));
      }
    }
    addHingeFrontLatchBox(ctx);
    return;
  }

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
      adds.push(
        makeHingeTravelStop(
          cx,
          barrelSpan,
          model.hingeStopAngle,
          cy,
          effectiveHeight,
          bridgeH,
          yOffset,
          pivotZ,
          barrelR,
        ),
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
  addHingeFrontLatchBox(ctx);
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
