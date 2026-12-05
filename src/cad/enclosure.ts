import type { CrossSection, Manifold, ManifoldToplevel, Vec2 } from "manifold-3d";
import { CadError } from "./errors";
import { layoutStrokeText, measureStrokeText, type TextAlign } from "./strokeFont";

export type WallSide = "front" | "back" | "left" | "right";
export type LidClosure = "snap" | "screws" | "slide" | "clamshell" | "open" | "tower";
export type ProfileShape = "rounded" | "cylinder" | "octagon";
export type VentilationMode = "none" | "lid" | "sides" | "both";

export type EnclosureFeature =
  | { id: string; kind: "hole"; x: number; y: number; diameter: number }
  | { id: string; kind: "cutout"; x: number; y: number; width: number; height: number }
  | {
      id: string;
      kind: "standoff";
      x: number;
      y: number;
      outerDiameter: number;
      holeDiameter: number;
      height: number;
    }
  | {
      id: string;
      kind: "wall-cutout";
      wall: WallSide;
      pos: number;
      z: number;
      width: number;
      height: number;
      shape: "rect" | "round" | "slot";
    }
  | {
      id: string;
      kind: "lid-cutout";
      x: number;
      y: number;
      width: number;
      height: number;
      shape: "rect" | "round" | "slot";
    }
  | {
      id: string;
      kind: "text";
      face: "lid" | WallSide;
      text: string;
      u: number;
      v: number;
      fontSize: number;
      depth: number;
      rotation?: number;
      align?: TextAlign;
    };

export interface VerticalPcbGuide {
  /** "x" = PCB spanning X (tower), "y" = PCB spanning Y (cylinder) */
  axis: "x" | "y";
  /** Center position of the slot (Y if axis="x", X if axis="y") */
  slotCenter: number;
  spanStart: number;
  spanEnd: number;
  /** Starting Z height of the guide rail (defaults to floorThickness; > floor for an upper tier) */
  zStart?: number;
  zEnd: number;
  /** Support Z height beneath the PCB (fills the bottom of the U-channel to hold a raised PCB flush with the lid) */
  pcbBottomZ?: number;
}

export type ScrewSize = "M2" | "M3" | "M4";

export interface ScrewSpec {
  bossRadius: number;
  pilotRadius: number;
  throughRadius: number;
  counterboreRadius: number;
  minPcbMargin: number;
}

export function getScrewSpec(size: ScrewSize = "M3"): ScrewSpec {
  if (size === "M2") {
    return { bossRadius: 2.4, pilotRadius: 0.95, throughRadius: 1.2, counterboreRadius: 2.1, minPcbMargin: 7.5 };
  }
  if (size === "M4") {
    return { bossRadius: 4.0, pilotRadius: 1.85, throughRadius: 2.2, counterboreRadius: 3.8, minPcbMargin: 11 };
  }
  return { bossRadius: 3.0, pilotRadius: 1.4, throughRadius: 1.7, counterboreRadius: 2.9, minPcbMargin: 9 };
}

export interface WallShelfLedge {
  wall: WallSide;
  /** Start and end along the wall (X for front/back, Y for left/right) */
  spanStart: number;
  spanEnd: number;
  /** Top surface Z height on which the upper PCB rests */
  zTop: number;
  /** Inward support depth (mm, e.g. 3.2 mm) */
  depth: number;
}

export interface PcbCornerCradle {
  /** Holeless PCB rectangle held horizontally by 4 L-shaped corner cradles */
  x: number;
  y: number;
  width: number;
  depth: number;
  /** Support Z height under the PCB (the 4 L-corners rise from the floor up to z + 2.4 mm) */
  z: number;
}

export interface EnclosureModel {
  width: number;
  depth: number;
  height: number;
  hollow: boolean;
  wallThickness: number;
  floorThickness: number;
  lidThickness?: number;
  cornerRadius?: number;
  profileShape?: ProfileShape;
  /** 2D profile rotation angle in degrees (e.g. 30° to align a hexagon with left/right ports) */
  profileAngleDeg?: number;
  lidClosure?: LidClosure;
  stabilizerFoot?: boolean;
  screwSize?: ScrewSize;
  screwCount?: 2 | 4 | 6;
  screwPositions?: [number, number][];
  /** Locking screw at the end of the slide rail to secure the sliding lid */
  slideLockScrew?: boolean;
  verticalGuides?: VerticalPcbGuide[];
  shelfLedges?: WallShelfLedge[];
  pcbCradles?: PcbCornerCradle[];
  ventilation?: VentilationMode;
  mountingTabs?: boolean;
  /** Keyhole wall mounts integrated into the floor with zero exterior protrusion */
  keyholeMounts?: boolean;
  dinRailClip?: boolean;
  /** Top face slope angle in degrees (e.g. 20° for a sloped console) */
  slopeAngleDeg?: number;
  /** O-ring / TPU filament gasket groove on the top rim (outdoor enclosure) */
  gasketGroove?: boolean;
  reinforced?: boolean;
  /** 2D PCB footprints (avoids placing vertical ribs/gussets on top of boards) */
  pcbZones?: { x: number; y: number; width: number; depth: number }[];
  /** IDs of auto-generated elements (ribs, gussets, vent grilles) individually deleted by the user */
  excludedElementIds?: string[];
  /** Manual positions (mm) of ribs moved by the user (id -> coordinate along its free axis) */
  elementPositionOverrides?: Record<string, number>;
  features: EnclosureFeature[];
}

export interface LidOptions {
  thickness: number;
  lipHeight: number;
  clearance: number;
}

export interface SurfaceHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  onLid: boolean;
}

export const SCREW_BOSS_RADIUS = 3.0;
export const SCREW_MIN_PCB_MARGIN = 9;

let manifoldApi: ManifoldToplevel | null = null;

export function setManifold(api: ManifoldToplevel): void {
  manifoldApi = api;
}

function getApi(): ManifoldToplevel {
  if (!manifoldApi) throw new CadError("ERR_MANIFOLD_NOT_INIT", "Moteur Manifold non initialisé.");
  return manifoldApi;
}

export function hasLid(model: EnclosureModel): boolean {
  return model.hollow && model.lidClosure !== "open";
}

export function getSlideEntryWall(model: EnclosureModel): WallSide {
  const used = new Set(
    model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall)
  );
  for (const w of ["right", "back", "left", "front"] as WallSide[]) {
    if (!used.has(w)) return w;
  }
  return "right";
}

export function getSlideGrooveMetrics(model: EnclosureModel): {
  lidThickness: number;
  grooveH: number;
  topRail: number;
  grooveZ: number;
} {
  const lidThickness = Math.max(1.2, model.lidThickness ?? 2.4);
  const grooveH = Math.round((lidThickness + 0.3) * 100) / 100;
  const topRail = 1.2;
  const grooveZ = model.height - topRail - grooveH;
  return { lidThickness, grooveH, topRail, grooveZ };
}

export function getSlideLockScrewPos(model: EnclosureModel): [number, number] {
  const entry = getSlideEntryWall(model);
  const spec = getScrewSpec(model.screwSize);
  const inset = model.wallThickness + spec.bossRadius - 0.5;
  const ov = model.elementPositionOverrides?.["lid_slide_lock"];
  const minSpan = model.wallThickness + spec.bossRadius + 1;
  if (entry === "right") {
    const y = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.depth - minSpan)) : model.depth / 2;
    return [r1(model.width - inset), r1(y)];
  }
  if (entry === "left") {
    const y = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.depth - minSpan)) : model.depth / 2;
    return [r1(inset), r1(y)];
  }
  if (entry === "back") {
    const x = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.width - minSpan)) : model.width / 2;
    return [r1(x), r1(model.depth - inset)];
  }
  const x = ov !== undefined ? clamp(ov, minSpan, Math.max(minSpan, model.width - minSpan)) : model.width / 2;
  return [r1(x), r1(inset)];
}

export function getClamshellSplitZ(model: EnclosureModel): number {
  const minZ = model.floorThickness + 6;
  const maxZ = Math.max(minZ, model.height - 6);
  return Math.min(maxZ, Math.max(minZ, model.floorThickness + 8));
}

export function getConsoleSlopeMetrics(model: EnclosureModel): {
  angleDeg: number;
  frontH: number;
  backH: number;
  slopeLen: number;
} {
  const angleDeg = Math.max(0, Math.min(35, model.slopeAngleDeg ?? 0));
  const rad = (angleDeg * Math.PI) / 180;
  const frontH = model.height;
  const backH = frontH + model.depth * Math.tan(rad);
  const slopeLen = model.depth / Math.cos(rad);
  return { angleDeg, frontH, backH, slopeLen };
}

function getBaseLidScrewPositions(model: EnclosureModel): [number, number][] {
  if (model.screwPositions && model.screwPositions.length > 0) {
    return model.screwPositions;
  }
  const spec = getScrewSpec(model.screwSize);
  const count = model.screwCount ?? 4;

  // Cylinder: N posts evenly distributed along the inner inscribed circle
  if (model.profileShape === "cylinder") {
    const R = Math.min(model.width, model.depth) / 2;
    const rScrew = Math.max(4, R - model.wallThickness - spec.bossRadius + 0.2);
    const rotRad = ((model.profileAngleDeg ?? 0) * Math.PI) / 180;
    const startAngle = (count === 4 ? Math.PI / 4 : 0) + rotRad;
    const pts: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      const a = startAngle + (i * 2 * Math.PI) / count;
      pts.push([
        Math.round((model.width / 2 + Math.cos(a) * rScrew) * 10) / 10,
        Math.round((model.depth / 2 + Math.sin(a) * rScrew) * 10) / 10,
      ]);
    }
    return pts;
  }

  // Octagon: slight extra inset to stay within the flat edge zone
  if (model.profileShape === "octagon") {
    const inset = model.wallThickness + spec.bossRadius - 0.3;
    const extra = Math.min(model.width, model.depth) * 0.14;
    const ix = Math.min(model.width / 2 - 4, inset + extra);
    const iy = Math.min(model.depth / 2 - 4, inset + extra);
    if (count === 2) {
      return [
        [ix, iy],
        [model.width - ix, model.depth - iy],
      ];
    }
    return [
      [ix, iy],
      [model.width - ix, iy],
      [ix, model.depth - iy],
      [model.width - ix, model.depth - iy],
    ];
  }

  const inset = model.wallThickness + spec.bossRadius - 0.4;
  if (count === 2) {
    return [
      [inset, inset],
      [model.width - inset, model.depth - inset],
    ];
  }
  if (count === 6) {
    const midX = model.width / 2;
    return [
      [inset, inset],
      [midX, inset],
      [model.width - inset, inset],
      [inset, model.depth - inset],
      [midX, model.depth - inset],
      [model.width - inset, model.depth - inset],
    ];
  }
  return [
    [inset, inset],
    [model.width - inset, inset],
    [inset, model.depth - inset],
    [model.width - inset, model.depth - inset],
  ];
}

export function getLidScrewPositions(model: EnclosureModel): [number, number][] {
  const base = getBaseLidScrewPositions(model);
  const excluded = new Set(model.excludedElementIds ?? []);
  const overrides = model.elementPositionOverrides;
  const spec = getScrewSpec(model.screwSize);
  const minMargin = model.wallThickness + spec.bossRadius - 0.5;
  const out: [number, number][] = [];
  for (let i = 0; i < base.length; i++) {
    const id = `lid_screw_${i}`;
    if (excluded.has(id)) continue;
    let [sx, sy] = base[i];
    if (overrides) {
      if (overrides[`${id}_x`] !== undefined) {
        sx = r1(clamp(overrides[`${id}_x`], minMargin, Math.max(minMargin, model.width - minMargin)));
      }
      if (overrides[`${id}_y`] !== undefined) {
        sy = r1(clamp(overrides[`${id}_y`], minMargin, Math.max(minMargin, model.depth - minMargin)));
      }
    }
    out.push([sx, sy]);
  }
  return out;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function r1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Converts a 3D surface hit (wall or lid) into a round or rectangular cutout (wall-cutout or lid-cutout).
 */
export function featureFromSurfaceHit(
  id: string,
  width: number,
  hit: SurfaceHit,
  model: EnclosureModel,
  height: number = width,
  shape: "round" | "rect" | "slot" = "round"
): { feature: EnclosureFeature; faceLabel: string } {
  const halfW = width / 2;
  const halfH = height / 2;
  const padX = model.wallThickness + halfW + 1;
  const padY = model.wallThickness + halfH + 1;
  const minZ = model.floorThickness + halfH + 1;
  const maxZ = Math.max(minZ, model.height - halfH - 1);

  if (hit.onLid || (Math.abs(hit.nz) > 0.7 && hit.z > model.height * 0.5)) {
    const x = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
    const y = r1(clamp(hit.y, padY, Math.max(padY, model.depth - padY)));
    return {
      feature: { id, kind: "lid-cutout", x, y, width, height, shape },
      faceLabel: "Couvercle",
    };
  }

  const z = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const wall: WallSide = hit.x < model.width / 2 ? "left" : "right";
    const pos = r1(clamp(hit.y, padX, Math.max(padX, model.depth - padX)));
    return {
      feature: { id, kind: "wall-cutout", wall, pos, z, width, height, shape },
      faceLabel: wall === "left" ? "Gauche" : "Droite",
    };
  }

  const wall: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  const pos = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
  return {
    feature: { id, kind: "wall-cutout", wall, pos, z, width, height, shape },
    faceLabel: wall === "front" ? "Avant" : "Arrière",
  };
}

export function textFeatureFromSurfaceHit(
  id: string,
  text: string,
  fontSize: number,
  hit: SurfaceHit,
  model: EnclosureModel,
  rotation = 0,
  align: TextAlign = "center"
): { feature: Extract<EnclosureFeature, { kind: "text" }>; faceLabel: string } {
  const measured = measureStrokeText(text, fontSize);
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const width = quarterTurn ? measured.height : measured.width;
  const height = quarterTurn ? measured.width : measured.height;
  const halfW = width / 2;
  const halfH = height / 2;
  const padU = model.wallThickness + halfW + 1;
  const padV = model.wallThickness + halfH + 1;
  const minZ = model.floorThickness + halfH + 1;
  const maxZ = Math.max(minZ, model.height - halfH - 1);

  if (hit.onLid || (Math.abs(hit.nz) > 0.7 && hit.z > model.height * 0.5)) {
    const u = r1(clamp(hit.x, padU, Math.max(padU, model.width - padU)));
    const v = r1(clamp(hit.y, padV, Math.max(padV, model.depth - padV)));
    return {
      feature: { id, kind: "text", face: "lid", text, u, v, fontSize, depth: 0.6, rotation, align },
      faceLabel: "Couvercle",
    };
  }

  const v = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const face: WallSide = hit.x < model.width / 2 ? "left" : "right";
    const u = r1(clamp(hit.y, padU, Math.max(padU, model.depth - padU)));
    return {
      feature: { id, kind: "text", face, text, u, v, fontSize, depth: 0.6, rotation, align },
      faceLabel: face === "left" ? "Gauche" : "Droite",
    };
  }

  const face: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  const u = r1(clamp(hit.x, padU, Math.max(padU, model.width - padU)));
  return {
    feature: { id, kind: "text", face, text, u, v, fontSize, depth: 0.6, rotation, align },
    faceLabel: face === "front" ? "Avant" : "Arrière",
  };
}

// ---------------------------------------------------------------------------
// 2D / 3D Manifold primitives
// ---------------------------------------------------------------------------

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

function makeProfile2D(
  w: number,
  d: number,
  r: number,
  shape: ProfileShape = "rounded",
  _angleDeg = 0
): CrossSection {
  const { CrossSection } = getApi();
  if (shape === "cylinder") {
    return CrossSection.circle(Math.min(w, d) / 2, 64);
  }
  if (shape === "octagon") {
    return CrossSection.ofPolygons([octagonPolygon(w, d, r > 0 ? r : undefined)]);
  }
  return CrossSection.ofPolygons([roundedRectPolygon(w, d, r)]);
}

/** Safely frees a list of WASM resources (Manifold / CrossSection), idempotent. */
function safeDelete(...objs: ({ delete: () => void } | null | undefined)[]): void {
  for (const o of objs) {
    if (!o) continue;
    try {
      o.delete();
    } catch {
      // Already freed
    }
  }
}

function extrude2D(cs: CrossSection, h: number, z0 = 0): Manifold {
  const { Manifold } = getApi();
  let m: Manifold;
  try {
    m = Manifold.extrude(cs, h);
  } finally {
    safeDelete(cs);
  }
  if (z0 === 0) return m;
  try {
    return m.translate([0, 0, z0]);
  } finally {
    safeDelete(m);
  }
}

function boxAt(cx: number, cy: number, z0: number, w: number, d: number, h: number): Manifold {
  const { Manifold } = getApi();
  const b = Manifold.cube([w, d, h], true);
  try {
    return b.translate([cx, cy, z0 + h / 2]);
  } finally {
    safeDelete(b);
  }
}

function cylAt(cx: number, cy: number, z0: number, r: number, h: number, segs = 32): Manifold {
  const { Manifold } = getApi();
  const c = Manifold.cylinder(h, r, r, segs, false);
  try {
    return c.translate([cx, cy, z0]);
  } finally {
    safeDelete(c);
  }
}

function unionAll(base: Manifold, parts: Manifold[]): Manifold {
  if (parts.length === 0) return base;
  const { Manifold } = getApi();
  try {
    return Manifold.union([base, ...parts]);
  } finally {
    safeDelete(base, ...parts);
    parts.length = 0;
  }
}

function diffAll(base: Manifold, cutters: Manifold[]): Manifold {
  if (cutters.length === 0) return base;
  const { Manifold } = getApi();
  try {
    return Manifold.difference([base, ...cutters]);
  } finally {
    safeDelete(base, ...cutters);
    cutters.length = 0;
  }
}

function makeWallCutoutSolid(
  f: Extract<EnclosureFeature, { kind: "wall-cutout" }>,
  width: number,
  depth: number,
  wallT: number
): Manifold {
  const { CrossSection } = getApi();
  const cutDepth = wallT + 2;
  const prof =
    f.shape === "round"
      ? CrossSection.circle(Math.min(f.width, f.height) / 2, 32)
      : f.shape === "slot"
        ? makeProfile2D(f.width, f.height, Math.min(f.width, f.height) / 2 - 0.1)
        : CrossSection.square([f.width, f.height], true);
  const raw = extrude2D(prof, cutDepth, -cutDepth / 2);

  let oriented: Manifold;
  if (f.wall === "front") {
    const r = raw.rotate([90, 0, 0]);
    raw.delete();
    oriented = r.translate([f.pos, wallT / 2, f.z]);
    r.delete();
  } else if (f.wall === "back") {
    const r = raw.rotate([90, 0, 0]);
    raw.delete();
    oriented = r.translate([f.pos, depth - wallT / 2, f.z]);
    r.delete();
  } else if (f.wall === "left") {
    const r = raw.rotate([90, 0, 90]);
    raw.delete();
    oriented = r.translate([wallT / 2, f.pos, f.z]);
    r.delete();
  } else {
    const r = raw.rotate([90, 0, 90]);
    raw.delete();
    oriented = r.translate([width - wallT / 2, f.pos, f.z]);
    r.delete();
  }
  return oriented;
}

function makeTextCutters(
  f: Extract<EnclosureFeature, { kind: "text" }>,
  model: EnclosureModel,
  opts?: { lidThickness?: number; mirrorLidY?: boolean }
): Manifold[] {
  const { CrossSection } = getApi();
  const { segments, strokeWidth } = layoutStrokeText(f.text, f.fontSize, f.align ?? "center");
  if (segments.length === 0) return [];
  const d = Math.max(0.3, Math.min(1.2, f.depth));
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const cutters: Manifold[] = [];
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
        const res = c.translate([mx, my]);
        c.delete();
        return res;
      }
      const angleDeg = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      const base = CrossSection.ofPolygons([roundedRectPolygon(len + strokeWidth, strokeWidth, strokeWidth * 0.45, 4)]);
      const rot = base.rotate(angleDeg);
      base.delete();
      const res = rot.translate([mx, my]);
      rot.delete();
      return res;
    };

    if (f.face === "lid") {
      const mirrorY = opts?.mirrorLidY ?? true;
      const t = opts?.lidThickness ?? 2.4;
      const sy1 = mirrorY ? model.depth - (f.v + y1) : f.v + y1;
      const sy2 = mirrorY ? model.depth - (f.v + y2) : f.v + y2;
      const zStart = mirrorY ? -0.2 : t - d;
      cutters.push(extrude2D(buildCapsule2D(f.u + x1, sy1, f.u + x2, sy2), d + 0.2, zStart));
    } else if (f.face === "front") {
      const raw = extrude2D(buildCapsule2D(f.u + x1, f.v + y1, f.u + x2, f.v + y2), d + 0.2, 0);
      const r = raw.rotate([90, 0, 0]);
      raw.delete();
      const t = r.translate([0, d, 0]);
      r.delete();
      cutters.push(t);
    } else if (f.face === "back") {
      const raw = extrude2D(buildCapsule2D(f.u - x1, f.v + y1, f.u - x2, f.v + y2), d + 0.2, 0);
      const r = raw.rotate([90, 0, 0]);
      raw.delete();
      const t = r.translate([0, model.depth + 0.2, 0]);
      r.delete();
      cutters.push(t);
    } else if (f.face === "left") {
      const raw = extrude2D(buildCapsule2D(f.u - x1, f.v + y1, f.u - x2, f.v + y2), d + 0.2, 0);
      const r = raw.rotate([90, 0, 90]);
      raw.delete();
      const t = r.translate([-0.2, 0, 0]);
      r.delete();
      cutters.push(t);
    } else {
      const raw = extrude2D(buildCapsule2D(f.u + x1, f.v + y1, f.u + x2, f.v + y2), d + 0.2, 0);
      const r = raw.rotate([90, 0, 90]);
      raw.delete();
      const t = r.translate([model.width - d, 0, 0]);
      r.delete();
      cutters.push(t);
    }
  }
  return cutters;
}

export interface BoxAutoElement {
  id: string;
  kind: "rib" | "vent" | "screw";
  label: string;
  faceLabel: string;
  sizeText: string;
  box: { cx: number; cy: number; z0: number; w: number; d: number; h: number };
  onLid?: boolean;
}

/**
 * Computes each individual anti-torsion reinforcement (floor ribs, corner gussets, wall ribs),
 * excluding user-deleted IDs. Single source of truth for both 3D geometry and the UI list.
 */
export function computeReinforcementElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.reinforced) return [];
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const innerH = effectiveHeight - floorThickness;
  if (!(innerW > 14 && innerD > 14 && innerH > 4)) return [];

  const excluded = new Set(model.excludedElementIds ?? []);
  const posOverrides = model.elementPositionOverrides ?? {};
  const out: BoxAutoElement[] = [];
  const pushIf = (el: BoxAutoElement) => {
    if (!excluded.has(el.id)) out.push(el);
  };

  const floorRibH = Math.min(2.5, Math.max(0, innerH - 3));
  const ribW = 2.0;
  const topClear =
    model.lidClosure === "slide"
      ? getSlideGrooveMetrics(model).grooveH + getSlideGrooveMetrics(model).topRail + 0.6
      : 2.4;
  const vertH = Math.max(0, effectiveHeight - topClear - floorThickness);
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout"
  );

  if (shape !== "rounded") {
    if (floorRibH >= 1.2) {
      const R = Math.min(width, depth) / 2 - wallThickness - 1;
      const len = Math.max(4, 2 * R * 0.94);
      pushIf({
        id: "rib_floor_x_0",
        kind: "rib",
        label: "Renfort fond (X)",
        faceLabel: "Fond",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: len, d: ribW, h: floorRibH },
      });
      pushIf({
        id: "rib_floor_y_0",
        kind: "rib",
        label: "Renfort fond (Y)",
        faceLabel: "Fond",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: ribW, d: len, h: floorRibH },
      });
    }
    return out;
  }

  // 1. Floor rib grid
  if (floorRibH >= 1.2) {
    const yFracs = innerD >= 45 ? [1 / 3, 2 / 3] : [0.5];
    yFracs.forEach((yf, i) => {
      const id = `rib_floor_x_${i}`;
      const rawCy = posOverrides[id] ?? wallThickness + innerD * yf;
      const cy = r1(clamp(rawCy, wallThickness + 3, depth - wallThickness - 3));
      pushIf({
        id,
        kind: "rib",
        label: `Renfort fond X${yFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Fond",
        sizeText: `${Math.round(innerW)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy, z0: floorThickness, w: innerW + 0.8, d: ribW, h: floorRibH },
      });
    });
    const xFracs = innerW >= 45 ? [1 / 3, 2 / 3] : [0.5];
    xFracs.forEach((xf, i) => {
      const id = `rib_floor_y_${i}`;
      const rawCx = posOverrides[id] ?? wallThickness + innerW * xf;
      const cx = r1(clamp(rawCx, wallThickness + 3, width - wallThickness - 3));
      pushIf({
        id,
        kind: "rib",
        label: `Renfort fond Y${xFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Fond",
        sizeText: `${Math.round(innerD)}×${floorRibH.toFixed(1)} mm`,
        box: { cx, cy: depth / 2, z0: floorThickness, w: ribW, d: innerD + 0.8, h: floorRibH },
      });
    });
  }

  const zones = model.pcbZones ?? [];
  const hitsPcb = (cx: number, cy: number, bw: number, bd: number, clear = 0.8): boolean =>
    zones.some(
      (z) =>
        cx - bw / 2 < z.x + z.width + clear &&
        cx + bw / 2 > z.x - clear &&
        cy - bd / 2 < z.y + z.depth + clear &&
        cy + bd / 2 > z.y - clear
    );

  // Existing screw posts (screw mode or slide locking screw) that must never be overlapped
  const screwBosses: { x: number; y: number; r: number }[] = [];
  const screwSpec = getScrewSpec(model.screwSize);
  if (model.lidClosure === "screws") {
    for (const [sx, sy] of getLidScrewPositions(model)) {
      screwBosses.push({ x: sx, y: sy, r: screwSpec.bossRadius });
    }
  }
  if (model.lidClosure === "slide" && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const [sx, sy] = getSlideLockScrewPos(model);
    screwBosses.push({ x: sx, y: sy, r: screwSpec.bossRadius });
  }
  const hitsBoss = (cx: number, cy: number, bw: number, bd: number, clear = 1.5): boolean =>
    screwBosses.some((b) => {
      const nearX = Math.max(cx - bw / 2, Math.min(b.x, cx + bw / 2));
      const nearY = Math.max(cy - bd / 2, Math.min(b.y, cy + bd / 2));
      return Math.hypot(b.x - nearX, b.y - nearY) < b.r + clear;
    });

  // 2. 4 vertical corner gussets
  if (vertH >= 4 && model.lidClosure !== "screws") {
    const gSize = 3.0;
    const corners: [string, string, number, number][] = [
      ["gusset_fl", "Avant-Gauche", wallThickness - 0.3 + gSize / 2, wallThickness - 0.3 + gSize / 2],
      ["gusset_fr", "Avant-Droite", width - wallThickness + 0.3 - gSize / 2, wallThickness - 0.3 + gSize / 2],
      ["gusset_bl", "Arrière-Gauche", wallThickness - 0.3 + gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
      ["gusset_br", "Arrière-Droite", width - wallThickness + 0.3 - gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
    ];
    for (const [id, cornerName, cx, cy] of corners) {
      const hitsPort =
        wallCutouts.some(
          (p) =>
            ((p.wall === "front" && cy < depth / 2) || (p.wall === "back" && cy > depth / 2)) &&
            Math.abs(cx - p.pos) < p.width / 2 + gSize / 2 + 1.5
        ) ||
        wallCutouts.some(
          (p) =>
            ((p.wall === "left" && cx < width / 2) || (p.wall === "right" && cx > width / 2)) &&
            Math.abs(cy - p.pos) < p.width / 2 + gSize / 2 + 1.5
        );
      if (!hitsPort && !hitsPcb(cx, cy, gSize, gSize) && !hitsBoss(cx, cy, gSize, gSize)) {
        pushIf({
          id,
          kind: "rib",
          label: "Renfort angle",
          faceLabel: cornerName,
          sizeText: `${gSize}×${Math.round(vertH)} mm`,
          box: { cx, cy, z0: floorThickness, w: gSize, d: gSize, h: vertH },
        });
      }
    }
  }

  // 3. Interior vertical ribs on unobstructed walls
  if (vertH >= 4) {
    const ribD = 2.0;
    const wallLabels: Record<WallSide, string> = { front: "Avant", back: "Arrière", left: "Gauche", right: "Droite" };
    const placeWallRibs = (wallSide: WallSide, spanLen: number) => {
      if (spanLen < 40) return;
      const maxRibs = spanLen >= 110 ? 3 : 2;
      const minSpacing = 18;
      const candidates: number[] = [];
      for (let pos = wallThickness + 5; pos <= spanLen - wallThickness - 5; pos += 2) {
        const isHoriz = wallSide === "front" || wallSide === "back";
        const cx = isHoriz
          ? pos
          : wallSide === "left"
            ? wallThickness - 0.3 + ribD / 2
            : width - wallThickness + 0.3 - ribD / 2;
        const cy = isHoriz
          ? wallSide === "front"
            ? wallThickness - 0.3 + ribD / 2
            : depth - wallThickness + 0.3 - ribD / 2
          : pos;
        const bw = isHoriz ? ribW : ribD;
        const bd = isHoriz ? ribD : ribW;
        const blockedPort = wallCutouts.some(
          (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + ribW / 2 + 3.5
        );
        if (!blockedPort && !hitsPcb(cx, cy, bw, bd) && !hitsBoss(cx, cy, bw, bd)) {
          candidates.push(pos);
        }
      }
      if (candidates.length === 0) return;
      const center = spanLen / 2;
      candidates.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
      const chosen: number[] = [];
      for (const pos of candidates) {
        if (chosen.length >= maxRibs) break;
        if (chosen.every((c) => Math.abs(c - pos) >= minSpacing)) {
          chosen.push(pos);
        }
      }
      chosen.sort((a, b) => a - b);
      chosen.forEach((rawPos, idx) => {
        const id = `rib_${wallSide}_${idx}`;
        const pos = r1(clamp(posOverrides[id] ?? rawPos, wallThickness + 4, spanLen - wallThickness - 4));
        const box =
          wallSide === "front"
            ? { cx: pos, cy: wallThickness - 0.3 + ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
            : wallSide === "back"
              ? { cx: pos, cy: depth - wallThickness + 0.3 - ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
              : wallSide === "left"
                ? { cx: wallThickness - 0.3 + ribD / 2, cy: pos, z0: floorThickness, w: ribD, d: ribW, h: vertH }
                : { cx: width - wallThickness + 0.3 - ribD / 2, cy: pos, z0: floorThickness, w: ribD, d: ribW, h: vertH };
        pushIf({
          id,
          kind: "rib",
          label: `Renfort paroi${chosen.length > 1 ? ` #${idx + 1}` : ""}`,
          faceLabel: wallLabels[wallSide],
          sizeText: `${ribW}×${Math.round(vertH)} mm`,
          box,
        });
      });
    };
    placeWallRibs("front", width);
    placeWallRibs("back", width);
    placeWallRibs("left", depth);
    placeWallRibs("right", depth);
  }
  return out;
}

function getTextBounds2D(f: Extract<EnclosureFeature, { kind: "text" }>): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
} {
  const { width, height } = measureStrokeText(f.text, f.fontSize);
  const strokeW = Math.max(0.6, f.fontSize * 0.14);
  const w = width + strokeW;
  const h = height + strokeW;
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;
  return {
    uMin: f.u - rotW / 2,
    uMax: f.u + rotW / 2,
    vMin: f.v - rotH / 2,
    vMax: f.v + rotH / 2,
  };
}

function computeWallVentSlotXs(
  features: EnclosureFeature[],
  wallSide: WallSide,
  startX: number,
  count: number,
  pitch: number,
  slotW: number,
  centerZ: number,
  slotH: number
): number[] {
  const wallPorts = features.filter((f) => f.kind === "wall-cutout" && f.wall === wallSide);
  const wallTexts = features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === wallSide)
    .map(getTextBounds2D);
  const textMargin = 2.0;
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    if (wallPorts.some((p) => p.kind === "wall-cutout" && Math.abs(sx - p.pos) < p.width / 2 + slotW / 2 + 2.5)) {
      continue;
    }
    if (
      wallTexts.some(
        (tb) =>
          sx + slotW / 2 + textMargin > tb.uMin &&
          sx - slotW / 2 - textMargin < tb.uMax &&
          centerZ + slotH / 2 + textMargin > tb.vMin &&
          centerZ - slotH / 2 - textMargin < tb.vMax
      )
    ) {
      continue;
    }
    xs.push(sx);
  }
  return xs;
}

function computeLidVentSlotXs(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  mirrorY: boolean
): { xs: number[]; slotW: number } {
  const slotW = 2.4;
  const pitch = 5.5;
  if (availW < slotW || slotLen < 6) return { xs: [], slotW };
  const count = Math.min(8, Math.floor((availW + pitch - slotW) / pitch));
  const startX = cx - ((count - 1) * pitch) / 2;
  const margin = 2.0;
  const lidCutouts = model.features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "lid-cutout" }> => f.kind === "lid-cutout" && f.width > 0 && f.height > 0
  );
  const lidTexts = model.features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === "lid")
    .map(getTextBounds2D);
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    const hitCutout = lidCutouts.some((c) => {
      const ly = mirrorY ? model.depth - c.y : c.y;
      return (
        Math.abs(sx - c.x) < c.width / 2 + slotW / 2 + margin &&
        Math.abs(cy - ly) < c.height / 2 + slotLen / 2 + margin
      );
    });
    if (hitCutout) continue;
    const hitText = lidTexts.some((tb) => {
      const vMin = mirrorY ? model.depth - tb.vMax : tb.vMin;
      const vMax = mirrorY ? model.depth - tb.vMin : tb.vMax;
      return (
        sx + slotW / 2 + margin > tb.uMin &&
        sx - slotW / 2 - margin < tb.uMax &&
        cy + slotLen / 2 + margin > vMin &&
        cy - slotLen / 2 - margin < vMax
      );
    });
    if (hitText) continue;
    xs.push(sx);
  }
  return { xs, slotW };
}

/**
 * Computes each ventilation grille per face (Front, Back, Lid),
 * excluding user-deleted IDs.
 */
export function computeVentElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.ventilation || model.ventilation === "none") return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const out: BoxAutoElement[] = [];

  if (
    model.lidClosure !== "clamshell" &&
    (model.ventilation === "sides" || model.ventilation === "both")
  ) {
    const slotW = 2.0;
    const pitch = 4.8;
    const availW = width - 22;
    const topMargin = model.lidClosure === "slide" ? getSlideGrooveMetrics(model).grooveH + 2.8 : 3.5;
    const slotH = Math.min(8, effectiveHeight - floorThickness - topMargin - 4);
    if (availW >= slotW && slotH >= 4) {
      const count = Math.min(10, Math.floor((availW + pitch - slotW) / pitch));
      const startX = width / 2 - ((count - 1) * pitch) / 2;
      const centerZ = effectiveHeight - topMargin - slotH / 2;
      for (const [id, wallSide, faceLabel, cy] of [
        ["vent_front", "front", "Avant", wallThickness / 2],
        ["vent_back", "back", "Arrière", depth - wallThickness / 2],
      ] as [string, WallSide, string, number][]) {
        if (excluded.has(id)) continue;
        const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
        if (xs.length > 0) {
          const spanW = xs[xs.length - 1] - xs[0] + slotW;
          const cx = (xs[0] + xs[xs.length - 1]) / 2;
          out.push({
            id,
            kind: "vent",
            label: "Aération paroi",
            faceLabel,
            sizeText: `${xs.length} fentes`,
            box: { cx, cy, z0: centerZ - slotH / 2, w: spanW, d: wallThickness + 0.8, h: slotH },
          });
        }
      }
    }
  }

  if (hasLid(model) && (model.ventilation === "lid" || model.ventilation === "both") && !excluded.has("vent_lid")) {
    const availW = width - 26;
    const slotLen = Math.min(34, depth - 24);
    const [vcx, vcy] = getLidVentCenter(model, width / 2, depth / 2, availW, slotLen);
    const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, false);
    if (xs.length > 0) {
      const spanW = xs[xs.length - 1] - xs[0] + slotW;
      const cx = (xs[0] + xs[xs.length - 1]) / 2;
      out.push({
        id: "vent_lid",
        kind: "vent",
        label: "Aération couvercle",
        faceLabel: "Couvercle",
        sizeText: `${xs.length} fentes`,
        box: { cx, cy: vcy, z0: height, w: spanW, d: slotLen, h: model.lidThickness ?? 2.4 },
        onLid: true,
      });
    }
  }
  return out;
}

function getLidVentCenter(
  model: EnclosureModel,
  defCx: number,
  defCy: number,
  availW: number,
  slotLen: number
): [number, number] {
  const ov = model.elementPositionOverrides;
  if (!ov) return [defCx, defCy];
  const slotW = 2.4;
  const pitch = 5.5;
  const count = Math.min(8, Math.floor((availW + pitch - slotW) / pitch));
  const halfW = ((Math.max(1, count) - 1) * pitch + slotW) / 2;
  const halfD = slotLen / 2;
  const minX = model.wallThickness + 4 + halfW;
  const maxX = Math.max(minX, model.width - model.wallThickness - 4 - halfW);
  const minY = model.wallThickness + 4 + halfD;
  const maxY = Math.max(minY, model.depth - model.wallThickness - 4 - halfD);
  const cx = ov["vent_lid_x"] !== undefined ? r1(clamp(ov["vent_lid_x"], minX, maxX)) : defCx;
  const cy = ov["vent_lid_y"] !== undefined ? r1(clamp(ov["vent_lid_y"], minY, maxY)) : defCy;
  return [cx, cy];
}

/**
 * Computes each auto-generated element on the lid
 * (lid ventilation, individual lid screws, sliding lock screw).
 */
export function computeLidElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !hasLid(model)) return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const overrides = model.elementPositionOverrides;
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const out: BoxAutoElement[] = [];

  // 1. Lid ventilation
  for (const v of computeVentElements(model)) {
    if (v.onLid) out.push(v);
  }

  // 2. Lid mounting screws (Screwed mode)
  if (model.lidClosure === "screws") {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const base = getBaseLidScrewPositions(model);
    const minMargin = model.wallThickness + spec.bossRadius - 0.5;
    const d = spec.counterboreRadius * 2;
    for (let i = 0; i < base.length; i++) {
      const id = `lid_screw_${i}`;
      if (excluded.has(id)) continue;
      let [sx, sy] = base[i];
      if (overrides) {
        if (overrides[`${id}_x`] !== undefined) {
          sx = r1(clamp(overrides[`${id}_x`], minMargin, Math.max(minMargin, model.width - minMargin)));
        }
        if (overrides[`${id}_y`] !== undefined) {
          sy = r1(clamp(overrides[`${id}_y`], minMargin, Math.max(minMargin, model.depth - minMargin)));
        }
      }
      out.push({
        id,
        kind: "screw",
        label: `Vis couvercle #${i + 1}`,
        faceLabel: "Couvercle",
        sizeText: `${sizeLabel} (${sx}×${sy})`,
        box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
        onLid: true,
      });
    }
  }

  // 3. Locking screw (Sliding mode)
  if (model.lidClosure === "slide" && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const [sx, sy] = getSlideLockScrewPos(model);
    const d = spec.counterboreRadius * 2;
    out.push({
      id: "lid_slide_lock",
      kind: "screw",
      label: "Vis de blocage",
      faceLabel: "Couvercle",
      sizeText: `${sizeLabel} (${sx}×${sy})`,
      box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
      onLid: true,
    });
  }

  return out;
}

function makeLidVentCutters(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  thickness: number,
  mirrorY: boolean
): Manifold[] {
  const [vcx, rawVcy] = getLidVentCenter(model, cx, cy, availW, slotLen);
  const vcy = mirrorY ? model.depth - rawVcy : rawVcy;
  const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, mirrorY);
  const out: Manifold[] = [];
  for (const sx of xs) {
    const cs = makeProfile2D(slotW, slotLen, 1.1);
    const shifted = cs.translate([sx, vcy]);
    cs.delete();
    out.push(extrude2D(shifted, thickness + 2, -1));
  }
  return out;
}

/**
 * Computes (kx, ky) positions for keyhole wall mounts in the floor,
 * automatically avoiding all PCB standoffs, screw posts, floor holes, and cradles.
 */
export function computeKeyholePositions(model: EnclosureModel): [number, number][] {
  if (!model.keyholeMounts || model.width < 24 || model.depth < 24) return [];
  const { width, depth, wallThickness, features } = model;
  const minX = wallThickness + 6;
  const maxX = width - wallThickness - 6;
  const minY = wallThickness + 9.5;
  const maxY = depth - wallThickness - 6;
  if (maxX < minX || maxY < minY) return [];

  const margin = 1.6;
  const circles: { x: number; y: number; r: number }[] = [];
  const rects: { x0: number; x1: number; y0: number; y1: number }[] = [];

  for (const f of features) {
    if (f.kind === "standoff" && f.outerDiameter > 0) {
      circles.push({ x: f.x, y: f.y, r: f.outerDiameter / 2 + margin });
    } else if (f.kind === "hole" && f.diameter > 0) {
      circles.push({ x: f.x, y: f.y, r: f.diameter / 2 + margin });
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      rects.push({
        x0: f.x - f.width / 2 - margin,
        x1: f.x + f.width / 2 + margin,
        y0: f.y - f.height / 2 - margin,
        y1: f.y + f.height / 2 + margin,
      });
    }
  }
  if (model.lidClosure === "screws") {
    const spec = getScrewSpec(model.screwSize);
    for (const [sx, sy] of getLidScrewPositions(model)) {
      circles.push({ x: sx, y: sy, r: spec.bossRadius + margin });
    }
  }
  if (model.lidClosure === "slide" && model.slideLockScrew && !(model.excludedElementIds ?? []).includes("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize);
    const [sx, sy] = getSlideLockScrewPos(model);
    circles.push({ x: sx, y: sy, r: spec.bossRadius + margin });
  }
  if (model.dinRailClip) {
    circles.push({ x: width / 2, y: depth / 2 - 10, r: 3.2 + margin });
    circles.push({ x: width / 2, y: depth / 2 + 10, r: 3.2 + margin });
  }
  for (const c of model.pcbCradles ?? []) {
    const pad = 2.5 + margin;
    for (const [cx, cy] of [
      [c.x, c.y],
      [c.x + c.width, c.y],
      [c.x, c.y + c.depth],
      [c.x + c.width, c.y + c.depth],
    ]) {
      rects.push({ x0: cx - pad, x1: cx + pad, y0: cy - pad, y1: cy + pad });
    }
  }
  for (const el of computeReinforcementElements(model)) {
    const { cx, cy, w, d } = el.box;
    rects.push({
      x0: cx - w / 2 - margin,
      x1: cx + w / 2 + margin,
      y0: cy - d / 2 - margin,
      y1: cy + d / 2 + margin,
    });
  }

  const isInsideShape = (kx: number, ky: number): boolean => {
    if (kx < minX - 1e-4 || kx > maxX + 1e-4 || ky < minY - 1e-4 || ky > maxY + 1e-4) return false;
    if (model.profileShape === "cylinder") {
      const R = Math.min(width, depth) / 2 - wallThickness - 1.5;
      const dHead = Math.hypot(kx - width / 2, ky - 4 - depth / 2) + 3.8;
      const dTop = Math.hypot(kx - width / 2, ky + 4.1 - depth / 2) + 2.1;
      return dHead <= R && dTop <= R;
    }
    return true;
  };

  const hitsObstacle = (kx: number, ky: number, placed: [number, number][]): boolean => {
    if (!isInsideShape(kx, ky)) return true;
    for (const [px, py] of placed) {
      if (Math.hypot(kx - px, ky - py) < 12) return true;
    }
    // Keyhole footprint: Ø7.6 head at (kx, ky - 4) + 4.2×8.2 slot at (kx, ky)
    for (const c of circles) {
      if (Math.hypot(kx - c.x, ky - 4 - c.y) < 3.8 + c.r) return true;
      const nearX = clamp(c.x, kx - 2.1, kx + 2.1);
      const nearY = clamp(c.y, ky - 4.1, ky + 4.1);
      if (Math.hypot(c.x - nearX, c.y - nearY) < c.r) return true;
    }
    const khX0 = kx - 3.8;
    const khX1 = kx + 3.8;
    const khY0 = ky - 7.8;
    const khY1 = ky + 4.1;
    for (const rc of rects) {
      if (khX0 < rc.x1 && khX1 > rc.x0 && khY0 < rc.y1 && khY1 > rc.y0) return true;
    }
    return false;
  };

  const wantTwo = maxX - minX >= 18;
  const ky0 = clamp(depth * 0.6, minY, maxY);
  const targets: { tx: number; ty: number; xMin: number; xMax: number }[] = wantTwo
    ? [
        { tx: Math.max(minX, width * 0.25), ty: ky0, xMin: minX, xMax: width / 2 - 4 },
        { tx: Math.min(maxX, width * 0.75), ty: ky0, xMin: width / 2 + 4, xMax: maxX },
      ]
    : [{ tx: width / 2, ty: ky0, xMin: minX, xMax: maxX }];

  const placed: [number, number][] = [];
  for (const t of targets) {
    if (!hitsObstacle(t.tx, t.ty, placed)) {
      placed.push([r1(t.tx), r1(t.ty)]);
      continue;
    }
    let best: [number, number] | null = null;
    let bestDist = Infinity;
    for (let x = t.xMin; x <= t.xMax + 0.01; x += 2) {
      for (let y = minY; y <= maxY + 0.01; y += 2) {
        if (hitsObstacle(x, y, placed)) continue;
        const d = Math.hypot(x - t.tx, y - t.ty);
        if (d < bestDist) {
          bestDist = d;
          best = [r1(x), r1(y)];
        }
      }
    }
    if (best) placed.push(best);
  }
  return placed;
}

interface EnclosureBuildCtx {
  model: EnclosureModel;
  r: number;
  shape: ProfileShape;
  angleDeg: number;
  slope: ReturnType<typeof getConsoleSlopeMetrics>;
  isSloped: boolean;
  effectiveHeight: number;
  innerW: number;
  innerD: number;
  innerH: number;
  adds: Manifold[];
  cuts: Manifold[];
}

function extrudeProfileRing(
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
  angleDeg = 0
): Manifold {
  const outer = makeProfile2D(outerW, outerD, rOut, shape, angleDeg);
  const inner = makeProfile2D(innerW, innerD, rIn, shape, angleDeg);
  const ring = outer.subtract(inner);
  outer.delete();
  inner.delete();
  const centered = ring.translate([cx, cy]);
  ring.delete();
  return extrude2D(centered, height, z0);
}

function addStabilizerFoot(ctx: EnclosureBuildCtx): void {
  const { model, r, adds } = ctx;
  if (!model.stabilizerFoot) return;
  const footPadY = 12;
  const footPadX = 3;
  const fp = makeProfile2D(model.width + 2 * footPadX, model.depth + 2 * footPadY, r + 2, "rounded");
  const fc = fp.translate([model.width / 2, model.depth / 2]);
  fp.delete();
  adds.push(extrude2D(fc, 3, 0));
}

function addVerticalGuides(ctx: EnclosureBuildCtx): void {
  const { model, shape, effectiveHeight, adds } = ctx;
  const { width, depth, wallThickness, floorThickness, features } = model;
  if (!model.verticalGuides || model.verticalGuides.length === 0) return;

  const halfSlot = 1.0;
  const ribT = 1.8;
  const overlapOnPcb = 2.2;
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout"
  );

  for (const g of model.verticalGuides) {
    const z0 = Math.max(floorThickness, g.zStart ?? floorThickness);
    const isUpperFloor = z0 > floorThickness + 0.5;
    const baseRailH = Math.max(0, Math.min(effectiveHeight - 2, g.zEnd) - z0);
    if (baseRailH < 3) continue;
    const ends: { wall: WallSide; isStart: boolean }[] =
      g.axis === "x"
        ? [
            { wall: "left", isStart: true },
            { wall: "right", isStart: false },
          ]
        : [
            { wall: "front", isStart: true },
            { wall: "back", isStart: false },
          ];

    for (const end of ends) {
      let backH = baseRailH;
      let builtRibs = 0;
      let minSpanA = Infinity;
      let maxSpanB = -Infinity;

      for (const side of [-1, 1]) {
        const perpPos = g.slotCenter + side * (halfSlot + ribT / 2);
        let railH = baseRailH;
        for (const p of wallCutouts) {
          if (p.wall !== end.wall) continue;
          if (Math.abs(perpPos - p.pos) < p.width / 2 + ribT / 2 + 1.5) {
            railH = Math.min(railH, p.z - p.height / 2 - 1.5 - z0);
          }
        }
        if (railH < 3) continue;

        let wallStart: number;
        let wallEnd: number;
        if (shape === "cylinder") {
          const R = Math.min(width, depth) / 2;
          const rFuse = Math.min(R - 0.6, R - wallThickness + 0.6);
          const dx = Math.abs(perpPos - width / 2) + ribT / 2;
          if (dx >= rFuse - 0.5) continue;
          const wallHalf = Math.sqrt(rFuse * rFuse - dx * dx);
          wallStart = depth / 2 - wallHalf;
          wallEnd = depth / 2 + wallHalf;
        } else {
          if (perpPos - ribT / 2 < wallThickness || perpPos + ribT / 2 > (g.axis === "x" ? depth : width) - wallThickness) {
            continue;
          }
          const maxAxis = g.axis === "x" ? width : depth;
          wallStart = wallThickness - 0.5;
          wallEnd = maxAxis - wallThickness + 0.5;
        }

        const distToWall = end.isStart ? g.spanStart - wallStart : wallEnd - g.spanEnd;
        const postOut = 2.2;
        let spanA: number;
        let spanB: number;
        if (distToWall <= 10) {
          spanA = end.isStart ? wallStart : g.spanEnd - overlapOnPcb;
          spanB = end.isStart ? g.spanStart + overlapOnPcb : wallEnd;
        } else {
          if (isUpperFloor) continue;
          spanA = end.isStart ? Math.max(wallStart, g.spanStart - postOut) : g.spanEnd - overlapOnPcb;
          spanB = end.isStart ? g.spanStart + overlapOnPcb : Math.min(wallEnd, g.spanEnd + postOut);
        }

        const spanLen = spanB - spanA;
        if (spanLen < 1.2) continue;
        const spanMid = (spanA + spanB) / 2;
        builtRibs++;
        backH = Math.min(backH, railH);
        minSpanA = Math.min(minSpanA, spanA);
        maxSpanB = Math.max(maxSpanB, spanB);

        const rx = g.axis === "x" ? spanMid : perpPos;
        const ry = g.axis === "x" ? perpPos : spanMid;
        const rw = g.axis === "x" ? spanLen : ribT;
        const rd = g.axis === "x" ? ribT : spanLen;
        adds.push(boxAt(rx, ry, z0, rw, rd, railH));
      }

      if (builtRibs === 2) {
        const uWidth = 2 * (halfSlot + ribT);
        const backT = 1.8;
        const backGap = 0.3;
        for (const p of wallCutouts) {
          if (p.wall !== end.wall) continue;
          if (Math.abs(g.slotCenter - p.pos) < p.width / 2 + uWidth / 2 + 1.5) {
            backH = Math.min(backH, p.z - p.height / 2 - 1.5 - z0);
          }
        }
        const backStart = end.isStart ? Math.max(minSpanA, g.spanStart - backGap - backT) : g.spanEnd + backGap;
        const backEnd = end.isStart ? g.spanStart - backGap : Math.min(maxSpanB, g.spanEnd + backGap + backT);
        const backLen = backEnd - backStart;
        if (backH >= 3 && backLen >= 0.8) {
          const backMid = (backStart + backEnd) / 2;
          const bx = g.axis === "x" ? backMid : g.slotCenter;
          const by = g.axis === "x" ? g.slotCenter : backMid;
          const bw = g.axis === "x" ? backLen : uWidth;
          const bd = g.axis === "x" ? uWidth : backLen;
          adds.push(boxAt(bx, by, z0, bw, bd, backH));
        }
        if (g.pcbBottomZ !== undefined && g.pcbBottomZ > z0 + 0.5) {
          const restH = Math.min(g.pcbBottomZ, effectiveHeight - 3) - z0;
          const restStart = end.isStart ? Math.max(minSpanA, g.spanStart - 0.5) : g.spanEnd - overlapOnPcb;
          const restEnd = end.isStart ? g.spanStart + overlapOnPcb : Math.min(maxSpanB, g.spanEnd + 0.5);
          const restLen = restEnd - restStart;
          if (restH >= 0.8 && restLen >= 1.0) {
            const restMid = (restStart + restEnd) / 2;
            const restW = 2 * halfSlot + ribT;
            const rx = g.axis === "x" ? restMid : g.slotCenter;
            const ry = g.axis === "x" ? g.slotCenter : restMid;
            const rw = g.axis === "x" ? restLen : restW;
            const rd = g.axis === "x" ? restW : restLen;
            adds.push(boxAt(rx, ry, z0, rw, rd, restH));
          }
        }
      }
    }
  }
}

function addSlideGroove(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!(model.lidClosure === "slide" && innerW > 6 && innerD > 6 && innerH > 5)) return;

  const { grooveH, topRail } = getSlideGrooveMetrics(model);
  const grooveZ = effectiveHeight - topRail - grooveH;
  const grooveInset = Math.min(1.0, wallThickness * 0.5);
  const entry = getSlideEntryWall(model);

  const gW = innerW + (entry === "left" || entry === "right" ? grooveInset : 2 * grooveInset);
  const gD = innerD + (entry === "front" || entry === "back" ? grooveInset : 2 * grooveInset);
  const gCx = width / 2 + (entry === "right" ? -grooveInset / 2 : entry === "left" ? grooveInset / 2 : 0);
  const gCy = depth / 2 + (entry === "back" ? -grooveInset / 2 : entry === "front" ? grooveInset / 2 : 0);
  cuts.push(boxAt(gCx, gCy, grooveZ, gW, gD, grooveH));

  const openH = topRail + grooveH + 0.5;
  if (entry === "right") {
    cuts.push(boxAt(width - wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, openH));
  } else if (entry === "left") {
    cuts.push(boxAt(wallThickness / 2, depth / 2, grooveZ, wallThickness + 2, innerD + 2 * grooveInset, openH));
  } else if (entry === "back") {
    cuts.push(boxAt(width / 2, depth - wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, openH));
  } else {
    cuts.push(boxAt(width / 2, wallThickness / 2, grooveZ, innerW + 2 * grooveInset, wallThickness + 2, openH));
  }

  // Locking screw post at the end of the slide groove (stops directly beneath the lid at grooveZ)
  if (model.slideLockScrew && !(model.excludedElementIds ?? []).includes("lid_slide_lock") && grooveZ > floorThickness + 3) {
    const spec = getScrewSpec(model.screwSize);
    const [sx, sy] = getSlideLockScrewPos(model);
    const bossH = grooveZ - floorThickness;
    const holeDepth = Math.min(10, bossH - 1);
    adds.push(cylAt(sx, sy, floorThickness, spec.bossRadius, bossH));
    if (holeDepth >= 2) {
      cuts.push(cylAt(sx, sy, grooveZ - holeDepth, spec.pilotRadius, holeDepth + 0.5));
    }
  }
}

function addShelfLedges(ctx: EnclosureBuildCtx): void {
  const { model, shape, adds } = ctx;
  const { width, depth, wallThickness, floorThickness } = model;
  if (!model.shelfLedges || model.shelfLedges.length === 0 || shape === "cylinder") return;

  const ledgeH = 2.4;
  for (const s of model.shelfLedges) {
    const len = s.spanEnd - s.spanStart;
    if (len < 4 || s.zTop - ledgeH < floorThickness + 2) continue;
    const mid = (s.spanStart + s.spanEnd) / 2;
    const d = s.depth + 0.5;
    if (s.wall === "left") adds.push(boxAt(wallThickness - 0.5 + d / 2, mid, s.zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "right") adds.push(boxAt(width - wallThickness + 0.5 - d / 2, mid, s.zTop - ledgeH, d, len, ledgeH));
    else if (s.wall === "front") adds.push(boxAt(mid, wallThickness - 0.5 + d / 2, s.zTop - ledgeH, len, d, ledgeH));
    else adds.push(boxAt(mid, depth - wallThickness + 0.5 - d / 2, s.zTop - ledgeH, len, d, ledgeH));
  }
}

function addPcbCradles(ctx: EnclosureBuildCtx): void {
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
        addRect(cx + sx * (gap + rimT), cx - sx * seatIn, cy + sy * (gap + rimT), cy - sy * seatIn, floorThickness, seatH);
        if (rimH >= 0.8) {
          addRect(cx + sx * (gap + rimT), cx - sx * leg, cy + sy * gap, cy + sy * (gap + rimT), c.z, rimH);
          addRect(cx + sx * gap, cx + sx * (gap + rimT), cy + sy * (gap + rimT), cy - sy * leg, c.z, rimH);
        }
      }
    }
  }
}

function addScrewBosses(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, innerW, innerD, innerH, adds, cuts } = ctx;
  if (!(model.lidClosure === "screws" && innerW > 12 && innerD > 12 && innerH > 3)) return;
  const spec = getScrewSpec(model.screwSize);
  const holeDepth = Math.min(12, innerH);
  for (const [sx, sy] of getLidScrewPositions(model)) {
    adds.push(cylAt(sx, sy, model.floorThickness, spec.bossRadius, innerH));
    cuts.push(cylAt(sx, sy, effectiveHeight - holeDepth, spec.pilotRadius, holeDepth + 1));
  }
}

function addStandoffs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  const baseZ = model.hollow ? model.floorThickness : model.height;
  for (const f of model.features) {
    if (f.kind !== "standoff") continue;
    if (!(f.outerDiameter > 0 && f.height > 0)) continue;
    adds.push(cylAt(f.x, f.y, baseZ, f.outerDiameter / 2, f.height));
    if (f.holeDiameter > 0 && f.holeDiameter < f.outerDiameter) {
      cuts.push(cylAt(f.x, f.y, baseZ, f.holeDiameter / 2, f.height + 1));
    }
  }
}

function addMountingTabs(ctx: EnclosureBuildCtx): void {
  const { model, adds, cuts } = ctx;
  if (!model.mountingTabs) return;
  const tabW = 12;
  const tabD = Math.min(16, model.depth);
  const tabH = 3;
  const cy = model.depth / 2;
  for (const side of [-1, 1]) {
    const cx = side < 0 ? -tabW / 2 + 1 : model.width + tabW / 2 - 1;
    const holeX = side < 0 ? -tabW / 2 : model.width + tabW / 2;
    const tp = makeProfile2D(tabW + 2, tabD, 3);
    const tc = tp.translate([cx, cy]);
    tp.delete();
    adds.push(extrude2D(tc, tabH, 0));
    cuts.push(cylAt(holeX, cy, -1, 2.1, tabH + 2));
  }
}

function addDinClipHoles(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  if (!model.dinRailClip) return;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  for (const dy of [-10, 10]) {
    cuts.push(cylAt(cx, cy + dy, -1, 1.7, model.floorThickness + 2));
    const cbDepth = Math.min(1.2, model.floorThickness * 0.5);
    cuts.push(cylAt(cx, cy + dy, model.floorThickness - cbDepth, 2.9, cbDepth + 0.3));
  }
}

function addKeyholes(ctx: EnclosureBuildCtx): void {
  const { model, cuts } = ctx;
  for (const [kx, ky] of computeKeyholePositions(model)) {
    // Ø7.6 mm screw head at the bottom + Ø4.2 mm locking slot upward
    cuts.push(cylAt(kx, ky - 4, -1, 3.8, model.floorThickness + 2));
    const slotP = makeProfile2D(4.2, 8.2, 2.0);
    const slotC = slotP.translate([kx, ky]);
    slotP.delete();
    cuts.push(extrude2D(slotC, model.floorThickness + 2, -1));
  }
}

function addGasketGroove(ctx: EnclosureBuildCtx): void {
  const { model, r, shape, angleDeg, isSloped, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness } = model;
  if (!(model.hollow && model.gasketGroove && wallThickness >= 2.8 && !isSloped && model.lidClosure !== "clamshell")) {
    return;
  }
  const grooveW = Math.max(1.2, Math.min(1.6, wallThickness - 1.4));
  const grooveD = 1.2;
  const gInnerW = width - wallThickness - grooveW;
  const gInnerD = depth - wallThickness - grooveW;
  if (gInnerW <= 4 || gInnerD <= 4) return;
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
      angleDeg
    )
  );
}

function addConsoleSlopeCut(ctx: EnclosureBuildCtx): void {
  const { model, slope, isSloped, effectiveHeight, cuts } = ctx;
  if (!isSloped) return;
  const { Manifold } = getApi();
  const bigW = model.width + 40;
  const bigD = model.depth * 3 + 40;
  const bigH = effectiveHeight + 40;
  const rawBox = Manifold.cube([bigW, bigD, bigH], false);
  const centered = rawBox.translate([-bigW / 2, -bigD / 2, 0]);
  rawBox.delete();
  const tilted = centered.rotate([slope.angleDeg, 0, 0]);
  centered.delete();
  const placed = tilted.translate([model.width / 2, 0, slope.frontH]);
  tilted.delete();
  cuts.push(placed);
}

function addFeatureCutouts(ctx: EnclosureBuildCtx, skipText: boolean): void {
  const { model, shape, cuts } = ctx;
  const { width, depth, height, wallThickness, features } = model;
  for (const f of features) {
    if (f.kind === "hole" && f.diameter > 0) {
      cuts.push(cylAt(f.x, f.y, -1, f.diameter / 2, height + 2));
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      cuts.push(boxAt(f.x, f.y, -1, f.width, f.height, height + 2));
    } else if (f.kind === "wall-cutout" && f.width > 0 && f.height > 0) {
      const effWall = shape === "rounded" ? wallThickness : Math.min(width, depth) * 0.35;
      cuts.push(makeWallCutoutSolid(f, width, depth, effWall));
    } else if (!skipText && f.kind === "text" && f.face !== "lid") {
      cuts.push(...makeTextCutters(f, model));
    }
  }
}

function addSideVentilation(ctx: EnclosureBuildCtx): void {
  const { model, effectiveHeight, cuts } = ctx;
  const { width, depth, wallThickness, floorThickness, features } = model;
  if (
    !(
      model.hollow &&
      model.lidClosure !== "clamshell" &&
      (model.ventilation === "sides" || model.ventilation === "both")
    )
  ) {
    return;
  }
  const slotW = 2.0;
  const pitch = 4.8;
  const availW = width - 22;
  const topMargin = model.lidClosure === "slide" ? getSlideGrooveMetrics(model).grooveH + 2.8 : 3.5;
  const slotH = Math.min(8, effectiveHeight - floorThickness - topMargin - 4);
  if (availW < slotW || slotH < 4) return;

  const count = Math.min(10, Math.floor((availW + pitch - slotW) / pitch));
  const startX = width / 2 - ((count - 1) * pitch) / 2;
  const centerZ = effectiveHeight - topMargin - slotH / 2;
  const cutDepth = wallThickness + 2;
  const excludedVents = new Set(model.excludedElementIds ?? []);
  for (const [wallSide, ty] of [
    ["front", wallThickness / 2],
    ["back", depth - wallThickness / 2],
  ] as [WallSide, number][]) {
    if (excludedVents.has(`vent_${wallSide}`)) continue;
    const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
    for (const sx of xs) {
      const raw = extrude2D(makeProfile2D(slotW, slotH, 0.9), cutDepth, -cutDepth / 2);
      const rot = raw.rotate([90, 0, 0]);
      raw.delete();
      const t = rot.translate([sx, ty, centerZ]);
      rot.delete();
      cuts.push(t);
    }
  }
}

export function buildEnclosure(
  model: EnclosureModel,
  buildOpts?: { skipText?: boolean }
): { solid: Manifold; volume: number } {
  const { width, depth, height, hollow, wallThickness, floorThickness } = model;
  if (!(width > 0 && depth > 0 && height > 0)) {
    throw new CadError("ERR_BOX_DIMS", "Dimensions du boîtier invalides.");
  }

  const r = model.cornerRadius ?? 0;
  const shape = model.profileShape ?? "rounded";
  const angleDeg = model.profileAngleDeg ?? 0;
  const slope = getConsoleSlopeMetrics(model);
  const isSloped = slope.angleDeg > 0.1;
  const effectiveHeight =
    hollow && model.lidClosure === "clamshell"
      ? getClamshellSplitZ(model)
      : isSloped
        ? Math.ceil(slope.backH + 2)
        : height;

  const outerProf = makeProfile2D(width, depth, r, shape, angleDeg);
  const outerCentered = outerProf.translate([width / 2, depth / 2]);
  safeDelete(outerProf);
  let solid: Manifold | null = extrude2D(outerCentered, effectiveHeight, 0);

  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  const ctx: EnclosureBuildCtx = {
    model,
    r,
    shape,
    angleDeg,
    slope,
    isSloped,
    effectiveHeight,
    innerW: width - 2 * wallThickness,
    innerD: depth - 2 * wallThickness,
    innerH: effectiveHeight - floorThickness,
    adds,
    cuts,
  };

  try {
    addStabilizerFoot(ctx);

    if (hollow) {
      if (ctx.innerW > 0.5 && ctx.innerD > 0.5 && ctx.innerH > 0.5) {
        const innerR = Math.max(0, r - wallThickness);
        const cavProf = makeProfile2D(ctx.innerW, ctx.innerD, innerR, shape, angleDeg);
        const cavC = cavProf.translate([width / 2, depth / 2]);
        cavProf.delete();
        solid = diffAll(solid, [extrude2D(cavC, ctx.innerH + 1, floorThickness)]);
      }

      addVerticalGuides(ctx);
      addSlideGroove(ctx);
      addShelfLedges(ctx);
      addPcbCradles(ctx);
      addScrewBosses(ctx);

      // Anti-torsion reinforcements (floor grid + corner gussets + wall ribs, individually toggleable)
      for (const el of computeReinforcementElements(model)) {
        const { cx, cy, z0, w, d, h } = el.box;
        adds.push(boxAt(cx, cy, z0, w, d, h));
      }
    }

    addStandoffs(ctx);
    addMountingTabs(ctx);
    addDinClipHoles(ctx);
    addKeyholes(ctx);
    addGasketGroove(ctx);
    addConsoleSlopeCut(ctx);
    addFeatureCutouts(ctx, Boolean(buildOpts?.skipText));
    addSideVentilation(ctx);

    solid = unionAll(solid, adds);
    solid = diffAll(solid, cuts);
    return { solid, volume: solid.volume() };
  } catch (err) {
    safeDelete(solid, ...adds, ...cuts);
    throw err;
  }
}

function collectLidCutouts(
  model: EnclosureModel,
  thickness: number,
  depthCut: number,
  mirrorY: boolean,
  skipText: boolean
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
  mirrorY: boolean
): void {
  if ((model.excludedElementIds ?? []).includes("vent_lid")) return;
  if (model.ventilation === "lid" || model.ventilation === "both") {
    cuts.push(...makeLidVentCutters(model, cx, cy, availW, availD, thickness, mirrorY));
  }
}

function buildSlideLid(
  model: EnclosureModel,
  opts: LidOptions,
  skipText: boolean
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
  skipText: boolean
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
          1.6
        )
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
  skipText: boolean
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
          0
        )
      );
    }
    addLidVentIfEnabled(model, cuts, width / 2, plateD / 2, width - 26, Math.min(34, plateD - 24), opts.thickness, false);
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
  skipText: boolean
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
            angleDeg
          )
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
            angleDeg
          )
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
  buildOpts?: { skipText?: boolean }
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

/**
 * Builds the separate 35 mm DIN rail clip (EN 60715), laid flat on its side (z = 0..20 mm):
 * support-free, layers aligned with the C-profile (5x stronger clip flex), with 2 M3 pilot holes (20 mm pitch).
 */
export function buildDinClip(): { solid: Manifold; volume: number } {
  const { CrossSection, Manifold } = getApi();
  const clipWidth = 20;
  // 2D profile in the XY plane: X = rail axis (box Y, -26..+22 mm), Y = depth under box (0 = box mounting face, +11 = rail side)
  // 35 mm DIN rail: 35.4 mm opening (-17.7 to +17.7), 1.2 mm thickness at y = 5..7.2 mm
  const poly: Vec2[] = [
    [-25, 0],     // screwdriver release tab on spring side
    [21.5, 0],    // top base edge
    [21.5, 10.5], // top fixed hook (outer)
    [14.8, 10.5], // top fixed hook lip
    [14.8, 8.2],  // top rail underside seat
    [17.7, 8.2],  // top rail groove bottom
    [17.7, 4.0],  // rail back (4 mm base)
    [-17.7, 4.0], // rail back on spring side
    [-17.7, 8.0], // bottom rail groove bottom
    [-15.2, 8.0], // bottom spring hook lip
    [-15.2, 9.8], // 45° snap-in ramp
    [-17.5, 11.2],
    [-21.2, 11.2], // spring arm
    [-21.2, 3.2], // tab junction
    [-25, 3.2],   // release tab tip
  ];
  const cs = CrossSection.ofPolygons([poly]);
  let clip = extrude2D(cs, clipWidth, 0);

  // 2 M3 pilot holes (Ø2.8 mm) at x = ±10 mm, drilled perpendicular to the base (Y axis) centered at Z = clipWidth/2
  const cuts: Manifold[] = [];
  for (const hx of [-10, 10]) {
    const raw = Manifold.cylinder(6, 1.4, 1.4, 24, true);
    const rot = raw.rotate([90, 0, 0]);
    raw.delete();
    const pos = rot.translate([hx, 2.0, clipWidth / 2]);
    rot.delete();
    cuts.push(pos);
  }
  clip = diffAll(clip, cuts);
  return { solid: clip, volume: clip.volume() };
}

/**
 * Converts a Manifold into flat buffers (unindexed triangles + per-face normals) for crisp CAD shading in Three.js.
 */
export function manifoldToMeshData(solid: Manifold): {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
} {
  const mesh = solid.getMesh();
  const numProp = mesh.numProp;
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  const triCount = tv.length / 3;
  const vertices = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const triangles = new Uint32Array(triCount * 3);

  for (let t = 0; t < triCount; t++) {
    const i0 = tv[t * 3] * numProp;
    const i1 = tv[t * 3 + 1] * numProp;
    const i2 = tv[t * 3 + 2] * numProp;
    const ax = vp[i0], ay = vp[i0 + 1], az = vp[i0 + 2];
    const bx = vp[i1], by = vp[i1 + 1], bz = vp[i1 + 2];
    const cx = vp[i2], cy = vp[i2 + 1], cz = vp[i2 + 2];

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    const base = t * 9;
    vertices[base] = ax; vertices[base + 1] = ay; vertices[base + 2] = az;
    vertices[base + 3] = bx; vertices[base + 4] = by; vertices[base + 5] = bz;
    vertices[base + 6] = cx; vertices[base + 7] = cy; vertices[base + 8] = cz;
    for (let k = 0; k < 3; k++) {
      normals[base + k * 3] = nx;
      normals[base + k * 3 + 1] = ny;
      normals[base + k * 3 + 2] = nz;
    }
    triangles[t * 3] = t * 3;
    triangles[t * 3 + 1] = t * 3 + 1;
    triangles[t * 3 + 2] = t * 3 + 2;
  }
  return { vertices, normals, triangles };
}

/**
 * Exports a Manifold directly to binary STL (standard 3D printer format, in mm).
 */
export function manifoldToBinaryStl(solid: Manifold): ArrayBuffer {
  const mesh = solid.getMesh();
  const numProp = mesh.numProp;
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  const triCount = tv.length / 3;
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  let off = 84;
  for (let t = 0; t < triCount; t++) {
    const i0 = tv[t * 3] * numProp;
    const i1 = tv[t * 3 + 1] * numProp;
    const i2 = tv[t * 3 + 2] * numProp;
    const ax = vp[i0], ay = vp[i0 + 1], az = vp[i0 + 2];
    const bx = vp[i1], by = vp[i1 + 1], bz = vp[i1 + 2];
    const cx = vp[i2], cy = vp[i2 + 1], cz = vp[i2 + 2];
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    view.setFloat32(off, nx / nLen, true);
    view.setFloat32(off + 4, ny / nLen, true);
    view.setFloat32(off + 8, nz / nLen, true);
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
    off += 50;
  }
  return buf;
}
