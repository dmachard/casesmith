import type {
  DividerDirection,
  HandleStyle,
  MagnetSize,
  MountingTabPlacement,
  ScrewSize,
  SwivelMode,
  VentPattern,
  WallPattern,
} from "./enclosureTypes";

/**
 * Single source of truth for enclosure option defaults, types, and numeric bounds
 * shared between `ProjectConfig`, `ResolvedConfigOpts`, `pcbConfigModifiers`, `projectCodec`, and UI panels.
 * Kept as a pure leaf module to avoid runtime circular imports.
 */
export interface SharedOptionValues {
  reinforced: boolean;
  reinforcedExterior: boolean;
  wallFlutes: boolean;
  wallPattern: WallPattern;
  wallVentPattern: VentPattern;
  lidVentPattern: VentPattern;
  baseChamfer: boolean;
  baseChamferSize: number;
  lidChamfer: boolean;
  lidChamferSize: number;
  lidFlutes: boolean;
  lidBorder: boolean;
  lidBorderMode: "emboss" | "engrave";
  lidRibs: boolean;
  lidPattern: WallPattern;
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
  handleLinked: boolean;
  lidPryNotch: boolean;
  lidButtonSleeves: boolean;
  dividers: boolean;
  dividerDir: DividerDirection;
  dividerCount: number;
  dividerThickness: number;
  slideLockScrew: boolean;
  slideOuter: boolean;
  slideThumbNotch: boolean;
  snapLatches: boolean;
  hingeCount: 1 | 2 | 3;
  hingeLatch: boolean;
  hingeStop: boolean;
  clamshellScrews: boolean;
  swivelMode: SwivelMode;
  screwsInverted: boolean;
  heatSetInserts: boolean;
  cornerStyle: "rounded" | "chamfer" | "square";
  keyholeMounts: boolean;
  dinRailClip: boolean;
  dinRailSize: 15 | 35;
  dinClipWidth: number;
  mountingTabScrewSize: ScrewSize;
  mountingTabPlacement: MountingTabPlacement;
  mountingTabCount: 2 | 4;
  mountingTabLinked: boolean;
  slopeAngleDeg: number;
}

export const SHARED_OPTION_DEFAULTS: SharedOptionValues = {
  reinforced: false,
  reinforcedExterior: false,
  wallFlutes: false,
  wallPattern: "flutes",
  wallVentPattern: "slots",
  lidVentPattern: "slots",
  baseChamfer: false,
  baseChamferSize: 0.6,
  lidChamfer: false,
  lidChamferSize: 0.6,
  lidFlutes: false,
  lidBorder: false,
  lidBorderMode: "emboss",
  lidRibs: false,
  lidPattern: "flutes",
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
  lidPryNotch: false,
  lidButtonSleeves: true,
  dividers: false,
  dividerDir: "vertical",
  dividerCount: 3,
  dividerThickness: 1.5,
  slideLockScrew: false,
  slideOuter: false,
  slideThumbNotch: false,
  snapLatches: false,
  hingeCount: 1,
  hingeLatch: false,
  hingeStop: false,
  clamshellScrews: false,
  swivelMode: "screw",
  screwsInverted: false,
  heatSetInserts: false,
  cornerStyle: "square",
  keyholeMounts: false,
  dinRailClip: false,
  dinRailSize: 35,
  dinClipWidth: 20,
  mountingTabScrewSize: "M4",
  mountingTabPlacement: "sides",
  mountingTabCount: 2,
  mountingTabLinked: true,
  slopeAngleDeg: 20,
};

type SharedBoolKey = {
  [K in keyof SharedOptionValues]: SharedOptionValues[K] extends boolean ? K : never;
}[keyof SharedOptionValues];

/** Reads every boolean option defined in `SHARED_OPTION_DEFAULTS`, honoring `true` defaults. */
export function parseSharedBoolOptions(obj: Record<string, unknown>): Pick<SharedOptionValues, SharedBoolKey> {
  const out: Record<string, boolean> = {};
  for (const [k, def] of Object.entries(SHARED_OPTION_DEFAULTS)) {
    if (typeof def !== "boolean") continue;
    out[k] = obj[k] === undefined ? def : Boolean(obj[k]);
  }
  return out as Pick<SharedOptionValues, SharedBoolKey>;
}

export const OPTION_BOUNDS = {
  wallThickness: { min: 1.2, max: 6 },
  floorThickness: { min: 1.2, max: 6 },
  lidThickness: { min: 1.2, max: 6 },
  lidClearance: { min: 0.05, max: 1 },
  cornerSize: { min: 1, max: 20 },
  cylinderFlatDepth: { min: 2, max: 40 },
  customWidth: { min: 20, max: 300 },
  customDepth: { min: 20, max: 300 },
  customHeight: { min: 12, max: 300 },
  enclosureWidth: { min: 20, max: 300 },
  enclosureDepth: { min: 20, max: 300 },
  wallVentCount: { min: 1, max: 30 },
  wallVentHeight: { min: 4, max: 80 },
  lidVentCount: { min: 1, max: 24 },
  lidVentLength: { min: 6, max: 120 },
  baseChamferSize: { min: 0.2, max: 2 },
  lidChamferSize: { min: 0.2, max: 2 },
  ribWidth: { min: 1, max: 8 },
  slopeAngleDeg: { min: 5, max: 35 },
  hingePinDiameter: { min: 1.0, max: 4.0 },
  hingeStopAngle: { min: 85, max: 145 },
  dinClipWidth: { min: 10, max: 40 },
  feetHeight: { min: 2, max: 12 },
  feetCount: { min: 2, max: 8 },
  feetDiameter: { min: 6, max: 25 },
  handleWidth: { min: 10, max: 80 },
  handleHeight: { min: 5, max: 25 },
  dividerCount: { min: 2, max: 10 },
  dividerThickness: { min: 0.8, max: 4 },
  dividerHeight: { min: 3, max: 200 },
} as const;

export type BoundedOptionKey = keyof typeof OPTION_BOUNDS;

const PLAIN_BOUNDED_KEYS = [
  "lidClearance",
  "hingePinDiameter",
  "hingeStopAngle",
  "lidThickness",
  "lidChamferSize",
  "cylinderFlatDepth",
  "wallThickness",
  "baseChamferSize",
  "slopeAngleDeg",
  "dinClipWidth",
  "feetHeight",
] as const;

type PlainBoundedKey = (typeof PLAIN_BOUNDED_KEYS)[number];

/** Reads required plain-bounded numeric options using `OPTION_BOUNDS` and caller defaults. */
export function parseSharedBoundedOptions(
  obj: Record<string, unknown>,
  def: Record<PlainBoundedKey, number>,
): Record<PlainBoundedKey, number> {
  const out = {} as Record<PlainBoundedKey, number>;
  for (const k of PLAIN_BOUNDED_KEYS) {
    const raw = obj[k];
    const b = OPTION_BOUNDS[k];
    out[k] = typeof raw === "number" && Number.isFinite(raw) && raw >= b.min && raw <= b.max ? raw : def[k];
  }
  return out;
}
