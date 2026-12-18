import type { CrossSection, Manifold, ManifoldToplevel, Vec2 } from "manifold-3d";
import {
  getCylinderFlatSpec,
  type CylinderFlatSpec,
  type EnclosureFeature,
  type EnclosureModel,
  type ProfileShape,
  type TextMode,
} from "./enclosureTypes";
import { CadError } from "../errors";
import { layoutStrokeText } from "./strokeFont";
import { buildTtfTextPolygons } from "./ttfFont";

let manifoldApi: ManifoldToplevel | null = null;

/** Registers the initialized `manifold-3d` WASM module instance used by all CAD primitives. */
export function setManifold(api: ManifoldToplevel): void {
  manifoldApi = api;
}

/** Returns the active `manifold-3d` WASM API, throwing `ERR_MANIFOLD_NOT_INIT` if uninitialized. */
export function getApi(): ManifoldToplevel {
  if (!manifoldApi) throw new CadError("ERR_MANIFOLD_NOT_INIT", "Manifold engine is not initialized.");
  return manifoldApi;
}

function roundedRectPolygon(w: number, d: number, r: number, arcSegs = 8): Vec2[] {
  const hw = w / 2;
  const hd = d / 2;
  const cr = Math.max(0, Math.min(r, hw - 0.05, hd - 0.05));
  if (cr < 0.05) {
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
  }
  const pts: Vec2[] = [];
  const corners: [number, number, number][] = [
    [hw - cr, -hd + cr, -Math.PI / 2],
    [hw - cr, hd - cr, 0],
    [-hw + cr, hd - cr, Math.PI / 2],
    [-hw + cr, -hd + cr, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= arcSegs; i++) {
      const a = a0 + (i / arcSegs) * (Math.PI / 2);
      pts.push([cx + cr * Math.cos(a), cy + cr * Math.sin(a)]);
    }
  }
  return pts;
}

function octagonPolygon(w: number, d: number, chamfer?: number): Vec2[] {
  const hw = w / 2;
  const hd = d / 2;
  const maxC = Math.min(w, d) * 0.32;
  const c = chamfer && chamfer > 0 ? Math.min(maxC, chamfer) : Math.max(1.5, Math.min(w, d) * 0.16);
  return [
    [-hw + c, -hd],
    [hw - c, -hd],
    [hw, -hd + c],
    [hw, hd - c],
    [hw - c, hd],
    [-hw + c, hd],
    [-hw, hd - c],
    [-hw, -hd + c],
  ];
}

/** Builds a centered 2D `CrossSection` (`rounded`, `octagon`, or `cylinder`) of size `w × d` mm. */
export function makeProfile2D(
  w: number,
  d: number,
  r: number,
  shape: ProfileShape = "rounded",
  _angleDeg = 0,
  flat?: CylinderFlatSpec,
): CrossSection {
  const { CrossSection } = getApi();
  if (shape === "cylinder") {
    let cs = CrossSection.circle(Math.min(w, d) / 2, 64);
    if (flat && flat.sides.length > 0 && flat.depth > 0) {
      const R = Math.min(w, d) / 2;
      const dFlat = Math.min(flat.depth, Math.max(0, R * 0.75));
      const limit = R - dFlat;
      if (limit > 2) {
        const xMin = flat.sides.includes("left") ? -limit : -R - 1;
        const xMax = flat.sides.includes("right") ? limit : R + 1;
        const hasFront = flat.mirrorY ? flat.sides.includes("back") : flat.sides.includes("front");
        const hasBack = flat.mirrorY ? flat.sides.includes("front") : flat.sides.includes("back");
        const yMin = hasFront ? -limit : -R - 1;
        const yMax = hasBack ? limit : R + 1;
        const clip = CrossSection.square([xMax - xMin, yMax - yMin], false).translate([xMin, yMin]);
        const clipped = cs.intersect(clip);
        clip.delete();
        cs.delete();
        cs = clipped;
      }
    }
    return cs;
  }
  if (shape === "octagon") {
    return CrossSection.ofPolygons([octagonPolygon(w, d, r > 0 ? r : undefined)]);
  }
  return CrossSection.ofPolygons([roundedRectPolygon(w, d, r)]);
}

/** Safely frees a list of WASM resources (Manifold / CrossSection), idempotent. */
export function safeDelete(...objs: ({ delete: () => void } | null | undefined)[]): void {
  for (const o of objs) {
    if (!o) continue;
    try {
      o.delete();
    } catch {
      // Already freed
    }
  }
}

/** Rotates `source` (Euler degrees) then translates it, freeing `source` and intermediate WASM solids. */
export function rotateAndTranslate(
  source: Manifold,
  rotation: [number, number, number],
  translation: [number, number, number],
): Manifold {
  let rotated: Manifold | null = null;
  try {
    rotated = source.rotate(rotation);
    return rotated.translate(translation);
  } finally {
    safeDelete(source, rotated);
  }
}

/**
 * Extrudes a 2D `CrossSection` along Z by `h` mm (optionally shifted by `xy` in 2D and `z0` along Z)
 * and unconditionally frees the input `CrossSection` and any temporary WASM objects.
 */
export function extrude2D(cs: CrossSection, h: number, z0 = 0, xy?: [number, number]): Manifold {
  const { Manifold } = getApi();
  let target: CrossSection | null = null;
  let m: Manifold;
  try {
    target = xy ? cs.translate(xy) : cs;
    m = Manifold.extrude(target, h);
  } finally {
    safeDelete(cs, target !== cs ? target : null);
  }
  if (z0 === 0) return m;
  try {
    return m.translate([0, 0, z0]);
  } finally {
    safeDelete(m);
  }
}

/** Extrudes a hollow 2D ring (`outer - inner`) centered at `(cx, cy)` from `z0` with thickness `height`. */
export function extrudeProfileRing(
  cx: number,
  cy: number,
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  rOut: number,
  rIn: number,
  z0: number,
  height: number,
  shape: ProfileShape = "rounded",
  angleDeg = 0,
  flat?: CylinderFlatSpec,
): Manifold {
  const outer = makeProfile2D(outerW, outerD, rOut, shape, angleDeg, flat);
  let ring: CrossSection;
  try {
    const inner = makeProfile2D(innerW, innerD, rIn, shape, angleDeg, flat);
    try {
      ring = outer.subtract(inner);
    } finally {
      safeDelete(inner);
    }
  } finally {
    safeDelete(outer);
  }
  return extrude2D(ring, height, z0, [cx, cy]);
}

/** Creates a box `Manifold` centered at `(cx, cy)` in XY and spanning `[z0, z0 + h]` along Z. */
export function boxAt(cx: number, cy: number, z0: number, w: number, d: number, h: number): Manifold {
  const { Manifold } = getApi();
  const b = Manifold.cube([w, d, h], true);
  try {
    return b.translate([cx, cy, z0 + h / 2]);
  } finally {
    safeDelete(b);
  }
}

/** Creates a vertical cylinder `Manifold` of radius `r` centered at `(cx, cy)` and spanning `[z0, z0 + h]`. */
export function cylAt(cx: number, cy: number, z0: number, r: number, h: number, segs = 32): Manifold {
  const { Manifold } = getApi();
  const c = Manifold.cylinder(h, r, r, segs, false);
  try {
    return c.translate([cx, cy, z0]);
  } finally {
    safeDelete(c);
  }
}

/** Cone widening a hole mouth by `size` mm (45° lead-in) so a heat-set insert starts straight. `zTop` is the rim height. */
export function insertEntryChamfer(cx: number, cy: number, zTop: number, boreR: number, size = 0.6): Manifold {
  const { Manifold } = getApi();
  const cone = Manifold.cylinder(size + 0.3, boreR, boreR + size + 0.3, 32, false);
  try {
    return cone.translate([cx, cy, zTop - size]);
  } finally {
    safeDelete(cone);
  }
}

/** Creates a horizontal cylinder/frustum along +X (or -X when `len < 0`) centered at `(cy, cz)` from `x0`. */
export function xCylAt(
  x0: number,
  cy: number,
  cz: number,
  rLow: number,
  rHigh: number,
  len: number,
  segs = 24,
): Manifold {
  const { Manifold } = getApi();
  const raw = Manifold.cylinder(Math.abs(len), rLow, rHigh, segs, false);
  let rot: Manifold | undefined;
  try {
    rot = raw.rotate([0, len >= 0 ? 90 : -90, 0]);
    return rot.translate([x0, cy, cz]);
  } finally {
    safeDelete(rot, raw);
  }
}

/** Extrudes a `ProfileShape` body with a 45° bottom chamfer of size `c` (used for enclosure base and lid outer edge). */
export function extrudeChamferedBase(
  w: number,
  d: number,
  h: number,
  r: number,
  shape: ProfileShape,
  angleDeg: number,
  c: number,
  cx: number,
  cy: number,
  flat?: CylinderFlatSpec,
): Manifold {
  const outerProf = makeProfile2D(w, d, r, shape, angleDeg, flat);
  const eps = 0.05;
  const { Manifold } = getApi();
  let botSlice: Manifold | null = null;
  let topSlice: Manifold | null = null;
  let chamferBase: Manifold | null = null;
  let upperBody: Manifold | null = null;
  try {
    botSlice = extrude2D(makeProfile2D(w - 2 * c, d - 2 * c, Math.max(0, r - c), shape, angleDeg, flat), eps, 0, [
      cx,
      cy,
    ]);
    topSlice = extrude2D(outerProf, eps, c - eps, [cx, cy]);
    chamferBase = Manifold.hull([botSlice, topSlice]);
    upperBody = extrude2D(makeProfile2D(w, d, r, shape, angleDeg, flat), h - c + eps, c - eps, [cx, cy]);
    return unionAll(chamferBase, [upperBody]);
  } finally {
    safeDelete(botSlice, topSlice, chamferBase, upperBody);
  }
}

/**
 * Extrudes a 2D `[out, zOffset]` cross-section along `axis` (`"x"` or `"y"`) centered at `centerAxis`,
 * positioned at `(perpPos, zRef)`, freeing all intermediate WASM objects.
 */
export function extrudeWallRail(
  pts: [number, number][],
  span: number,
  axis: "x" | "y",
  centerAxis: number,
  perpPos: number,
  zRef: number,
): Manifold {
  const { CrossSection } = getApi();
  // For axis "x", rotate([0, 90, 0]) maps (x2d, y2d, z) -> (z, y2d, -x2d), so pass (-zOffset, out)
  // For axis "y", rotate([90, 0, 0]) maps (x2d, y2d, z) -> (x2d, -z, y2d), so pass (out, zOffset)
  const polyPts = axis === "x" ? pts.map(([out, z]) => [-z, out] as [number, number]) : [...pts];
  // Manifold CrossSection requires CCW winding; reverse automatically if CW
  let area2 = 0;
  for (let i = 0; i < polyPts.length; i++) {
    const [x1, y1] = polyPts[i];
    const [x2, y2] = polyPts[(i + 1) % polyPts.length];
    area2 += x1 * y2 - x2 * y1;
  }
  if (area2 < 0) polyPts.reverse();
  const poly = CrossSection.ofPolygons([polyPts]);
  let raw: Manifold | undefined;
  let rot: Manifold | undefined;
  try {
    raw = poly.extrude(span);
    rot = raw.rotate(axis === "x" ? [0, 90, 0] : [90, 0, 0]);
    return rot.translate(
      axis === "x" ? [centerAxis - span / 2, perpPos, zRef] : [perpPos, centerAxis + span / 2, zRef],
    );
  } finally {
    safeDelete(rot, raw, poly);
  }
}

/** Boolean-unions `parts` onto `base`, freeing `base` and all consumed `parts` (emptying `parts`). */
export function unionAll(base: Manifold, parts: Manifold[]): Manifold {
  if (parts.length === 0) return base;
  const { Manifold } = getApi();
  try {
    return Manifold.union([base, ...parts]);
  } finally {
    safeDelete(base, ...parts);
    parts.length = 0;
  }
}

/** Boolean-subtracts `cutters` from `base`, freeing `base` and all consumed `cutters` (emptying `cutters`). */
export function diffAll(base: Manifold, cutters: Manifold[]): Manifold {
  if (cutters.length === 0) return base;
  const { Manifold } = getApi();
  try {
    return Manifold.difference([base, ...cutters]);
  } finally {
    safeDelete(base, ...cutters);
    cutters.length = 0;
  }
}

/** Builds a positioned cutter `Manifold` punching a round, slot, or rectangular cutout through a side wall. */
export function makeWallCutoutSolid(
  f: Extract<EnclosureFeature, { kind: "wall-cutout" }>,
  width: number,
  depth: number,
  wallT: number,
): Manifold {
  const { CrossSection } = getApi();
  const prof =
    f.shape === "round"
      ? CrossSection.circle(Math.min(f.width, f.height) / 2, 32)
      : f.shape === "slot"
        ? makeProfile2D(f.width, f.height, Math.min(f.width, f.height) / 2 - 0.1)
        : CrossSection.square([f.width, f.height], true);

  if (f.depth && f.depth > 0) {
    const pocketD = Math.max(0.3, Math.min(wallT - 0.4, f.depth));
    const cutDepth = pocketD + 0.5;
    if (f.wall === "front") {
      return rotateAndTranslate(extrude2D(prof, cutDepth, -pocketD), [90, 0, 0], [f.pos, 0, f.z]);
    } else if (f.wall === "back") {
      return rotateAndTranslate(extrude2D(prof, cutDepth, -0.5), [90, 0, 0], [f.pos, depth, f.z]);
    } else if (f.wall === "left") {
      return rotateAndTranslate(extrude2D(prof, cutDepth, -0.5), [90, 0, 90], [0, f.pos, f.z]);
    } else {
      return rotateAndTranslate(extrude2D(prof, cutDepth, -pocketD), [90, 0, 90], [width, f.pos, f.z]);
    }
  }

  const cutDepth = wallT + 2;
  const raw = extrude2D(prof, cutDepth, -cutDepth / 2);

  if (f.wall === "front") {
    return rotateAndTranslate(raw, [90, 0, 0], [f.pos, wallT / 2, f.z]);
  } else if (f.wall === "back") {
    return rotateAndTranslate(raw, [90, 0, 0], [f.pos, depth - wallT / 2, f.z]);
  } else if (f.wall === "left") {
    return rotateAndTranslate(raw, [90, 0, 90], [wallT / 2, f.pos, f.z]);
  } else {
    return rotateAndTranslate(raw, [90, 0, 90], [width - wallT / 2, f.pos, f.z]);
  }
}

function getFaceExtrudeMetrics(
  f: { face: "lid" | "front" | "back" | "left" | "right"; depth: number; mode?: TextMode },
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean },
) {
  const mode: TextMode = f.mode ?? "engrave";
  const t = opts?.lidThickness ?? 2.4;
  const d =
    mode === "cutout"
      ? (f.face === "lid" ? t : model.wallThickness) + 1.0
      : mode === "emboss"
        ? Math.max(0.4, Math.min(2.0, f.depth))
        : Math.max(0.3, Math.min(1.2, f.depth));
  const extH = mode === "cutout" ? d + 1.0 : d + 0.2;
  return { mode, t, d, extH };
}

function makeClipRect(xMin: number, yMin: number, w: number, h: number): CrossSection {
  const { CrossSection } = getApi();
  const rect = CrossSection.square([Math.max(0.1, w), Math.max(0.1, h)]);
  try {
    return rect.translate([xMin, yMin]);
  } finally {
    safeDelete(rect);
  }
}

function clipCrossSection(source: CrossSection, clip: CrossSection): CrossSection {
  try {
    return source.intersect(clip);
  } finally {
    safeDelete(source, clip);
  }
}

function polygonSignedArea(poly: readonly (readonly [number, number])[]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    area += x1 * y2 - x2 * y1;
  }
  return area * 0.5;
}

/** Subtracts thin vertical stencil bridges across any interior holes so cutout islands stay attached. */
function addStencilBridgesForCutout(cs: CrossSection): CrossSection {
  const holes = cs.toPolygons().filter((poly) => poly.length >= 3 && polygonSignedArea(poly) < -1e-6);
  if (holes.length === 0) return cs;
  const bounds = cs.bounds();
  const yMin = bounds.min[1] - 1;
  const yH = bounds.max[1] - bounds.min[1] + 2;
  const bridgeCenters: number[] = [];
  for (const hole of holes) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [x] of hole) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    const cx = (minX + maxX) / 2;
    if (!bridgeCenters.some((existing) => Math.abs(existing - cx) < 0.4)) {
      bridgeCenters.push(cx);
    }
  }
  let current = cs;
  const bridgeW = 1.0;
  for (const cx of bridgeCenters) {
    const bridge = makeClipRect(cx - bridgeW / 2, yMin, bridgeW, yH);
    try {
      const next = current.subtract(bridge);
      current.delete();
      current = next;
    } finally {
      safeDelete(bridge);
    }
  }
  return current;
}

function placeFaceCrossSection(
  cs: CrossSection,
  f: {
    face: "lid" | "front" | "back" | "left" | "right";
    u: number;
    v: number;
    depth: number;
    rotation?: number;
    mode?: TextMode;
  },
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean },
): Manifold {
  const { CrossSection } = getApi();
  const { mode, t, d, extH } = getFaceExtrudeMetrics(f, model, opts);
  const mirrorY = opts?.mirrorLidY ?? true;
  const rotDeg = f.rotation ?? 0;
  let oriented = cs;
  if (rotDeg !== 0) {
    oriented = cs.rotate(rotDeg);
    cs.delete();
  }
  if (f.face === "lid") {
    const margin = 0.5;
    let lidClip: CrossSection;
    if (model.profileShape === "cylinder") {
      const r = Math.max(1, Math.min(model.width, model.depth) / 2 - margin);
      const circle = CrossSection.circle(r, 48);
      try {
        lidClip = circle.translate([model.width / 2 - f.u, model.depth / 2 - f.v]);
      } finally {
        safeDelete(circle);
      }
    } else {
      lidClip = makeClipRect(
        margin - f.u,
        margin - f.v,
        Math.max(1, model.width - 2 * margin),
        Math.max(1, model.depth - 2 * margin),
      );
    }
    const clipped = clipCrossSection(oriented, lidClip);
    const bridged = mode === "cutout" ? addStencilBridgesForCutout(clipped) : clipped;
    const lidCs = mirrorY ? bridged.mirror([0, 1]) : bridged;
    if (mirrorY) bridged.delete();
    const zStart = mode === "emboss" ? (mirrorY ? -d : t - 0.2) : mode === "cutout" ? -0.5 : mirrorY ? -0.2 : t - d;
    return extrude2D(lidCs, extH, zStart, [f.u, mirrorY ? model.depth - f.v : f.v]);
  }

  const isCyl = model.profileShape === "cylinder";
  const flat = isCyl ? getCylinderFlatSpec(model) : undefined;
  const isFlatSide = Boolean(flat?.sides.includes(f.face));
  const R = Math.min(model.width, model.depth) / 2;
  const du = Math.max(-R + 2, Math.min(R - 2, f.u - R));
  const marginBottom = model.hollow ? Math.max(0.5, model.floorThickness * 0.5) : 0.5;
  const wallClipH = Math.max(1, model.height - marginBottom - 0.5);

  if (isCyl && !isFlatSide) {
    const ratio = du / R;
    const ortho = Math.sqrt(Math.max(0, 1 - ratio * ratio));
    let nx = 0;
    let ny = 0;
    if (f.face === "front") {
      nx = ratio;
      ny = -ortho;
    } else if (f.face === "back") {
      nx = ratio;
      ny = ortho;
    } else if (f.face === "left") {
      nx = -ortho;
      ny = ratio;
    } else {
      nx = ortho;
      ny = ratio;
    }
    const sx = model.width / 2 + R * nx;
    const sy = model.depth / 2 + R * ny;
    const rotZ = (Math.atan2(nx, -ny) * 180) / Math.PI;
    const cylEdgeSag =
      mode === "engrave"
        ? Math.max(0, Math.min(model.wallThickness - d - 0.25, 1.0))
        : Math.min(model.wallThickness * 0.55, 1.0);
    const z0 =
      mode === "emboss"
        ? -(cylEdgeSag + 0.3)
        : mode === "cutout"
          ? -(model.wallThickness + cylEdgeSag + 1.0)
          : -(d + cylEdgeSag);
    const cylExtH =
      mode === "emboss"
        ? d + cylEdgeSag + 0.3
        : mode === "cutout"
          ? model.wallThickness + cylEdgeSag + 1.5
          : d + cylEdgeSag + 0.3;
    const clippedCyl = clipCrossSection(oriented, makeClipRect(-R, marginBottom - f.v, 2 * R, wallClipH));
    const bridgedCyl = mode === "cutout" ? addStencilBridgesForCutout(clippedCyl) : clippedCyl;
    const raw = extrude2D(bridgedCyl, cylExtH, z0, [0, f.v]);
    return rotateAndTranslate(raw, [90, 0, rotZ], [sx, sy, 0]);
  }

  const sag = !isCyl ? 0 : flat!.depth;
  const wallExtH = extH;
  const faceW = f.face === "front" || f.face === "back" ? model.width : model.depth;
  const marginU = Math.max(0.5, model.wallThickness * 0.5);
  const wallClipW = Math.max(1, faceW - 2 * marginU);
  const wallClip = makeClipRect(marginU - f.u, marginBottom - f.v, wallClipW, wallClipH);

  const finishWall = (wallCs: CrossSection) => {
    const clipped = clipCrossSection(wallCs, wallClip);
    return mode === "cutout" ? addStencilBridgesForCutout(clipped) : clipped;
  };

  if (f.face === "front") {
    const raw = extrude2D(finishWall(oriented), wallExtH, 0, [f.u, f.v]);
    const yOff = mode === "emboss" ? sag + 0.2 : mode === "cutout" ? sag + model.wallThickness + 1.0 : sag + d;
    return rotateAndTranslate(raw, [90, 0, 0], [0, yOff, 0]);
  }
  if (f.face === "back") {
    const backCs = oriented.mirror([1, 0]);
    oriented.delete();
    const raw = extrude2D(finishWall(backCs), wallExtH, 0, [f.u, f.v]);
    const yOff =
      mode === "emboss" ? model.depth - sag + d : mode === "cutout" ? model.depth - sag + 0.5 : model.depth - sag + 0.2;
    return rotateAndTranslate(raw, [90, 0, 0], [0, yOff, 0]);
  }
  if (f.face === "left") {
    const leftCs = oriented.mirror([1, 0]);
    oriented.delete();
    const raw = extrude2D(finishWall(leftCs), wallExtH, 0, [f.u, f.v]);
    const xOff = mode === "emboss" ? sag - d : mode === "cutout" ? sag - 0.5 : sag - 0.2;
    return rotateAndTranslate(raw, [90, 0, 90], [xOff, 0, 0]);
  }
  const raw = extrude2D(finishWall(oriented), wallExtH, 0, [f.u, f.v]);
  const xOff =
    mode === "emboss"
      ? model.width - sag - 0.2
      : mode === "cutout"
        ? model.width - sag - model.wallThickness - 1.0
        : model.width - sag - d;
  return rotateAndTranslate(raw, [90, 0, 90], [xOff, 0, 0]);
}

/** Generates 3D solids for engraving, embossing, or cutting an SVG icon/logo onto a wall or lid face. */
export function makeSvgCutters(
  f: Extract<EnclosureFeature, { kind: "svg" }>,
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean },
): Manifold[] {
  const { CrossSection } = getApi();
  const scaled = f.polygons.map((poly) => poly.map(([x, y]): [number, number] => [x * f.size, y * f.size]));
  const cs = CrossSection.ofPolygons(scaled, f.fillRule ?? "EvenOdd");
  if (cs.isEmpty()) {
    cs.delete();
    return [];
  }
  return [placeFaceCrossSection(cs, f, model, opts)];
}

/** Generates 3D capsule-stroke cutter solids for engraving a text feature onto a wall or lid face. */
export function makeTextCutters(
  f: Extract<EnclosureFeature, { kind: "text" }>,
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean },
): Manifold[] {
  const { CrossSection } = getApi();
  const { mode, t, d, extH } = getFaceExtrudeMetrics(f, model, opts);
  const placeTextCrossSection = (cs: CrossSection): Manifold => placeFaceCrossSection(cs, f, model, opts);

  const ttfGroups = f.font ? buildTtfTextPolygons(f.text, f.fontSize, f.align ?? "center", f.font) : null;
  if (ttfGroups !== null) {
    const cutters: Manifold[] = [];
    try {
      for (const rings of ttfGroups) {
        const cs = CrossSection.ofPolygons(rings, "NonZero");
        cutters.push(placeTextCrossSection(cs));
      }
      return cutters;
    } catch (error) {
      safeDelete(...cutters);
      throw error;
    }
  }

  const { segments, strokeWidth } = layoutStrokeText(f.text, f.fontSize, f.align ?? "center", f.font ?? "sans");
  if (segments.length === 0) return [];
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const cutters: Manifold[] = [];
  try {
    for (const [ox1, oy1, ox2, oy2] of segments) {
      const x1 = ox1 * cos - oy1 * sin;
      const y1 = ox1 * sin + oy1 * cos;
      const x2 = ox2 * cos - oy2 * sin;
      const y2 = ox2 * sin + oy2 * cos;

      const buildCapsule2D = (ax: number, ay: number, bx: number, by: number): CrossSection => {
        const len = Math.hypot(bx - ax, by - ay);
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        if (len < 0.05) {
          const c = CrossSection.circle(strokeWidth / 2, 12);
          try {
            return c.translate([mx, my]);
          } finally {
            safeDelete(c);
          }
        }
        const angleDeg = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
        const base = CrossSection.ofPolygons([
          roundedRectPolygon(len + strokeWidth, strokeWidth, strokeWidth * 0.45, 4),
        ]);
        let rot: CrossSection | null = null;
        try {
          rot = base.rotate(angleDeg);
          return rot.translate([mx, my]);
        } finally {
          safeDelete(base, rot);
        }
      };

      if (f.face === "lid") {
        const mirrorY = opts?.mirrorLidY ?? true;
        const sy1 = mirrorY ? model.depth - (f.v + y1) : f.v + y1;
        const sy2 = mirrorY ? model.depth - (f.v + y2) : f.v + y2;
        const zStart = mode === "emboss" ? (mirrorY ? -d : t - 0.2) : mode === "cutout" ? -0.5 : mirrorY ? -0.2 : t - d;
        cutters.push(extrude2D(buildCapsule2D(f.u + x1, sy1, f.u + x2, sy2), extH, zStart));
      } else if (f.face === "front") {
        const raw = extrude2D(buildCapsule2D(f.u + x1, f.v + y1, f.u + x2, f.v + y2), extH, 0);
        const yOff = mode === "emboss" ? 0.2 : mode === "cutout" ? model.wallThickness + 1.0 : d;
        cutters.push(rotateAndTranslate(raw, [90, 0, 0], [0, yOff, 0]));
      } else if (f.face === "back") {
        const raw = extrude2D(buildCapsule2D(f.u - x1, f.v + y1, f.u - x2, f.v + y2), extH, 0);
        const yOff = mode === "emboss" ? model.depth + d : mode === "cutout" ? model.depth + 0.5 : model.depth + 0.2;
        cutters.push(rotateAndTranslate(raw, [90, 0, 0], [0, yOff, 0]));
      } else if (f.face === "left") {
        const raw = extrude2D(buildCapsule2D(f.u - x1, f.v + y1, f.u - x2, f.v + y2), extH, 0);
        const xOff = mode === "emboss" ? -d : mode === "cutout" ? -0.5 : -0.2;
        cutters.push(rotateAndTranslate(raw, [90, 0, 90], [xOff, 0, 0]));
      } else {
        const raw = extrude2D(buildCapsule2D(f.u + x1, f.v + y1, f.u + x2, f.v + y2), extH, 0);
        const xOff =
          mode === "emboss"
            ? model.width - 0.2
            : mode === "cutout"
              ? model.width - model.wallThickness - 1.0
              : model.width - d;
        cutters.push(rotateAndTranslate(raw, [90, 0, 90], [xOff, 0, 0]));
      }
    }
    return cutters;
  } catch (error) {
    safeDelete(...cutters);
    throw error;
  }
}

/**
 * Builds the separate 35 mm DIN rail clip (EN 60715), laid flat on its side (z = 0..20 mm):
 * support-free, layers aligned with the C-profile (5x stronger clip flex), with 2 M3 pilot holes (20 mm pitch).
 */
export function buildDinClip(opts?: { railSize?: 15 | 35; clipWidth?: number }): { solid: Manifold; volume: number } {
  const { CrossSection, Manifold } = getApi();
  const railSize = opts?.railSize === 15 ? 15 : 35;
  const clipWidth = Math.max(10, Math.min(40, opts?.clipWidth ?? 20));
  const half = railSize === 15 ? 7.7 : 17.7;
  const holeX = railSize === 15 ? 5 : 10;
  // 2D profile in the XY plane: X = rail axis, Y = depth under box (0 = box mounting face, +11 = rail side)
  const poly: Vec2[] = [
    [-(half + 7.3), 0], // screwdriver release tab on spring side
    [half + 3.8, 0], // top base edge
    [half + 3.8, 10.5], // top fixed hook (outer)
    [half - 2.9, 10.5], // top fixed hook lip
    [half - 2.9, 8.2], // top rail underside seat
    [half, 8.2], // top rail groove bottom
    [half, 4.0], // rail back (4 mm base)
    [-half, 4.0], // rail back on spring side
    [-half, 8.0], // bottom rail groove bottom
    [-(half - 2.5), 8.0], // bottom spring hook lip
    [-(half - 2.5), 9.8], // 45° snap-in ramp
    [-(half - 0.2), 11.2],
    [-(half + 3.5), 11.2], // spring arm
    [-(half + 3.5), 3.2], // tab junction
    [-(half + 7.3), 3.2], // release tab tip
  ];
  const cs = CrossSection.ofPolygons([poly]);
  let clip = extrude2D(cs, clipWidth, 0);
  const cuts: Manifold[] = [];
  try {
    // 2 M3 pilot holes (Ø2.8 mm) at x = ±holeX, drilled perpendicular to the base (Y axis) centered at Z = clipWidth/2
    for (const hx of [-holeX, holeX]) {
      const raw = Manifold.cylinder(6, 1.4, 1.4, 24, true);
      cuts.push(rotateAndTranslate(raw, [90, 0, 0], [hx, 2.0, clipWidth / 2]));
    }
    clip = diffAll(clip, cuts);
    return { solid: clip, volume: clip.volume() };
  } catch (error) {
    safeDelete(clip, ...cuts);
    throw error;
  }
}

/** Iterates over every triangle of `solid.getMesh()`, invoking `visit` with vertex positions and unit face normal. */
function forEachMeshTriangle(
  solid: Manifold,
  visit: (
    t: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    nx: number,
    ny: number,
    nz: number,
  ) => void,
): void {
  const mesh = solid.getMesh();
  const numProp = mesh.numProp;
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  const triCount = tv.length / 3;

  for (let t = 0; t < triCount; t++) {
    const i0 = tv[t * 3] * numProp;
    const i1 = tv[t * 3 + 1] * numProp;
    const i2 = tv[t * 3 + 2] * numProp;
    const ax = vp[i0],
      ay = vp[i0 + 1],
      az = vp[i0 + 2];
    const bx = vp[i1],
      by = vp[i1 + 1],
      bz = vp[i1 + 2];
    const cx = vp[i2],
      cy = vp[i2 + 1],
      cz = vp[i2 + 2];

    const e1x = bx - ax,
      e1y = by - ay,
      e1z = bz - az;
    const e2x = cx - ax,
      e2y = cy - ay,
      e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    visit(t, ax, ay, az, bx, by, bz, cx, cy, cz, nx / nLen, ny / nLen, nz / nLen);
  }
}

/**
 * Converts a Manifold into flat buffers (unindexed triangles + per-face normals) for crisp CAD shading in Three.js.
 */
export function manifoldToMeshData(solid: Manifold): {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
} {
  const triCount = solid.getMesh().triVerts.length / 3;
  const vertices = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const triangles = new Uint32Array(triCount * 3);

  forEachMeshTriangle(solid, (t, ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz) => {
    const base = t * 9;
    vertices[base] = ax;
    vertices[base + 1] = ay;
    vertices[base + 2] = az;
    vertices[base + 3] = bx;
    vertices[base + 4] = by;
    vertices[base + 5] = bz;
    vertices[base + 6] = cx;
    vertices[base + 7] = cy;
    vertices[base + 8] = cz;
    for (let k = 0; k < 3; k++) {
      normals[base + k * 3] = nx;
      normals[base + k * 3 + 1] = ny;
      normals[base + k * 3 + 2] = nz;
    }
    triangles[t * 3] = t * 3;
    triangles[t * 3 + 1] = t * 3 + 1;
    triangles[t * 3 + 2] = t * 3 + 2;
  });
  return { vertices, normals, triangles };
}

/**
 * Exports a Manifold directly to binary STL (standard 3D printer format, in mm).
 */
export function manifoldToBinaryStl(solid: Manifold): ArrayBuffer {
  const triCount = solid.getMesh().triVerts.length / 3;
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  forEachMeshTriangle(solid, (t, ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz) => {
    const off = 84 + t * 50;
    view.setFloat32(off, nx, true);
    view.setFloat32(off + 4, ny, true);
    view.setFloat32(off + 8, nz, true);
    view.setFloat32(off + 12, ax, true);
    view.setFloat32(off + 16, ay, true);
    view.setFloat32(off + 20, az, true);
    view.setFloat32(off + 24, bx, true);
    view.setFloat32(off + 28, by, true);
    view.setFloat32(off + 32, bz, true);
    view.setFloat32(off + 36, cx, true);
    view.setFloat32(off + 40, cy, true);
    view.setFloat32(off + 44, cz, true);
    view.setUint16(off + 48, 0, true);
  });
  return buf;
}

/**
 * Builds a watertight helical trapezoidal screw-thread ridge around `+Z` centered at `(cx, cy)`.
 * Positive `depth` protrudes radially outward (male thread or female cutter).
 */
export function makeHelicalThread(
  cx: number,
  cy: number,
  zStart: number,
  rRoot: number,
  depth: number,
  pitch: number,
  turns: number,
  halfRoot: number,
  halfCrest: number,
  segsPerTurn = 36,
): Manifold {
  const { Manifold, Mesh } = getApi();
  const steps = Math.max(8, Math.round(turns * segsPerTurn));
  const maxTheta = turns * Math.PI * 2;
  const fadeTheta = Math.min(Math.PI * 0.5, maxTheta * 0.25);
  const verts: number[] = [];
  const tris: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * maxTheta;
    const taper = fadeTheta > 0 ? Math.min(1, theta / fadeTheta, (maxTheta - theta) / fadeTheta) : 1;
    const d = depth * Math.max(0.08, taper);
    const rOut = rRoot + d;
    const zC = zStart + (theta / (Math.PI * 2)) * pitch;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    verts.push(
      cx + rRoot * c,
      cy + rRoot * s,
      zC - halfRoot,
      cx + rOut * c,
      cy + rOut * s,
      zC - halfCrest,
      cx + rOut * c,
      cy + rOut * s,
      zC + halfCrest,
      cx + rRoot * c,
      cy + rRoot * s,
      zC + halfRoot,
    );
  }

  for (let i = 0; i < steps; i++) {
    const b0 = i * 4;
    const b1 = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      tris.push(b0 + k, b1 + k, b1 + kn, b0 + k, b1 + kn, b0 + kn);
    }
  }
  tris.push(0, 1, 2, 0, 2, 3);
  const last = steps * 4;
  tris.push(last, last + 3, last + 2, last, last + 2, last + 1);

  const mesh = new Mesh({
    numProp: 3,
    vertProperties: new Float32Array(verts),
    triVerts: new Uint32Array(tris),
  });
  return new Manifold(mesh);
}
