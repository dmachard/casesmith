import {
  type EnclosureFeature,
  type MountingTabPlacement,
  type ScrewSize,
  type VentilationMode,
  type VentPattern,
  type WallSide,
  WALL_PATTERNS,
} from "../enclosure/enclosureTypes";
import { OPTION_BOUNDS, parseSharedBoolOptions, parseSharedBoundedOptions } from "../enclosure/enclosureOptionDefaults";
import { CadError } from "../errors";
import { r1 } from "../math";
import type { BoxForm, CornerStyle, LidStyle, MultiLayout } from "../pcb/pcbLayout";
import {
  createDefaultProjectConfig,
  createEmptyAutoElementEdits,
  type AutoElementEdits,
  type ProjectFileData,
  type SavedCustomItem,
} from "./project";
import { parsePcb3dSources, parsePcbSpec } from "./projectPcbCodec";
import { isFiniteNum, isRecord, isSafeRecordKey, isWallSide, parseEnclosureFeature } from "./projectFeatureCodec";

const MULTI_LAYOUTS: readonly MultiLayout[] = ["col", "row", "stack"];
const VENT_MODES: readonly VentilationMode[] = ["none", "lid", "sides", "both"];
const VENT_PATTERNS: readonly VentPattern[] = ["slots", "hex", "dots", "grid", "diagonal"];
const BOX_FORMS: readonly BoxForm[] = ["box", "round"];
const CORNER_STYLES: readonly CornerStyle[] = ["rounded", "chamfer", "square"];
const LID_STYLES: readonly LidStyle[] = ["snap", "slide", "screws", "clamshell", "hinge", "swivel", "thread", "open"];
const SCREW_SIZES: readonly ScrewSize[] = ["M1.7", "M2", "M2.5", "M3", "M4", "M5"];
const SCREW_COUNTS = [2, 4, 6] as const;
const PATTERN_MODES = ["emboss", "cutout"] as const;
const SLIDE_STYLES = ["inner", "outer", "flush"] as const;
const HINGE_STYLES = ["snap", "pin", "clip"] as const;
const HINGE_LATCH_EDGES = ["square", "rounded", "chamfer"] as const;
const HANDLE_PLACEMENTS = ["sides", "frontBack", "front", "back"] as const;
const DIVIDER_DIRS = ["vertical", "horizontal", "both"] as const;

function readEnum<T extends string | number>(val: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(val as T) ? (val as T) : fallback;
}

function readOptionalEnum<T extends string>(val: unknown, allowed: readonly T[]): T | undefined {
  return allowed.includes(val as T) ? (val as T) : undefined;
}

function readBounded(val: unknown, b: { min: number; max: number }, fallback: number): number {
  return isFiniteNum(val) && val >= b.min && val <= b.max ? val : fallback;
}

function readOptBounded(val: unknown, b: { min: number; max: number }): number | undefined {
  return isFiniteNum(val) && val >= b.min && val <= b.max ? val : undefined;
}

function readIntBounded(val: unknown, b: { min: number; max: number }, fallback: number): number {
  return isFiniteNum(val) && val >= b.min && val <= b.max ? Math.round(val) : fallback;
}

function readRoundedBounded(val: unknown, b: { min: number; max: number }, fallback: number): number {
  return isFiniteNum(val) && val >= b.min && val <= b.max ? r1(val) : fallback;
}

function readOptRoundedBounded(val: unknown, b: { min: number; max: number }): number | undefined {
  return isFiniteNum(val) && val >= b.min && val <= b.max ? r1(val) : undefined;
}

const ALLOWED_LOCK_KEYS = new Set(["minX", "maxX", "minY", "maxY", "minZ", "maxZ", "width", "height", "diameter"]);

function parseSavedCustomItem(raw: unknown): SavedCustomItem {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    raw.id.length === 0 ||
    typeof raw.label !== "string" ||
    typeof raw.sizeText !== "string" ||
    typeof raw.faceLabel !== "string"
  ) {
    throw new CadError("ERR_PROJECT_CUSTOM_HOLE", "Invalid custom cutout in project file.");
  }
  const item: SavedCustomItem = {
    id: raw.id,
    label: raw.label,
    sizeText: raw.sizeText,
    faceLabel: raw.faceLabel,
    feature: parseEnclosureFeature(raw.feature),
  };
  if (Array.isArray(raw.lockedDims)) {
    const valid = raw.lockedDims.filter((k): k is string => typeof k === "string" && ALLOWED_LOCK_KEYS.has(k));
    if (valid.length > 0) item.lockedDims = valid;
  }
  return item;
}

const MAX_AUTO_ELEMENT_EDITS = 500;

function parseSizeOverrides(raw: unknown, invalid: () => CadError): Record<string, number> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw invalid();
  const entries = Object.entries(raw);
  if (entries.length > MAX_AUTO_ELEMENT_EDITS) throw invalid();
  const parsed: Record<string, number> = {};
  for (const [id, size] of entries) {
    if (!isSafeRecordKey(id) || !isFiniteNum(size) || size <= 0) throw invalid();
    parsed[id] = size;
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseLockedAutoDims(raw: unknown, invalid: () => CadError): Record<string, string[]> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw invalid();
  const entries = Object.entries(raw);
  if (entries.length > MAX_AUTO_ELEMENT_EDITS) throw invalid();
  const parsed: Record<string, string[]> = {};
  for (const [id, keys] of entries) {
    if (!isSafeRecordKey(id) || !Array.isArray(keys)) throw invalid();
    const valid = keys.filter((k): k is string => typeof k === "string" && ALLOWED_LOCK_KEYS.has(k));
    if (valid.length > 0) parsed[id] = valid;
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseFeatureOverrides(raw: unknown, invalid: () => CadError): Record<string, EnclosureFeature> {
  if (!isRecord(raw)) throw invalid();
  const entries = Object.entries(raw);
  if (entries.length > MAX_AUTO_ELEMENT_EDITS) throw invalid();
  const featureOverrides: Record<string, EnclosureFeature> = {};
  for (const [id, featureRaw] of entries) {
    if (!isSafeRecordKey(id)) throw invalid();
    const feature = parseEnclosureFeature(
      featureRaw,
      "ERR_PROJECT_AUTO_ELEMENT_EDITS",
      "Invalid automatic element edits in project file.",
    );
    if (feature.id !== id) throw invalid();
    featureOverrides[id] = feature;
  }
  return featureOverrides;
}

function parseRibPositionOverrides(raw: unknown, invalid: () => CadError): Record<string, number> {
  if (!isRecord(raw)) throw invalid();
  const entries = Object.entries(raw);
  if (entries.length > MAX_AUTO_ELEMENT_EDITS) throw invalid();
  const ribPositionOverrides: Record<string, number> = {};
  for (const [id, position] of entries) {
    if (!isSafeRecordKey(id) || !isFiniteNum(position)) throw invalid();
    ribPositionOverrides[id] = position;
  }
  return ribPositionOverrides;
}

function parseAutoElementEdits(raw: unknown): AutoElementEdits {
  const invalid = () =>
    new CadError("ERR_PROJECT_AUTO_ELEMENT_EDITS", "Invalid automatic element edits in project file.");
  if (raw === undefined) return createEmptyAutoElementEdits();
  if (!isRecord(raw)) throw invalid();

  const suppressedIds = raw.suppressedIds === undefined ? [] : raw.suppressedIds;
  if (
    !Array.isArray(suppressedIds) ||
    suppressedIds.length > MAX_AUTO_ELEMENT_EDITS ||
    suppressedIds.some((id) => typeof id !== "string" || id.length === 0)
  ) {
    throw invalid();
  }

  const featureOverrides = parseFeatureOverrides(raw.featureOverrides ?? {}, invalid);
  const ribPositionOverrides = parseRibPositionOverrides(raw.ribPositionOverrides ?? {}, invalid);
  const sizeOverrides = parseSizeOverrides(raw.sizeOverrides, invalid);
  const lockedAutoDims = parseLockedAutoDims(raw.lockedAutoDims, invalid);

  return {
    suppressedIds: [...suppressedIds],
    featureOverrides,
    ribPositionOverrides,
    ...(sizeOverrides ? { sizeOverrides } : {}),
    ...(lockedAutoDims ? { lockedAutoDims } : {}),
  };
}

type Defaults = ReturnType<typeof createDefaultProjectConfig>;

function parseLidConfig(obj: Record<string, unknown>, def: Defaults) {
  return {
    lidStyle: readEnum(obj.lidStyle, LID_STYLES, def.lidStyle),
    splitLid: Boolean(obj.splitLid),
    screwSize: readEnum(obj.screwSize, SCREW_SIZES, def.screwSize),
    screwCount: readEnum(obj.screwCount, SCREW_COUNTS, def.screwCount),
    slideOuter: obj.slideStyle === "outer" || Boolean(obj.slideOuter),
    slideStyle: readEnum(obj.slideStyle, SLIDE_STYLES, obj.slideOuter ? "outer" : "inner"),
    hingeCount: (obj.hingeCount === 2 ? 2 : obj.hingeCount === 3 ? 3 : 1) as 1 | 2 | 3,
    hingeStyle: readEnum(obj.hingeStyle, HINGE_STYLES, "snap"),
    hingeLatchStyle: (obj.hingeLatchStyle === "pocket" ? "pocket" : "tab") as "tab" | "pocket",
    hingeLatchEdge: readEnum(obj.hingeLatchEdge, HINGE_LATCH_EDGES, "rounded"),
    swivelMode: (obj.swivelMode === "snap" ? "snap" : def.swivelMode) as Defaults["swivelMode"],
    lidBorderMode: (obj.lidBorderMode === "engrave" ? "engrave" : "emboss") as "engrave" | "emboss",
    lidPattern: readEnum(obj.lidPattern, WALL_PATTERNS, def.lidPattern),
    lidPatternMode: readEnum(obj.lidPatternMode, PATTERN_MODES, def.lidPatternMode),
    magnetSize: (obj.magnetSize === "8x3" ? "8x3" : "6x2") as "6x2" | "8x3",
  };
}

function parseShellAndVentConfig(obj: Record<string, unknown>, def: Defaults) {
  const wallBounds = OPTION_BOUNDS.wallThickness;
  const floorFallback =
    isFiniteNum(obj.wallThickness) && obj.wallThickness >= wallBounds.min && obj.wallThickness <= wallBounds.max
      ? Math.max(2, obj.wallThickness)
      : def.floorThickness;
  return {
    boxForm: readEnum(obj.boxForm, BOX_FORMS, def.boxForm),
    cylinderFlatSides: Array.isArray(obj.cylinderFlatSides)
      ? obj.cylinderFlatSides.filter((s): s is WallSide => isWallSide(s))
      : [],
    floorThickness: readBounded(obj.floorThickness, OPTION_BOUNDS.floorThickness, floorFallback),
    cornerStyle: readEnum(obj.cornerStyle, CORNER_STYLES, def.cornerStyle),
    cornerSize: readOptBounded(obj.cornerSize, OPTION_BOUNDS.cornerSize),
    customWidth: readOptBounded(obj.customWidth, OPTION_BOUNDS.customWidth),
    customDepth: readOptBounded(obj.customDepth, OPTION_BOUNDS.customDepth),
    customHeight: readOptBounded(obj.customHeight, OPTION_BOUNDS.customHeight),
    lockedFaceDims: Array.isArray(obj.lockedFaceDims)
      ? obj.lockedFaceDims.filter(
          (k): k is "customWidth" | "customDepth" | "customHeight" =>
            k === "customWidth" || k === "customDepth" || k === "customHeight",
        )
      : undefined,
    enclosureWidth: readOptBounded(obj.enclosureWidth, OPTION_BOUNDS.enclosureWidth),
    enclosureDepth: readOptBounded(obj.enclosureDepth, OPTION_BOUNDS.enclosureDepth),
    multiLayout: readEnum(obj.multiLayout, MULTI_LAYOUTS, def.multiLayout),
    ventilation: readEnum(obj.ventilation, VENT_MODES, def.ventilation),
    wallVentCount: readIntBounded(obj.wallVentCount, OPTION_BOUNDS.wallVentCount, def.wallVentCount),
    wallVentHeight: readRoundedBounded(obj.wallVentHeight, OPTION_BOUNDS.wallVentHeight, def.wallVentHeight),
    wallVentPattern: readEnum(obj.wallVentPattern, VENT_PATTERNS, def.wallVentPattern),
    lidVentCount: readIntBounded(obj.lidVentCount, OPTION_BOUNDS.lidVentCount, def.lidVentCount),
    lidVentLength: readRoundedBounded(obj.lidVentLength, OPTION_BOUNDS.lidVentLength, def.lidVentLength),
    lidVentPattern: readEnum(obj.lidVentPattern, VENT_PATTERNS, def.lidVentPattern),
    wallPattern: readEnum(obj.wallPattern, WALL_PATTERNS, def.wallPattern),
    wallPatternMode: readEnum(obj.wallPatternMode, PATTERN_MODES, def.wallPatternMode),
    gasketGroove: Boolean(obj.gasketGroove),
    ribWidth: readOptRoundedBounded(obj.ribWidth, OPTION_BOUNDS.ribWidth),
    verticalMount: Boolean(obj.verticalMount),
    slopedFace: Boolean(obj.slopedFace),
    boxColor: isFiniteNum(obj.boxColor) ? obj.boxColor : def.boxColor,
    lidColor: isFiniteNum(obj.lidColor) ? obj.lidColor : def.lidColor,
  };
}

function parseMountsAndInteriorConfig(obj: Record<string, unknown>, def: Defaults) {
  const isLegacyDin = obj.boxForm === "din";
  return {
    mountingTabs: Boolean(obj.mountingTabs),
    mountingTabScrewSize: readEnum(obj.mountingTabScrewSize, SCREW_SIZES, def.mountingTabScrewSize),
    mountingTabPlacement: (obj.mountingTabPlacement === "frontBack" ? "frontBack" : "sides") as MountingTabPlacement,
    mountingTabCount: (obj.mountingTabCount === 4 ? 4 : 2) as 2 | 4,
    dinRailClip: Boolean(obj.dinRailClip) || isLegacyDin,
    dinRailSize: (obj.dinRailSize === 15 ? 15 : 35) as 15 | 35,
    feetCount: readIntBounded(obj.feetCount, OPTION_BOUNDS.feetCount, def.feetCount),
    feetDiameter: readRoundedBounded(obj.feetDiameter, OPTION_BOUNDS.feetDiameter, def.feetDiameter),
    handleStyle: (obj.handleStyle === "frontNotch" ? "frontNotch" : "side") as "side" | "frontNotch",
    handlePlacement: readOptionalEnum(obj.handlePlacement, HANDLE_PLACEMENTS),
    handleWidth: readOptRoundedBounded(obj.handleWidth, OPTION_BOUNDS.handleWidth),
    handleHeight: readOptRoundedBounded(obj.handleHeight, OPTION_BOUNDS.handleHeight),
    dividerDir: readEnum(obj.dividerDir, DIVIDER_DIRS, def.dividerDir),
    dividerCount: readIntBounded(obj.dividerCount, OPTION_BOUNDS.dividerCount, def.dividerCount),
    dividerThickness: readRoundedBounded(obj.dividerThickness, OPTION_BOUNDS.dividerThickness, def.dividerThickness),
    dividerHeight: readOptRoundedBounded(obj.dividerHeight, OPTION_BOUNDS.dividerHeight),
    dividerRounded: Boolean(obj.dividerRounded),
    dividerScoop: Boolean(obj.dividerScoop),
  };
}

export const CURRENT_PROJECT_VERSION = 1;
export const MAX_PROJECT_FILE_BYTES = 32 * 1024 * 1024;
const MAX_PROJECT_PCBS = 32;
const MAX_PROJECT_CUSTOM_HOLES = 500;
const MAX_PROJECT_3D_SOURCES = 32;

type ProjectMigration = (raw: Record<string, unknown>) => Record<string, unknown>;

const PROJECT_MIGRATIONS: Record<number, ProjectMigration> = {};

/** Sequentially migrates a parsed `.casesmith.json` record up to `targetVersion`. */
export function migrateProjectRecord(
  raw: Record<string, unknown>,
  migrations: Record<number, ProjectMigration> = PROJECT_MIGRATIONS,
  targetVersion: number = CURRENT_PROJECT_VERSION,
): Record<string, unknown> {
  const start = typeof raw.version === "number" && Number.isInteger(raw.version) ? raw.version : -1;
  if (start < 1 || start > targetVersion) {
    throw new CadError("ERR_PROJECT_NOT_CASESMITH", "This file is not a Casesmith project (.casesmith.json).");
  }
  let cur = raw;
  for (let v = start; v < targetVersion; v++) {
    const migrate = migrations[v];
    if (!migrate) {
      throw new CadError("ERR_PROJECT_NOT_CASESMITH", `Unsupported project version ${v}.`);
    }
    cur = { ...migrate(cur), version: v + 1 };
  }
  return cur;
}

function assertProjectLimits(parsed: Record<string, unknown>): void {
  const pcbs = parsed.pcbs as unknown[];
  const customHoles = Array.isArray(parsed.customHoles) ? parsed.customHoles : [];
  const sourceCount = isRecord(parsed.pcb3dSources) ? Object.keys(parsed.pcb3dSources).length : 0;
  if (
    pcbs.length > MAX_PROJECT_PCBS ||
    customHoles.length > MAX_PROJECT_CUSTOM_HOLES ||
    sourceCount > MAX_PROJECT_3D_SOURCES
  ) {
    throw new CadError("ERR_PROJECT_TOO_LARGE", "Project file exceeds the supported size or element limit.");
  }
}

/**
 * Parses and validates a `.casesmith.json` project file,
 * running schema migrations and clamping numeric fields to safe bounds.
 */
export function parseProject(rawText: string): ProjectFileData {
  if (rawText.length > MAX_PROJECT_FILE_BYTES) {
    throw new CadError("ERR_PROJECT_TOO_LARGE", "Project file exceeds the supported size or element limit.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new CadError("ERR_PROJECT_JSON", "Invalid project JSON file.");
  }
  if (!isRecord(raw)) {
    throw new CadError("ERR_PROJECT_FORMAT", "Unrecognized project format.");
  }
  if (raw.app !== "casesmith" || !Array.isArray(raw.pcbs)) {
    throw new CadError("ERR_PROJECT_NOT_CASESMITH", "This file is not a Casesmith project (.casesmith.json).");
  }
  const parsed = migrateProjectRecord(raw);
  if (parsed.customHoles !== undefined && !Array.isArray(parsed.customHoles)) {
    throw new CadError("ERR_PROJECT_CUSTOM_HOLE", "Invalid custom cutout list in project file.");
  }
  assertProjectLimits(parsed);

  const pcbs = (parsed.pcbs as unknown[]).map(parsePcbSpec);
  const customHoles = Array.isArray(parsed.customHoles) ? parsed.customHoles.map(parseSavedCustomItem) : [];
  const def = createDefaultProjectConfig();

  return {
    app: "casesmith",
    version: CURRENT_PROJECT_VERSION,
    freeBox: Boolean(parsed.freeBox) || pcbs.length === 0,
    pcbs,
    ...parseSharedBoolOptions(parsed),
    ...parseSharedBoundedOptions(parsed, def),
    ...parseShellAndVentConfig(parsed, def),
    ...parseLidConfig(parsed, def),
    ...parseMountsAndInteriorConfig(parsed, def),
    customHoles,
    pcb3dSources: parsePcb3dSources(parsed.pcb3dSources),
    autoElementEdits: parseAutoElementEdits(parsed.autoElementEdits),
  };
}
