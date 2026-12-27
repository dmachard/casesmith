import type {
  EnclosureFeature,
  MountingTabPlacement,
  ScrewSize,
  VentilationMode,
  VentPattern,
  WallSide,
} from "../enclosure/enclosure";
import { OPTION_BOUNDS } from "../enclosure/enclosureOptionDefaults";
import { WALL_PATTERNS } from "../enclosure/enclosureTypes";
import { CadError } from "../errors";
import type { PcbButton, PcbHole, PcbPort } from "../importers/pcbImport";
import { r1 } from "../math";
import type { BoxForm, CornerStyle, LidStyle, MultiLayout, PcbSpec } from "../pcb/pcbLayout";
import {
  createDefaultProjectConfig,
  createEmptyAutoElementEdits,
  type AutoElementEdits,
  type ProjectFileData,
  type SavedCustomItem,
  type SavedPcb3dSource,
} from "./project";
import {
  isFiniteNum,
  isPositiveNum,
  isRecord,
  isSafeRecordKey,
  isWallSide,
  parseEnclosureFeature,
} from "./projectFeatureCodec";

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

function parsePcbHoles(raw: unknown): PcbHole[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting holes in project file.");
  return raw.map((h): PcbHole => {
    if (!isRecord(h) || !isFiniteNum(h.x) || !isFiniteNum(h.y) || !isPositiveNum(h.diameter)) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting hole in project file.");
    }
    return { x: h.x, y: h.y, diameter: h.diameter };
  });
}

function parsePcbPorts(raw: unknown): PcbPort[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB ports in project file.");
  return raw.map((p): PcbPort => {
    if (
      !isRecord(p) ||
      !isWallSide(p.wall) ||
      !isFiniteNum(p.pos) ||
      typeof p.label !== "string" ||
      !isPositiveNum(p.width) ||
      !isPositiveNum(p.height) ||
      !isFiniteNum(p.centerAbovePcb) ||
      (p.shape !== "rect" && p.shape !== "slot")
    ) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB port in project file.");
    }
    return {
      wall: p.wall,
      pos: p.pos,
      label: p.label,
      width: p.width,
      height: p.height,
      centerAbovePcb: p.centerAbovePcb,
      shape: p.shape,
    };
  });
}

function parsePcbButtons(raw: unknown): PcbButton[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-buttons in project file.");
  return raw.map((b): PcbButton => {
    if (
      !isRecord(b) ||
      !isFiniteNum(b.x) ||
      !isFiniteNum(b.y) ||
      typeof b.label !== "string" ||
      (b.shape !== "round" && b.shape !== "rect") ||
      !isPositiveNum(b.capDiameter) ||
      b.capDiameter > 200 ||
      (b.capHeight !== undefined && (!isPositiveNum(b.capHeight) || b.capHeight > 200)) ||
      !isPositiveNum(b.actuatorHeight) ||
      b.actuatorHeight > 200
    ) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-button in project file.");
    }
    return {
      x: b.x,
      y: b.y,
      label: b.label,
      shape: b.shape,
      capDiameter: b.capDiameter,
      ...(b.capHeight !== undefined ? { capHeight: b.capHeight } : {}),
      actuatorHeight: b.actuatorHeight,
    };
  });
}

function isValidPcbBase(raw: unknown): raw is Record<string, unknown> & {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  holeInset: number;
} {
  return (
    isRecord(raw) &&
    typeof raw.id === "string" &&
    raw.id.length > 0 &&
    typeof raw.name === "string" &&
    raw.name.length > 0 &&
    isPositiveNum(raw.width) &&
    raw.width <= 1000 &&
    isPositiveNum(raw.depth) &&
    raw.depth <= 1000 &&
    isPositiveNum(raw.height) &&
    raw.height <= 500 &&
    isFiniteNum(raw.holeInset) &&
    raw.holeInset >= 0
  );
}

function applyOptionalPcbThickness(spec: PcbSpec, value: unknown): void {
  if (value === undefined) return;
  if (!isPositiveNum(value)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB thickness in project file.");
  spec.thickness = value;
}

function parsePcbSpec(raw: unknown): PcbSpec {
  if (!isValidPcbBase(raw)) {
    throw new CadError("ERR_PROJECT_PCB", "Invalid PCB specification in project file.");
  }

  const spec: PcbSpec = {
    id: raw.id,
    name: raw.name,
    width: raw.width,
    depth: raw.depth,
    height: raw.height,
    holeInset: raw.holeInset,
  };
  applyOptionalPcbThickness(spec, raw.thickness);
  if (raw.rotationDeg !== undefined) {
    if (!isFiniteNum(raw.rotationDeg)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB rotation in project file.");
    spec.rotationDeg = raw.rotationDeg;
  }
  if (raw.flippedFace !== undefined) {
    if (typeof raw.flippedFace !== "boolean")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mirror option in project file.");
    spec.flippedFace = raw.flippedFace;
  }
  if (raw.holes !== undefined) spec.holes = parsePcbHoles(raw.holes);
  if (raw.ports !== undefined) spec.ports = parsePcbPorts(raw.ports);
  if (raw.photoDataUrl !== undefined) {
    if (typeof raw.photoDataUrl !== "string")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB photo in project file.");
    spec.photoDataUrl = raw.photoDataUrl;
  }
  if (raw.manualPos !== undefined) {
    if (!isRecord(raw.manualPos) || !isFiniteNum(raw.manualPos.x) || !isFiniteNum(raw.manualPos.y)) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid manual PCB position in project file.");
    }
    spec.manualPos = { x: raw.manualPos.x, y: raw.manualPos.y };
  }
  if (raw.buttons !== undefined) spec.buttons = parsePcbButtons(raw.buttons);
  return spec;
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

function parsePcb3dSources(raw: unknown): Record<string, SavedPcb3dSource> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model sources in project file.");
  const out: Record<string, SavedPcb3dSource> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isSafeRecordKey(key) || !isRecord(val) || typeof val.name !== "string" || typeof val.objText !== "string") {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    const entry: SavedPcb3dSource = { name: val.name, objText: val.objText };
    if (val.mtlText !== undefined) {
      if (typeof val.mtlText !== "string")
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D material in project file.");
      entry.mtlText = val.mtlText;
    }
    if (val.jsonOrigin !== undefined) {
      if (!isRecord(val.jsonOrigin) || !isFiniteNum(val.jsonOrigin.minX) || !isFiniteNum(val.jsonOrigin.maxY)) {
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model origin in project file.");
      }
      entry.jsonOrigin = { minX: val.jsonOrigin.minX, maxY: val.jsonOrigin.maxY };
    }
    out[key] = entry;
  }
  return out;
}

function parseSizeOverrides(raw: unknown, invalid: () => CadError): Record<string, number> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw invalid();
  const parsed: Record<string, number> = {};
  for (const [id, size] of Object.entries(raw)) {
    if (!isSafeRecordKey(id) || !isFiniteNum(size) || size <= 0) throw invalid();
    parsed[id] = size;
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseLockedAutoDims(raw: unknown, invalid: () => CadError): Record<string, string[]> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw invalid();
  const parsed: Record<string, string[]> = {};
  for (const [id, keys] of Object.entries(raw)) {
    if (!isSafeRecordKey(id) || !Array.isArray(keys)) throw invalid();
    const valid = keys.filter((k): k is string => typeof k === "string" && ALLOWED_LOCK_KEYS.has(k));
    if (valid.length > 0) parsed[id] = valid;
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseFeatureOverrides(raw: unknown, invalid: () => CadError): Record<string, EnclosureFeature> {
  if (!isRecord(raw)) throw invalid();
  const featureOverrides: Record<string, EnclosureFeature> = {};
  for (const [id, featureRaw] of Object.entries(raw)) {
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

function parseAutoElementEdits(raw: unknown): AutoElementEdits {
  const invalid = () =>
    new CadError("ERR_PROJECT_AUTO_ELEMENT_EDITS", "Invalid automatic element edits in project file.");
  if (raw === undefined) return createEmptyAutoElementEdits();
  if (!isRecord(raw)) throw invalid();

  const suppressedIds = raw.suppressedIds === undefined ? [] : raw.suppressedIds;
  const featureOverridesRaw = raw.featureOverrides === undefined ? {} : raw.featureOverrides;
  const ribPositionOverridesRaw = raw.ribPositionOverrides === undefined ? {} : raw.ribPositionOverrides;
  if (
    !Array.isArray(suppressedIds) ||
    suppressedIds.some((id) => typeof id !== "string" || id.length === 0) ||
    !isRecord(ribPositionOverridesRaw)
  ) {
    throw invalid();
  }

  const featureOverrides = parseFeatureOverrides(featureOverridesRaw, invalid);

  const ribPositionOverrides: Record<string, number> = {};
  for (const [id, position] of Object.entries(ribPositionOverridesRaw)) {
    if (!isSafeRecordKey(id) || !isFiniteNum(position)) throw invalid();
    ribPositionOverrides[id] = position;
  }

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
  const lidClearance = readBounded(obj.lidClearance, OPTION_BOUNDS.lidClearance, def.lidClearance);
  return {
    lidStyle: readEnum(obj.lidStyle, LID_STYLES, def.lidStyle),
    splitLid: Boolean(obj.splitLid),
    screwSize: readEnum(obj.screwSize, SCREW_SIZES, def.screwSize),
    screwCount: readEnum(obj.screwCount, SCREW_COUNTS, def.screwCount),
    screwsInverted: Boolean(obj.screwsInverted),
    heatSetInserts: Boolean(obj.heatSetInserts),
    slideLockScrew: Boolean(obj.slideLockScrew),
    slideOuter: obj.slideStyle === "outer" || Boolean(obj.slideOuter),
    slideStyle: readEnum(obj.slideStyle, SLIDE_STYLES, obj.slideOuter ? "outer" : "inner"),
    slideThumbNotch: Boolean(obj.slideThumbNotch),
    snapLatches: Boolean(obj.snapLatches),
    hingeCount: (obj.hingeCount === 2 ? 2 : obj.hingeCount === 3 ? 3 : 1) as 1 | 2 | 3,
    hingeStyle: readEnum(obj.hingeStyle, HINGE_STYLES, "snap"),
    hingePinDiameter: readBounded(obj.hingePinDiameter, OPTION_BOUNDS.hingePinDiameter, def.hingePinDiameter),
    hingeLatch: Boolean(obj.hingeLatch),
    hingeLatchStyle: (obj.hingeLatchStyle === "pocket" ? "pocket" : "tab") as "tab" | "pocket",
    hingeLatchEdge: readEnum(obj.hingeLatchEdge, HINGE_LATCH_EDGES, "rounded"),
    hingeStop: Boolean(obj.hingeStop),
    hingeStopAngle: readBounded(obj.hingeStopAngle, OPTION_BOUNDS.hingeStopAngle, def.hingeStopAngle),
    clamshellScrews: Boolean(obj.clamshellScrews),
    swivelMode: (obj.swivelMode === "snap" ? "snap" : def.swivelMode) as Defaults["swivelMode"],
    lidThickness: readBounded(obj.lidThickness, OPTION_BOUNDS.lidThickness, def.lidThickness),
    lidClearance,
    lidChamfer: Boolean(obj.lidChamfer),
    lidChamferSize: readBounded(obj.lidChamferSize, OPTION_BOUNDS.lidChamferSize, def.lidChamferSize),
    lidFlutes: Boolean(obj.lidFlutes),
    lidBorder: Boolean(obj.lidBorder),
    lidBorderMode: (obj.lidBorderMode === "engrave" ? "engrave" : "emboss") as "engrave" | "emboss",
    lidRibs: Boolean(obj.lidRibs),
    lidPattern: readEnum(obj.lidPattern, WALL_PATTERNS, def.lidPattern),
    lidPatternMode: readEnum(obj.lidPatternMode, PATTERN_MODES, def.lidPatternMode),
    lidPryNotch: Boolean(obj.lidPryNotch),
    lidButtonSleeves: obj.lidButtonSleeves === false ? false : true,
    domedLid: Boolean(obj.domedLid),
    magnetClosure: Boolean(obj.magnetClosure),
    magnetSize: (obj.magnetSize === "8x3" ? "8x3" : "6x2") as "6x2" | "8x3",
  };
}

function parseShellAndVentConfig(obj: Record<string, unknown>, def: Defaults) {
  const wallBounds = OPTION_BOUNDS.wallThickness;
  const wallThickness = readBounded(obj.wallThickness, wallBounds, def.wallThickness);
  const floorFallback =
    isFiniteNum(obj.wallThickness) && obj.wallThickness >= wallBounds.min && obj.wallThickness <= wallBounds.max
      ? Math.max(2, obj.wallThickness)
      : def.floorThickness;
  return {
    boxForm: readEnum(obj.boxForm, BOX_FORMS, def.boxForm),
    cylinderFlatSides: Array.isArray(obj.cylinderFlatSides)
      ? obj.cylinderFlatSides.filter((s): s is WallSide => isWallSide(s))
      : [],
    cylinderFlatDepth: readBounded(obj.cylinderFlatDepth, OPTION_BOUNDS.cylinderFlatDepth, def.cylinderFlatDepth),
    wallThickness,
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
    wallFlutes: Boolean(obj.wallFlutes),
    wallPattern: readEnum(obj.wallPattern, WALL_PATTERNS, def.wallPattern),
    wallPatternMode: readEnum(obj.wallPatternMode, PATTERN_MODES, def.wallPatternMode),
    baseChamfer: Boolean(obj.baseChamfer),
    baseChamferSize: readBounded(obj.baseChamferSize, OPTION_BOUNDS.baseChamferSize, def.baseChamferSize),
    gasketGroove: Boolean(obj.gasketGroove),
    reinforced: Boolean(obj.reinforced),
    reinforcedExterior: Boolean(obj.reinforcedExterior),
    ribWidth: readOptRoundedBounded(obj.ribWidth, OPTION_BOUNDS.ribWidth),
    stackable: Boolean(obj.stackable),
    verticalMount: Boolean(obj.verticalMount),
    slopedFace: Boolean(obj.slopedFace),
    slopeAngleDeg: readBounded(obj.slopeAngleDeg, OPTION_BOUNDS.slopeAngleDeg, def.slopeAngleDeg),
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
    mountingTabLinked: obj.mountingTabLinked === undefined ? true : Boolean(obj.mountingTabLinked),
    keyholeMounts: Boolean(obj.keyholeMounts),
    dinRailClip: Boolean(obj.dinRailClip) || isLegacyDin,
    dinRailSize: (obj.dinRailSize === 15 ? 15 : 35) as 15 | 35,
    dinClipWidth: readBounded(obj.dinClipWidth, OPTION_BOUNDS.dinClipWidth, def.dinClipWidth),
    feet: Boolean(obj.feet),
    feetHeight: readBounded(obj.feetHeight, OPTION_BOUNDS.feetHeight, def.feetHeight),
    feetCount: readIntBounded(obj.feetCount, OPTION_BOUNDS.feetCount, def.feetCount),
    feetDiameter: readRoundedBounded(obj.feetDiameter, OPTION_BOUNDS.feetDiameter, def.feetDiameter),
    feetLinked: obj.feetLinked === undefined ? true : Boolean(obj.feetLinked),
    handles: Boolean(obj.handles),
    handleStyle: (obj.handleStyle === "frontNotch" ? "frontNotch" : "side") as "side" | "frontNotch",
    handlePlacement: readOptionalEnum(obj.handlePlacement, HANDLE_PLACEMENTS),
    handleLinked: obj.handleLinked === undefined ? true : Boolean(obj.handleLinked),
    handleWidth: readOptRoundedBounded(obj.handleWidth, OPTION_BOUNDS.handleWidth),
    handleHeight: readOptRoundedBounded(obj.handleHeight, OPTION_BOUNDS.handleHeight),
    dividers: Boolean(obj.dividers),
    dividerDir: readEnum(obj.dividerDir, DIVIDER_DIRS, def.dividerDir),
    dividerCount: readIntBounded(obj.dividerCount, OPTION_BOUNDS.dividerCount, def.dividerCount),
    dividerThickness: readRoundedBounded(obj.dividerThickness, OPTION_BOUNDS.dividerThickness, def.dividerThickness),
    dividerHeight: readOptRoundedBounded(obj.dividerHeight, OPTION_BOUNDS.dividerHeight),
    dividerRounded: Boolean(obj.dividerRounded),
    dividerScoop: Boolean(obj.dividerScoop),
  };
}

export const CURRENT_PROJECT_VERSION = 1;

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

/**
 * Parses and validates a `.casesmith.json` project file,
 * running schema migrations and clamping numeric fields to safe bounds.
 */
export function parseProject(rawText: string): ProjectFileData {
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

  const pcbs = (parsed.pcbs as unknown[]).map(parsePcbSpec);
  const customHoles = Array.isArray(parsed.customHoles) ? parsed.customHoles.map(parseSavedCustomItem) : [];
  const def = createDefaultProjectConfig();

  return {
    app: "casesmith",
    version: CURRENT_PROJECT_VERSION,
    freeBox: Boolean(parsed.freeBox) || pcbs.length === 0,
    pcbs,
    ...parseShellAndVentConfig(parsed, def),
    ...parseLidConfig(parsed, def),
    ...parseMountsAndInteriorConfig(parsed, def),
    customHoles,
    pcb3dSources: parsePcb3dSources(parsed.pcb3dSources),
    autoElementEdits: parseAutoElementEdits(parsed.autoElementEdits),
  };
}
