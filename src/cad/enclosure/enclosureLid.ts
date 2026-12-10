import type { Manifold } from "manifold-3d";
import { makeLidVentCutters } from "./enclosureElements";
import {
  getClamshellSplitZ,
  getConsoleSlopeMetrics,
  getLidClearance,
  getLidScrewPositions,
  getScrewSpec,
  getSlideEntryWall,
  getSlideLockScrewPos,
  type EnclosureModel,
  type LidOptions,
  type ProfileShape,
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
      out.push(extrude2D(prof, depthCut, -1, [f.x, ly]));
    } else if (!skipText && f.kind === "text" && f.face === "lid") {
      out.push(...makeTextCutters(f, model, { lidThickness: thickness, mirrorLidY: mirrorY }));
    }
  }
  return out;
}

/**
 * Appends an inward alignment/snap lip ring onto `adds` when the inner cavity
 * leaves enough span for `lipWall` on both axes.
 */
function addInnerLip(
  adds: Manifold[],
  params: {
    plateW: number;
    plateD: number;
    wallX: number;
    wallY: number;
    clearance: number;
    cornerRadius: number;
    z0: number;
    lipHeight: number;
    lipWall?: number;
    minSpan?: number;
    shape?: ProfileShape;
    angleDeg?: number;
  },
): void {
  if (params.lipHeight <= 0) return;
  const lipWall = params.lipWall ?? 1.6;
  const minSpan = params.minSpan ?? 1;
  const lipOuterW = params.plateW - 2 * (params.wallX + params.clearance);
  const lipOuterD = params.plateD - 2 * (params.wallY + params.clearance);
  if (lipOuterW <= lipWall * 2 + minSpan || lipOuterD <= lipWall * 2 + minSpan) return;
  const lipR = Math.max(0, params.cornerRadius - params.wallX - params.clearance);
  adds.push(
    extrudeProfileRing(
      params.plateW / 2,
      params.plateD / 2,
      lipOuterW,
      lipOuterD,
      lipOuterW - 2 * lipWall,
      lipOuterD - 2 * lipWall,
      lipR,
      Math.max(0, lipR - lipWall),
      params.z0,
      params.lipHeight,
      params.shape ?? "rounded",
      params.angleDeg ?? 0,
    ),
  );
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
  // Lateral play = fit clearance + 0.05 mm (0.25 mm at the default fit)
  const slideClear = opts.clearance + 0.05;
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

  let lid = extrude2D(makeProfile2D(plateW, plateD, 1.2), opts.thickness, 0, [cx, cy]);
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
  let shell = extrude2D(makeProfile2D(width, depth, r), topH, 0, [width / 2, depth / 2]);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
    const innerW = width - 2 * wallThickness;
    const innerD = depth - 2 * wallThickness;
    if (innerW > 0.5 && innerD > 0.5 && topH > opts.thickness + 0.5) {
      cuts.push(
        extrude2D(
          makeProfile2D(innerW, innerD, Math.max(0, r - wallThickness)),
          topH - opts.thickness + 1,
          opts.thickness,
          [width / 2, depth / 2],
        ),
      );
    }
    addLidVentIfEnabled(model, cuts, width / 2, depth / 2, width - 26, Math.min(34, depth - 24), opts.thickness, true);
    addInnerLip(adds, {
      plateW: width,
      plateD: depth,
      wallX: wallThickness,
      wallY: wallThickness,
      clearance: opts.clearance,
      cornerRadius: r,
      z0: topH,
      lipHeight: 1.6,
      lipWall: 1.4,
      minSpan: 2,
    });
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
  let lid = extrude2D(makeProfile2D(width, plateD, r, shape, 0), opts.thickness, 0, [width / 2, plateD / 2]);
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  try {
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
  let lid = extrude2D(makeProfile2D(width, depth, r, shape, angleDeg), opts.thickness, 0, [width / 2, depth / 2]);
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
      });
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

/** Builds the 3D lid solid (slide, clamshell, sloped console, or standard snap/screw lid) and its volume in mm³. */
export function buildLid(
  model: EnclosureModel,
  opts?: Partial<LidOptions>,
  buildOpts?: { skipText?: boolean },
): { solid: Manifold; volume: number } {
  const resolvedOpts: LidOptions = {
    thickness: Math.max(1.2, opts?.thickness ?? model.lidThickness ?? 2.4),
    lipHeight: opts?.lipHeight ?? 2,
    clearance: opts?.clearance ?? getLidClearance(model),
  };
  const skipText = Boolean(buildOpts?.skipText);

  if (model.lidClosure === "slide") return buildSlideLid(model, resolvedOpts, skipText);
  if (model.lidClosure === "clamshell") return buildClamshellLid(model, resolvedOpts, skipText);
  const slope = getConsoleSlopeMetrics(model);
  if (slope.angleDeg > 0.1) return buildSlopedLid(model, resolvedOpts, slope, skipText);
  return buildStandardLid(model, resolvedOpts, skipText);
}
