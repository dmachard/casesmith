import type { Manifold } from "manifold-3d";
import { makeLidVentCutters } from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getLidScrewPositions,
  getScrewSpec,
  getSlideEntryWall,
  getSlideLockScrewPos,
  type EnclosureModel,
  type LidOptions,
  type WallSide,
} from "./enclosureTypes";
import {
  cylAt,
  diffAll,
  extrude2D,
  extrudeProfileRing,
  getApi,
  makeProfile2D,
  makeTextCutters,
  makeWallCutoutSolid,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";

function collectLidCutouts(
  model: EnclosureModel,
  thickness: number,
  depthCut: number,
  mirrorY: boolean,
  skipText: boolean,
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
      const p2 = prof.translate([f.x, ly]);
      prof.delete();
      out.push(extrude2D(p2, depthCut, -1));
    } else if (!skipText && f.kind === "text" && f.face === "lid") {
      out.push(...makeTextCutters(f, model, { lidThickness: thickness, mirrorLidY: mirrorY }));
    }
  }
  return out;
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
): void {
  if ((model.excludedElementIds ?? []).includes("vent_lid")) return;
  if (model.ventilation === "lid" || model.ventilation === "both") {
    cuts.push(...makeLidVentCutters(model, cx, cy, availW, availD, thickness, mirrorY));
  }
}

function buildSlideLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean,
): { solid: Manifold; volume: number } {
  const { width, depth, wallThickness } = model;
  const entry = getSlideEntryWall(model);
  const grooveInset = Math.min(1.0, wallThickness * 0.5);
  const slideClear = 0.25;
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

  const p = makeProfile2D(plateW, plateD, 1.2);
  const pc = p.translate([cx, cy]);
  p.delete();
  let lid = extrude2D(pc, opts.thickness, 0);
  const cuts: Manifold[] = [];
  try {
    addLidVentIfEnabled(model, cuts, cx, cy, plateW - 22, Math.min(30, plateD - 18), opts.thickness, false);
    if (model.slideLockScrew && !(model.excludedElementIds ?? []).includes("lid_slide_lock")) {
      const spec = getScrewSpec(model.screwSize);
      const [sx, sy] = getSlideLockScrewPos(model);
      cuts.push(cylAt(sx, sy, -1, spec.throughRadius, opts.thickness + 2));
      const cbDepth = Math.min(1.2, opts.thickness * 0.45);
      cuts.push(cylAt(sx, sy, opts.thickness - cbDepth, spec.counterboreRadius, cbDepth + 0.3));
    }
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + 3, false, skipText));
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...cuts);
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
  const splitZ = getClamshellSplitZ(model);
  const topH = Math.max(opts.thickness + 2, height - splitZ);
  const op = makeProfile2D(width, depth, r);
  const oc = op.translate([width / 2, depth / 2]);
  op.delete();
  let shell = extrude2D(oc, topH, 0);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    const innerW = width - 2 * wallThickness;
    const innerD = depth - 2 * wallThickness;
    if (innerW > 0.5 && innerD > 0.5 && topH > opts.thickness + 0.5) {
      const cp = makeProfile2D(innerW, innerD, Math.max(0, r - wallThickness));
      const cc = cp.translate([width / 2, depth / 2]);
      cp.delete();
      cuts.push(extrude2D(cc, topH - opts.thickness + 1, opts.thickness));
    }
    addLidVentIfEnabled(model, cuts, width / 2, depth / 2, width - 26, Math.min(34, depth - 24), opts.thickness, true);
    const lipOuterW = width - 2 * (wallThickness + opts.clearance);
    const lipOuterD = depth - 2 * (wallThickness + opts.clearance);
    const lipWall = 1.4;
    if (lipOuterW > lipWall * 2 + 2 && lipOuterD > lipWall * 2 + 2) {
      const lipR = Math.max(0, r - wallThickness - opts.clearance);
      adds.push(
        extrudeProfileRing(
          width / 2,
          depth / 2,
          lipOuterW,
          lipOuterD,
          lipOuterW - 2 * lipWall,
          lipOuterD - 2 * lipWall,
          lipR,
          Math.max(0, lipR - lipWall),
          topH,
          1.6,
        ),
      );
    }
    for (const f of model.features) {
      if (f.kind !== "wall-cutout") continue;
      if (f.z + f.height / 2 <= splitZ - 2) continue;
      const lidWall: WallSide = f.wall === "front" ? "back" : f.wall === "back" ? "front" : f.wall;
      const lidPos = f.wall === "left" || f.wall === "right" ? depth - f.pos : f.pos;
      const lidZ = height - f.z;
      cuts.push(makeWallCutoutSolid({ ...f, wall: lidWall, pos: lidPos, z: lidZ }, width, depth, wallThickness + 2));
    }
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + 4, true, skipText));
    shell = unionAll(shell, adds);
    shell = diffAll(shell, cuts);
    return { solid: shell, volume: shell.volume() };
  } catch (err) {
    safeDelete(shell, ...adds, ...cuts);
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
  const lp = makeProfile2D(width, plateD, r, shape, 0);
  const lc = lp.translate([width / 2, plateD / 2]);
  lp.delete();
  let lid = extrude2D(lc, opts.thickness, 0);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    const wallSlope = wallThickness / Math.cos(rad);
    const lipOuterW = width - 2 * (wallThickness + opts.clearance);
    const lipOuterD = plateD - 2 * (wallSlope + opts.clearance);
    const lipWall = 1.6;
    if (lipOuterW > lipWall * 2 + 1 && lipOuterD > lipWall * 2 + 1 && opts.lipHeight > 0) {
      const lipR = Math.max(0, r - wallThickness - opts.clearance);
      adds.push(
        extrudeProfileRing(
          width / 2,
          plateD / 2,
          lipOuterW,
          lipOuterD,
          lipOuterW - 2 * lipWall,
          lipOuterD - 2 * lipWall,
          lipR,
          Math.max(0, lipR - lipWall),
          opts.thickness,
          opts.lipHeight,
          shape,
          0,
        ),
      );
    }
    addLidVentIfEnabled(
      model,
      cuts,
      width / 2,
      plateD / 2,
      width - 26,
      Math.min(34, plateD - 24),
      opts.thickness,
      false,
    );
    cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + opts.lipHeight + 3, true, skipText));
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
  const lp = makeProfile2D(width, depth, r, shape, angleDeg);
  const lc = lp.translate([width / 2, depth / 2]);
  lp.delete();
  let lid = extrude2D(lc, opts.thickness, 0);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    // Compression rib pressing against the TPU/O-ring gasket (outdoor enclosure)
    if (model.gasketGroove && wallThickness >= 2.8) {
      const grooveW = Math.max(1.2, Math.min(1.6, wallThickness - 1.4));
      const ridgeW = Math.max(0.8, grooveW - 0.4);
      const rInnerW = width - wallThickness - ridgeW;
      const rInnerD = depth - wallThickness - ridgeW;
      if (rInnerW > 4 && rInnerD > 4) {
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
            0.8,
            shape,
            angleDeg,
          ),
        );
      }
    }

    addLidVentIfEnabled(model, cuts, width / 2, depth / 2, width - 26, Math.min(34, depth - 24), opts.thickness, true);

    if (model.lidClosure === "screws") {
      const spec = getScrewSpec(model.screwSize);
      for (const [sx, sy] of getLidScrewPositions(model)) {
        const ly = depth - sy;
        cuts.push(cylAt(sx, ly, -1, spec.throughRadius, opts.thickness + 2));
        cuts.push(cylAt(sx, ly, -0.2, spec.counterboreRadius, 1.2));
      }
      cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + 3, true, skipText));
    } else {
      const lipOuterW = width - 2 * (wallThickness + opts.clearance);
      const lipOuterD = depth - 2 * (wallThickness + opts.clearance);
      const lipWall = 1.6;
      if (lipOuterW > lipWall * 2 + 1 && lipOuterD > lipWall * 2 + 1 && opts.lipHeight > 0) {
        const lipR = Math.max(0, r - wallThickness - opts.clearance);
        adds.push(
          extrudeProfileRing(
            width / 2,
            depth / 2,
            lipOuterW,
            lipOuterD,
            lipOuterW - 2 * lipWall,
            lipOuterD - 2 * lipWall,
            lipR,
            Math.max(0, lipR - lipWall),
            opts.thickness,
            opts.lipHeight,
            shape,
            angleDeg,
          ),
        );
      }
      cuts.push(...collectLidCutouts(model, opts.thickness, opts.thickness + opts.lipHeight + 3, true, skipText));
    }

    lid = unionAll(lid, adds);
    lid = diffAll(lid, cuts);
    return { solid: lid, volume: lid.volume() };
  } catch (err) {
    safeDelete(lid, ...adds, ...cuts);
    throw err;
  }
}

export function buildLid(
  model: EnclosureModel,
  opts?: Partial<LidOptions>,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const resolvedOpts: LidOptions = {
    thickness: Math.max(1.2, opts?.thickness ?? model.lidThickness ?? 2.4),
    lipHeight: opts?.lipHeight ?? 2,
    clearance: opts?.clearance ?? 0.2,
  };
  const skipText = Boolean(buildOpts?.skipText);

  if (model.lidClosure === "slide") return buildSlideLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "clamshell") return buildClamshellLid(model, resolvedOpts, skipText);
  const slope = getConsoleSlopeMetrics(model);
  if (slope.angleDeg > 0.1) return buildSlopedLid(model, resolvedOpts, slope, skipText);
  return buildStandardLid(model, resolvedOpts, skipText);
}
