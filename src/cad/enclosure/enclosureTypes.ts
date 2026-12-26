import type { TextAlign, TextFont } from "./strokeFont";

export const WALL_SIDES = ["front", "back", "left", "right"] as const;
export type WallSide = (typeof WALL_SIDES)[number];
export type MagnetSize = "6x2" | "8x3";
export type TextMode = "engrave" | "emboss" | "cutout";
type CutoutMode = "cutout" | "pocket" | "emboss";
export type LidClosure = "snap" | "screws" | "slide" | "clamshell" | "hinge" | "swivel" | "thread" | "open" | "tower";
export type HingeStyle = "snap" | "pin" | "clip";
export type HingeLatchStyle = "tab" | "pocket";
export type HingeLatchEdge = "square" | "rounded" | "chamfer";
export type ProfileShape = "rounded" | "cylinder" | "octagon";
export type DividerDirection = "vertical" | "horizontal" | "both";
export const WALL_PATTERNS = [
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
] as const;
export type WallPattern = (typeof WALL_PATTERNS)[number];
export type VentilationMode = "none" | "lid" | "sides" | "both";

type ScreenClampScrewCount = 2 | 4;
type ScreenClampScrewSize = "M1.7" | "M2" | "M2.5" | "M3";

export type EnclosureFeature =
  | { id: string; kind: "hole"; x: number; y: number; diameter: number; depth?: number; mode?: CutoutMode }
  | {
      id: string;
      kind: "cutout";
      x: number;
      y: number;
      width: number;
      height: number;
      depth?: number;
      mode?: CutoutMode;
    }
  | {
      id: string;
      kind: "standoff";
      x: number;
      y: number;
      outerDiameter: number;
      holeDiameter: number;
      height: number;
      onLid?: boolean;
      face?: "floor" | "lid" | WallSide;
      side?: "inner" | "outer";
      pos?: number;
      z?: number;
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
      mode?: CutoutMode;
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
      side?: "inner" | "outer";
      mode?: CutoutMode;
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
    }
  | {
      id: string;
      kind: "screen-clamp";
      face: "lid" | WallSide;
      /** Center U along face (X for lid/front/back, Y for left/right). */
      u: number;
      /** Center V along face (Y for lid, Z for walls). */
      v: number;
      /** Visible screen opening (through-cutout) width & height (mm). */
      windowWidth: number;
      windowHeight: number;
      /** PCB outer dimensions (mm) to pocket & clamp behind the face. */
      pcbWidth: number;
      pcbHeight: number;
      /** PCB thickness (mm), determines boss height so clamp presses flush against the back of the PCB. */
      pcbThickness: number;
      /** Radial fit clearance around the PCB in the pocket (mm). Default 0.3. */
      clearance?: number;
      /** Depth of inner pocket/recess into the face (mm). 0 = flat against inner face. Default 0.6. */
      pocketDepth?: number;
      /** Width of the back clamp lip pressing on the PCB perimeter (mm). Default 2.5. */
      lipWidth?: number;
      /** Clamp plate thickness (mm). Default 2.4. */
      clampThickness?: number;
      /** Number of mounting bosses / screws around the PCB (2 or 4). Default 4. */
      screwCount?: ScreenClampScrewCount;
      /** Screw size for the clamp bosses. Default "M2.5". */
      screwSize?: ScreenClampScrewSize;
      /** Use brass heat-set inserts instead of direct plastic tap. Default false. */
      heatSetInserts?: boolean;
      /** Distance from PCB left edge to window left edge (mm). Omit to center horizontally. */
      windowMarginLeft?: number;
      /** Distance from PCB top edge to window top edge (mm). Omit to center vertically. */
      windowMarginTop?: number;
      /** Corner radius of the visible window cutout (mm). Default 0. */
      windowRadius?: number;
      /** Outer 45° chamfer width around the visible window cutout (mm). Default 0. */
      windowChamfer?: number;
      /** Clamping frame style: closed ring ("full"), 2 open side bars ("sides"), or 4 corner tabs ("corners"). Default "full". */
      frameStyle?: "full" | "sides" | "corners";
      /** Free radial placement angle (degrees, 0=+X, 90=+Y, 180=-X, -90=-Y) on round enclosures. */
      angleDeg?: number;
      /** Rotation in degrees (0 / 90 / 180 / 270) on the face plane. */
      rotation?: number;
    }
  | {
      id: string;
      kind: "sma-bracket";
      face: WallSide;
      /** Horizontal center position along the wall (mm). */
      u: number;
      /** World Z height of the shelf top surface (mm). */
      v: number;
      /** Shelf width along the wall (mm). Default 16. */
      width?: number;
      /** Outward projection from the wall outer surface (mm). Default 16. */
      depth?: number;
      /** Shelf plate thickness (mm). Default 3.5. */
      thickness?: number;
      /** Vertical SMA bulkhead mounting hole diameter (mm). Default 6.5. */
      holeDiameter?: number;
      /** Coax pass-through hole diameter in the wall below the shelf (mm, 0 disables). Default 4. */
      cableHoleDiameter?: number;
      /** Free radial placement angle on round enclosures (degrees). */
      angleDeg?: number;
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

export type ScrewSize = "M1.7" | "M2" | "M2.5" | "M3" | "M4" | "M5";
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
const INSERT_BORE_RADIUS: Record<ScrewSize, number> = {
  "M1.7": 1.4,
  M2: 1.6,
  "M2.5": 1.9,
  M3: 2.0,
  M4: 2.8,
  M5: 3.3,
};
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
  if (size === "M1.7") {
    return { bossRadius: 2.1, pilotRadius: 0.72, throughRadius: 1.0, counterboreRadius: 1.85, minPcbMargin: 6.8 };
  }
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
  ribWidth?: number;
  elementSizeOverrides?: Record<string, number>;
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
  /** Concentric guide sleeves under the lid around push-button collars (defaults to true) */
  lidButtonSleeves?: boolean;
  /** Interior compartment divider walls */
  dividers?: boolean;
  dividerDir?: DividerDirection;
  dividerCount?: number;
  dividerThickness?: number;
  dividerHeight?: number;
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
