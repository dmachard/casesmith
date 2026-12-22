import type { EnclosureFeature, WallSide } from "../enclosure/enclosure";
import { WALL_SIDES } from "../enclosure/enclosureTypes";
import { isValidTextFont, type TextAlign } from "../enclosure/strokeFont";
import { CadError, type CadErrorCode } from "../errors";

const CUTOUT_SHAPES = ["rect", "round", "slot"] as const;
const TEXT_ALIGNS: readonly TextAlign[] = ["left", "center", "right"];
const TEXT_MODES = ["engrave", "emboss", "cutout"] as const;
const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_RECORD_KEYS.has(key);
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function isPositiveNum(v: unknown): v is number {
  return isFiniteNum(v) && v > 0;
}

export function isWallSide(v: unknown): v is WallSide {
  return typeof v === "string" && (WALL_SIDES as readonly string[]).includes(v);
}

function isCutoutShape(v: unknown): v is "rect" | "round" | "slot" {
  return (CUTOUT_SHAPES as readonly unknown[]).includes(v);
}

function isFeatureFace(v: unknown): v is "lid" | WallSide {
  return v === "lid" || isWallSide(v);
}

function isTextMode(v: unknown): v is (typeof TEXT_MODES)[number] {
  return typeof v === "string" && (TEXT_MODES as readonly string[]).includes(v);
}

function optionalDepth(v: unknown): { depth?: number } {
  return isPositiveNum(v) ? { depth: v } : {};
}

function optionalCutoutMode(v: unknown): { mode?: "cutout" | "pocket" | "emboss" } {
  return v === "cutout" || v === "pocket" || v === "emboss" ? { mode: v } : {};
}

function parsePolygons(raw: unknown): [number, number][][] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const polygons: [number, number][][] = [];
  for (const poly of raw) {
    if (!Array.isArray(poly) || poly.length < 3) return null;
    const pts: [number, number][] = [];
    for (const pt of poly) {
      if (!Array.isArray(pt) || pt.length < 2 || !isFiniteNum(pt[0]) || !isFiniteNum(pt[1])) return null;
      pts.push([pt[0], pt[1]]);
    }
    polygons.push(pts);
  }
  return polygons;
}

type FeatureParser = (raw: Record<string, unknown>, id: string) => EnclosureFeature | null;

function parseHole(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.diameter)) return null;
  return {
    id,
    kind: "hole",
    x: raw.x,
    y: raw.y,
    diameter: raw.diameter,
    ...optionalDepth(raw.depth),
    ...optionalCutoutMode(raw.mode),
  };
}

function parseCutout(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.width) || !isPositiveNum(raw.height))
    return null;
  return {
    id,
    kind: "cutout",
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    ...optionalDepth(raw.depth),
    ...optionalCutoutMode(raw.mode),
  };
}

function parseStandoff(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (
    !isFiniteNum(raw.x) ||
    !isFiniteNum(raw.y) ||
    !isPositiveNum(raw.outerDiameter) ||
    !isFiniteNum(raw.holeDiameter) ||
    raw.holeDiameter < 0 ||
    !isPositiveNum(raw.height)
  ) {
    return null;
  }
  const feat: Extract<EnclosureFeature, { kind: "standoff" }> = {
    id,
    kind: "standoff",
    x: raw.x,
    y: raw.y,
    outerDiameter: raw.outerDiameter,
    holeDiameter: raw.holeDiameter,
    height: raw.height,
  };
  if (raw.onLid === true) feat.onLid = true;
  if (raw.face === "floor" || raw.face === "lid" || isWallSide(raw.face)) feat.face = raw.face;
  else if (raw.face !== undefined) return null;
  if (raw.side === "inner" || raw.side === "outer") feat.side = raw.side;
  else if (raw.side !== undefined) return null;
  if (raw.pos !== undefined) {
    if (!isFiniteNum(raw.pos)) return null;
    feat.pos = raw.pos;
  }
  if (raw.z !== undefined) {
    if (!isFiniteNum(raw.z)) return null;
    feat.z = raw.z;
  }
  return feat;
}

function parseWallCutout(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (
    !isWallSide(raw.wall) ||
    !isFiniteNum(raw.pos) ||
    !isFiniteNum(raw.z) ||
    !isPositiveNum(raw.width) ||
    !isPositiveNum(raw.height) ||
    !isCutoutShape(raw.shape)
  ) {
    return null;
  }
  return {
    id,
    kind: "wall-cutout",
    wall: raw.wall,
    pos: raw.pos,
    z: raw.z,
    width: raw.width,
    height: raw.height,
    shape: raw.shape,
    ...optionalDepth(raw.depth),
  };
}

function parseLidCutout(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (
    !isFiniteNum(raw.x) ||
    !isFiniteNum(raw.y) ||
    !isPositiveNum(raw.width) ||
    !isPositiveNum(raw.height) ||
    !isCutoutShape(raw.shape)
  ) {
    return null;
  }
  const feat: Extract<EnclosureFeature, { kind: "lid-cutout" }> = {
    id,
    kind: "lid-cutout",
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    shape: raw.shape,
    ...optionalDepth(raw.depth),
    ...optionalCutoutMode(raw.mode),
  };
  if (raw.side === "inner" || raw.side === "outer") feat.side = raw.side;
  return feat;
}

function parseLidButton(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (
    !isFiniteNum(raw.x) ||
    !isFiniteNum(raw.y) ||
    (raw.shape !== "round" && raw.shape !== "rect") ||
    !isPositiveNum(raw.width) ||
    raw.width > 200 ||
    !isPositiveNum(raw.height) ||
    raw.height > 200 ||
    !isFiniteNum(raw.contactZ)
  ) {
    return null;
  }
  return {
    id,
    kind: "lid-button",
    x: raw.x,
    y: raw.y,
    shape: raw.shape,
    width: raw.width,
    height: raw.height,
    contactZ: raw.contactZ,
  };
}

function parseTextFeature(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (
    !isFeatureFace(raw.face) ||
    typeof raw.text !== "string" ||
    raw.text.trim().length === 0 ||
    !isFiniteNum(raw.u) ||
    !isFiniteNum(raw.v) ||
    !isPositiveNum(raw.fontSize) ||
    !isPositiveNum(raw.depth)
  ) {
    return null;
  }
  const feat: Extract<EnclosureFeature, { kind: "text" }> = {
    id,
    kind: "text",
    face: raw.face,
    text: raw.text,
    u: raw.u,
    v: raw.v,
    fontSize: raw.fontSize,
    depth: raw.depth,
  };
  if (raw.rotation !== undefined) {
    if (!isFiniteNum(raw.rotation)) return null;
    feat.rotation = raw.rotation;
  }
  if (raw.align !== undefined) {
    if (!TEXT_ALIGNS.includes(raw.align as TextAlign)) return null;
    feat.align = raw.align as TextAlign;
  }
  if (raw.mode !== undefined) {
    if (!isTextMode(raw.mode)) return null;
    feat.mode = raw.mode;
  }
  if (raw.font !== undefined) {
    if (!isValidTextFont(raw.font)) return null;
    feat.font = raw.font;
  }
  return feat;
}

function parseSvgFeature(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  const polygons = parsePolygons(raw.polygons);
  if (
    !isFeatureFace(raw.face) ||
    typeof raw.name !== "string" ||
    !polygons ||
    !isFiniteNum(raw.u) ||
    !isFiniteNum(raw.v) ||
    !isPositiveNum(raw.size) ||
    !isPositiveNum(raw.depth) ||
    !isPositiveNum(raw.aspect)
  ) {
    return null;
  }
  const feat: Extract<EnclosureFeature, { kind: "svg" }> = {
    id,
    kind: "svg",
    face: raw.face,
    name: raw.name,
    polygons,
    aspect: raw.aspect,
    u: raw.u,
    v: raw.v,
    size: raw.size,
    depth: raw.depth,
  };
  if (raw.fillRule === "EvenOdd" || raw.fillRule === "NonZero") feat.fillRule = raw.fillRule;
  if (raw.rotation !== undefined) {
    if (!isFiniteNum(raw.rotation)) return null;
    feat.rotation = raw.rotation;
  }
  if (raw.mode !== undefined) {
    if (!isTextMode(raw.mode)) return null;
    feat.mode = raw.mode;
  }
  return feat;
}

const FEATURE_PARSERS: Record<EnclosureFeature["kind"], FeatureParser> = {
  hole: parseHole,
  cutout: parseCutout,
  standoff: parseStandoff,
  "wall-cutout": parseWallCutout,
  "lid-cutout": parseLidCutout,
  "lid-button": parseLidButton,
  text: parseTextFeature,
  svg: parseSvgFeature,
};

export function parseEnclosureFeature(
  raw: unknown,
  errorCode: CadErrorCode = "ERR_PROJECT_CUSTOM_HOLE",
  errorMessage = "Invalid custom feature in project file.",
): EnclosureFeature {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0 || typeof raw.kind !== "string") {
    throw new CadError(errorCode, errorMessage);
  }
  const parser = (FEATURE_PARSERS as Record<string, FeatureParser | undefined>)[raw.kind];
  const parsed = parser ? parser(raw, raw.id) : null;
  if (!parsed) throw new CadError(errorCode, errorMessage);
  return parsed;
}
