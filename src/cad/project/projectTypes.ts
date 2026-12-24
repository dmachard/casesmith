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
import { type BoxForm, type CornerStyle, type LidStyle, type MultiLayout, type PcbSpec } from "../pcb/pcbLayout";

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
  lidButtonSleeves?: boolean;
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
  | "lidButtonSleeves"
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
    lidButtonSleeves: true,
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
