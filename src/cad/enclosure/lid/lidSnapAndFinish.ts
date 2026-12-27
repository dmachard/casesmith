import type { Manifold } from "manifold-3d";
import { computeVentElements } from "../enclosureElements";
import { getCylinderFlatSpec, getLidScrewPositions } from "../enclosureMetrics";
import { getSvgExclusionBox, getTextExclusionBox } from "../ttfFont";
import { type CylinderFlatSpec, type EnclosureModel, type ProfileShape } from "../enclosureTypes";
import { boxAt, diffAll, extrude2D, extrudeProfileRing, getApi, safeDelete, unionAll } from "../manifoldPrimitives";

export function collectLidPatternExclusions(model: EnclosureModel): { cx: number; cy: number; w: number; h: number }[] {
  const { width, depth } = model;
  const cx = width / 2;
  const cy = depth / 2;
  const exclusions: { cx: number; cy: number; w: number; h: number }[] = [];
  for (const f of model.features) {
    if (f.kind === "lid-cutout") {
      exclusions.push({ cx: f.x - cx, cy: depth - f.y - cy, w: f.width + 4, h: f.height + 4 });
    } else if (f.kind === "lid-button") {
      exclusions.push({ cx: f.x - cx, cy: depth - f.y - cy, w: f.width + 6, h: f.height + 6 });
    } else if (f.kind === "text" && f.face === "lid") {
      const { w, h } = getTextExclusionBox(f);
      exclusions.push({ cx: f.u - cx, cy: depth - f.v - cy, w, h });
    } else if (f.kind === "svg" && f.face === "lid") {
      const { offsetX, offsetY, w, h } = getSvgExclusionBox(f);
      exclusions.push({ cx: f.u + offsetX - cx, cy: depth - (f.v + offsetY) - cy, w, h });
    }
  }
  if (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) {
    for (const [sx, sy] of getLidScrewPositions(model)) {
      exclusions.push({ cx: sx - cx, cy: depth - sy - cy, w: 9, h: 9 });
    }
  }
  const lidVent = computeVentElements(model).find((v) => v.id === "vent_lid");
  if (lidVent) {
    exclusions.push({
      cx: lidVent.box.cx - cx,
      cy: depth - lidVent.box.cy - cy,
      w: lidVent.box.w + 4,
      h: lidVent.box.d + 4,
    });
  }
  return exclusions;
}

/** Computes shared snap-fit latch dimensions for left/right lip walls, or `null` if the wall is too short. */
function getSnapLatchMetrics(
  model: EnclosureModel,
  plateD: number,
  lipHeight: number,
): {
  tabW: number;
  slitW: number;
  beadOut: number;
  beadH: number;
  beadCenterD: number;
  grooveW: number;
  grooveDepth: number;
  grooveH: number;
} | null {
  if (model.lidClosure !== "snap" || !model.snapLatches || lipHeight < 1.5) return null;
  const r = model.cornerRadius ?? 0;
  const straightD = plateD - 2 * Math.max(r, model.wallThickness + 1);
  if (straightD < 14) return null;
  const tabW = Math.min(12, Math.max(6, Math.floor(straightD * 0.45)));
  const beadOut = 0.35;
  const beadH = Math.min(0.9, lipHeight * 0.45);
  const beadCenterD = Math.max(beadH / 2 + 0.45, lipHeight * 0.6);
  const grooveDepth = Math.min(0.55, model.wallThickness * 0.4);
  if (grooveDepth <= beadOut + 0.05) return null;
  return {
    tabW,
    slitW: 1.0,
    beadOut,
    beadH,
    beadCenterD,
    grooveW: tabW + 1.0,
    grooveDepth,
    grooveH: beadH + 0.4,
  };
}

interface BevelTrapOpts {
  x0: number;
  cy: number;
  z0: number;
  spanY: number;
  innerOverlap: number;
  outDepth: number;
  halfH: number;
  xSign: 1 | -1;
}

function extrudeBevelTrap({ x0, cy, z0, spanY, innerOverlap, outDepth, halfH, xSign }: BevelTrapOpts): Manifold {
  const { CrossSection } = getApi();
  const bevel = Math.min(outDepth, Math.max(0.1, halfH - 0.08));
  const rawPts: [number, number][] = [
    [-innerOverlap * xSign, -halfH],
    [outDepth * xSign, -halfH + bevel],
    [outDepth * xSign, halfH - bevel],
    [-innerOverlap * xSign, halfH],
  ];
  const pts = xSign < 0 ? [...rawPts].reverse() : rawPts;
  const cs = CrossSection.ofPolygons([pts]);
  let extruded: Manifold | null = null;
  let rotated: Manifold | null = null;
  try {
    extruded = extrude2D(cs, spanY);
    rotated = extruded.rotate([90, 0, 0]);
    return rotated.translate([x0, cy + spanY / 2, z0]);
  } finally {
    safeDelete(rotated, extruded);
  }
}

function resolveSnapLatchSides(model: EnclosureModel): { side: "left" | "right"; inset: number }[] {
  if (model.profileShape !== "cylinder") {
    return [
      { side: "left", inset: 0 },
      { side: "right", inset: 0 },
    ];
  }
  const flat = getCylinderFlatSpec(model);
  if (!flat) return [];
  const out: { side: "left" | "right"; inset: number }[] = [];
  if (flat.sides.includes("left")) out.push({ side: "left", inset: flat.depth });
  if (flat.sides.includes("right")) out.push({ side: "right", inset: flat.depth });
  return out;
}

/** Cuts relief slits and adds 45-deg outward locking beads on left/right snap-lid lip walls. */
export function addSnapLatchesToLip(
  adds: Manifold[],
  cuts: Manifold[],
  params: {
    model: EnclosureModel;
    plateW: number;
    plateD: number;
    wallX: number;
    clearance: number;
    z0: number;
    lipHeight: number;
    lipWall?: number;
  },
): void {
  const m = getSnapLatchMetrics(params.model, params.plateD, params.lipHeight);
  const sides = resolveSnapLatchSides(params.model);
  if (!m || sides.length === 0) return;
  const lipWall = params.lipWall ?? 1.6;
  const cy = params.plateD / 2;
  const slitZ0 = params.z0 + Math.min(0.4, params.lipHeight * 0.2);
  const slitH = params.lipHeight - (slitZ0 - params.z0) + 0.2;
  const beadZ = params.z0 + m.beadCenterD;
  const slitOffset = m.tabW / 2 + m.slitW / 2;

  for (const { side, inset } of sides) {
    const isLeft = side === "left";
    const edgeX = isLeft
      ? params.wallX + inset + params.clearance
      : params.plateW - params.wallX - inset - params.clearance;
    const lipCx = isLeft ? edgeX + lipWall / 2 : edgeX - lipWall / 2;
    const xSign: 1 | -1 = isLeft ? -1 : 1;
    cuts.push(
      boxAt(lipCx, cy - slitOffset, slitZ0, lipWall + 1.2, m.slitW, slitH),
      boxAt(lipCx, cy + slitOffset, slitZ0, lipWall + 1.2, m.slitW, slitH),
    );
    adds.push(
      extrudeBevelTrap({
        x0: edgeX,
        cy,
        z0: beadZ,
        spanY: m.tabW,
        innerOverlap: 0.25,
        outDepth: m.beadOut,
        halfH: m.beadH / 2,
        xSign,
      }),
    );
  }
}

/** Cuts matching 45-deg locking grooves into left/right inner box walls when `snapLatches` is enabled. */
export function addSnapLatchGrooves(
  cuts: Manifold[],
  model: EnclosureModel,
  effectiveHeight: number,
  lipHeight: number,
): void {
  const m = getSnapLatchMetrics(model, model.depth, lipHeight);
  const sides = resolveSnapLatchSides(model);
  if (!m || sides.length === 0) return;
  const cy = model.depth / 2;
  const grooveZ = effectiveHeight - m.beadCenterD;
  if (grooveZ - m.grooveH / 2 <= model.floorThickness + 0.5) return;
  for (const { side, inset } of sides) {
    const isLeft = side === "left";
    const x0 = isLeft ? model.wallThickness + inset : model.width - model.wallThickness - inset;
    cuts.push(
      extrudeBevelTrap({
        x0,
        cy,
        z0: grooveZ,
        spanY: m.grooveW,
        innerOverlap: 0.25,
        outDepth: m.grooveDepth,
        halfH: m.grooveH / 2,
        xSign: isLeft ? -1 : 1,
      }),
    );
  }
}

/**
 * Shared try/catch CSG finalizer for lid builders: unions `adds`, subtracts `cuts`,
 * returns `{ solid, volume }`, and frees all intermediates on error.
 */
export function addInnerLip(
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
    flat?: CylinderFlatSpec;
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
    extrudeProfileRing({
      cx: params.plateW / 2,
      cy: params.plateD / 2,
      outerW: lipOuterW,
      outerD: lipOuterD,
      innerW: lipOuterW - 2 * lipWall,
      innerD: lipOuterD - 2 * lipWall,
      rOut: lipR,
      rIn: Math.max(0, lipR - lipWall),
      z0: params.z0,
      height: params.lipHeight,
      shape: params.shape ?? "rounded",
      angleDeg: params.angleDeg ?? 0,
      flat: params.flat,
    }),
  );
}

export function finalizeLid(lid: Manifold, adds: Manifold[], cuts: Manifold[]): { solid: Manifold; volume: number } {
  let result = lid;
  try {
    result = unionAll(result, adds);
    result = diffAll(result, cuts);
    return { solid: result, volume: result.volume() };
  } catch (err) {
    safeDelete(result, ...adds, ...cuts);
    throw err;
  }
}
