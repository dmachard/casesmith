import type { CrossSection, Manifold } from "manifold-3d";
import { type EnclosureFeature, type EnclosureModel, type TextMode } from "./enclosureTypes";
import { getCylinderFlatSpec } from "./enclosureMetrics";
import { extrude2D, getApi, rotateAndTranslate, roundedRectPolygon, safeDelete } from "./manifoldPrimitives";
import { layoutStrokeText } from "./strokeFont";
import { buildTtfTextPolygons } from "./ttfFont";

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

interface LidCrossSectionOpts {
  oriented: CrossSection;
  f: { u: number; v: number };
  model: EnclosureModel;
  mode: TextMode;
  t: number;
  d: number;
  extH: number;
  mirrorY: boolean;
}

function placeLidCrossSection({ oriented, f, model, mode, t, d, extH, mirrorY }: LidCrossSectionOpts): Manifold {
  const { CrossSection } = getApi();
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

function placeCylinderWallCrossSection(
  oriented: CrossSection,
  f: { face: "front" | "back" | "left" | "right"; u: number; v: number },
  model: EnclosureModel,
  mode: TextMode,
  d: number,
  marginBottom: number,
  wallClipH: number,
): Manifold {
  const R = Math.min(model.width, model.depth) / 2;
  const du = Math.max(-R + 2, Math.min(R - 2, f.u - R));
  const ratio = du / R;
  const ortho = Math.sqrt(Math.max(0, 1 - ratio * ratio));
  const normalMap: Record<typeof f.face, [number, number]> = {
    front: [ratio, -ortho],
    back: [ratio, ortho],
    left: [-ortho, ratio],
    right: [ortho, ratio],
  };
  const [nx, ny] = normalMap[f.face];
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

function getPlanarWallTransform(
  face: "front" | "back" | "left" | "right",
  model: EnclosureModel,
  mode: TextMode,
  d: number,
  sag: number,
): { rotZ: number; tx: number; ty: number } {
  const pick = (emboss: number, cutout: number, engrave: number) =>
    mode === "emboss" ? emboss : mode === "cutout" ? cutout : engrave;
  const byFace = {
    front: { rotZ: 0, tx: 0, ty: pick(sag + 0.2, sag + model.wallThickness + 1.0, sag + d) },
    back: {
      rotZ: 0,
      tx: 0,
      ty: pick(model.depth - sag + d, model.depth - sag + 0.5, model.depth - sag + 0.2),
    },
    left: { rotZ: 90, tx: pick(sag - d, sag - 0.5, sag - 0.2), ty: 0 },
    right: {
      rotZ: 90,
      tx: pick(model.width - sag - 0.2, model.width - sag - model.wallThickness - 1.0, model.width - sag - d),
      ty: 0,
    },
  };
  return byFace[face];
}

interface PlanarWallCrossSectionOpts {
  oriented: CrossSection;
  f: { face: "front" | "back" | "left" | "right"; u: number; v: number };
  model: EnclosureModel;
  mode: TextMode;
  d: number;
  wallExtH: number;
  sag: number;
  marginBottom: number;
  wallClipH: number;
}

function placePlanarWallCrossSection({
  oriented,
  f,
  model,
  mode,
  d,
  wallExtH,
  sag,
  marginBottom,
  wallClipH,
}: PlanarWallCrossSectionOpts): Manifold {
  const faceW = f.face === "front" || f.face === "back" ? model.width : model.depth;
  const marginU = Math.max(0.5, model.wallThickness * 0.5);
  const wallClip = makeClipRect(marginU - f.u, marginBottom - f.v, Math.max(1, faceW - 2 * marginU), wallClipH);
  const mirror = f.face === "back" || f.face === "left";
  const wallCs = mirror ? oriented.mirror([1, 0]) : oriented;
  if (mirror) oriented.delete();
  const clipped = clipCrossSection(wallCs, wallClip);
  const finalCs = mode === "cutout" ? addStencilBridgesForCutout(clipped) : clipped;
  const raw = extrude2D(finalCs, wallExtH, 0, [f.u, f.v]);
  const { rotZ, tx, ty } = getPlanarWallTransform(f.face, model, mode, d, sag);
  return rotateAndTranslate(raw, [90, 0, rotZ], [tx, ty, 0]);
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
  const { mode, t, d, extH } = getFaceExtrudeMetrics(f, model, opts);
  const rotDeg = f.rotation ?? 0;
  const oriented = rotDeg !== 0 ? cs.rotate(rotDeg) : cs;
  if (rotDeg !== 0) cs.delete();
  if (f.face === "lid") {
    return placeLidCrossSection({ oriented, f, model, mode, t, d, extH, mirrorY: opts?.mirrorLidY ?? true });
  }
  const isCyl = model.profileShape === "cylinder";
  const flat = isCyl ? getCylinderFlatSpec(model) : undefined;
  const isFlatSide = Boolean(flat?.sides.includes(f.face));
  const marginBottom = model.hollow ? Math.max(0.5, model.floorThickness * 0.5) : 0.5;
  const wallClipH = Math.max(1, model.height - marginBottom - 0.5);
  const wallFace = { face: f.face, u: f.u, v: f.v };
  if (isCyl && !isFlatSide) {
    return placeCylinderWallCrossSection(oriented, wallFace, model, mode, d, marginBottom, wallClipH);
  }
  return placePlanarWallCrossSection({
    oriented,
    f: wallFace,
    model,
    mode,
    d,
    wallExtH: extH,
    sag: isCyl ? flat!.depth : 0,
    marginBottom,
    wallClipH,
  });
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

function buildStrokeCapsule2D(ax: number, ay: number, bx: number, by: number, strokeWidth: number): CrossSection {
  const { CrossSection } = getApi();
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
  const base = CrossSection.ofPolygons([roundedRectPolygon(len + strokeWidth, strokeWidth, strokeWidth * 0.45, 4)]);
  let rot: CrossSection | null = null;
  try {
    rot = base.rotate(angleDeg);
    return rot.translate([mx, my]);
  } finally {
    safeDelete(base, rot);
  }
}

interface StrokeCapsuleOpts {
  f: Extract<EnclosureFeature, { kind: "text" }>;
  model: EnclosureModel;
  mode: TextMode;
  t: number;
  d: number;
  extH: number;
  seg: [number, number, number, number];
  buildCapsule2D: (ax: number, ay: number, bx: number, by: number) => CrossSection;
  mirrorLidY?: boolean;
}

function placeStrokeCapsule({
  f,
  model,
  mode,
  t,
  d,
  extH,
  seg,
  buildCapsule2D,
  mirrorLidY = true,
}: StrokeCapsuleOpts): Manifold {
  const [x1, y1, x2, y2] = seg;
  if (f.face === "lid") {
    const sy1 = mirrorLidY ? model.depth - (f.v + y1) : f.v + y1;
    const sy2 = mirrorLidY ? model.depth - (f.v + y2) : f.v + y2;
    const zStart =
      mode === "emboss" ? (mirrorLidY ? -d : t - 0.2) : mode === "cutout" ? -0.5 : mirrorLidY ? -0.2 : t - d;
    return extrude2D(buildCapsule2D(f.u + x1, sy1, f.u + x2, sy2), extH, zStart);
  }
  const pick = (emboss: number, cutout: number, engrave: number) =>
    mode === "emboss" ? emboss : mode === "cutout" ? cutout : engrave;
  const mirrorX = f.face === "back" || f.face === "left";
  const sx1 = mirrorX ? f.u - x1 : f.u + x1;
  const sx2 = mirrorX ? f.u - x2 : f.u + x2;
  const raw = extrude2D(buildCapsule2D(sx1, f.v + y1, sx2, f.v + y2), extH, 0);
  const tr = {
    front: { rotZ: 0, tx: 0, ty: pick(0.2, model.wallThickness + 1.0, d) },
    back: { rotZ: 0, tx: 0, ty: pick(model.depth + d, model.depth + 0.5, model.depth + 0.2) },
    left: { rotZ: 90, tx: pick(-d, -0.5, -0.2), ty: 0 },
    right: { rotZ: 90, tx: pick(model.width - 0.2, model.width - model.wallThickness - 1.0, model.width - d), ty: 0 },
  }[f.face];
  return rotateAndTranslate(raw, [90, 0, tr.rotZ], [tr.tx, tr.ty, 0]);
}

/** Generates 3D capsule-stroke cutter solids for engraving a text feature onto a wall or lid face. */
export function makeTextCutters(
  f: Extract<EnclosureFeature, { kind: "text" }>,
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean },
): Manifold[] {
  const { CrossSection } = getApi();
  const { mode, t, d, extH } = getFaceExtrudeMetrics(f, model, opts);
  const ttfGroups = f.font ? buildTtfTextPolygons(f.text, f.fontSize, f.align ?? "center", f.font) : null;
  if (ttfGroups !== null) {
    const cutters: Manifold[] = [];
    try {
      for (const rings of ttfGroups) {
        cutters.push(placeFaceCrossSection(CrossSection.ofPolygons(rings, "NonZero"), f, model, opts));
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
  const buildCapsule2D = (ax: number, ay: number, bx: number, by: number): CrossSection =>
    buildStrokeCapsule2D(ax, ay, bx, by, strokeWidth);

  const cutters: Manifold[] = [];
  try {
    for (const [ox1, oy1, ox2, oy2] of segments) {
      const seg: [number, number, number, number] = [
        ox1 * cos - oy1 * sin,
        ox1 * sin + oy1 * cos,
        ox2 * cos - oy2 * sin,
        ox2 * sin + oy2 * cos,
      ];
      cutters.push(
        placeStrokeCapsule({ f, model, mode, t, d, extH, seg, buildCapsule2D, mirrorLidY: opts?.mirrorLidY }),
      );
    }
    return cutters;
  } catch (error) {
    safeDelete(...cutters);
    throw error;
  }
}
