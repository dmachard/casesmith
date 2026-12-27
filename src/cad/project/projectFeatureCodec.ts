import { type EnclosureFeature, type WallSide, WALL_SIDES } from "../enclosure/enclosureTypes";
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

const MAX_PROJECT_SVG_POLYGONS = 2_000;
const MAX_PROJECT_SVG_POINTS = 25_000;
const MAX_PROJECT_TEXT_CHARS = 500;
const MAX_PROJECT_TEXT_FONT_SIZE = 200;
const MAX_PROJECT_TEXT_DEPTH = 50;

function parsePolygons(raw: unknown): [number, number][][] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PROJECT_SVG_POLYGONS) return null;
  const polygons: [number, number][][] = [];
  let totalPoints = 0;
  for (const poly of raw) {
    if (!Array.isArray(poly) || poly.length < 3) return null;
    totalPoints += poly.length;
    if (totalPoints > MAX_PROJECT_SVG_POINTS) return null;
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

function readOptionalField<T>(
  raw: Record<string, unknown>,
  key: string,
  guard: (v: unknown) => v is T,
): { ok: true; value?: T } | { ok: false } {
  const v = raw[key];
  if (v === undefined) return { ok: true };
  return guard(v) ? { ok: true, value: v } : { ok: false };
}

function isValidStandoffBase(raw: Record<string, unknown>): raw is {
  x: number;
  y: number;
  outerDiameter: number;
  holeDiameter: number;
  height: number;
  onLid?: unknown;
} {
  return (
    isFiniteNum(raw.x) &&
    isFiniteNum(raw.y) &&
    isPositiveNum(raw.outerDiameter) &&
    isFiniteNum(raw.holeDiameter) &&
    raw.holeDiameter >= 0 &&
    isPositiveNum(raw.height)
  );
}

function parseStandoff(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (!isValidStandoffBase(raw)) return null;
  const face = readOptionalField(
    raw,
    "face",
    (v): v is "floor" | "lid" | WallSide => v === "floor" || v === "lid" || isWallSide(v),
  );
  const side = readOptionalField(raw, "side", (v): v is "inner" | "outer" => v === "inner" || v === "outer");
  const pos = readOptionalField(raw, "pos", isFiniteNum);
  const z = readOptionalField(raw, "z", isFiniteNum);
  if (!face.ok || !side.ok || !pos.ok || !z.ok) return null;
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
  if (face.value !== undefined) feat.face = face.value;
  if (side.value !== undefined) feat.side = side.value;
  if (pos.value !== undefined) feat.pos = pos.value;
  if (z.value !== undefined) feat.z = z.value;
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
    ...optionalCutoutMode(raw.mode),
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

function isValidTextBase(raw: Record<string, unknown>): raw is {
  face: Extract<EnclosureFeature, { kind: "text" }>["face"];
  text: string;
  u: number;
  v: number;
  fontSize: number;
  depth: number;
} {
  return (
    isFeatureFace(raw.face) &&
    typeof raw.text === "string" &&
    raw.text.trim().length > 0 &&
    raw.text.length <= MAX_PROJECT_TEXT_CHARS &&
    isFiniteNum(raw.u) &&
    isFiniteNum(raw.v) &&
    isPositiveNum(raw.fontSize) &&
    raw.fontSize <= MAX_PROJECT_TEXT_FONT_SIZE &&
    isPositiveNum(raw.depth) &&
    raw.depth <= MAX_PROJECT_TEXT_DEPTH
  );
}

function parseTextFeature(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (!isValidTextBase(raw)) return null;
  const rotation = readOptionalField(raw, "rotation", isFiniteNum);
  const align = readOptionalField(raw, "align", (v): v is TextAlign => TEXT_ALIGNS.includes(v as TextAlign));
  const mode = readOptionalField(raw, "mode", isTextMode);
  const font = readOptionalField(raw, "font", isValidTextFont);
  if (!rotation.ok || !align.ok || !mode.ok || !font.ok) return null;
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
  if (rotation.value !== undefined) feat.rotation = rotation.value;
  if (align.value !== undefined) feat.align = align.value;
  if (mode.value !== undefined) feat.mode = mode.value;
  if (font.value !== undefined) feat.font = font.value;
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

function readOptionalNum(
  raw: Record<string, unknown>,
  key: string,
  min = -Infinity,
): { ok: true; value?: number } | { ok: false } {
  const v = raw[key];
  if (v === undefined) return { ok: true };
  if (!isFiniteNum(v) || v < min) return { ok: false };
  return { ok: true, value: v };
}

type ScreenClampOptional = Pick<
  Extract<EnclosureFeature, { kind: "screen-clamp" }>,
  | "clearance"
  | "pocketDepth"
  | "lipWidth"
  | "clampThickness"
  | "screwCount"
  | "screwSize"
  | "heatSetInserts"
  | "windowRadius"
  | "windowChamfer"
  | "windowMarginLeft"
  | "windowMarginTop"
  | "frameStyle"
  | "angleDeg"
  | "rotation"
>;

const CLAMP_OPT_NUM_MINS: readonly [keyof ScreenClampOptional, number][] = [
  ["clearance", 0],
  ["pocketDepth", 0],
  ["lipWidth", 0.5],
  ["clampThickness", 0.5],
  ["windowRadius", 0],
  ["windowChamfer", 0],
  ["windowMarginLeft", 0],
  ["windowMarginTop", 0],
  ["angleDeg", -360],
  ["rotation", -Infinity],
];

const CLAMP_SCREW_SIZES = new Set<string>(["M1.7", "M2", "M2.5", "M3"]);

function readClampEnums(raw: Record<string, unknown>): Partial<ScreenClampOptional> | null {
  const out: Partial<ScreenClampOptional> = {};
  if (raw.screwCount !== undefined) {
    if (raw.screwCount !== 2 && raw.screwCount !== 4) return null;
    out.screwCount = raw.screwCount;
  }
  if (raw.screwSize !== undefined) {
    if (!CLAMP_SCREW_SIZES.has(String(raw.screwSize))) return null;
    out.screwSize = raw.screwSize as ScreenClampOptional["screwSize"];
  }
  if (raw.frameStyle !== undefined) {
    if (raw.frameStyle !== "full" && raw.frameStyle !== "sides" && raw.frameStyle !== "corners") return null;
    out.frameStyle = raw.frameStyle;
  }
  if (raw.heatSetInserts !== undefined) {
    if (typeof raw.heatSetInserts !== "boolean") return null;
    out.heatSetInserts = raw.heatSetInserts;
  }
  return out;
}

function parseScreenClampOptional(raw: Record<string, unknown>): ScreenClampOptional | null {
  const enums = readClampEnums(raw);
  if (!enums) return null;
  const out: ScreenClampOptional = { ...enums };
  for (const [key, min] of CLAMP_OPT_NUM_MINS) {
    const res = readOptionalNum(raw, key, min);
    if (!res.ok) return null;
    if (res.value !== undefined) (out as Record<string, number>)[key] = res.value;
  }
  return out;
}

function isValidScreenClampBase(raw: Record<string, unknown>): raw is Record<string, unknown> & {
  face: "lid" | "front" | "back" | "left" | "right";
  u: number;
  v: number;
  windowWidth: number;
  windowHeight: number;
  pcbWidth: number;
  pcbHeight: number;
  pcbThickness: number;
} {
  return (
    isFeatureFace(raw.face) &&
    isFiniteNum(raw.u) &&
    isFiniteNum(raw.v) &&
    isPositiveNum(raw.windowWidth) &&
    isPositiveNum(raw.windowHeight) &&
    isPositiveNum(raw.pcbWidth) &&
    isPositiveNum(raw.pcbHeight) &&
    isPositiveNum(raw.pcbThickness)
  );
}

function parseScreenClamp(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (!isValidScreenClampBase(raw)) return null;
  const opt = parseScreenClampOptional(raw);
  if (!opt) return null;
  return {
    id,
    kind: "screen-clamp",
    face: raw.face,
    u: raw.u,
    v: raw.v,
    windowWidth: raw.windowWidth,
    windowHeight: raw.windowHeight,
    pcbWidth: raw.pcbWidth,
    pcbHeight: raw.pcbHeight,
    pcbThickness: raw.pcbThickness,
    ...opt,
  };
}

const VALID_WALL_SIDES = new Set<string>(["front", "back", "left", "right"]);

function parseSmaBracket(raw: Record<string, unknown>, id: string): EnclosureFeature | null {
  if (typeof raw.face !== "string" || !VALID_WALL_SIDES.has(raw.face)) return null;
  if (!isFiniteNum(raw.u) || !isFiniteNum(raw.v)) return null;
  const out: Extract<EnclosureFeature, { kind: "sma-bracket" }> = {
    id,
    kind: "sma-bracket",
    face: raw.face as "front" | "back" | "left" | "right",
    u: raw.u,
    v: raw.v,
  };
  for (const key of ["width", "depth", "thickness", "holeDiameter", "cableHoleDiameter"] as const) {
    if (raw[key] === undefined) continue;
    if (!isFiniteNum(raw[key]) || raw[key] < 0) return null;
    out[key] = raw[key];
  }
  if (raw.angleDeg !== undefined) {
    if (!isFiniteNum(raw.angleDeg)) return null;
    out.angleDeg = raw.angleDeg;
  }
  return out;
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
  "screen-clamp": parseScreenClamp,
  "sma-bracket": parseSmaBracket,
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
