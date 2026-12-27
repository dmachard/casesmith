import type { Manifold } from "manifold-3d";
import { isSplitSnapLid } from "../enclosureElements";
import { getThreadMetrics, isDomedLidActive, isStackableActive, STACKABLE } from "../enclosureMetrics";
import type { EnclosureModel, ProfileShape } from "../enclosureTypes";
import { extrude2D, extrudeProfileRing, getApi, makeProfile2D, safeDelete } from "../manifoldPrimitives";
import { buildWallPattern2D } from "../wallPatterns";
import { collectLidPatternExclusions } from "./lidSnapAndFinish";

function computeLidPatternBounds(model: EnclosureModel): {
  availW: number;
  availD: number;
  clipRadius: number;
  profileShape: ProfileShape;
} | null {
  const { width, depth, wallThickness, cornerRadius = 0, profileShape = "rounded" } = model;
  const isCyl = profileShape === "cylinder";
  const margin = isCyl ? wallThickness + 2.5 : Math.max(wallThickness + 3, cornerRadius + 3);
  const availW = isCyl ? (Math.min(width, depth) / 2 - margin) * 2 : width - 2 * margin;
  const availD = isCyl ? availW : depth - 2 * margin;
  if (availW < 10 || availD < 10) return null;
  return { availW, availD, clipRadius: isCyl ? 0 : Math.max(0, cornerRadius - margin), profileShape };
}

export function addLidPatternIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  thickness: number,
  mirrorY = true,
): void {
  if (!model.lidFlutes || isDomedLidActive(model)) return;
  const grooveDepth = Math.min(0.6, thickness * 0.25);
  if (grooveDepth < 0.15) return;
  const bounds = computeLidPatternBounds(model);
  if (!bounds) return;

  const clipProfile = makeProfile2D(bounds.availW, bounds.availD, bounds.clipRadius, bounds.profileShape);
  let pat2d;
  try {
    pat2d = buildWallPattern2D(
      bounds.availW,
      bounds.availD,
      model.lidPattern ?? "flutes",
      collectLidPatternExclusions(model),
      clipProfile,
    );
  } finally {
    safeDelete(clipProfile);
  }
  if (!pat2d) return;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  const mode = model.lidPatternMode ?? "engrave";
  if (mode === "emboss") {
    adds.push(extrude2D(pat2d, grooveDepth + 0.2, mirrorY ? -grooveDepth : thickness - 0.2, [cx, cy]));
  } else if (mode === "cutout") {
    cuts.push(extrude2D(pat2d, thickness + 2, -1, [cx, cy]));
  } else {
    cuts.push(extrude2D(pat2d, grooveDepth * 2, -grooveDepth, [cx, cy]));
  }
}

function addStackableLidRimIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  opts: { plateW: number; plateD: number; cx: number; cy: number; thickness: number; mirrorY: boolean },
): void {
  if (!isStackableActive(model)) return;
  const rimH = STACKABLE.stepHeightMm;
  const innerW = model.width - 2 * model.wallThickness;
  const innerD = model.depth - 2 * model.wallThickness;
  if (opts.plateW - innerW < 1.4 || opts.plateD - innerD < 1.4) return;
  const rOut = Math.max(0, model.cornerRadius ?? 0);
  const rIn = Math.max(0, rOut - model.wallThickness);
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const z0 = opts.mirrorY ? -rimH : opts.thickness - 0.2;
  adds.push(
    extrudeProfileRing({
      cx: opts.cx,
      cy: opts.cy,
      outerW: opts.plateW,
      outerD: opts.plateD,
      innerW,
      innerD,
      rOut,
      rIn,
      z0,
      height: rimH + 0.2,
      shape,
      angleDeg,
    }),
  );
}

function makeArchVaultSolid(
  spanX: number,
  halfD: number,
  baseOffset: number,
  domeH: number,
  tx: number,
  cy: number,
): Manifold {
  const { CrossSection } = getApi();
  const segs = 28;
  const pts: [number, number][] = [
    [baseOffset, halfD],
    [baseOffset, -halfD],
  ];
  for (let i = segs; i >= 0; i--) {
    if (baseOffset === 0 && (i === 0 || i === segs)) continue;
    const theta = (Math.PI * i) / segs;
    const y = halfD * Math.cos(theta);
    const x2d = Math.max(0, domeH) * Math.sin(theta);
    pts.push([x2d, y]);
  }
  const cs = CrossSection.ofPolygons([pts]);
  let raw: Manifold | null = null;
  let rotated: Manifold | null = null;
  try {
    raw = cs.extrude(spanX);
    rotated = raw.rotate([0, 90, 0]);
    return rotated.translate([tx, cy, 0]);
  } finally {
    safeDelete(rotated);
    safeDelete(raw);
    cs.delete();
  }
}

function addDomedVaultIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  plateW: number,
  plateD: number,
  thickness: number,
): void {
  if (!isDomedLidActive(model)) return;
  const inset = Math.min(3, Math.max(0.6, (model.cornerRadius ?? 0) * 0.4));
  const vaultW = plateW - 2 * inset;
  const vaultD = plateD - 2 * inset;
  const halfD = vaultD / 2;
  const domeH = Math.min(vaultD * 0.4, 24);
  const wallT = Math.max(1.4, thickness);
  if (vaultW <= 2 * wallT + 4 || vaultD <= 2 * wallT + 4 || domeH <= wallT + 2) return;

  adds.push(makeArchVaultSolid(vaultW, halfD, -0.2, domeH, inset, plateD / 2));

  // Two raised chest straps along the vault
  const strapW = Math.max(4, Math.min(8, vaultW * 0.08));
  for (const frac of [0.22, 0.78]) {
    const sx = plateW * frac - strapW / 2;
    adds.push(makeArchVaultSolid(strapW, halfD + 0.5, 0, domeH + 0.5, sx, plateD / 2));
  }

  // Hollow interior opening through the lid plate
  const innerMargin = Math.max(wallT, model.wallThickness + 1.2);
  const innerW = plateW - 2 * innerMargin;
  const innerHalfD = Math.min(halfD - wallT, plateD / 2 - innerMargin);
  const innerDomeH = domeH - wallT;
  if (innerW > 4 && innerHalfD > 4 && innerDomeH > 2) {
    cuts.push(makeArchVaultSolid(innerW, innerHalfD, -(thickness + 0.6), innerDomeH, innerMargin, plateD / 2));
  }
}

export function addLidBorderIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  cuts: Manifold[],
  opts: { plateW: number; plateD: number; cx: number; cy: number; thickness: number; mirrorY: boolean },
): void {
  const { plateW, plateD, cx, cy, thickness, mirrorY } = opts;
  addDomedVaultIfEnabled(model, adds, cuts, plateW, plateD, thickness);
  if (isDomedLidActive(model)) return;
  addStackableLidRimIfEnabled(model, adds, opts);
  if (!model.lidBorder) return;
  const inset = Math.max(2.5, (model.lidChamfer ? (model.lidChamferSize ?? 0.6) : 0) + 2.2);
  const rimW = 1.2;
  const rimH = 0.6;
  const outerW = plateW - 2 * inset;
  const outerD = plateD - 2 * inset;
  const innerW = outerW - 2 * rimW;
  const innerD = outerD - 2 * rimW;
  if (innerW < 6 || innerD < 6) return;
  const rOut = Math.max(0, (model.cornerRadius ?? 0) - inset);
  const rIn = Math.max(0, rOut - rimW);
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const engrave = model.lidBorderMode === "engrave";
  const z0 = engrave ? (mirrorY ? -0.2 : thickness - rimH) : mirrorY ? -rimH : thickness - 0.2;
  const target = engrave ? cuts : adds;
  target.push(
    extrudeProfileRing({ cx, cy, outerW, outerD, innerW, innerD, rOut, rIn, z0, height: rimH + 0.2, shape, angleDeg }),
  );
}

function getRibLayout(model: EnclosureModel, plateW: number, plateD: number) {
  const wall = model.wallThickness ?? 2;
  const needsExtraInset =
    model.lidClosure === "snap" || model.lidClosure === "clamshell" || model.lidClosure === "screws";
  const margin = wall + (needsExtraInset ? 6 : 4);
  const spanW = plateW - 2 * margin;
  const spanD = plateD - 2 * margin;
  return { spanW, spanD };
}

/** Returns alignment pin positions (4 intersections on `#` grid, 2 on `+` / `H`) for split-rib assembly. */
export function getSplitRibPinPositions(
  model: EnclosureModel,
  plateW: number,
  plateD: number,
  cx = plateW / 2,
  cy = plateD / 2,
): [number, number][] {
  const { spanW, spanD } = getRibLayout(model, plateW, plateD);
  if (spanW < 16 || spanD < 16) return [];
  if (model.profileShape === "cylinder") {
    const maxLen =
      model.lidClosure === "thread"
        ? Math.max(0, (getThreadMetrics(model).neckInnerR - 1.5) * 2)
        : Math.min(spanW, spanD);
    if (maxLen < 16) return [];
    return [
      [cx - maxLen * 0.3, cy],
      [cx + maxLen * 0.3, cy],
    ];
  }
  if (spanW >= 90 && spanD >= 90) {
    const dx = spanW * 0.22;
    const dy = spanD * 0.22;
    return [
      [cx - dx, cy - dy],
      [cx + dx, cy - dy],
      [cx - dx, cy + dy],
      [cx + dx, cy + dy],
    ];
  }
  const dy = spanD >= 90 ? spanD * 0.22 : 0;
  return [
    [cx - spanW * 0.3, cy + dy],
    [cx + spanW * 0.3, cy - dy],
  ];
}

function appendLidRibSolids(
  model: EnclosureModel,
  adds: Manifold[],
  opts: { cx: number; cy: number; spanW: number; spanD: number; z0: number; h: number },
): void {
  const { cx, cy, spanW, spanD, z0, h } = opts;
  const ribW = 1.8;
  const { CrossSection } = getApi();
  const pushRib = (w: number, d: number, x: number, y: number) =>
    adds.push(extrude2D(CrossSection.square([w, d], true), h, z0, [x, y]));

  if (model.profileShape === "cylinder") {
    const maxLen =
      model.lidClosure === "thread"
        ? Math.max(0, (getThreadMetrics(model).neckInnerR - 1.5) * 2)
        : Math.min(spanW, spanD);
    if (maxLen < 8) return;
    pushRib(maxLen, ribW, cx, cy);
    pushRib(ribW, maxLen, cx, cy);
    return;
  }
  for (const dy of spanD >= 90 ? [-spanD * 0.22, spanD * 0.22] : [0]) pushRib(spanW, ribW, cx, cy + dy);
  for (const dx of spanW >= 90 ? [-spanW * 0.22, spanW * 0.22] : [0]) pushRib(ribW, spanD, cx + dx, cy);
}

/** Adds underside stiffening ribs (1.8×2.0 mm) inset inside the cavity so they clear walls, lips, and corner posts. */
export function addLidRibsIfEnabled(
  model: EnclosureModel,
  adds: Manifold[],
  opts: {
    plateW: number;
    plateD: number;
    cx: number;
    cy: number;
    thickness: number;
    mirrorY?: boolean;
    skipWhenSplit?: boolean;
    standaloneZ0?: number;
  },
): void {
  const { plateW, plateD, cx, cy, thickness, mirrorY = true, skipWhenSplit = true, standaloneZ0 } = opts;
  const closed = model.lidClosure !== "open" && model.lidClosure !== "slide";
  if (!model.lidRibs || !closed || isDomedLidActive(model) || (skipWhenSplit && isSplitSnapLid(model))) return;
  const { spanW, spanD } = getRibLayout(model, plateW, plateD);
  if (spanW < 8 || spanD < 8) return;

  const ribH = 2.0;
  const z0 = standaloneZ0 ?? (mirrorY ? thickness - 0.2 : -ribH);
  const h = standaloneZ0 !== undefined ? ribH : ribH + 0.2;
  appendLidRibSolids(model, adds, { cx, cy, spanW, spanD, z0, h });
}
