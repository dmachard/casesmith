import type { Manifold } from "manifold-3d";
import type { EnclosureBuildCtx } from "../enclosure";
import { computeKeyholePositions, KEYHOLE_CUTOUT } from "../enclosureElements";
import {
  getFeetMetrics,
  getGasketGrooveMetrics,
  getHandleMetrics,
  getInvertedLidBossHeight,
  getLidScrewPositions,
  getScrewSpec,
  type EnclosureModel,
} from "../enclosureTypes";
import {
  boxAt,
  cylAt,
  extrude2D,
  extrudeProfileRing,
  getApi,
  insertEntryChamfer,
  makeProfile2D,
  makeWallCutoutSolid,
  rotateAndTranslate,
  safeDelete,
  unionAll,
} from "../manifoldPrimitives";

export function addSideHandles(ctx: EnclosureBuildCtx): void {
  const { model, shape, isSloped, effectiveHeight, adds, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  if (!(model.hollow && model.handles && !isSloped && shape !== "cylinder")) return;
  const { valid, handleW, handleH, handlePos } = getHandleMetrics(model, effectiveHeight);
  if (!valid) return;

  if (model.handleStyle === "frontNotch") {
    const isBack = model.handlePlacement === "back";
    // Skip front wall notch when a hinged enclosure uses the center front snap-latch (prevents floating catch)
    if (!isBack && model.lidClosure === "hinge" && model.hingeLatch) return;
    const { CrossSection } = getApi();
    const halfW = handleW / 2;
    const flare = Math.min(8, handleH * 0.45);
    const rBot = Math.min(halfW * 0.65, handleH * 0.45);
    const zBot = effectiveHeight - handleH;
    const cx = handlePos;
    const pts: [number, number][] = [];
    const sampleCubic = (p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number]) => {
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        pts.push([
          u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ]);
      }
    };
    pts.push([cx - halfW - flare, effectiveHeight + 1]);
    pts.push([cx - halfW - flare, effectiveHeight]);
    sampleCubic(
      [cx - halfW - flare, effectiveHeight],
      [cx - halfW - flare * 0.25, effectiveHeight],
      [cx - halfW, effectiveHeight - handleH * 0.25],
      [cx - halfW, zBot + rBot],
    );
    sampleCubic(
      [cx - halfW, zBot + rBot],
      [cx - halfW, zBot],
      [cx - halfW + rBot * 0.35, zBot],
      [cx - halfW + rBot, zBot],
    );
    pts.push([cx + halfW - rBot, zBot]);
    sampleCubic(
      [cx + halfW - rBot, zBot],
      [cx + halfW - rBot * 0.35, zBot],
      [cx + halfW, zBot],
      [cx + halfW, zBot + rBot],
    );
    sampleCubic(
      [cx + halfW, zBot + rBot],
      [cx + halfW, effectiveHeight - handleH * 0.25],
      [cx + halfW + flare * 0.25, effectiveHeight],
      [cx + halfW + flare, effectiveHeight],
    );
    pts.push([cx + halfW + flare, effectiveHeight + 1]);
    const cs = CrossSection.ofPolygons([pts]);
    const raw = extrude2D(cs, wallThickness + 2, 0);
    const yTranslate = isBack ? depth + 1 : wallThickness + 1;
    cuts.push(rotateAndTranslate(raw, [90, 0, 0], [0, yTranslate, 0]));
    return;
  }

  const excluded = new Set(model.excludedElementIds ?? []);
  const slotWalls = model.handlePlacement === "frontBack" ? (["front", "back"] as const) : (["left", "right"] as const);
  for (const wall of slotWalls) {
    if (model.handleLinked === false && excluded.has(`__handle_${wall}__`)) continue;
    const wm = getHandleMetrics(model, effectiveHeight, wall);
    // Raised outer bezel (+0.5 mm proud) + clean through-slot
    adds.push(
      makeWallCutoutSolid(
        {
          id: `handle_rim_${wall}`,
          kind: "wall-cutout",
          wall,
          pos: wm.handlePos,
          z: wm.handleZ,
          width: wm.handleW + 3,
          height: wm.handleH + 3,
          shape: "slot",
        },
        width,
        depth,
        wallThickness + 0.5,
      ),
    );
    cuts.push(
      makeWallCutoutSolid(
        {
          id: `handle_${wall}`,
          kind: "wall-cutout",
          wall,
          pos: wm.handlePos,
          z: wm.handleZ,
          width: wm.handleW,
          height: wm.handleH,
          shape: "slot",
        },
        width,
        depth,
        wallThickness + 4,
      ),
    );
  }
}

export function addFeetPockets(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!(model.hollow && model.feet)) return;
  const { positions, socketR, pocketDepth } = getFeetMetrics(model);
  for (const [fx, fy] of positions) {
    cuts.push(cylAt(fx, fy, -0.2, socketR, pocketDepth + 0.2, 24));
  }
}

function buildFeetSet(model: EnclosureModel, inPlace: boolean): { solid: Manifold; volume: number } | null {
  if (!(model.hollow && model.feet)) return null;
  const { positions, stemR, footR, pocketDepth, footH } = getFeetMetrics(model);
  if (positions.length === 0) return null;
  const { Manifold } = getApi();
  const spacing = footR * 2 + 4;
  const stemH = Math.max(0.5, pocketDepth - 0.15);
  const zBase = inPlace ? -footH : 0;
  const parts: Manifold[] = [];
  try {
    for (let i = 0; i < positions.length; i++) {
      const gx = inPlace ? positions[i][0] : (i % 2) * spacing;
      const gy = inPlace ? positions[i][1] : Math.floor(i / 2) * spacing;
      const pad = cylAt(gx, gy, zBase, footR, footH, 28);
      let rawStem: Manifold | null = null;
      let stem: Manifold | null = null;
      try {
        rawStem = Manifold.cylinder(stemH, stemR, stemR - 0.25, 24, false);
        stem = rawStem.translate([gx, gy, zBase + footH]);
        parts.push(unionAll(pad, [stem]));
        stem = null;
      } finally {
        safeDelete(rawStem, stem);
      }
    }
    const [first, ...rest] = parts;
    parts.length = 0;
    const solid = unionAll(first, rest);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(...parts);
    throw err;
  }
}

/** Builds a printable 2×2 grid of 4 snap-in feet laid flat on Z = 0 (support-free). */
export function buildFeetExport(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  return buildFeetSet(model, false);
}

/** Builds the 4 snap-in feet positioned underneath the enclosure corners for 3D viewport preview. */
export function buildFeetPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  return buildFeetSet(model, true);
}

export function addShelfLedges(ctx: EnclosureBuildCtx): void {
  const { model, shape, effectiveHeight, adds } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!model.shelfLedges || model.shelfLedges.length === 0 || shape === "cylinder") return;

  const ledgeH = 2.4;
  const maxZTop = effectiveHeight - Math.max(1.2, model.lidThickness ?? 2.4);
  for (const s of model.shelfLedges) {
    const len = s.spanEnd - s.spanStart;
    const zTop = Math.min(s.zTop, maxZTop);
    if (len < 4 || zTop - ledgeH < floorThickness + 2) continue;
    const mid = (s.spanStart + s.spanEnd) / 2;
    const d = s.depth + 0.5;
    if (s.wall === "left") adds.push(boxAt(wallThickness - 0.5 + d / 2, mid, zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "right")
      adds.push(boxAt(width - wallThickness + 0.5 - d / 2, mid, zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "front") adds.push(boxAt(mid, wallThickness - 0.5 + d / 2, zTop - ledgeH, len, d, ledgeH));
    else adds.push(boxAt(mid, depth - wallThickness + 0.5 - d / 2, zTop - ledgeH, len, d, ledgeH));
  }
}

export function addPcbCradles(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, adds } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!model.pcbCradles || model.pcbCradles.length === 0) return;

  const clampX = (v: number) => Math.max(wallThickness - 0.4, Math.min(width - wallThickness + 0.4, v));
  const clampY = (v: number) => Math.max(wallThickness - 0.4, Math.min(depth - wallThickness + 0.4, v));
  const addRect = (x0: number, x1: number, y0: number, y1: number, z0: number, h: number) => {
    const ax = clampX(Math.min(x0, x1));
    const bx = clampX(Math.max(x0, x1));
    const ay = clampY(Math.min(y0, y1));
    const by = clampY(Math.max(y0, y1));
    if (bx - ax < 0.6 || by - ay < 0.6 || h < 0.6) return;
    adds.push(boxAt((ax + bx) / 2, (ay + by) / 2, z0, bx - ax, by - ay, h));
  };
  for (const c of model.pcbCradles) {
    const seatH = Math.min(c.z, effectiveHeight - 2) - floorThickness;
    const rimH = Math.min(2.4, Math.max(0, effectiveHeight - 1 - c.z));
    if (seatH < 0.8) continue;
    const leg = Math.min(3.5, c.width * 0.35, c.depth * 0.35);
    const gap = 0.25;
    const rimT = 1.6;
    const seatIn = Math.min(1.6, c.width * 0.25, c.depth * 0.25);
    for (const sx of [-1, 1] as const) {
      for (const sy of [-1, 1] as const) {
        const cx = sx < 0 ? c.x : c.x + c.width;
        const cy = sy < 0 ? c.y : c.y + c.depth;
        addRect(
          cx + sx * (gap + rimT),
          cx - sx * seatIn,
          cy + sy * (gap + rimT),
          cy - sy * seatIn,
          floorThickness,
          seatH,
        );
        if (rimH >= 0.8) {
          addRect(cx + sx * (gap + rimT), cx - sx * leg, cy + sy * gap, cy + sy * (gap + rimT), c.z, rimH);
          addRect(cx + sx * gap, cx + sx * (gap + rimT), cy + sy * (gap + rimT), cy - sy * leg, c.z, rimH);
        }
      }
    }
  }
}

export function addScrewBosses(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const hasScrews = model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews);
  if (!(hasScrews && innerW > 12 && innerD > 12 && innerH > 3)) return;
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  if (model.screwsInverted) {
    const lidBossH = getInvertedLidBossHeight(model);
    const boxBossH = Math.max(0, innerH - lidBossH);
    const cbDepth = Math.min(1.2, model.floorThickness * 0.6);
    for (const [sx, sy] of getLidScrewPositions(model)) {
      if (boxBossH > 0) adds.push(cylAt(sx, sy, model.floorThickness, spec.bossRadius, boxBossH));
      cuts.push(cylAt(sx, sy, -1, spec.throughRadius, effectiveHeight - lidBossH + 2));
      cuts.push(cylAt(sx, sy, -0.2, spec.counterboreRadius, cbDepth + 0.2));
    }
    return;
  }
  const holeDepth = Math.min(12, innerH);
  for (const [sx, sy] of getLidScrewPositions(model)) {
    adds.push(cylAt(sx, sy, model.floorThickness, spec.bossRadius, innerH));
    cuts.push(cylAt(sx, sy, effectiveHeight - holeDepth, spec.pilotRadius, holeDepth + 1));
    if (model.heatSetInserts) cuts.push(insertEntryChamfer(sx, sy, effectiveHeight, spec.pilotRadius));
  }
}

export function addStandoffs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  const baseZ = model.hollow ? model.floorThickness : model.height;
  for (const f of model.features) {
    if (f.kind !== "standoff") continue;
    if (!(f.outerDiameter > 0 && f.height > 0)) continue;
    if (model.heatSetInserts && f.holeDiameter > 0 && f.height >= 3) {
      // Calibrated heat-set bore at the standoff top; PCB screw size inferred from the PCB hole diameter.
      const size = f.holeDiameter <= 2.3 ? "M2" : f.holeDiameter <= 3.4 ? "M3" : "M4";
      const spec = getScrewSpec(size, true);
      const boreDepth = Math.min(8, f.height - 0.8);
      adds.push(cylAt(f.x, f.y, baseZ, Math.max(f.outerDiameter / 2, spec.bossRadius), f.height));
      cuts.push(cylAt(f.x, f.y, baseZ + f.height - boreDepth, spec.pilotRadius, boreDepth + 1));
      cuts.push(insertEntryChamfer(f.x, f.y, baseZ + f.height, spec.pilotRadius));
      continue;
    }
    adds.push(cylAt(f.x, f.y, baseZ, f.outerDiameter / 2, f.height));
    if (f.holeDiameter > 0 && f.holeDiameter < f.outerDiameter) {
      cuts.push(cylAt(f.x, f.y, baseZ, f.holeDiameter / 2, f.height + 1));
    }
  }
}

export function addMountingTabs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  if (!model.mountingTabs) return;
  const spec = getScrewSpec(model.mountingTabScrewSize ?? "M4");
  const isFrontBack = (model.mountingTabPlacement ?? "sides") === "frontBack";
  const count = model.mountingTabCount === 4 ? 4 : 2;
  const alongSpan = isFrontBack ? model.width : model.depth;
  const acrossSpan = isFrontBack ? model.depth : model.width;
  const tabW = 12;
  const tabD = Math.min(16, alongSpan);
  const tabH = 3;
  const mid = alongSpan / 2;
  let alongCenters: number[] = [mid];
  if (count === 4 && alongSpan >= tabD * 2 + 6) {
    const cornerInset = (model.cornerRadius ?? 0) * 0.5;
    const off = Math.min(mid - tabD / 2 - cornerInset, alongSpan * 0.28);
    if (off >= tabD * 0.6) {
      alongCenters = [mid - off, mid + off];
    }
  }
  for (const side of [-1, 1]) {
    const perpC = side < 0 ? -tabW / 2 + 1 : acrossSpan + tabW / 2 - 1;
    const holePerp = side < 0 ? -tabW / 2 : acrossSpan + tabW / 2;
    for (const ac of alongCenters) {
      if (isFrontBack) {
        adds.push(extrude2D(makeProfile2D(tabD, tabW + 2, 3), tabH, 0, [ac, perpC]));
        cuts.push(cylAt(ac, holePerp, -1, spec.throughRadius, tabH + 2));
      } else {
        adds.push(extrude2D(makeProfile2D(tabW + 2, tabD, 3), tabH, 0, [perpC, ac]));
        cuts.push(cylAt(holePerp, ac, -1, spec.throughRadius, tabH + 2));
      }
    }
  }
}

export function addDinClipHoles(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!model.dinRailClip) return;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  const holeOff = model.dinRailSize === 15 ? 5 : 10;
  for (const dy of [-holeOff, holeOff]) {
    cuts.push(cylAt(cx, cy + dy, -1, 1.7, model.floorThickness + 2));
    const cbDepth = Math.min(1.2, model.floorThickness * 0.5);
    cuts.push(cylAt(cx, cy + dy, model.floorThickness - cbDepth, 2.9, cbDepth + 0.3));
  }
}

export function addKeyholes(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  const cutH = model.floorThickness + 2;
  for (const [kx, ky] of computeKeyholePositions(model)) {
    // Ø7.6 mm screw head at the bottom + Ø4.2 mm locking slot upward
    cuts.push(cylAt(kx, ky - KEYHOLE_CUTOUT.headOffsetYMm, -1, KEYHOLE_CUTOUT.headRadiusMm, cutH));
    cuts.push(
      extrude2D(
        makeProfile2D(KEYHOLE_CUTOUT.slotWidthMm, KEYHOLE_CUTOUT.slotLengthMm, KEYHOLE_CUTOUT.slotCornerRadiusMm),
        cutH,
        -1,
        [kx, ky],
      ),
    );
  }
}

export function addGasketGroove(ctx: EnclosureBuildCtx): void {
  const { model, r, shape, angleDeg, isSloped, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  const gasket = getGasketGrooveMetrics(wallThickness);
  if (!(model.hollow && model.gasketGroove && gasket.supported && !isSloped && model.lidClosure !== "clamshell")) {
    return;
  }
  const { grooveW, grooveD, minInnerSpan } = gasket;
  const gInnerW = width - wallThickness - grooveW;
  const gInnerD = depth - wallThickness - grooveW;
  if (gInnerW <= minInnerSpan || gInnerD <= minInnerSpan) return;
  cuts.push(
    extrudeProfileRing(
      width / 2,
      depth / 2,
      width - wallThickness + grooveW,
      depth - wallThickness + grooveW,
      gInnerW,
      gInnerD,
      Math.max(0, r - (wallThickness - grooveW) / 2),
      Math.max(0, r - (wallThickness + grooveW) / 2),
      effectiveHeight - grooveD,
      grooveD + 0.5,
      shape,
      angleDeg,
    ),
  );
}
