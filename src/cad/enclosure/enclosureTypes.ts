import type { TextAlign, TextFont } from "./strokeFont";
import { measureTextBox } from "./ttfFont";

export type WallSide = "front" | "back" | "left" | "right";
export type MagnetSize = "6x2" | "8x3";
export type TextMode = "engrave" | "emboss" | "cutout";
export type LidClosure = "snap" | "screws" | "slide" | "clamshell" | "hinge" | "swivel" | "thread" | "open" | "tower";
export type HingeStyle = "snap" | "pin" | "clip";
export type HingeLatchStyle = "tab" | "pocket";
export type HingeLatchEdge = "square" | "rounded" | "chamfer";
export type ProfileShape = "rounded" | "cylinder" | "octagon";
export type DividerDirection = "vertical" | "horizontal" | "both";
export type WallPattern =
  | "flutes"
  | "rings"
  | "chevron"
  | "diamond"
  | "geo"
  | "dots"
  | "hex"
  | "waves"
  | "triangles"
  | "grid"
  | "weave"
  | "scales"
  | "voronoi";
export type VentilationMode = "none" | "lid" | "sides" | "both";

export type EnclosureFeature =
  | { id: string; kind: "hole"; x: number; y: number; diameter: number; depth?: number }
  | { id: string; kind: "cutout"; x: number; y: number; width: number; height: number; depth?: number }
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
      depth?: number;
    }
  | {
      id: string;
      kind: "lid-cutout";
      x: number;
      y: number;
      width: number;
      height: number;
      shape: "rect" | "round" | "slot";
      depth?: number;
    }
  | {
      id: string;
      kind: "lid-button";
      x: number;
      y: number;
      shape: "round" | "rect";
      width: number;
      height: number;
      contactZ: number;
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
      mode?: TextMode;
      font?: TextFont;
    }
  | {
      id: string;
      kind: "svg";
      face: "lid" | WallSide;
      name: string;
      polygons: readonly (readonly (readonly number[])[])[];
      aspect: number;
      fillRule?: "EvenOdd" | "NonZero";
      u: number;
      v: number;
      size: number;
      depth: number;
      rotation?: number;
      mode?: TextMode;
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

export type ScrewSize = "M2" | "M2.5" | "M3" | "M4" | "M5";
export type SwivelMode = "screw" | "snap";
export type SlideStyle = "inner" | "outer" | "flush";
export type VentPattern = "slots" | "hex" | "dots" | "grid" | "diagonal";
export type MountingTabPlacement = "sides" | "frontBack";
export type HandleStyle = "side" | "frontNotch";
export type HandlePlacement = "sides" | "frontBack" | "front" | "back";

export interface ScrewSpec {
  bossRadius: number;
  pilotRadius: number;
  throughRadius: number;
  counterboreRadius: number;
  minPcbMargin: number;
}

/** Heat-set brass insert bore radius (mm) per screw size (M2 Ø3.2, M2.5 Ø3.8, M3 Ø4.0, M4 Ø5.6, M5 Ø6.6). */
const INSERT_BORE_RADIUS: Record<ScrewSize, number> = { M2: 1.6, "M2.5": 1.9, M3: 2.0, M4: 2.8, M5: 3.3 };
/** Minimum plastic wall (mm) kept around a heat-set insert bore. */
const INSERT_MIN_WALL = 1.3;

/**
 * Returns boss, pilot-hole, clearance-hole, counterbore, and PCB margin radii (in mm) for M2–M5 screws.
 * With `heatSet`, `pilotRadius` becomes the brass-insert bore and `bossRadius` grows to keep a printable wall.
 */
export function getScrewSpec(size: ScrewSize = "M3", heatSet = false): ScrewSpec {
  const spec = getBaseScrewSpec(size);
  if (!heatSet) return spec;
  const pilotRadius = INSERT_BORE_RADIUS[size];
  return { ...spec, pilotRadius, bossRadius: Math.max(spec.bossRadius, pilotRadius + INSERT_MIN_WALL) };
}

function getBaseScrewSpec(size: ScrewSize): ScrewSpec {
  if (size === "M2") {
    return { bossRadius: 2.4, pilotRadius: 0.95, throughRadius: 1.2, counterboreRadius: 2.1, minPcbMargin: 7.5 };
  }
  if (size === "M2.5") {
    return { bossRadius: 2.7, pilotRadius: 1.15, throughRadius: 1.45, counterboreRadius: 2.5, minPcbMargin: 8.2 };
  }
  if (size === "M4") {
    return { bossRadius: 4.0, pilotRadius: 1.85, throughRadius: 2.2, counterboreRadius: 3.8, minPcbMargin: 11 };
  }
  if (size === "M5") {
    return { bossRadius: 4.8, pilotRadius: 2.3, throughRadius: 2.75, counterboreRadius: 4.6, minPcbMargin: 13 };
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

export interface CylinderFlatSpec {
  sides: readonly WallSide[];
  depth: number;
  mirrorY?: boolean;
}

export interface EnclosureModel {
  width: number;
  depth: number;
  height: number;
  hollow: boolean;
  wallThickness: number;
  floorThickness: number;
  lidThickness?: number;
  /** Lid fit clearance per side in mm (printer tolerance), defaults to `DEFAULT_LID_CLEARANCE` */
  lidClearance?: number;
  cornerRadius?: number;
  profileShape?: ProfileShape;
  /** 2D profile rotation angle in degrees (e.g. 30° to align a hexagon with left/right ports) */
  profileAngleDeg?: number;
  /** Optional flat chord sides on a cylindrical enclosure (incompatible with threaded lid). */
  cylinderFlatSides?: readonly WallSide[];
  /** Depth (mm) of the flat chord cut from the cylinder rim (default 4 mm). */
  cylinderFlatDepth?: number;
  lidClosure?: LidClosure;
  /** Split snap-fit lid into a flat top plate + separate printable snap lip frame (no supports) */
  splitLid?: boolean;
  stabilizerFoot?: boolean;
  screwSize?: ScrewSize;
  screwCount?: 2 | 4 | 6;
  /** Invert screw direction (enter from enclosure floor into threaded lid bosses) */
  screwsInverted?: boolean;
  /** Use calibrated bores for heat-set brass inserts instead of self-tapping pilot holes. */
  heatSetInserts?: boolean;
  screwPositions?: [number, number][];
  /** Locking screw at the end of the slide rail to secure the sliding lid */
  slideLockScrew?: boolean;
  /** Outer wrap-around sliding cap instead of internal groove */
  slideOuter?: boolean;
  /** Sliding lid rail style ("inner" | "outer" | "flush"); defaults to "outer" if slideOuter is set, else "inner" */
  slideStyle?: SlideStyle;
  /** Shallow thumb grip notch on the top face of the sliding lid near the entry edge */
  slideThumbNotch?: boolean;
  /** Corner screws fastening the top and bottom clamshell half-shells together */
  clamshellScrews?: boolean;
  /** Pivot retention mode for swivel lids: M3 screw axis (default) or split snap-fit pin */
  swivelMode?: SwivelMode;
  /** Slotted cantilever snap-fit latches on snap-lid side lips with matching 45-deg box grooves */
  snapLatches?: boolean;
  /** Number of rear hinge knuckles (1, 2, or 3; defaults to 1) */
  hingeCount?: 1 | 2 | 3;
  /** Rear hinge mechanism: "snap" (tapered snap-in pegs, default) or "pin" (2-1 knuckle hinge with through-pin) */
  hingeStyle?: HingeStyle;
  /** Nominal diameter in mm of the hinge pin/filament rod when hingeStyle is "pin" (defaults to 1.75) */
  hingePinDiameter?: number;
  /** External front snap-latch tab on hinged lid + 45° ramp catch on front box wall */
  hingeLatch?: boolean;
  /** Front snap-latch mechanism: "tab" (windowed outer tab, default) or "pocket" (hollow box socket + lid tongue) */
  hingeLatchStyle?: HingeLatchStyle;
  /** Corner edge profile of the front snap-latch ("rounded" default, "chamfer", or "square") */
  hingeLatchEdge?: HingeLatchEdge;
  hingeStop?: boolean;
  hingeStopAngle?: number;
  verticalGuides?: VerticalPcbGuide[];
  shelfLedges?: WallShelfLedge[];
  pcbCradles?: PcbCornerCradle[];
  ventilation?: VentilationMode;
  wallVentCount?: number;
  wallVentHeight?: number;
  wallVentPattern?: VentPattern;
  lidVentCount?: number;
  lidVentLength?: number;
  lidVentPattern?: VentPattern;
  mountingTabs?: boolean;
  /** Screw size for external mounting tabs (defaults to M4) */
  mountingTabScrewSize?: ScrewSize;
  /** Placement of external mounting tabs: left/right sides (default) or front/back */
  mountingTabPlacement?: MountingTabPlacement;
  /** Total number of external mounting tabs: 2 (1 per side, default) or 4 (2 per side) */
  mountingTabCount?: 2 | 4;
  /** Whether mounting tabs move together as a group (default true) */
  mountingTabLinked?: boolean;
  /** Keyhole wall mounts integrated into the floor with zero exterior protrusion */
  keyholeMounts?: boolean;
  dinRailClip?: boolean;
  dinRailSize?: 15 | 35;
  dinClipWidth?: number;
  /** Top face slope angle in degrees (e.g. 20° for a sloped console) */
  slopeAngleDeg?: number;
  /** O-ring / TPU filament gasket groove on the top rim (outdoor enclosure) */
  gasketGroove?: boolean;
  reinforced?: boolean;
  /** Place vertical reinforcement ribs on exterior walls instead of inside */
  reinforcedExterior?: boolean;
  /** Magnetic lid closure with corner magnet pockets (snap / hinge) */
  magnetClosure?: boolean;
  magnetSize?: MagnetSize;
  /** Decorative vertical grip flutes recessed into outer walls */
  wallFlutes?: boolean;
  wallPattern?: WallPattern;
  wallPatternMode?: TextMode;
  /** 45-degree chamfer size (mm) on the bottom outer perimeter (defaults to 0.6 mm) */
  baseChamfer?: boolean;
  baseChamferSize?: number;
  lidChamfer?: boolean;
  lidChamferSize?: number;
  lidFlutes?: boolean;
  lidPattern?: WallPattern;
  lidPatternMode?: TextMode;
  /** 0.6 mm perimeter border frame on top of the lid (embossed or engraved) */
  lidBorder?: boolean;
  lidBorderMode?: "emboss" | "engrave";
  /** Underside stiffening ribs inside the enclosure cavity */
  lidRibs?: boolean;
  feet?: boolean;
  feetHeight?: number;
  feetCount?: number;
  feetDiameter?: number;
  /** Whether snap-in feet move together as a group (default true) */
  feetLinked?: boolean;
  /** Interlocking bottom step and top lid rim for stacking identical enclosures */
  stackable?: boolean;
  /** Barrel-vaulted chest-style domed lid (snap / hinge enclosures) */
  domedLid?: boolean;
  handles?: boolean;
  handleStyle?: HandleStyle;
  /** Wall placement: "sides" (default) or "frontBack" for slots; "front" (default) or "back" for U-notch */
  handlePlacement?: HandlePlacement;
  /** Mirror both handle slots together (default true). When false, each wall handle moves independently. */
  handleLinked?: boolean;
  handleWidth?: number;
  handleHeight?: number;
  /** Centered 10×1.6 mm pry notch on the front top rim for snap/clamshell lids */
  lidPryNotch?: boolean;
  /** Interior compartment divider walls */
  dividers?: boolean;
  dividerDir?: DividerDirection;
  dividerCount?: number;
  dividerThickness?: number;
  dividerRounded?: boolean;
  dividerScoop?: boolean;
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

export interface BoxAutoElement {
  id: string;
  kind: "rib" | "vent" | "screw" | "mount";
  label: string;
  faceLabel: string;
  sizeText: string;
  box: { cx: number; cy: number; z0: number; w: number; d: number; h: number };
  onLid?: boolean;
}

export const SCREW_BOSS_RADIUS = 3.0;
export const SCREW_MIN_PCB_MARGIN = 9;

/** Clamps `v` into the inclusive `[min, max]` interval. */
export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Rounds a coordinate or dimension to 0.1 mm precision. */
export function r1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Returns `true` when the enclosure is hollow and uses a closed lid (`lidClosure !== "open"`). */
export function hasLid(model: EnclosureModel): boolean {
  return model.hollow && model.lidClosure !== "open";
}

/** Picks the best entry wall for a sliding lid, preferring walls without connector cutouts. */
export function getSlideEntryWall(model: EnclosureModel): WallSide {
  const used = new Set(model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall));
  for (const w of ["right", "back", "left", "front"] as WallSide[]) {
    if (!used.has(w)) return w;
  }
  return "right";
}

/** Default lid fit clearance per side in mm, tuned for a typical FDM printer. */
export const DEFAULT_LID_CLEARANCE = 0.2;

/** Returns the lid fit clearance per side (in mm) used by every lid closure. */
export function getLidClearance(model: EnclosureModel): number {
  return model.lidClearance ?? DEFAULT_LID_CLEARANCE;
}

/** Computes sliding-lid thickness, groove height (with clearance), top rail thickness, and groove Z base (in mm). */
export function getSlideGrooveMetrics(model: EnclosureModel): {
  lidThickness: number;
  grooveH: number;
  topRail: number;
  grooveZ: number;
} {
  const lidThickness = Math.max(1.2, model.lidThickness ?? 2.4);
  // Vertical play = fit clearance + 0.1 mm (0.3 mm at the default fit)
  const grooveH = Math.round((lidThickness + getLidClearance(model) + 0.1) * 100) / 100;
  const topRail = 1.2;
  const grooveZ = model.height - topRail - grooveH;
  return { lidThickness, grooveH, topRail, grooveZ };
}

export function getSlideStyle(model: EnclosureModel): SlideStyle {
  return model.slideStyle ?? (model.slideOuter ? "outer" : "inner");
}

export function getOuterSlideMetrics(model: EnclosureModel) {
  const railOut = 1.4;
  const railH = 2.2;
  const railTopLand = 0.8;
  const skirtWall = 1.6;
  const clear = getLidClearance(model);
  const capPad = railOut + clear + skirtWall;
  const skirtDrop = railH + clear + 1.0;
  const entry = getSlideEntryWall(model);
  const horiz = entry === "left" || entry === "right";
  const r = model.cornerRadius ?? 0;
  const railSpan = Math.max(8, (horiz ? model.width : model.depth) - 2 * Math.max(r, 2.5));
  return { railOut, railH, railTopLand, skirtWall, clear, capPad, skirtDrop, entry, horiz, railSpan };
}

export function getFlushSlideMetrics(model: EnclosureModel) {
  const clear = getLidClearance(model);
  const skirtThick = Math.min(1.4, Math.max(0.9, model.wallThickness * 0.55));
  const dropH = 2.6;
  const ribOut = 0.55;
  const ribH = 0.85;
  const entry = getSlideEntryWall(model);
  const horiz = entry === "left" || entry === "right";
  const r = model.cornerRadius ?? 0;
  const entryInset = Math.max(r, 2.5);
  const spanTotal = horiz ? model.width : model.depth;
  const skirtLen = Math.max(8, spanTotal * 0.65 - entryInset);
  const pocketLen = entryInset + skirtLen + clear;
  return { clear, skirtThick, dropH, ribOut, ribH, entry, horiz, entryInset, skirtLen, pocketLen };
}

/** Returns shared helical screw-thread neck and lid skirt dimensions (in mm) for round jar lids. */
export function getThreadMetrics(model: EnclosureModel) {
  const { width, depth, wallThickness } = model;
  const R = Math.min(width, depth) / 2;
  const clear = getLidClearance(model);
  const skirtThick = 1.2;
  const threadDepth = 0.7;
  const pitch = 2.4;
  const turns = 2.0;
  const neckH = 7.5;
  const neckR = R - skirtThick - threadDepth - clear * 1.5;
  const neckWall = Math.max(1.2, wallThickness * 0.75);
  const neckInnerR = Math.max(4, neckR - neckWall);
  const halfRoot = 0.85;
  const halfCrest = 0.28;
  return { R, clear, skirtThick, threadDepth, pitch, turns, neckH, neckR, neckInnerR, halfRoot, halfCrest };
}

/** Computes resolved side-handle slot dimensions, wall position & Z center (auto-adapting to enclosure size when unset). */
export function getHandleMetrics(model: EnclosureModel, effectiveHeight = model.height, wall?: WallSide) {
  const { width, depth, wallThickness, floorThickness } = model;
  const ov = model.elementPositionOverrides;
  if (model.handleStyle === "frontNotch") {
    const maxW = Math.max(12, width - 2 * wallThickness - 10);
    const autoW = Math.min(36, Math.max(16, Math.round(width * 0.35)));
    const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
    const maxH = Math.max(6, effectiveHeight - floorThickness - 3);
    const autoH = Math.min(18, Math.max(8, Math.round(maxH * 0.45)));
    const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
    const handleZ = effectiveHeight - handleH / 2;
    const minX = wallThickness + 5 + handleW / 2;
    const maxX = Math.max(minX, width - wallThickness - 5 - handleW / 2);
    const rawPos = ov?.["__handles__"];
    const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minX, maxX) : width / 2;
    const valid = width >= 30 && maxH >= 6 && maxW >= 12;
    return { valid, handleW: r1(handleW), handleH: r1(handleH), handleZ, handlePos: r1(handlePos) };
  }
  const topClear =
    model.lidClosure === "slide" && !model.slideOuter
      ? getSlideGrooveMetrics(model).grooveH + getSlideGrooveMetrics(model).topRail + 3
      : model.lidClosure === "slide" && model.slideOuter
        ? 5.5
        : 4.5;
  const isFrontBack = model.handlePlacement === "frontBack";
  const span = isFrontBack ? width : depth;
  const availH = effectiveHeight - floorThickness - topClear;
  const maxW = Math.max(10, span - 2 * wallThickness - 12);
  const autoW = Math.min(30, Math.max(14, Math.round(span * 0.35)));
  const handleW = clamp(model.handleWidth && model.handleWidth > 0 ? model.handleWidth : autoW, 10, maxW);
  const maxH = Math.max(5, availH - 4);
  const autoH = Math.min(11, Math.max(6, Math.round(availH * 0.3)));
  const handleH = clamp(model.handleHeight && model.handleHeight > 0 ? model.handleHeight : autoH, 5, maxH);
  const minPos = wallThickness + 6 + handleW / 2;
  const maxPos = Math.max(minPos, span - wallThickness - 6 - handleW / 2);
  const rawPos =
    model.handleLinked === false && wall ? (ov?.[`__handle_${wall}__`] ?? ov?.["__handles__"]) : ov?.["__handles__"];
  const handlePos = rawPos !== undefined && Number.isFinite(rawPos) ? clamp(rawPos, minPos, maxPos) : span / 2;
  const minZ = floorThickness + 2 + (handleH + 3) / 2;
  const maxZ = Math.max(minZ, effectiveHeight - topClear - (handleH + 3) / 2);
  const rawZ =
    model.handleLinked === false && wall
      ? (ov?.[`__handle_${wall}___z`] ?? ov?.["__handles___z"])
      : ov?.["__handles___z"];
  const handleZ = rawZ !== undefined && Number.isFinite(rawZ) ? clamp(rawZ, minZ, maxZ) : maxZ;
  const valid = span >= 36 && availH >= 12 && maxW >= 14;
  return { valid, handleW: r1(handleW), handleH: r1(handleH), handleZ: r1(handleZ), handlePos: r1(handlePos) };
}

export const STACKABLE = {
  stepHeightMm: 1.8,
  clearanceMm: 0.25,
  dividerTopMarginMm: 0.4,
} as const;

/** Returns `true` when magnetic corner closure is active and geometrically valid. */
export function isMagnetClosureActive(model: EnclosureModel): boolean {
  if (!model.magnetClosure || !model.hollow) return false;
  if (model.lidClosure !== "snap" && model.lidClosure !== "hinge") return false;
  if ((model.profileShape ?? "rounded") === "cylinder") return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  return model.width >= 30 && model.depth >= 30;
}

/** Returns magnet pocket radius/depth, corner boss radius, and corner centers (in mm). */
export function getMagnetMetrics(model: EnclosureModel): {
  magR: number;
  magDepth: number;
  bossR: number;
  positions: [number, number][];
} {
  const is8x3 = model.magnetSize === "8x3";
  const magR = is8x3 ? 4.15 : 3.15;
  const magDepth = is8x3 ? 3.2 : 2.2;
  const bossR = is8x3 ? 5.8 : 4.8;
  const inset = Math.max(model.wallThickness + bossR - 0.5, (model.cornerRadius ?? 0) * 0.4 + bossR);
  const positions: [number, number][] =
    model.lidClosure === "hinge"
      ? [
          [inset, inset],
          [model.width - inset, inset],
        ]
      : [
          [inset, inset],
          [model.width - inset, inset],
          [inset, model.depth - inset],
          [model.width - inset, model.depth - inset],
        ];
  return { magR, magDepth, bossR, positions };
}

/** Returns `true` when barrel-vaulted chest lid geometry is active. */
export function isDomedLidActive(model: EnclosureModel): boolean {
  if (!model.domedLid) return false;
  if (model.lidClosure !== "snap" && model.lidClosure !== "hinge") return false;
  if ((model.profileShape ?? "rounded") === "cylinder") return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  return model.width > 16 && model.depth > 16;
}

/** Returns `true` when interlocking stacking geometry is active and geometrically valid. */
export function isStackableActive(model: EnclosureModel): boolean {
  if (!model.stackable || !model.hollow || model.feet || model.lidClosure === "tower") return false;
  if (hasLid(model) && isDomedLidActive(model)) return false;
  if ((model.slopeAngleDeg ?? 0) > 0.1) return false;
  const inset = model.wallThickness + STACKABLE.clearanceMm;
  return model.width - 2 * inset > 8 && model.depth - 2 * inset > 8;
}

/** Returns the effective inner floor Z height, ensuring a solid base when `stackable` is enabled. */
/** Returns the cylinder flat-side clipping spec if enabled and compatible (non-threaded), else `undefined`. */
export function getCylinderFlatSpec(model: EnclosureModel, mirrorY = false): CylinderFlatSpec | undefined {
  if (model.profileShape !== "cylinder" || model.lidClosure === "thread") return undefined;
  const sides = model.cylinderFlatSides;
  if (!sides || sides.length === 0) return undefined;
  const depth = clamp(model.cylinderFlatDepth ?? 4, 2, Math.max(2, Math.min(model.width, model.depth) * 0.375));
  return { sides, depth, mirrorY };
}

export function getEffectiveFloorThickness(model: EnclosureModel): number {
  return isStackableActive(model) ? Math.max(model.floorThickness, STACKABLE.stepHeightMm + 1.2) : model.floorThickness;
}

/** Returns shared 4-corner snap-in feet positions and pocket/stem dimensions (in mm). */
export function getFeetMetrics(model: EnclosureModel) {
  const { width, depth, wallThickness, floorThickness, cornerRadius = 0, profileShape = "rounded" } = model;
  const footH = clamp(model.feetHeight ?? 4, 2, 12);
  const count = Math.round(clamp(model.feetCount ?? 4, 2, 8));
  const footR = clamp(model.feetDiameter ?? 10, 6, 25) / 2;
  const socketR = Math.min(3.2, Math.round(footR * 0.64 * 100) / 100);
  const stemR = Math.round((socketR - 0.15) * 100) / 100;
  const pocketDepth = Math.min(1.4, floorThickness * 0.6);
  let positions: [number, number][] = [];
  if (width >= 30 && depth >= 30 && pocketDepth >= 0.6) {
    if (profileShape === "cylinder") {
      const r = Math.min(width, depth) / 2 - wallThickness - 6;
      if (r >= 6) {
        for (let i = 0; i < count; i++) {
          const ang = (2 * Math.PI * i) / count + Math.PI / 4;
          positions.push([r1(width / 2 + Math.cos(ang) * r), r1(depth / 2 + Math.sin(ang) * r)]);
        }
      }
    } else {
      const inset = Math.max(wallThickness + 5, cornerRadius + 4);
      if (width > 2 * inset + 6 && depth > 2 * inset + 6) {
        const corners: [number, number][] = [
          [r1(inset), r1(inset)],
          [r1(width - inset), r1(inset)],
          [r1(inset), r1(depth - inset)],
          [r1(width - inset), r1(depth - inset)],
        ];
        const midX: [number, number][] = [
          [r1(width / 2), r1(inset)],
          [r1(width / 2), r1(depth - inset)],
        ];
        const midY: [number, number][] = [
          [r1(inset), r1(depth / 2)],
          [r1(width - inset), r1(depth / 2)],
        ];
        const longMids = width >= depth ? midX : midY;
        const shortMids = width >= depth ? midY : midX;
        const center: [number, number] = [r1(width / 2), r1(depth / 2)];
        if (count === 2) positions = longMids;
        else if (count === 3) positions = [corners[0], corners[1], [r1(width / 2), r1(depth - inset)]];
        else if (count === 4) positions = corners;
        else if (count === 5) positions = [...corners, center];
        else if (count === 6) positions = [...corners, ...longMids];
        else if (count === 7) positions = [...corners, ...longMids, center];
        else positions = [...corners, ...longMids, ...shortMids];
      }
    }
  }
  const footIds: string[] = [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const unlinked = model.feetLinked === false;
  if (positions.length > 0 && profileShape !== "cylinder") {
    const margin = wallThickness + footR + 1;
    if (unlinked) {
      const shifted: [number, number][] = [];
      for (let i = 0; i < positions.length; i++) {
        const id = `__foot_${i}__`;
        if (excluded.has(id)) continue;
        const [bx, by] = positions[i];
        const ovX = model.elementPositionOverrides?.[`${id}_x`];
        const ovY = model.elementPositionOverrides?.[`${id}_y`];
        const fx = typeof ovX === "number" && Number.isFinite(ovX) ? clamp(ovX, margin, width - margin) : bx;
        const fy = typeof ovY === "number" && Number.isFinite(ovY) ? clamp(ovY, margin, depth - margin) : by;
        shifted.push([r1(fx), r1(fy)]);
        footIds.push(id);
      }
      positions = shifted;
    } else {
      const ovX = model.elementPositionOverrides?.["__feet___x"];
      const ovY = model.elementPositionOverrides?.["__feet___y"];
      if ((typeof ovX === "number" && Number.isFinite(ovX)) || (typeof ovY === "number" && Number.isFinite(ovY))) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const [fx, fy] of positions) {
          if (fx < minX) minX = fx;
          if (fx > maxX) maxX = fx;
          if (fy < minY) minY = fy;
          if (fy > maxY) maxY = fy;
        }
        const minDx = margin - minX;
        const maxDx = Math.max(minDx, width - margin - maxX);
        const minDy = margin - minY;
        const maxDy = Math.max(minDy, depth - margin - maxY);
        const rawDx = typeof ovX === "number" && Number.isFinite(ovX) ? ovX - width / 2 : 0;
        const rawDy = typeof ovY === "number" && Number.isFinite(ovY) ? ovY - depth / 2 : 0;
        const dx = clamp(rawDx, minDx, maxDx);
        const dy = clamp(rawDy, minDy, maxDy);
        positions = positions.map(([fx, fy]) => [r1(fx + dx), r1(fy + dy)]);
      }
      for (let i = 0; i < positions.length; i++) footIds.push("__feet__");
    }
  } else {
    for (let i = 0; i < positions.length; i++) footIds.push("__feet__");
  }
  return { positions, footIds, socketR, stemR, footR, pocketDepth, footH };
}

/** Returns shared corner-pivot swivel metrics (in mm) for a swivel enclosure & lid. */
export function getSwivelMetrics(model: EnclosureModel) {
  const { width, wallThickness, depth, cornerRadius = 0, profileShape } = model;
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const mode: SwivelMode = model.swivelMode ?? "screw";
  const isCyl = profileShape === "cylinder";
  const inset = r1(Math.max(wallThickness + 2.5, cornerRadius * 0.6 + 2.5));
  const R = Math.min(width, depth) / 2;
  const cylPivotR = Math.max(4, R - (wallThickness + 3.0));
  const px = isCyl ? r1(width / 2 - cylPivotR * Math.SQRT1_2) : inset;
  const py = isCyl ? r1(depth / 2 + cylPivotR * Math.SQRT1_2) : r1(depth - inset);
  const socketX = px;
  const socketY = r1(depth - py);
  const bossR = 4.2;
  const pinR = 2.0;
  const pinH = Math.max(0.8, lidT - 0.7);
  const snapHeadR = pinR + 0.35;
  const socketR = pinR + getLidClearance(model);
  const socketDepth = Math.max(0.6, Math.min(lidT - 0.6, pinH + 0.3));
  const detentX = isCyl ? r1(width / 2 + (R - wallThickness / 2) * Math.SQRT1_2) : r1(width - inset);
  const detentY = isCyl ? r1(depth / 2 - (R - wallThickness / 2) * Math.SQRT1_2) : r1(wallThickness / 2);
  const detentR = r1(Math.min(1.2, Math.max(0.5, wallThickness * 0.48)));
  const detentH = 0.6;
  return {
    mode,
    inset,
    px,
    py,
    socketX,
    socketY,
    bossR,
    pinR,
    pinH,
    snapHeadR,
    socketR,
    socketDepth,
    detentX,
    detentY,
    detentR,
    detentH,
  };
}

/** Returns true when the enclosure uses the external pin/knuckle hinge (and thus has printable hinge pins). */
export function hasPinHinge(model: EnclosureModel): boolean {
  const isSloped = getConsoleSlopeMetrics(model).angleDeg > 0.1;
  return model.hollow && model.lidClosure === "hinge" && model.hingeStyle === "pin" && !isSloped && model.width >= 24;
}

/** Returns shared hinge barrel, snap-in peg / pin knuckle, and front latch metrics (in mm) for a hinged enclosure & lid. */
export function getHingeMetrics(model: EnclosureModel) {
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const pivotZ = lidT / 2;
  const earR = pivotZ;
  const hingeStyle: HingeStyle = model.hingeStyle === "pin" ? "pin" : model.hingeStyle === "clip" ? "clip" : "snap";
  const armGap = Math.max(0.12, getLidClearance(model));
  const pinDiameter =
    typeof model.hingePinDiameter === "number" && Number.isFinite(model.hingePinDiameter)
      ? clamp(model.hingePinDiameter, 1.0, 4.0)
      : 1.75;
  const pegBaseR = Math.round(Math.min(1.0, Math.max(0.5, lidT * 0.42)) * 100) / 100;
  const pegTipR = Math.round(pegBaseR * 0.78 * 100) / 100;
  const pinHoleR = Math.round((pinDiameter / 2 + Math.max(0.12, Math.min(0.25, armGap * 0.6))) * 100) / 100;
  const pinR =
    hingeStyle === "pin" ? Math.round((pinDiameter / 2) * 100) / 100 : Math.round((pegBaseR + 0.12) * 100) / 100;
  const knuckleWall = Math.max(1.2, (pinDiameter / 2) * 1.1);
  const clipPinR = 1.6;
  const clipHoleR = Math.round((clipPinR + Math.max(0.15, Math.min(0.25, armGap * 0.6))) * 100) / 100;
  const clipSlotH = Math.round(clipPinR * 1.68 * 100) / 100;
  const clipArmW = 4.0;
  const barrelR =
    hingeStyle === "pin"
      ? Math.round(Math.max(2.4, pinHoleR + knuckleWall) * 100) / 100
      : hingeStyle === "clip"
        ? Math.round((clipHoleR + 1.55) * 100) / 100
        : 2.4;
  const pegLen = 1.4;
  const armThick = 1.6;
  const pinKnuckleW = 5.0;
  const yOffset = barrelR + 0.4;
  const maxSpan = Math.max(12, model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 10);
  const barrelSpan = Math.min(maxSpan, Math.max(20, model.width * 0.55));
  const latchW = Math.min(14, Math.max(8, model.width * 0.22));
  const latchCatchW = Math.round(Math.max(7, latchW * 0.72) * 100) / 100;
  const latchCatchD = 2.0;
  const latchCatchH = 2.6;
  const latchTopOffsetZ = 5.2;
  const latchTabT = 2.2;
  const latchTabWall = 2.2;
  const latchTabW = Math.round((latchCatchW + 2 * latchTabWall) * 100) / 100;
  // Window ends at latchTopOffsetZ + latchCatchH + latchCatchD + 0.35 (= 10.15); keep ~2.65 mm closed bottom bar
  const latchTabDrop = 12.8;
  const latchPocketW = Math.round(Math.max(9.6, latchW * 0.85) * 100) / 100;
  const latchPocketD = 4.2;
  const latchPocketWall = 1.6;
  const latchPocketH = 4.8;
  const latchPocketCavityD = 4.0;
  const hingeLatchStyle: HingeLatchStyle = model.hingeLatchStyle === "pocket" ? "pocket" : "tab";
  const hingeLatchEdge: HingeLatchEdge =
    model.hingeLatchEdge === "square" ? "square" : model.hingeLatchEdge === "chamfer" ? "chamfer" : "rounded";
  return {
    hingeStyle,
    hingeLatchStyle,
    hingeLatchEdge,
    pinDiameter,
    pinHoleR,
    pinKnuckleW,
    clipPinR,
    clipHoleR,
    clipSlotH,
    clipArmW,
    barrelR,
    pinR,
    pegBaseR,
    pegTipR,
    pegLen,
    armThick,
    armGap,
    yOffset,
    barrelSpan,
    latchW,
    latchCatchW,
    latchCatchD,
    latchCatchH,
    latchTopOffsetZ,
    latchTabT,
    latchTabWall,
    latchTabW,
    latchTabDrop,
    latchPocketW,
    latchPocketD,
    latchPocketWall,
    latchPocketH,
    latchPocketCavityD,
    pivotZ,
    earR,
  };
}

/** Computes centered `{ cx, barrelSpan }` segments for 1, 2, or 3 rear hinges. */
export function getHingePositions(model: EnclosureModel): { cx: number; barrelSpan: number }[] {
  const { hingeStyle, armThick, armGap, pinKnuckleW, clipArmW, barrelSpan } = getHingeMetrics(model);
  const outerPad = hingeStyle === "pin" ? pinKnuckleW : hingeStyle === "clip" ? clipArmW : armThick;
  const requested = model.hingeCount === 2 ? 2 : model.hingeCount === 3 ? 3 : 1;
  if (requested === 1) {
    const maxSingle = Math.max(
      10,
      model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 6 - 2 * (outerPad + armGap),
    );
    return [{ cx: model.width / 2, barrelSpan: Math.min(barrelSpan, maxSingle) }];
  }
  const maxTotal = Math.max(12, model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 6);
  const gapBetween = 4;
  const minSeg = 2 * (outerPad + armGap) + 8;
  const n = Math.min(requested, Math.max(1, Math.floor((maxTotal + gapBetween) / (minSeg + gapBetween))));
  if (n === 1) return [{ cx: model.width / 2, barrelSpan: Math.min(barrelSpan, maxTotal - 2 * (outerPad + armGap)) }];
  const segW = (maxTotal - (n - 1) * gapBetween) / n;
  const subBarrel = Math.max(8, Math.round((segW - 2 * (outerPad + armGap)) * 10) / 10);
  const startCx = model.width / 2 - maxTotal / 2 + segW / 2;
  return Array.from({ length: n }, (_, i) => ({
    cx: Math.round((startCx + i * (segW + gapBetween)) * 100) / 100,
    barrelSpan: subBarrel,
  }));
}

/** Returns the `[x, y]` position (in mm) of the optional locking screw on the sliding-lid entry wall. */
export function getSlideLockScrewPos(model: EnclosureModel): [number, number] {
  const entry = getSlideEntryWall(model);
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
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

/** Computes the horizontal split Z plane (in mm) separating the lower base and upper shell of a clamshell box. */
export function getClamshellSplitZ(model: EnclosureModel): number {
  const minZ = model.floorThickness + 6;
  const maxZ = Math.max(minZ, model.height - 6);
  return Math.min(maxZ, Math.max(minZ, model.floorThickness + 8));
}

/**
 * Returns the downward threaded boss height (mm) on a standard inverted-screw lid.
 * The enclosure boss stops this distance below the rim so both bosses mate flush with zero overlap.
 */
export function getInvertedLidBossHeight(model: EnclosureModel): number {
  if (!(model.screwsInverted && model.lidClosure === "screws")) return 0;
  const innerH = model.height - model.floorThickness;
  return innerH >= 5 ? Math.min(6, innerH - 3) : 0;
}

/** Computes clamped tilt angle (0–35°), front/back wall heights, and inclined lid length for a sloped console box. */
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

/** Shared TPU/O-ring gasket groove & mating lid compression ridge dimensions (mm). */
export function getGasketGrooveMetrics(wallThickness: number): {
  supported: boolean;
  grooveW: number;
  grooveD: number;
  ridgeW: number;
  ridgeH: number;
  minInnerSpan: number;
} {
  const grooveW = Math.max(1.2, Math.min(1.6, wallThickness - 1.4));
  const ridgeW = Math.max(0.8, grooveW - 0.4);
  return {
    supported: wallThickness >= 2.8,
    grooveW,
    grooveD: 1.2,
    ridgeW,
    ridgeH: 0.8,
    minInnerSpan: 4,
  };
}

/** Computes default `[x, y]` lid screw boss positions before user exclusions or manual overrides. */
export function getBaseLidScrewPositions(model: EnclosureModel): [number, number][] {
  if (model.screwPositions && model.screwPositions.length > 0) {
    return model.screwPositions;
  }
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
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

/**
 * Resolves active lid mounting screws (`lid_screw_<i>`), filtering out user-suppressed IDs
 * and clamping any manual X/Y position overrides within safe wall/boss margins.
 */
export function resolveLidScrews(model: EnclosureModel): { id: string; index: number; x: number; y: number }[] {
  const base = getBaseLidScrewPositions(model);
  const excluded = new Set(model.excludedElementIds ?? []);
  const overrides = model.elementPositionOverrides;
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
  const minMargin = model.wallThickness + spec.bossRadius - 0.5;
  const out: { id: string; index: number; x: number; y: number }[] = [];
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
    out.push({ id, index: i, x: sx, y: sy });
  }
  return out;
}

/** Returns `[x, y]` coordinates (in mm) of all active lid mounting screws. */
export function getLidScrewPositions(model: EnclosureModel): [number, number][] {
  return resolveLidScrews(model).map(({ x, y }) => [x, y]);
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
  shape: "round" | "rect" | "slot" = "round",
  depth?: number,
): { feature: EnclosureFeature; faceLabel: string } {
  const halfW = width / 2;
  const halfH = height / 2;
  const padX = model.wallThickness + halfW + 1;
  const padY = model.wallThickness + halfH + 1;
  const minZ = model.floorThickness + halfH + 1;
  const maxZ = Math.max(minZ, model.height - halfH - 1);
  const depthProp = depth && depth > 0 ? { depth } : {};

  if (hit.onLid || (Math.abs(hit.nz) > 0.7 && hit.z > model.height * 0.5)) {
    const x = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
    const y = r1(clamp(hit.y, padY, Math.max(padY, model.depth - padY)));
    return {
      feature: { id, kind: "lid-cutout", x, y, width, height, shape, ...depthProp },
      faceLabel: "Lid",
    };
  }

  if (hit.nz > 0.7 && hit.z <= model.height * 0.5 && (model.lidClosure === "open" || !model.hollow)) {
    const x = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
    const y = r1(clamp(hit.y, padY, Math.max(padY, model.depth - padY)));
    if (shape === "round") {
      return {
        feature: { id, kind: "hole", x, y, diameter: width, ...depthProp },
        faceLabel: "Floor",
      };
    }
    return {
      feature: { id, kind: "cutout", x, y, width, height, ...depthProp },
      faceLabel: "Floor",
    };
  }

  const z = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const wall: WallSide = hit.x < model.width / 2 ? "left" : "right";
    const pos = r1(clamp(hit.y, padX, Math.max(padX, model.depth - padX)));
    return {
      feature: { id, kind: "wall-cutout", wall, pos, z, width, height, shape, ...depthProp },
      faceLabel: wall === "left" ? "Left" : "Right",
    };
  }

  const wall: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  const pos = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
  return {
    feature: { id, kind: "wall-cutout", wall, pos, z, width, height, shape, ...depthProp },
    faceLabel: wall === "front" ? "Front" : "Back",
  };
}

/** Projects a 3D surface raycast hit onto a wall or lid engraving feature with safe edge margins. */
export function textFeatureFromSurfaceHit(
  id: string,
  text: string,
  fontSize: number,
  hit: SurfaceHit,
  model: EnclosureModel,
  rotation = 0,
  align: TextAlign = "center",
  mode: TextMode = "engrave",
  font: TextFont = "sans",
): { feature: Extract<EnclosureFeature, { kind: "text" }>; faceLabel: string } {
  const measured = measureTextBox(text, fontSize, font);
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
      feature: { id, kind: "text", face: "lid", text, u, v, fontSize, depth: 0.6, rotation, align, mode, font },
      faceLabel: "Lid",
    };
  }

  const v = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const face: WallSide = hit.x < model.width / 2 ? "left" : "right";
    const u = r1(clamp(hit.y, padU, Math.max(padU, model.depth - padU)));
    return {
      feature: { id, kind: "text", face, text, u, v, fontSize, depth: 0.6, rotation, align, mode, font },
      faceLabel: face === "left" ? "Left" : "Right",
    };
  }

  const face: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  const u = r1(clamp(hit.x, padU, Math.max(padU, model.width - padU)));
  return {
    feature: { id, kind: "text", face, text, u, v, fontSize, depth: 0.6, rotation, align, mode, font },
    faceLabel: face === "front" ? "Front" : "Back",
  };
}

/** Projects a 3D surface raycast hit onto a valid SVG icon/logo placement on the lid or side walls. */
export function svgFeatureFromSurfaceHit(
  id: string,
  name: string,
  polygons: readonly (readonly (readonly number[])[])[],
  aspect: number,
  fillRule: "EvenOdd" | "NonZero",
  size: number,
  depth: number,
  hit: SurfaceHit,
  model: EnclosureModel,
  rotation = 0,
  mode: TextMode = "engrave",
): { feature: Extract<EnclosureFeature, { kind: "svg" }>; faceLabel: string } {
  const safeAspect = Math.max(0.1, Math.min(10, aspect));
  const rawW = safeAspect >= 1 ? size : size * safeAspect;
  const rawH = safeAspect >= 1 ? size / safeAspect : size;
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const halfW = (quarterTurn ? rawH : rawW) / 2;
  const halfH = (quarterTurn ? rawW : rawH) / 2;
  const padU = model.wallThickness + halfW + 1;
  const padV = model.wallThickness + halfH + 1;
  const minZ = model.floorThickness + halfH + 1;
  const maxZ = Math.max(minZ, model.height - halfH - 1);

  if (hit.onLid || (Math.abs(hit.nz) > 0.7 && hit.z > model.height * 0.5)) {
    const u = r1(clamp(hit.x, padU, Math.max(padU, model.width - padU)));
    const v = r1(clamp(hit.y, padV, Math.max(padV, model.depth - padV)));
    return {
      feature: {
        id,
        kind: "svg",
        face: "lid",
        name,
        polygons,
        aspect: safeAspect,
        fillRule,
        u,
        v,
        size,
        depth,
        rotation,
        mode,
      },
      faceLabel: "Lid",
    };
  }

  const v = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const face: WallSide = hit.x < model.width / 2 ? "left" : "right";
    const u = r1(clamp(hit.y, padU, Math.max(padU, model.depth - padU)));
    return {
      feature: {
        id,
        kind: "svg",
        face,
        name,
        polygons,
        aspect: safeAspect,
        fillRule,
        u,
        v,
        size,
        depth,
        rotation,
        mode,
      },
      faceLabel: face === "left" ? "Left" : "Right",
    };
  }

  const face: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  const u = r1(clamp(hit.x, padU, Math.max(padU, model.width - padU)));
  return {
    feature: { id, kind: "svg", face, name, polygons, aspect: safeAspect, fillRule, u, v, size, depth, rotation, mode },
    faceLabel: face === "front" ? "Front" : "Back",
  };
}
