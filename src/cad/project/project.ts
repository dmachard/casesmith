import type {
  DividerDirection,
  EnclosureFeature,
  ScrewSize,
  SlideStyle,
  SwivelMode,
  TextMode,
  VentilationMode,
  WallPattern,
  WallSide,
} from "../enclosure/enclosure";
import { DEFAULT_LID_CLEARANCE } from "../enclosure/enclosureTypes";
import { CadError, type CadErrorCode } from "../errors";
import type { PcbButton, PcbHole, PcbPort } from "../importers/pcbImport";
import {
  buildEnclosureConfig,
  type BoxForm,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbSpec,
} from "../pcb/pcbLayout";
import type { TextAlign } from "../enclosure/strokeFont";

export interface SavedCustomItem {
  id: string;
  label: string;
  sizeText: string;
  faceLabel: string;
  feature: EnclosureFeature;
}

export interface SavedPcb3dSource {
  name: string;
  objText: string;
  mtlText?: string;
  jsonOrigin?: { minX: number; maxY: number };
}

export interface AutoElementEdits {
  suppressedIds: string[];
  featureOverrides: Record<string, EnclosureFeature>;
  ribPositionOverrides: Record<string, number>;
}

/** Single source of truth for serializable enclosure & circuit document settings. */
export interface ProjectConfig {
  freeBox: boolean;
  pcbs: PcbSpec[];
  boxForm: BoxForm;
  lidStyle: LidStyle;
  screwSize: ScrewSize;
  screwCount: 2 | 4 | 6;
  screwsInverted: boolean;
  slideLockScrew: boolean;
  slideOuter: boolean;
  slideStyle: SlideStyle;
  slideThumbNotch: boolean;
  clamshellScrews: boolean;
  swivelMode: SwivelMode;
  wallThickness: number;
  lidThickness: number;
  /** Lid fit clearance per side in mm (printer tolerance) */
  lidClearance: number;
  cornerStyle: CornerStyle;
  cornerSize?: number;
  customWidth: number;
  customDepth: number;
  customHeight?: number;
  multiLayout: MultiLayout;
  ventilation: VentilationMode;
  wallVentCount: number;
  wallVentHeight: number;
  lidVentCount: number;
  lidVentLength: number;
  mountingTabs: boolean;
  mountingTabScrewSize: ScrewSize;
  keyholeMounts: boolean;
  dinRailClip: boolean;
  dinRailSize: 15 | 35;
  dinClipWidth: number;
  gasketGroove: boolean;
  reinforced: boolean;
  wallFlutes: boolean;
  wallPattern: WallPattern;
  wallPatternMode: TextMode;
  baseChamfer: boolean;
  baseChamferSize: number;
  lidChamfer: boolean;
  lidChamferSize: number;
  lidFlutes: boolean;
  lidBorder: boolean;
  lidBorderMode: "emboss" | "engrave";
  lidPattern: WallPattern;
  lidPatternMode: TextMode;
  feet: boolean;
  feetHeight: number;
  feetCount: number;
  handles: boolean;
  handleWidth?: number;
  handleHeight?: number;
  lidPryNotch: boolean;
  dividers: boolean;
  dividerDir: DividerDirection;
  dividerCount: number;
  dividerThickness: number;
  dividerRounded: boolean;
  verticalMount: boolean;
  slopedFace: boolean;
  slopeAngleDeg: number;
  boxColor: number;
  lidColor: number;
  customHoles: SavedCustomItem[];
  autoElementEdits: AutoElementEdits;
}

export type Immutable<T> = T extends readonly (infer U)[]
  ? readonly Immutable<U>[]
  : T extends object
    ? { readonly [K in keyof T]: Immutable<T[K]> }
    : T;

export type ProjectSnapshot = Immutable<ProjectConfig>;

/** Deep-clones an immutable `ProjectSnapshot` PCB entry into a mutable `PcbSpec`. */
export function clonePcbSpec(pcb: ProjectSnapshot["pcbs"][number]): PcbSpec {
  return structuredClone(pcb) as PcbSpec;
}

type OptionalSerializeKeys =
  | "freeBox"
  | "screwSize"
  | "screwCount"
  | "screwsInverted"
  | "slideLockScrew"
  | "slideOuter"
  | "slideStyle"
  | "slideThumbNotch"
  | "clamshellScrews"
  | "swivelMode"
  | "wallThickness"
  | "lidThickness"
  | "lidClearance"
  | "cornerStyle"
  | "cornerSize"
  | "customWidth"
  | "customDepth"
  | "customHeight"
  | "keyholeMounts"
  | "dinRailClip"
  | "dinRailSize"
  | "dinClipWidth"
  | "gasketGroove"
  | "reinforced"
  | "wallFlutes"
  | "wallPattern"
  | "wallPatternMode"
  | "baseChamfer"
  | "baseChamferSize"
  | "lidChamfer"
  | "lidChamferSize"
  | "lidFlutes"
  | "lidBorder"
  | "lidBorderMode"
  | "wallVentCount"
  | "wallVentHeight"
  | "lidVentCount"
  | "lidVentLength"
  | "lidPattern"
  | "lidPatternMode"
  | "feet"
  | "feetHeight"
  | "feetCount"
  | "handles"
  | "handleWidth"
  | "handleHeight"
  | "lidPryNotch"
  | "dividers"
  | "dividerDir"
  | "dividerCount"
  | "dividerThickness"
  | "dividerRounded"
  | "verticalMount"
  | "slopedFace"
  | "slopeAngleDeg"
  | "mountingTabScrewSize"
  | "autoElementEdits";

export type ProjectSerializeInput = Omit<ProjectConfig, OptionalSerializeKeys> &
  Partial<Pick<ProjectConfig, OptionalSerializeKeys>> & {
    pcb3dSources: Record<string, SavedPcb3dSource>;
  };

export interface ProjectFileData extends Omit<ProjectConfig, "customWidth" | "customDepth"> {
  app: "casesmith";
  version: 1;
  customWidth?: number;
  customDepth?: number;
  pcb3dSources: Record<string, SavedPcb3dSource>;
}

/** Creates a fresh default `ProjectConfig` instance with isolated arrays. */
export function createDefaultProjectConfig(): ProjectConfig {
  return {
    freeBox: true,
    pcbs: [],
    boxForm: "box",
    lidStyle: "snap",
    screwSize: "M3",
    screwCount: 4,
    screwsInverted: false,
    slideLockScrew: false,
    slideOuter: false,
    slideStyle: "inner",
    slideThumbNotch: false,
    clamshellScrews: false,
    swivelMode: "screw",
    wallThickness: 2,
    lidThickness: 2.4,
    lidClearance: DEFAULT_LID_CLEARANCE,
    cornerStyle: "square",
    cornerSize: undefined,
    customWidth: 80,
    customDepth: 60,
    customHeight: undefined,
    multiLayout: "col",
    ventilation: "none",
    wallVentCount: 10,
    wallVentHeight: 8,
    lidVentCount: 8,
    lidVentLength: 34,
    mountingTabs: false,
    mountingTabScrewSize: "M4",
    keyholeMounts: false,
    dinRailClip: false,
    dinRailSize: 35,
    dinClipWidth: 20,
    gasketGroove: false,
    reinforced: false,
    wallFlutes: false,
    wallPattern: "flutes",
    wallPatternMode: "engrave",
    baseChamfer: false,
    baseChamferSize: 0.6,
    lidChamfer: false,
    lidChamferSize: 0.6,
    lidFlutes: false,
    lidBorder: false,
    lidBorderMode: "emboss",
    lidPattern: "flutes",
    lidPatternMode: "engrave",
    feet: false,
    feetHeight: 4,
    feetCount: 4,
    handles: false,
    handleWidth: undefined,
    handleHeight: undefined,
    lidPryNotch: false,
    dividers: false,
    dividerDir: "vertical",
    dividerCount: 3,
    dividerThickness: 1.5,
    dividerRounded: false,
    verticalMount: false,
    slopedFace: false,
    slopeAngleDeg: 20,
    boxColor: 0x4a6fa5,
    lidColor: 0x7c9bc9,
    customHoles: [],
    autoElementEdits: createEmptyAutoElementEdits(),
  };
}

/** Creates a clean `AutoElementEdits` record with no suppressed IDs or position/feature overrides. */
export function createEmptyAutoElementEdits(): AutoElementEdits {
  return {
    suppressedIds: [],
    featureOverrides: {},
    ribPositionOverrides: {},
  };
}

/** Returns `true` when the enclosure uses the rectangular box form with an inclined console face enabled. */
export function isSlopedBox(doc: { boxForm: string; slopedFace?: boolean }): boolean {
  return doc.boxForm === "box" && Boolean(doc.slopedFace);
}

/** Returns `true` when vertical card-rail PCB mounting is active and permitted by the current enclosure form. */
export function isVerticalPcbMount(doc: {
  boxForm: string;
  verticalMount?: boolean;
  slopedFace?: boolean;
  pcbs: readonly unknown[];
}): boolean {
  return doc.boxForm === "box" && !doc.slopedFace && Boolean(doc.verticalMount) && doc.pcbs.length > 0;
}

/** Returns `true` when at least one active (non-obstructed, non-suppressed) PCB push-button projects onto the lid. */
export function hasActiveLidButtons(doc: {
  boxForm: string;
  lidStyle?: LidStyle;
  verticalMount?: boolean;
  multiLayout?: MultiLayout;
  pcbs: readonly (Partial<Immutable<PcbSpec>> & { id: string })[];
  autoElementEdits?: Partial<Immutable<AutoElementEdits>>;
}): boolean {
  if (doc.pcbs.length === 0) return false;
  if (
    isVerticalPcbMount({ boxForm: doc.boxForm, verticalMount: doc.verticalMount, slopedFace: false, pcbs: doc.pcbs })
  ) {
    return false;
  }
  if (doc.pcbs.every((p) => !p.buttons || p.buttons.length === 0)) return false;

  const pcbs: PcbSpec[] = doc.pcbs.map((p) =>
    clonePcbSpec({
      name: p.name ?? p.id,
      width: p.width ?? 50,
      depth: p.depth ?? 30,
      height: p.height ?? 10,
      holeInset: p.holeInset ?? 0,
      ...p,
    } as ProjectSnapshot["pcbs"][number]),
  );
  const form: BoxForm = doc.boxForm === "round" ? "round" : "box";
  const lid: LidStyle = doc.lidStyle === "screws" ? "screws" : "snap";
  const prop = buildEnclosureConfig(pcbs, form, doc.multiLayout ?? "col", lid, undefined, {
    verticalMount: false,
    slopedFace: false,
  });
  const suppressed = new Set(doc.autoElementEdits?.suppressedIds ?? []);
  return prop.model.features.some((f) => f.kind === "lid-button" && !suppressed.has(f.id));
}

/** Returns the lid closure styles geometrically compatible with a given enclosure form and mount mode. */
export function getAllowedLids(
  form: BoxForm,
  verticalMount = false,
  slopedFace = false,
  hasLidButtons = false,
): LidStyle[] {
  if (form === "round") return ["snap", "screws", "clamshell", "swivel", "thread", "open"];
  if (form === "box" && slopedFace) return ["snap", "open"];
  if (form === "box" && verticalMount) return ["snap", "slide", "screws", "open"];
  if (hasLidButtons) return ["snap", "screws", "clamshell", "hinge", "swivel", "open"];
  return ["snap", "slide", "screws", "clamshell", "hinge", "swivel", "open"];
}

/** Falls back `doc.lidStyle` and `slopedFace` whenever incompatible with `boxForm`, `verticalMount`, `slopedFace`, or active lid buttons. */
export function normalizeProjectLid<
  T extends {
    boxForm: BoxForm;
    lidStyle: LidStyle;
    multiLayout?: MultiLayout;
    verticalMount?: boolean;
    slopedFace?: boolean;
    pcbs: readonly (Partial<Immutable<PcbSpec>> & { id: string })[];
    autoElementEdits?: Partial<Immutable<AutoElementEdits>>;
  },
>(doc: T): T {
  const hasButtons = hasActiveLidButtons(doc);
  const nextDoc = hasButtons && doc.slopedFace ? { ...doc, slopedFace: false } : doc;
  const allowed = getAllowedLids(nextDoc.boxForm, isVerticalPcbMount(nextDoc), isSlopedBox(nextDoc), hasButtons);
  return allowed.includes(nextDoc.lidStyle) ? nextDoc : { ...nextDoc, lidStyle: allowed[0] };
}

/** Builds an `EnclosureProposal` directly from a `ProjectConfig`, including ventilation and mounting tabs. */
export function buildProposalFromConfig(doc: ProjectSnapshot): EnclosureProposal {
  const isFreeOnly = doc.pcbs.length === 0;
  const prop = buildEnclosureConfig(
    doc.pcbs.map(clonePcbSpec),
    doc.boxForm,
    doc.multiLayout,
    doc.lidStyle,
    { size: doc.screwSize, count: doc.screwCount },
    {
      wall: doc.wallThickness,
      lid: doc.lidThickness,
      reinforced: doc.reinforced,
      wallFlutes: doc.wallFlutes,
      wallPattern: doc.wallPattern,
      baseChamfer: doc.baseChamfer,
      baseChamferSize: doc.baseChamferSize,
      lidChamfer: doc.lidChamfer,
      lidChamferSize: doc.lidChamferSize,
      lidFlutes: doc.lidFlutes,
      lidBorder: doc.lidBorder,
      lidBorderMode: doc.lidBorderMode,
      lidPattern: doc.lidPattern,
      feet: doc.feet,
      feetHeight: doc.feetHeight,
      feetCount: doc.feetCount,
      handles: doc.handles,
      handleWidth: doc.handleWidth,
      handleHeight: doc.handleHeight,
      lidPryNotch: doc.lidPryNotch,
      dividers: doc.dividers,
      dividerDir: doc.dividerDir,
      dividerCount: doc.dividerCount,
      dividerThickness: doc.dividerThickness,
      slideLockScrew: doc.slideLockScrew,
      slideOuter: doc.slideOuter,
      slideStyle: doc.slideStyle,
      slideThumbNotch: doc.slideThumbNotch,
      clamshellScrews: doc.clamshellScrews,
      swivelMode: doc.swivelMode,
      screwsInverted: doc.screwsInverted,
      cornerStyle: doc.cornerStyle,
      cornerSize: doc.cornerSize,
      customWidth: isFreeOnly ? doc.customWidth : undefined,
      customDepth: isFreeOnly ? doc.customDepth : undefined,
      customHeight: doc.customHeight,
      keyholeMounts: doc.keyholeMounts,
      dinRailClip: doc.dinRailClip,
      dinRailSize: doc.dinRailSize,
      dinClipWidth: doc.dinClipWidth,
      mountingTabs: doc.mountingTabs,
      mountingTabScrewSize: doc.mountingTabScrewSize,
      gasketGroove: doc.gasketGroove,
      verticalMount: doc.verticalMount,
      slopedFace: doc.slopedFace,
      slopeAngleDeg: doc.slopeAngleDeg,
    },
  );
  return {
    ...prop,
    model: {
      ...prop.model,
      ventilation: doc.ventilation,
      wallPatternMode: doc.wallPatternMode,
      lidPatternMode: doc.lidPatternMode,
      wallVentCount: doc.wallVentCount,
      dividerRounded: doc.dividerRounded,
      wallVentHeight: doc.wallVentHeight,
      lidVentCount: doc.lidVentCount,
      lidVentLength: doc.lidVentLength,
      mountingTabs: doc.mountingTabs,
      lidClearance: doc.lidClearance,
    },
  };
}

/** Serializes the current enclosure state into a versioned `.casesmith.json` string. */
export function serializeProject(data: ProjectSerializeInput): string {
  return JSON.stringify({
    app: "casesmith",
    version: 1,
    ...data,
  });
}

/** Serializes a `ProjectConfig` and its 3D PCB sources without manual per-field copying. */
export function serializeProjectConfig(
  doc: ProjectSnapshot,
  pcb3dSources: Record<string, SavedPcb3dSource> = {},
  autoElementEdits: AutoElementEdits = structuredClone(doc.autoElementEdits) as AutoElementEdits,
): string {
  const isFreeOnly = doc.pcbs.length === 0;
  const mutableDoc = structuredClone(doc) as ProjectConfig;
  return serializeProject({
    ...mutableDoc,
    freeBox: doc.freeBox && isFreeOnly ? true : undefined,
    customWidth: isFreeOnly ? doc.customWidth : undefined,
    customDepth: isFreeOnly ? doc.customDepth : undefined,
    pcb3dSources,
    autoElementEdits: structuredClone(autoElementEdits),
  });
}

/** Converts parsed `ProjectFileData` into a complete `ProjectConfig` using default fallbacks. */
export function projectDataToConfig(data: ProjectFileData): ProjectConfig {
  const def = createDefaultProjectConfig();
  const { app: _app, version: _version, pcb3dSources: _sources, ...rest } = data;
  return normalizeProjectLid({
    ...def,
    ...rest,
    freeBox: Boolean(data.freeBox) || data.pcbs.length === 0,
    customWidth: data.customWidth ?? def.customWidth,
    customDepth: data.customDepth ?? def.customDepth,
    pcbs: structuredClone(data.pcbs),
    customHoles: structuredClone(data.customHoles),
    autoElementEdits: structuredClone(data.autoElementEdits),
  });
}

const WALL_PATTERNS: readonly WallPattern[] = [
  "flutes",
  "rings",
  "chevron",
  "diamond",
  "geo",
  "dots",
  "hex",
  "waves",
  "triangles",
  "grid",
  "weave",
  "scales",
  "voronoi",
];
function isWallPattern(val: unknown): val is WallPattern {
  return typeof val === "string" && WALL_PATTERNS.includes(val as WallPattern);
}
const WALL_SIDES: readonly WallSide[] = ["front", "back", "left", "right"];
const CUTOUT_SHAPES = ["rect", "round", "slot"] as const;
const TEXT_ALIGNS: readonly TextAlign[] = ["left", "center", "right"];
const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_RECORD_KEYS.has(key);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPositiveNum(v: unknown): v is number {
  return isFiniteNum(v) && v > 0;
}

function isWallSide(v: unknown): v is WallSide {
  return WALL_SIDES.includes(v as WallSide);
}

function isCutoutShape(v: unknown): v is "rect" | "round" | "slot" {
  return (CUTOUT_SHAPES as readonly unknown[]).includes(v);
}

function parsePcbSpec(raw: unknown): PcbSpec {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    raw.id.length === 0 ||
    typeof raw.name !== "string" ||
    raw.name.length === 0 ||
    !isPositiveNum(raw.width) ||
    raw.width > 1000 ||
    !isPositiveNum(raw.depth) ||
    raw.depth > 1000 ||
    !isPositiveNum(raw.height) ||
    raw.height > 500 ||
    !isFiniteNum(raw.holeInset) ||
    raw.holeInset < 0
  ) {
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

  if (raw.rotationDeg !== undefined) {
    if (!isFiniteNum(raw.rotationDeg)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB rotation in project file.");
    spec.rotationDeg = raw.rotationDeg;
  }
  if (raw.flippedFace !== undefined) {
    if (typeof raw.flippedFace !== "boolean")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mirror option in project file.");
    spec.flippedFace = raw.flippedFace;
  }
  if (raw.holes !== undefined) {
    if (!Array.isArray(raw.holes)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting holes in project file.");
    spec.holes = raw.holes.map((h): PcbHole => {
      if (!isRecord(h) || !isFiniteNum(h.x) || !isFiniteNum(h.y) || !isPositiveNum(h.diameter)) {
        throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting hole in project file.");
      }
      return { x: h.x, y: h.y, diameter: h.diameter };
    });
  }
  if (raw.ports !== undefined) {
    if (!Array.isArray(raw.ports)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB ports in project file.");
    spec.ports = raw.ports.map((p): PcbPort => {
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
  if (raw.buttons !== undefined) {
    if (!Array.isArray(raw.buttons)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-buttons in project file.");
    spec.buttons = raw.buttons.map((b): PcbButton => {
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
  return spec;
}

function parseEnclosureFeature(
  raw: unknown,
  errorCode: CadErrorCode = "ERR_PROJECT_CUSTOM_HOLE",
  errorMessage = "Invalid custom feature in project file.",
): EnclosureFeature {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) {
    throw new CadError(errorCode, errorMessage);
  }
  switch (raw.kind) {
    case "hole":
      if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.diameter)) break;
      return { id: raw.id, kind: "hole", x: raw.x, y: raw.y, diameter: raw.diameter };
    case "cutout":
      if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.width) || !isPositiveNum(raw.height)) break;
      return { id: raw.id, kind: "cutout", x: raw.x, y: raw.y, width: raw.width, height: raw.height };
    case "standoff":
      if (
        !isFiniteNum(raw.x) ||
        !isFiniteNum(raw.y) ||
        !isPositiveNum(raw.outerDiameter) ||
        !isFiniteNum(raw.holeDiameter) ||
        raw.holeDiameter < 0 ||
        !isPositiveNum(raw.height)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "standoff",
        x: raw.x,
        y: raw.y,
        outerDiameter: raw.outerDiameter,
        holeDiameter: raw.holeDiameter,
        height: raw.height,
      };
    case "wall-cutout":
      if (
        !isWallSide(raw.wall) ||
        !isFiniteNum(raw.pos) ||
        !isFiniteNum(raw.z) ||
        !isPositiveNum(raw.width) ||
        !isPositiveNum(raw.height) ||
        !isCutoutShape(raw.shape)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "wall-cutout",
        wall: raw.wall,
        pos: raw.pos,
        z: raw.z,
        width: raw.width,
        height: raw.height,
        shape: raw.shape,
      };
    case "lid-cutout":
      if (
        !isFiniteNum(raw.x) ||
        !isFiniteNum(raw.y) ||
        !isPositiveNum(raw.width) ||
        !isPositiveNum(raw.height) ||
        !isCutoutShape(raw.shape)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "lid-cutout",
        x: raw.x,
        y: raw.y,
        width: raw.width,
        height: raw.height,
        shape: raw.shape,
      };
    case "lid-button":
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
        break;
      }
      return {
        id: raw.id,
        kind: "lid-button",
        x: raw.x,
        y: raw.y,
        shape: raw.shape,
        width: raw.width,
        height: raw.height,
        contactZ: raw.contactZ,
      };
    case "text": {
      if (
        (raw.face !== "lid" && !isWallSide(raw.face)) ||
        typeof raw.text !== "string" ||
        raw.text.trim().length === 0 ||
        !isFiniteNum(raw.u) ||
        !isFiniteNum(raw.v) ||
        !isPositiveNum(raw.fontSize) ||
        !isPositiveNum(raw.depth)
      ) {
        break;
      }
      const feat: Extract<EnclosureFeature, { kind: "text" }> = {
        id: raw.id,
        kind: "text",
        face: raw.face,
        text: raw.text,
        u: raw.u,
        v: raw.v,
        fontSize: raw.fontSize,
        depth: raw.depth,
      };
      if (raw.rotation !== undefined) {
        if (!isFiniteNum(raw.rotation)) break;
        feat.rotation = raw.rotation;
      }
      if (raw.align !== undefined) {
        if (!TEXT_ALIGNS.includes(raw.align as TextAlign)) break;
        feat.align = raw.align as TextAlign;
      }
      if (raw.mode !== undefined) {
        if (raw.mode !== "engrave" && raw.mode !== "emboss" && raw.mode !== "cutout") break;
        feat.mode = raw.mode;
      }
      if (raw.font !== undefined) {
        if (raw.font !== "sans" && raw.font !== "bold" && raw.font !== "stencil") break;
        feat.font = raw.font;
      }
      return feat;
    }
  }
  throw new CadError(errorCode, errorMessage);
}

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
  return {
    id: raw.id,
    label: raw.label,
    sizeText: raw.sizeText,
    faceLabel: raw.faceLabel,
    feature: parseEnclosureFeature(raw.feature),
  };
}

function parsePcb3dSources(raw: unknown): Record<string, SavedPcb3dSource> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model sources in project file.");
  }
  const out: Record<string, SavedPcb3dSource> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isSafeRecordKey(key)) {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    if (!isRecord(val) || typeof val.name !== "string" || typeof val.objText !== "string") {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    const entry: SavedPcb3dSource = { name: val.name, objText: val.objText };
    if (val.mtlText !== undefined) {
      if (typeof val.mtlText !== "string") {
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D material in project file.");
      }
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
    !isRecord(featureOverridesRaw) ||
    !isRecord(ribPositionOverridesRaw)
  ) {
    throw invalid();
  }

  const featureOverrides: Record<string, EnclosureFeature> = {};
  for (const [id, featureRaw] of Object.entries(featureOverridesRaw)) {
    if (!isSafeRecordKey(id)) throw invalid();
    const feature = parseEnclosureFeature(
      featureRaw,
      "ERR_PROJECT_AUTO_ELEMENT_EDITS",
      "Invalid automatic element edits in project file.",
    );
    if (feature.id !== id) throw invalid();
    featureOverrides[id] = feature;
  }

  const ribPositionOverrides: Record<string, number> = {};
  for (const [id, position] of Object.entries(ribPositionOverridesRaw)) {
    if (!isSafeRecordKey(id) || !isFiniteNum(position)) throw invalid();
    ribPositionOverrides[id] = position;
  }

  return {
    suppressedIds: [...suppressedIds],
    featureOverrides,
    ribPositionOverrides,
  };
}

/**
 * Parses and validates a `.casesmith.json` project file,
 * clamping numeric fields to safe bounds.
 */
export function parseProject(rawText: string): ProjectFileData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CadError("ERR_PROJECT_JSON", "Invalid project JSON file.");
  }
  if (!isRecord(parsed)) {
    throw new CadError("ERR_PROJECT_FORMAT", "Unrecognized project format.");
  }
  const obj = parsed;
  if (obj.app !== "casesmith" || obj.version !== 1 || !Array.isArray(obj.pcbs)) {
    throw new CadError("ERR_PROJECT_NOT_CASESMITH", "This file is not a Casesmith project (.casesmith.json).");
  }
  const pcbs = obj.pcbs.map(parsePcbSpec);
  if (obj.customHoles !== undefined && !Array.isArray(obj.customHoles)) {
    throw new CadError("ERR_PROJECT_CUSTOM_HOLE", "Invalid custom cutout list in project file.");
  }
  const customHoles = obj.customHoles ? obj.customHoles.map(parseSavedCustomItem) : [];
  const pcb3dSources = parsePcb3dSources(obj.pcb3dSources);
  const autoElementEdits = parseAutoElementEdits(obj.autoElementEdits);

  const def = createDefaultProjectConfig();
  const validLayouts: MultiLayout[] = ["col", "row", "stack"];
  const validVents: VentilationMode[] = ["none", "lid", "sides", "both"];
  const validForms: BoxForm[] = ["box", "round"];
  const validCorners: CornerStyle[] = ["rounded", "chamfer", "square"];
  const validLids: LidStyle[] = ["snap", "slide", "screws", "clamshell", "hinge", "swivel", "thread", "open"];
  const validScrewSizes: ScrewSize[] = ["M2", "M3", "M4"];
  const validScrewCounts = [2, 4, 6] as const;

  const rawForm = obj.boxForm;
  const isLegacyDin = rawForm === "din";
  const boxForm: BoxForm = validForms.includes(rawForm as BoxForm) ? (rawForm as BoxForm) : def.boxForm;
  const cornerStyle: CornerStyle = validCorners.includes(obj.cornerStyle as CornerStyle)
    ? (obj.cornerStyle as CornerStyle)
    : def.cornerStyle;

  return {
    app: "casesmith",
    version: 1,
    freeBox: Boolean(obj.freeBox) || pcbs.length === 0,
    pcbs,
    boxForm,
    lidStyle: validLids.includes(obj.lidStyle as LidStyle) ? (obj.lidStyle as LidStyle) : def.lidStyle,
    screwSize: validScrewSizes.includes(obj.screwSize as ScrewSize) ? (obj.screwSize as ScrewSize) : def.screwSize,
    screwCount: validScrewCounts.includes(obj.screwCount as 2 | 4 | 6) ? (obj.screwCount as 2 | 4 | 6) : def.screwCount,
    screwsInverted: Boolean(obj.screwsInverted),
    slideLockScrew: Boolean(obj.slideLockScrew),
    slideOuter: obj.slideStyle === "outer" || Boolean(obj.slideOuter),
    slideStyle:
      obj.slideStyle === "inner" || obj.slideStyle === "outer" || obj.slideStyle === "flush"
        ? obj.slideStyle
        : obj.slideOuter
          ? "outer"
          : "inner",
    slideThumbNotch: Boolean(obj.slideThumbNotch),
    clamshellScrews: Boolean(obj.clamshellScrews),
    swivelMode: obj.swivelMode === "snap" ? "snap" : def.swivelMode,
    wallThickness:
      isFiniteNum(obj.wallThickness) && obj.wallThickness >= 1.2 && obj.wallThickness <= 6
        ? obj.wallThickness
        : def.wallThickness,
    lidThickness:
      isFiniteNum(obj.lidThickness) && obj.lidThickness >= 1.2 && obj.lidThickness <= 6
        ? obj.lidThickness
        : def.lidThickness,
    lidClearance:
      isFiniteNum(obj.lidClearance) && obj.lidClearance > 0 && obj.lidClearance <= 1
        ? obj.lidClearance
        : def.lidClearance,
    cornerStyle,
    cornerSize: isFiniteNum(obj.cornerSize) && obj.cornerSize >= 0 && obj.cornerSize <= 25 ? obj.cornerSize : undefined,
    customWidth:
      isFiniteNum(obj.customWidth) && obj.customWidth >= 20 && obj.customWidth <= 300 ? obj.customWidth : undefined,
    customDepth:
      isFiniteNum(obj.customDepth) && obj.customDepth >= 20 && obj.customDepth <= 300 ? obj.customDepth : undefined,
    customHeight:
      isFiniteNum(obj.customHeight) && obj.customHeight >= 12 && obj.customHeight <= 300 ? obj.customHeight : undefined,
    multiLayout: validLayouts.includes(obj.multiLayout as MultiLayout)
      ? (obj.multiLayout as MultiLayout)
      : def.multiLayout,
    ventilation: validVents.includes(obj.ventilation as VentilationMode)
      ? (obj.ventilation as VentilationMode)
      : def.ventilation,
    wallVentCount:
      isFiniteNum(obj.wallVentCount) && obj.wallVentCount >= 1 && obj.wallVentCount <= 30
        ? Math.round(obj.wallVentCount)
        : def.wallVentCount,
    wallVentHeight:
      isFiniteNum(obj.wallVentHeight) && obj.wallVentHeight >= 4 && obj.wallVentHeight <= 80
        ? Math.round(obj.wallVentHeight * 10) / 10
        : def.wallVentHeight,
    lidVentCount:
      isFiniteNum(obj.lidVentCount) && obj.lidVentCount >= 1 && obj.lidVentCount <= 24
        ? Math.round(obj.lidVentCount)
        : def.lidVentCount,
    lidVentLength:
      isFiniteNum(obj.lidVentLength) && obj.lidVentLength >= 6 && obj.lidVentLength <= 120
        ? Math.round(obj.lidVentLength * 10) / 10
        : def.lidVentLength,
    mountingTabs: Boolean(obj.mountingTabs),
    mountingTabScrewSize: validScrewSizes.includes(obj.mountingTabScrewSize as ScrewSize)
      ? (obj.mountingTabScrewSize as ScrewSize)
      : def.mountingTabScrewSize,
    keyholeMounts: Boolean(obj.keyholeMounts),
    dinRailClip: Boolean(obj.dinRailClip) || isLegacyDin,
    dinRailSize: obj.dinRailSize === 15 ? 15 : 35,
    dinClipWidth:
      isFiniteNum(obj.dinClipWidth) && obj.dinClipWidth >= 10 && obj.dinClipWidth <= 40
        ? obj.dinClipWidth
        : def.dinClipWidth,
    gasketGroove: Boolean(obj.gasketGroove),
    reinforced: Boolean(obj.reinforced),
    wallFlutes: Boolean(obj.wallFlutes),
    wallPattern: isWallPattern(obj.wallPattern) ? obj.wallPattern : def.wallPattern,
    wallPatternMode:
      obj.wallPatternMode === "emboss" || obj.wallPatternMode === "cutout" ? obj.wallPatternMode : def.wallPatternMode,
    baseChamfer: Boolean(obj.baseChamfer),
    baseChamferSize:
      isFiniteNum(obj.baseChamferSize) && obj.baseChamferSize >= 0.2 && obj.baseChamferSize <= 2
        ? obj.baseChamferSize
        : def.baseChamferSize,
    lidChamfer: Boolean(obj.lidChamfer),
    lidChamferSize:
      isFiniteNum(obj.lidChamferSize) && obj.lidChamferSize >= 0.2 && obj.lidChamferSize <= 2
        ? obj.lidChamferSize
        : def.lidChamferSize,
    lidFlutes: Boolean(obj.lidFlutes),
    lidBorder: Boolean(obj.lidBorder),
    lidBorderMode: obj.lidBorderMode === "engrave" ? "engrave" : "emboss",
    lidPattern: isWallPattern(obj.lidPattern) ? obj.lidPattern : def.lidPattern,
    lidPatternMode:
      obj.lidPatternMode === "emboss" || obj.lidPatternMode === "cutout" ? obj.lidPatternMode : def.lidPatternMode,
    feet: Boolean(obj.feet),
    feetHeight:
      isFiniteNum(obj.feetHeight) && obj.feetHeight >= 2 && obj.feetHeight <= 12 ? obj.feetHeight : def.feetHeight,
    feetCount:
      isFiniteNum(obj.feetCount) && obj.feetCount >= 2 && obj.feetCount <= 8
        ? Math.round(obj.feetCount)
        : def.feetCount,
    handles: Boolean(obj.handles),
    handleWidth:
      isFiniteNum(obj.handleWidth) && obj.handleWidth >= 10 && obj.handleWidth <= 80
        ? Math.round(obj.handleWidth * 10) / 10
        : undefined,
    handleHeight:
      isFiniteNum(obj.handleHeight) && obj.handleHeight >= 5 && obj.handleHeight <= 25
        ? Math.round(obj.handleHeight * 10) / 10
        : undefined,
    lidPryNotch: Boolean(obj.lidPryNotch),
    dividers: Boolean(obj.dividers),
    dividerDir:
      obj.dividerDir === "vertical" || obj.dividerDir === "horizontal" || obj.dividerDir === "both"
        ? obj.dividerDir
        : def.dividerDir,
    dividerCount:
      isFiniteNum(obj.dividerCount) && obj.dividerCount >= 2 && obj.dividerCount <= 10
        ? Math.round(obj.dividerCount)
        : def.dividerCount,
    dividerThickness:
      isFiniteNum(obj.dividerThickness) && obj.dividerThickness >= 0.8 && obj.dividerThickness <= 4
        ? Math.round(obj.dividerThickness * 10) / 10
        : def.dividerThickness,
    dividerRounded: Boolean(obj.dividerRounded),
    verticalMount: Boolean(obj.verticalMount),
    slopedFace: Boolean(obj.slopedFace),
    slopeAngleDeg:
      isFiniteNum(obj.slopeAngleDeg) && obj.slopeAngleDeg >= 5 && obj.slopeAngleDeg <= 35
        ? obj.slopeAngleDeg
        : def.slopeAngleDeg,
    boxColor: isFiniteNum(obj.boxColor) ? obj.boxColor : def.boxColor,
    lidColor: isFiniteNum(obj.lidColor) ? obj.lidColor : def.lidColor,
    customHoles,
    pcb3dSources,
    autoElementEdits,
  };
}
