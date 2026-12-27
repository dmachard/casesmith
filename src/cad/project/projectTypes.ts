import type { EnclosureFeature, SlideStyle, TextMode, VentilationMode, WallSide } from "../enclosure/enclosure";
import {
  type HandlePlacement,
  type HingeLatchEdge,
  type HingeLatchStyle,
  type HingeStyle,
} from "../enclosure/enclosureTypes";
import { DEFAULT_LID_CLEARANCE } from "../enclosure/enclosureMetrics";
import { SHARED_OPTION_DEFAULTS, type SharedOptionValues } from "../enclosure/enclosureOptionDefaults";
import { type BoxForm, type LidStyle, type MultiLayout, type PcbSpec } from "../pcb/pcbLayout";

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
export interface ProjectConfig extends Omit<SharedOptionValues, "lidButtonSleeves"> {
  freeBox: boolean;
  pcbs: PcbSpec[];
  boxForm: BoxForm;
  cylinderFlatSides: WallSide[];
  cylinderFlatDepth: number;
  lidStyle: LidStyle;
  splitLid: boolean;
  screwSize: SharedOptionValues["mountingTabScrewSize"];
  screwCount: 2 | 4 | 6;
  slideStyle: SlideStyle;
  hingeStyle: HingeStyle;
  hingePinDiameter: number;
  hingeLatchStyle: HingeLatchStyle;
  hingeLatchEdge: HingeLatchEdge;
  hingeStopAngle: number;
  wallThickness: number;
  floorThickness: number;
  lidThickness: number;
  /** Lid fit clearance per side in mm (printer tolerance) */
  lidClearance: number;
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
  lidVentCount: number;
  lidVentLength: number;
  mountingTabs: boolean;
  gasketGroove: boolean;
  ribWidth?: number;
  wallPatternMode: TextMode;
  lidPatternMode: TextMode;
  handlePlacement?: HandlePlacement;
  handleWidth?: number;
  handleHeight?: number;
  lidButtonSleeves?: boolean;
  dividerHeight?: number;
  dividerRounded: boolean;
  dividerScoop: boolean;
  verticalMount: boolean;
  slopedFace: boolean;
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
    ...SHARED_OPTION_DEFAULTS,
    freeBox: true,
    pcbs: [],
    boxForm: "box",
    cylinderFlatSides: [],
    cylinderFlatDepth: 4,
    lidStyle: "snap",
    splitLid: false,
    screwSize: "M3",
    screwCount: 4,
    slideStyle: "inner",
    hingeStyle: "snap",
    hingePinDiameter: 1.75,
    hingeLatchStyle: "tab",
    hingeLatchEdge: "rounded",
    hingeStopAngle: 95,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    lidClearance: DEFAULT_LID_CLEARANCE,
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
    gasketGroove: false,
    ribWidth: undefined,
    wallPatternMode: "engrave",
    lidPatternMode: "engrave",
    handleWidth: undefined,
    handleHeight: undefined,
    dividerRounded: false,
    dividerScoop: false,
    verticalMount: false,
    slopedFace: false,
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
