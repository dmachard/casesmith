import type {
  DividerDirection,
  EnclosureFeature,
  HandleStyle,
  MagnetSize,
  MountingTabPlacement,
  ScrewSize,
  SlideStyle,
  SwivelMode,
  TextMode,
  VentilationMode,
  VentPattern,
  WallPattern,
  WallSide,
} from "../enclosure/enclosure";
import {
  type HandlePlacement,
  type HingeLatchEdge,
  type HingeLatchStyle,
  type HingeStyle,
} from "../enclosure/enclosureTypes";
import { DEFAULT_LID_CLEARANCE } from "../enclosure/enclosureMetrics";
import {
  buildEnclosureConfig,
  type BoxForm,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbSpec,
} from "../pcb/pcbLayout";

export interface SavedCustomItem {
  id: string;
  label: string;
  sizeText: string;
  faceLabel: string;
  feature: EnclosureFeature;
  lockedDims?: readonly string[];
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
  sizeOverrides?: Record<string, number>;
  lockedAutoDims?: Record<string, string[]>;
}

/** Single source of truth for serializable enclosure & circuit document settings. */
export interface ProjectConfig {
  freeBox: boolean;
  pcbs: PcbSpec[];
  boxForm: BoxForm;
  cylinderFlatSides: WallSide[];
  cylinderFlatDepth: number;
  lidStyle: LidStyle;
  splitLid: boolean;
  screwSize: ScrewSize;
  screwCount: 2 | 4 | 6;
  screwsInverted: boolean;
  heatSetInserts: boolean;
  slideLockScrew: boolean;
  slideOuter: boolean;
  slideStyle: SlideStyle;
  slideThumbNotch: boolean;
  snapLatches: boolean;
  hingeCount: 1 | 2 | 3;
  hingeStyle: HingeStyle;
  hingePinDiameter: number;
  hingeLatch: boolean;
  hingeLatchStyle: HingeLatchStyle;
  hingeLatchEdge: HingeLatchEdge;
  hingeStop: boolean;
  hingeStopAngle: number;
  clamshellScrews: boolean;
  swivelMode: SwivelMode;
  wallThickness: number;
  floorThickness: number;
  lidThickness: number;
  /** Lid fit clearance per side in mm (printer tolerance) */
  lidClearance: number;
  cornerStyle: CornerStyle;
  cornerSize?: number;
  customWidth: number;
  customDepth: number;
  customHeight?: number;
  lockedFaceDims?: readonly ("customWidth" | "customDepth" | "customHeight")[];
  /** Minimum outer width override in mm when PCBs drive the layout. */
  enclosureWidth?: number;
  /** Minimum outer depth override in mm when PCBs drive the layout. */
  enclosureDepth?: number;
  multiLayout: MultiLayout;
  ventilation: VentilationMode;
  wallVentCount: number;
  wallVentHeight: number;
  wallVentPattern: VentPattern;
  lidVentCount: number;
  lidVentLength: number;
  lidVentPattern: VentPattern;
  mountingTabs: boolean;
  mountingTabScrewSize: ScrewSize;
  mountingTabPlacement: MountingTabPlacement;
  mountingTabCount: 2 | 4;
  mountingTabLinked: boolean;
  keyholeMounts: boolean;
  dinRailClip: boolean;
  dinRailSize: 15 | 35;
  dinClipWidth: number;
  gasketGroove: boolean;
  reinforced: boolean;
  reinforcedExterior: boolean;
  ribWidth?: number;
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
  lidRibs: boolean;
  lidPattern: WallPattern;
  lidPatternMode: TextMode;
  feet: boolean;
  feetHeight: number;
  feetCount: number;
  feetDiameter: number;
  feetLinked: boolean;
  stackable: boolean;
  domedLid: boolean;
  magnetClosure: boolean;
  magnetSize: MagnetSize;
  handles: boolean;
  handleStyle: HandleStyle;
  handlePlacement?: HandlePlacement;
  handleLinked: boolean;
  handleWidth?: number;
  handleHeight?: number;
  lidPryNotch: boolean;
  dividers: boolean;
  dividerDir: DividerDirection;
  dividerCount: number;
  dividerThickness: number;
  dividerHeight?: number;
  dividerRounded: boolean;
  dividerScoop: boolean;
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
  | "heatSetInserts"
  | "slideLockScrew"
  | "slideOuter"
  | "slideStyle"
  | "slideThumbNotch"
  | "snapLatches"
  | "hingeCount"
  | "hingeStyle"
  | "hingePinDiameter"
  | "hingeLatch"
  | "hingeLatchStyle"
  | "hingeLatchEdge"
  | "hingeStop"
  | "hingeStopAngle"
  | "clamshellScrews"
  | "swivelMode"
  | "wallThickness"
  | "floorThickness"
  | "lidThickness"
  | "lidClearance"
  | "splitLid"
  | "cornerStyle"
  | "cornerSize"
  | "cylinderFlatSides"
  | "cylinderFlatDepth"
  | "customWidth"
  | "customDepth"
  | "customHeight"
  | "lockedFaceDims"
  | "enclosureWidth"
  | "enclosureDepth"
  | "keyholeMounts"
  | "dinRailClip"
  | "dinRailSize"
  | "dinClipWidth"
  | "gasketGroove"
  | "reinforced"
  | "reinforcedExterior"
  | "ribWidth"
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
  | "lidRibs"
  | "wallVentCount"
  | "wallVentHeight"
  | "wallVentPattern"
  | "lidVentCount"
  | "lidVentLength"
  | "lidVentPattern"
  | "lidPattern"
  | "lidPatternMode"
  | "feet"
  | "feetHeight"
  | "feetCount"
  | "feetDiameter"
  | "feetLinked"
  | "stackable"
  | "domedLid"
  | "magnetClosure"
  | "magnetSize"
  | "handles"
  | "handleStyle"
  | "handlePlacement"
  | "handleLinked"
  | "handleWidth"
  | "handleHeight"
  | "lidPryNotch"
  | "dividers"
  | "dividerDir"
  | "dividerCount"
  | "dividerThickness"
  | "dividerHeight"
  | "dividerRounded"
  | "dividerScoop"
  | "verticalMount"
  | "slopedFace"
  | "slopeAngleDeg"
  | "mountingTabScrewSize"
  | "mountingTabPlacement"
  | "mountingTabCount"
  | "mountingTabLinked"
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
    cylinderFlatSides: [],
    cylinderFlatDepth: 4,
    lidStyle: "snap",
    splitLid: false,
    screwSize: "M3",
    screwCount: 4,
    screwsInverted: false,
    heatSetInserts: false,
    slideLockScrew: false,
    slideOuter: false,
    slideStyle: "inner",
    slideThumbNotch: false,
    snapLatches: false,
    hingeCount: 1,
    hingeStyle: "snap",
    hingePinDiameter: 1.75,
    hingeLatch: false,
    hingeLatchStyle: "tab",
    hingeLatchEdge: "rounded",
    hingeStop: false,
    hingeStopAngle: 95,
    clamshellScrews: false,
    swivelMode: "screw",
    wallThickness: 2,
    floorThickness: 2,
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
    wallVentPattern: "slots",
    lidVentCount: 8,
    lidVentLength: 34,
    lidVentPattern: "slots",
    mountingTabs: false,
    mountingTabScrewSize: "M4",
    mountingTabPlacement: "sides",
    mountingTabCount: 2,
    mountingTabLinked: true,
    keyholeMounts: false,
    dinRailClip: false,
    dinRailSize: 35,
    dinClipWidth: 20,
    gasketGroove: false,
    reinforced: false,
    reinforcedExterior: false,
    ribWidth: undefined,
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
    lidRibs: false,
    lidPattern: "flutes",
    lidPatternMode: "engrave",
    feet: false,
    feetHeight: 4,
    feetCount: 4,
    feetDiameter: 10,
    feetLinked: true,
    stackable: false,
    domedLid: false,
    magnetClosure: false,
    magnetSize: "6x2",
    handles: false,
    handleStyle: "side",
    handleLinked: true,
    handleWidth: undefined,
    handleHeight: undefined,
    lidPryNotch: false,
    dividers: false,
    dividerDir: "vertical",
    dividerCount: 3,
    dividerThickness: 1.5,
    dividerRounded: false,
    dividerScoop: false,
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

/** Returns `true` when the lid has any embossed/raised feature on its top face. */
export function hasTopLidEmboss(
  doc: Pick<ProjectSnapshot, "lidBorder" | "lidBorderMode" | "lidFlutes" | "lidPatternMode" | "customHoles">,
): boolean {
  return (
    (doc.lidBorder && doc.lidBorderMode !== "engrave") ||
    (doc.lidFlutes && doc.lidPatternMode === "emboss") ||
    doc.customHoles.some(
      (c) =>
        (c.feature.kind === "text" || c.feature.kind === "svg") &&
        c.feature.face === "lid" &&
        c.feature.mode === "emboss",
    )
  );
}

/** Returns `true` when the project automatically splits the lid into 2 STLs for support-free printing. */
export function isAutoSplitLidConfig(
  doc: Pick<
    ProjectSnapshot,
    "lidStyle" | "lidRibs" | "lidBorder" | "lidBorderMode" | "lidFlutes" | "lidPatternMode" | "customHoles"
  >,
): boolean {
  return (
    (doc.lidStyle === "snap" || (doc.lidRibs && doc.lidStyle !== "open" && doc.lidStyle !== "slide")) &&
    hasTopLidEmboss(doc)
  );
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
      floor: doc.floorThickness,
      lid: doc.lidThickness,
      reinforced: doc.reinforced,
      reinforcedExterior: doc.reinforcedExterior,
      wallFlutes: doc.wallFlutes,
      wallPattern: doc.wallPattern,
      baseChamfer: doc.baseChamfer,
      baseChamferSize: doc.baseChamferSize,
      lidChamfer: doc.lidChamfer,
      lidChamferSize: doc.lidChamferSize,
      lidFlutes: doc.lidFlutes,
      lidBorder: doc.lidBorder,
      lidBorderMode: doc.lidBorderMode,
      lidRibs: doc.lidRibs,
      lidPattern: doc.lidPattern,
      feet: doc.feet,
      feetHeight: doc.feetHeight,
      feetCount: doc.feetCount,
      feetDiameter: doc.feetDiameter,
      feetLinked: doc.feetLinked,
      stackable: doc.stackable,
      domedLid: doc.domedLid,
      magnetClosure: doc.magnetClosure,
      magnetSize: doc.magnetSize,
      handles: doc.handles,
      handleStyle: doc.handleStyle,
      handlePlacement: doc.handlePlacement,
      handleLinked: doc.handleLinked,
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
      snapLatches: doc.lidStyle === "snap" && doc.snapLatches,
      hingeCount: doc.lidStyle === "hinge" ? doc.hingeCount : 1,
      hingeStyle: doc.lidStyle === "hinge" ? doc.hingeStyle : "snap",
      hingePinDiameter: doc.hingePinDiameter,
      hingeLatch: doc.lidStyle === "hinge" && doc.hingeLatch,
      hingeLatchStyle: doc.hingeLatchStyle,
      hingeLatchEdge: doc.hingeLatchEdge,
      hingeStop: doc.lidStyle === "hinge" && doc.hingeStop,
      hingeStopAngle: doc.hingeStopAngle,
      clamshellScrews: doc.clamshellScrews,
      swivelMode: doc.swivelMode,
      screwsInverted: doc.screwsInverted,
      heatSetInserts: doc.heatSetInserts,
      cornerStyle: doc.cornerStyle,
      cornerSize: doc.cornerSize,
      cylinderFlatSides: doc.cylinderFlatSides,
      cylinderFlatDepth: doc.cylinderFlatDepth,
      customWidth: isFreeOnly ? doc.customWidth : undefined,
      customDepth: isFreeOnly ? doc.customDepth : undefined,
      customHeight: doc.customHeight,
      enclosureWidth: isFreeOnly ? undefined : doc.enclosureWidth,
      enclosureDepth: isFreeOnly ? undefined : doc.enclosureDepth,
      keyholeMounts: doc.keyholeMounts,
      dinRailClip: doc.dinRailClip,
      dinRailSize: doc.dinRailSize,
      dinClipWidth: doc.dinClipWidth,
      mountingTabs: doc.mountingTabs,
      mountingTabScrewSize: doc.mountingTabScrewSize,
      mountingTabPlacement: doc.mountingTabPlacement,
      mountingTabCount: doc.mountingTabCount,
      mountingTabLinked: doc.mountingTabLinked,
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
      dividerScoop: doc.dividerScoop,
      dividerHeight: doc.dividerHeight,
      wallVentHeight: doc.wallVentHeight,
      ribWidth: doc.ribWidth,
      wallVentPattern: doc.wallVentPattern,
      lidVentCount: doc.lidVentCount,
      lidVentLength: doc.lidVentLength,
      lidVentPattern: doc.lidVentPattern,
      mountingTabs: doc.mountingTabs,
      lidClearance: doc.lidClearance,
      splitLid: doc.splitLid || isAutoSplitLidConfig(doc),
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
    enclosureWidth: isFreeOnly ? undefined : doc.enclosureWidth,
    enclosureDepth: isFreeOnly ? undefined : doc.enclosureDepth,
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
