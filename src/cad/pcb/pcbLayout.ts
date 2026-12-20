import {
  getScrewSpec,
  getSlideEntryWall,
  getSlideLockScrewPos,
  type DividerDirection,
  type EnclosureModel,
  type HandlePlacement,
  type HandleStyle,
  type HingeLatchEdge,
  type HingeLatchStyle,
  type HingeStyle,
  type MagnetSize,
  type MountingTabPlacement,
  type ScrewSize,
  type SlideStyle,
  type SwivelMode,
  type VentPattern,
  type WallPattern,
  type WallSide,
} from "../enclosure/enclosure";
import { buildRoundFlatProposal } from "./pcbFlatProposals";
import { adjustLayoutForLidClosure, findSmartScrewPositions, makeProposal } from "./pcbMountHelpers";
import {
  clampPcbPosition,
  flipPcbSpecX,
  rotatePcbSpec90,
  shiftModelAndPlacements,
  type BoxForm,
  type BoxPadding,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
} from "./pcbTransform";
import { buildTowerProposal } from "./pcbVerticalProposals";

export {
  adjustLayoutForLidClosure,
  clampPcbPosition,
  findSmartScrewPositions,
  flipPcbSpecX,
  rotatePcbSpec90,
  type BoxForm,
  type BoxPadding,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
};

interface ResolvedConfigOpts {
  wallT: number;
  floorT?: number;
  lidT: number;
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
  lidBorderMode?: "emboss" | "engrave";
  lidRibs?: boolean;
  lidPattern: WallPattern;
  feet: boolean;
  feetHeight: number;
  feetCount?: number;
  feetDiameter?: number;
  feetLinked?: boolean;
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
  screwsInverted: boolean;
  heatSetInserts: boolean;
  cornerStyle: CornerStyle;
  cornerSize?: number;
  cylinderFlatSides?: readonly WallSide[];
  cylinderFlatDepth?: number;
  customWidth?: number;
  customDepth?: number;
  customHeight?: number;
  keyholeMounts: boolean;
  dinRailClip: boolean;
  dinRailSize?: 15 | 35;
  dinClipWidth?: number;
  mountingTabs?: boolean;
  mountingTabScrewSize: ScrewSize;
  mountingTabPlacement: MountingTabPlacement;
  mountingTabCount: 2 | 4;
  mountingTabLinked: boolean;
  gasketGroove: boolean;
  verticalMount: boolean;
  slopedFace: boolean;
  slopeAngleDeg: number;
}

function applyEnclosureModifiers(p: EnclosureProposal, opts: ResolvedConfigOpts): EnclosureProposal {
  const isRound = p.model.profileShape === "cylinder";
  let profileShape = p.model.profileShape;
  let cornerRadius = p.model.cornerRadius ?? 3;
  if (!isRound) {
    if (opts.cornerStyle === "square") {
      profileShape = "rounded";
      cornerRadius = 0;
    } else if (opts.cornerStyle === "chamfer") {
      profileShape = "octagon";
      cornerRadius = opts.cornerSize && opts.cornerSize > 0 ? opts.cornerSize : 6;
    } else {
      profileShape = "rounded";
      cornerRadius = opts.cornerSize && opts.cornerSize > 0 ? opts.cornerSize : 3;
    }
  }
  const isStacked = p.placements.length > 1 && new Set(p.placements.map((pl) => Math.round((pl.z ?? 0) * 10))).size > 1;
  const rawHeight =
    opts.customHeight && opts.customHeight > 0 ? Math.max(12, Math.round(opts.customHeight * 10) / 10) : p.model.height;
  // Never let a saved customHeight shrink a multi-tier stacked enclosure below its PCBs, shelf ledges, or slide groove
  const height = isStacked ? Math.max(rawHeight, p.model.height) : rawHeight;
  const hasScrews = p.model.lidClosure === "screws" || (p.model.lidClosure === "clamshell" && p.model.clamshellScrews);
  return {
    ...p,
    model: {
      ...p.model,
      height,
      profileShape,
      cornerRadius,
      cylinderFlatSides:
        opts.cylinderFlatSides && opts.cylinderFlatSides.length > 0 ? opts.cylinderFlatSides : undefined,
      cylinderFlatDepth: opts.cylinderFlatDepth,
      floorThickness: opts.floorT ?? p.model.floorThickness,
      lidThickness: opts.lidT,
      screwsInverted: hasScrews && opts.screwsInverted ? true : undefined,
      heatSetInserts: opts.heatSetInserts || undefined,
      reinforced: opts.reinforced || undefined,
      reinforcedExterior: opts.reinforced && opts.reinforcedExterior ? true : undefined,
      wallFlutes: opts.wallFlutes || undefined,
      wallPattern: opts.wallFlutes ? opts.wallPattern : undefined,
      wallVentPattern: opts.wallVentPattern,
      lidVentPattern: opts.lidVentPattern,
      baseChamfer: opts.baseChamfer || undefined,
      baseChamferSize: opts.baseChamfer ? opts.baseChamferSize : undefined,
      lidChamfer: opts.lidChamfer || undefined,
      lidChamferSize: opts.lidChamfer ? opts.lidChamferSize : undefined,
      lidFlutes: opts.lidFlutes || undefined,
      lidBorder: opts.lidBorder || undefined,
      lidBorderMode: opts.lidBorder ? opts.lidBorderMode : undefined,
      lidRibs: opts.lidRibs || undefined,
      lidPattern: opts.lidFlutes ? opts.lidPattern : undefined,
      feet: opts.feet || undefined,
      feetHeight: opts.feet ? opts.feetHeight : undefined,
      feetCount: opts.feet ? opts.feetCount : undefined,
      feetDiameter: opts.feet ? opts.feetDiameter : undefined,
      feetLinked: opts.feet && opts.feetLinked === false ? false : undefined,
      stackable: opts.stackable || undefined,
      domedLid: opts.domedLid || undefined,
      magnetClosure: opts.magnetClosure || undefined,
      magnetSize: opts.magnetClosure ? opts.magnetSize : undefined,
      handles: opts.handles || undefined,
      handleStyle: opts.handles ? opts.handleStyle : undefined,
      handlePlacement: opts.handles ? opts.handlePlacement : undefined,
      handleLinked: opts.handles && !opts.handleLinked ? false : undefined,
      handleWidth: opts.handles ? opts.handleWidth : undefined,
      handleHeight: opts.handles ? opts.handleHeight : undefined,
      lidPryNotch: opts.lidPryNotch || undefined,
      slideOuter: p.model.lidClosure === "slide" && opts.slideStyle === "outer" ? true : undefined,
      slideStyle: p.model.lidClosure === "slide" ? opts.slideStyle : undefined,
      slideThumbNotch: p.model.lidClosure === "slide" && opts.slideThumbNotch ? true : undefined,
      snapLatches: p.model.lidClosure === "snap" && opts.snapLatches ? true : undefined,
      hingeCount: p.model.lidClosure === "hinge" ? opts.hingeCount : undefined,
      hingeStyle: p.model.lidClosure === "hinge" && opts.hingeStyle !== "snap" ? opts.hingeStyle : undefined,
      hingePinDiameter: p.model.lidClosure === "hinge" && opts.hingeStyle === "pin" ? opts.hingePinDiameter : undefined,
      hingeLatch: p.model.lidClosure === "hinge" && opts.hingeLatch ? true : undefined,
      hingeLatchStyle:
        p.model.lidClosure === "hinge" && opts.hingeLatch && opts.hingeLatchStyle === "pocket" ? "pocket" : undefined,
      hingeLatchEdge:
        p.model.lidClosure === "hinge" && opts.hingeLatch && opts.hingeLatchEdge !== "rounded"
          ? opts.hingeLatchEdge
          : undefined,
      hingeStop: p.model.lidClosure === "hinge" && opts.hingeStop ? true : undefined,
      hingeStopAngle: p.model.lidClosure === "hinge" && opts.hingeStop ? opts.hingeStopAngle : undefined,
      swivelMode: p.model.lidClosure === "swivel" ? opts.swivelMode : undefined,
      dividers: opts.dividers || undefined,
      dividerDir: opts.dividers ? opts.dividerDir : undefined,
      dividerCount: opts.dividers ? opts.dividerCount : undefined,
      dividerThickness: opts.dividers ? opts.dividerThickness : undefined,
      mountingTabScrewSize: p.model.mountingTabs || opts.mountingTabs ? opts.mountingTabScrewSize : undefined,
      mountingTabPlacement: p.model.mountingTabs || opts.mountingTabs ? opts.mountingTabPlacement : undefined,
      mountingTabCount: p.model.mountingTabs || opts.mountingTabs ? opts.mountingTabCount : undefined,
      mountingTabLinked:
        (p.model.mountingTabs || opts.mountingTabs) && opts.mountingTabLinked === false ? false : undefined,
      slopeAngleDeg: p.model.slopeAngleDeg !== undefined ? opts.slopeAngleDeg : undefined,
      keyholeMounts: opts.keyholeMounts || undefined,
      gasketGroove: opts.gasketGroove || undefined,
      pcbZones:
        opts.reinforced && p.placements.length > 0
          ? p.placements.map((pl) => ({ x: pl.x, y: pl.y, width: pl.width, depth: pl.depth }))
          : undefined,
    },
  };
}

function buildFreeBoxConfig(
  form: BoxForm,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts,
): EnclosureProposal {
  const isRound = form === "round";
  const width = Math.max(20, Math.round((opts.customWidth ?? 80) * 10) / 10);
  const rawDepth = isRound ? width : Math.max(20, Math.round((opts.customDepth ?? 60) * 10) / 10);
  const depth = form === "box" && opts.dinRailClip ? Math.max(44, rawDepth) : rawDepth;
  const height = Math.max(12, Math.round((opts.customHeight ?? 35) * 10) / 10);
  const isSloped = form === "box" && opts.slopedFace;
  const effLid: LidStyle = isSloped
    ? lid === "open"
      ? "open"
      : "snap"
    : isRound && (lid === "slide" || lid === "hinge")
      ? "snap"
      : !isRound && lid === "thread"
        ? "snap"
        : lid;
  const screwSize = screwOpts?.size ?? "M3";
  const screwCount = screwOpts?.count ?? 4;
  const freeModel: EnclosureModel = {
    width,
    depth,
    height,
    hollow: true,
    wallThickness: opts.wallT,
    floorThickness: opts.floorT ?? Math.max(2, opts.wallT),
    cornerRadius: isRound ? width / 2 : 3,
    profileShape: isRound ? "cylinder" : "rounded",
    lidClosure: effLid,
    screwSize:
      effLid === "screws" ||
      (effLid === "slide" && opts.slideLockScrew) ||
      (effLid === "clamshell" && opts.clamshellScrews)
        ? screwSize
        : undefined,
    screwCount: effLid === "screws" || (effLid === "clamshell" && opts.clamshellScrews) ? screwCount : undefined,
    slideLockScrew: effLid === "slide" && opts.slideLockScrew ? true : undefined,
    clamshellScrews: effLid === "clamshell" && opts.clamshellScrews ? true : undefined,
    swivelMode: effLid === "swivel" ? opts.swivelMode : undefined,
    slopeAngleDeg: isSloped ? opts.slopeAngleDeg : undefined,
    dinRailClip: form === "box" && opts.dinRailClip ? true : undefined,
    dinRailSize: form === "box" && opts.dinRailClip ? opts.dinRailSize : undefined,
    dinClipWidth: form === "box" && opts.dinRailClip ? opts.dinClipWidth : undefined,
    features: [],
  };
  return applyEnclosureModifiers(
    {
      placements: [],
      model: freeModel,
    },
    opts,
  );
}

function buildTowerConfig(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts,
): EnclosureProposal {
  const tower = buildTowerProposal(pcbs, layout, opts.wallT);
  if (lid === "open") {
    return applyEnclosureModifiers({ ...tower, model: { ...tower.model, lidClosure: "open" } }, opts);
  }
  if (lid === "slide") {
    return applyEnclosureModifiers(
      {
        ...tower,
        model: {
          ...tower.model,
          height: tower.model.height + Math.ceil(opts.lidT + 1.6),
          lidClosure: "slide",
          screwSize: opts.slideLockScrew ? (screwOpts?.size ?? "M3") : undefined,
          slideLockScrew: opts.slideLockScrew || undefined,
        },
      },
      opts,
    );
  }
  if (lid === "screws") {
    const size = screwOpts?.size ?? "M3";
    const count = screwOpts?.count ?? 4;
    const spec = getScrewSpec(size);
    const padY = Math.ceil(spec.bossRadius * 2 + 2);
    const shiftedModel: EnclosureModel = {
      ...tower.model,
      depth: tower.model.depth + 2 * padY,
      lidClosure: "screws",
      screwSize: size,
      screwCount: count,
      verticalGuides: tower.model.verticalGuides?.map((g) => ({
        ...g,
        slotCenter: Math.round((g.slotCenter + padY) * 10) / 10,
      })),
      features: tower.model.features.map((f) => {
        if (f.kind === "wall-cutout" && (f.wall === "left" || f.wall === "right")) {
          return { ...f, pos: Math.round((f.pos + padY) * 10) / 10 };
        }
        if (f.kind === "lid-cutout" || f.kind === "cutout") {
          return { ...f, y: Math.round((f.y + padY) * 10) / 10 };
        }
        return f;
      }),
    };
    const shiftedPlacements = tower.placements.map((pl) => ({
      ...pl,
      y: Math.round((pl.y + padY) * 10) / 10,
    }));
    return applyEnclosureModifiers(
      {
        placements: shiftedPlacements,
        model: shiftedModel,
      },
      opts,
    );
  }
  return applyEnclosureModifiers(tower, opts);
}

function buildScrewsBoxConfig(
  pcbs: PcbSpec[],
  effectiveLayout: MultiLayout,
  tightMargin: number,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  wallT: number,
): EnclosureProposal {
  const size = screwOpts?.size ?? "M3";
  const count = screwOpts?.count ?? 4;
  const spec = getScrewSpec(size);
  const screwGap = Math.ceil(spec.bossRadius * 2 + 6);
  const base = makeProposal(pcbs, effectiveLayout, {
    marginX: tightMargin,
    marginY: tightMargin,
    gap: pcbs.length > 1 && effectiveLayout !== "stack" ? screwGap : 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness: wallT,
  });
  const adj = adjustLayoutForLidClosure(
    { ...structuredClone(base.model), screwSize: size, screwCount: count },
    structuredClone(base.placements),
    "screws",
    null,
  );
  return {
    placements: adj.placements,
    model: adj.model,
  };
}

function applySlideClosure(
  base: EnclosureProposal,
  lidT: number,
  slideLockScrew: boolean,
  screwSize: ScrewSize | undefined,
): EnclosureProposal {
  let slideModel: EnclosureModel = {
    ...base.model,
    height: base.model.height + Math.ceil(lidT + 0.6),
    lidClosure: "slide",
    screwSize: slideLockScrew ? (screwSize ?? "M3") : undefined,
    slideLockScrew: slideLockScrew || undefined,
  };
  let slidePlacements = base.placements;
  if (slideLockScrew) {
    const spec = getScrewSpec(slideModel.screwSize);
    const [sx, sy] = getSlideLockScrewPos(slideModel);
    const rClear = spec.bossRadius + 0.8;
    const hitsPcb = slidePlacements.some(
      (pl) =>
        sx + rClear > pl.x && sx - rClear < pl.x + pl.width && sy + rClear > pl.y && sy - rClear < pl.y + pl.depth,
    );
    if (hitsPcb) {
      const entry = getSlideEntryWall(slideModel);
      const pad = Math.ceil(spec.bossRadius * 2 + 1);
      const dx = entry === "left" ? pad : 0;
      const dy = entry === "front" ? pad : 0;
      const dw = entry === "left" || entry === "right" ? pad : 0;
      const dd = entry === "front" || entry === "back" ? pad : 0;
      const shifted = shiftModelAndPlacements(slideModel, slidePlacements, dx, dy, dw, dd);
      slideModel = shifted.model;
      slidePlacements = shifted.placements;
    }
  }
  return {
    placements: slidePlacements,
    model: slideModel,
  };
}

/**
 * Computes the ideal flat-wall cut depth (mm) for a round enclosure so the flat inner wall
 * meets the PCB edge cleanly (or matches the furthest chord position if `useCurrentPos` is false).
 */
export function suggestCylinderFlatDepth(
  model: { width: number; depth: number; wallThickness: number },
  pl: { x: number; y: number; width: number; depth: number },
  side: WallSide,
  useCurrentPos = false,
): number {
  const R = Math.min(model.width, model.depth) / 2;
  const wall = model.wallThickness;
  const innerR = Math.max(2, R - wall - 0.4);
  let rawDepth: number;
  if (useCurrentPos) {
    if (side === "left") rawDepth = pl.x - wall - 0.4;
    else if (side === "right") rawDepth = model.width - (pl.x + pl.width) - wall - 0.4;
    else if (side === "front") rawDepth = pl.y - wall - 0.4;
    else rawDepth = model.depth - (pl.y + pl.depth) - wall - 0.4;
  } else {
    const isX = side === "left" || side === "right";
    const halfSpan = isX
      ? Math.max(Math.abs(pl.y - R), Math.abs(pl.y + pl.depth - R))
      : Math.max(Math.abs(pl.x - R), Math.abs(pl.x + pl.width - R));
    const maxHalf = halfSpan < innerR ? Math.sqrt(innerR * innerR - halfSpan * halfSpan) : 0;
    rawDepth = R - maxHalf - wall - 0.4;
  }
  return Math.max(2, Math.min(Math.round(R * 0.75 * 10) / 10, Math.round(rawDepth * 10) / 10));
}

/** Computes default `cylinderFlatSides` + `cylinderFlatDepth` for PCBs with ports in a round enclosure. */
export function computeAutoRoundFlat(
  pcbs: readonly PcbSpec[],
  multiLayout: MultiLayout,
  lidStyle: LidStyle,
  wallThickness: number,
): { sides: WallSide[]; depth: number } | null {
  if (lidStyle === "thread" || pcbs.length === 0) return null;
  const sides = [...new Set(pcbs.flatMap((p) => (p.ports ?? []).map((pt) => pt.wall)))];
  if (sides.length === 0) return null;
  const roundProp = buildRoundFlatProposal([...pcbs], multiLayout, lidStyle, undefined, wallThickness);
  const pl = roundProp.placements[0];
  const depth = pl ? suggestCylinderFlatDepth(roundProp.model, pl, sides[0]!) : 4;
  return { sides, depth };
}

/** Generates an `EnclosureProposal` (3D model + PCB placements) from board specs and user form/lid/wall settings. */
export function buildEnclosureConfig(
  pcbs: PcbSpec[],
  form: BoxForm,
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts?: { size: ScrewSize; count: 2 | 4 | 6 },
  thicknessOpts?: {
    wall?: number;
    floor?: number;
    lid?: number;
    reinforced?: boolean;
    reinforcedExterior?: boolean;
    wallFlutes?: boolean;
    wallPattern?: WallPattern;
    wallVentPattern?: VentPattern;
    lidVentPattern?: VentPattern;
    baseChamfer?: boolean;
    baseChamferSize?: number;
    lidChamfer?: boolean;
    lidChamferSize?: number;
    lidFlutes?: boolean;
    lidBorder?: boolean;
    lidBorderMode?: "emboss" | "engrave";
    lidRibs?: boolean;
    lidPattern?: WallPattern;
    feet?: boolean;
    feetHeight?: number;
    feetCount?: number;
    feetDiameter?: number;
    feetLinked?: boolean;
    stackable?: boolean;
    domedLid?: boolean;
    magnetClosure?: boolean;
    magnetSize?: MagnetSize;
    handles?: boolean;
    handleStyle?: HandleStyle;
    handlePlacement?: HandlePlacement;
    handleLinked?: boolean;
    handleWidth?: number;
    handleHeight?: number;
    lidPryNotch?: boolean;
    dividers?: boolean;
    dividerDir?: DividerDirection;
    dividerCount?: number;
    dividerThickness?: number;
    slideLockScrew?: boolean;
    slideOuter?: boolean;
    slideStyle?: SlideStyle;
    slideThumbNotch?: boolean;
    snapLatches?: boolean;
    hingeCount?: 1 | 2 | 3;
    hingeStyle?: HingeStyle;
    hingePinDiameter?: number;
    hingeLatch?: boolean;
    hingeLatchStyle?: HingeLatchStyle;
    hingeLatchEdge?: HingeLatchEdge;
    hingeStop?: boolean;
    hingeStopAngle?: number;
    clamshellScrews?: boolean;
    swivelMode?: SwivelMode;
    screwsInverted?: boolean;
    heatSetInserts?: boolean;
    cornerStyle?: CornerStyle;
    cornerSize?: number;
    cylinderFlatSides?: readonly WallSide[];
    cylinderFlatDepth?: number;
    customWidth?: number;
    customDepth?: number;
    customHeight?: number;
    keyholeMounts?: boolean;
    dinRailClip?: boolean;
    dinRailSize?: 15 | 35;
    dinClipWidth?: number;
    mountingTabs?: boolean;
    mountingTabScrewSize?: ScrewSize;
    mountingTabPlacement?: MountingTabPlacement;
    mountingTabCount?: 2 | 4;
    mountingTabLinked?: boolean;
    gasketGroove?: boolean;
    verticalMount?: boolean;
    slopedFace?: boolean;
    slopeAngleDeg?: number;
  },
): EnclosureProposal {
  const slopedFace = form === "box" && Boolean(thicknessOpts?.slopedFace);
  const gasketGroove = Boolean(thicknessOpts?.gasketGroove) && !slopedFace;
  const opts: ResolvedConfigOpts = {
    wallT: Math.max(gasketGroove ? 3 : 1.2, thicknessOpts?.wall ?? 2),
    floorT: thicknessOpts?.floor !== undefined ? Math.max(1.2, thicknessOpts.floor) : undefined,
    lidT: Math.max(1.2, thicknessOpts?.lid ?? 2.4),
    reinforced: Boolean(thicknessOpts?.reinforced),
    reinforcedExterior: Boolean(thicknessOpts?.reinforcedExterior),
    wallFlutes: Boolean(thicknessOpts?.wallFlutes),
    wallPattern: thicknessOpts?.wallPattern ?? "flutes",
    wallVentPattern: thicknessOpts?.wallVentPattern ?? "slots",
    lidVentPattern: thicknessOpts?.lidVentPattern ?? "slots",
    baseChamfer: Boolean(thicknessOpts?.baseChamfer),
    baseChamferSize: thicknessOpts?.baseChamferSize ?? 0.6,
    lidChamfer: Boolean(thicknessOpts?.lidChamfer),
    lidChamferSize: thicknessOpts?.lidChamferSize ?? 0.6,
    lidFlutes: Boolean(thicknessOpts?.lidFlutes),
    lidBorder: Boolean(thicknessOpts?.lidBorder),
    lidBorderMode: thicknessOpts?.lidBorderMode ?? "emboss",
    lidRibs: Boolean(thicknessOpts?.lidRibs),
    lidPattern: thicknessOpts?.lidPattern ?? "flutes",
    feet: Boolean(thicknessOpts?.feet),
    feetHeight: thicknessOpts?.feetHeight ?? 4,
    feetCount: thicknessOpts?.feetCount ?? 4,
    feetDiameter: thicknessOpts?.feetDiameter ?? 10,
    feetLinked: thicknessOpts?.feetLinked === undefined ? true : Boolean(thicknessOpts.feetLinked),
    stackable: Boolean(thicknessOpts?.stackable),
    domedLid: Boolean(thicknessOpts?.domedLid),
    magnetClosure: Boolean(thicknessOpts?.magnetClosure),
    magnetSize: thicknessOpts?.magnetSize === "8x3" ? "8x3" : "6x2",
    handles: Boolean(thicknessOpts?.handles),
    handleStyle: thicknessOpts?.handleStyle ?? "side",
    handlePlacement: thicknessOpts?.handlePlacement,
    handleLinked: thicknessOpts?.handleLinked === undefined ? true : Boolean(thicknessOpts.handleLinked),
    handleWidth: thicknessOpts?.handleWidth,
    handleHeight: thicknessOpts?.handleHeight,
    lidPryNotch: Boolean(thicknessOpts?.lidPryNotch),
    dividers: Boolean(thicknessOpts?.dividers),
    dividerDir: thicknessOpts?.dividerDir ?? "vertical",
    dividerCount: thicknessOpts?.dividerCount ?? 3,
    dividerThickness: thicknessOpts?.dividerThickness ?? 1.5,
    slideLockScrew: Boolean(thicknessOpts?.slideLockScrew),
    slideOuter: Boolean(thicknessOpts?.slideOuter),
    slideStyle: thicknessOpts?.slideStyle ?? (thicknessOpts?.slideOuter ? "outer" : "inner"),
    slideThumbNotch: Boolean(thicknessOpts?.slideThumbNotch),
    snapLatches: Boolean(thicknessOpts?.snapLatches),
    hingeCount: thicknessOpts?.hingeCount === 2 ? 2 : thicknessOpts?.hingeCount === 3 ? 3 : 1,
    hingeStyle: thicknessOpts?.hingeStyle === "pin" ? "pin" : thicknessOpts?.hingeStyle === "clip" ? "clip" : "snap",
    hingePinDiameter:
      typeof thicknessOpts?.hingePinDiameter === "number" && Number.isFinite(thicknessOpts.hingePinDiameter)
        ? Math.max(1.0, Math.min(4.0, thicknessOpts.hingePinDiameter))
        : 1.75,
    hingeLatch: Boolean(thicknessOpts?.hingeLatch),
    hingeLatchStyle: thicknessOpts?.hingeLatchStyle === "pocket" ? "pocket" : "tab",
    hingeLatchEdge:
      thicknessOpts?.hingeLatchEdge === "square"
        ? "square"
        : thicknessOpts?.hingeLatchEdge === "chamfer"
          ? "chamfer"
          : "rounded",
    hingeStop: Boolean(thicknessOpts?.hingeStop),
    hingeStopAngle:
      typeof thicknessOpts?.hingeStopAngle === "number" && Number.isFinite(thicknessOpts.hingeStopAngle)
        ? Math.max(85, Math.min(145, thicknessOpts.hingeStopAngle))
        : 95,
    clamshellScrews: Boolean(thicknessOpts?.clamshellScrews),
    swivelMode: thicknessOpts?.swivelMode ?? "screw",
    screwsInverted: Boolean(thicknessOpts?.screwsInverted),
    heatSetInserts: Boolean(thicknessOpts?.heatSetInserts),
    cornerStyle: thicknessOpts?.cornerStyle ?? "rounded",
    cornerSize: thicknessOpts?.cornerSize,
    cylinderFlatSides: thicknessOpts?.cylinderFlatSides,
    cylinderFlatDepth: thicknessOpts?.cylinderFlatDepth,
    customWidth: thicknessOpts?.customWidth,
    customDepth: thicknessOpts?.customDepth,
    customHeight: thicknessOpts?.customHeight,
    keyholeMounts: Boolean(thicknessOpts?.keyholeMounts),
    dinRailClip: Boolean(thicknessOpts?.dinRailClip),
    dinRailSize: thicknessOpts?.dinRailSize ?? 35,
    dinClipWidth: thicknessOpts?.dinClipWidth ?? 20,
    mountingTabs: thicknessOpts?.mountingTabs,
    mountingTabScrewSize: thicknessOpts?.mountingTabScrewSize ?? "M4",
    mountingTabPlacement: thicknessOpts?.mountingTabPlacement ?? "sides",
    mountingTabCount: thicknessOpts?.mountingTabCount ?? 2,
    mountingTabLinked: thicknessOpts?.mountingTabLinked === undefined ? true : Boolean(thicknessOpts.mountingTabLinked),
    gasketGroove,
    verticalMount: Boolean(thicknessOpts?.verticalMount) && !slopedFace,
    slopedFace,
    slopeAngleDeg: thicknessOpts?.slopeAngleDeg ?? 20,
  };

  if (pcbs.length === 0) return buildFreeBoxConfig(form, lid, screwOpts, opts);
  if (form === "round") {
    let prop = applyEnclosureModifiers(buildRoundFlatProposal(pcbs, layout, lid, screwOpts, opts.wallT), opts);
    if (opts.cylinderFlatSides?.length && prop.placements.length === 1 && !pcbs[0]?.manualPos) {
      const pl = prop.placements[0]!;
      const R = prop.model.width / 2;
      const wall = prop.model.wallThickness;
      const flatD = opts.cylinderFlatDepth ?? 4;
      const innerR = Math.max(2, R - wall - 0.4);
      const halfY = Math.max(Math.abs(pl.y - R), Math.abs(pl.y + pl.depth - R));
      const maxHalfX = halfY < innerR ? Math.sqrt(innerR * innerR - halfY * halfY) : 0;
      let dx = 0;
      if (opts.cylinderFlatSides.includes("left")) {
        dx = Math.max(wall + flatD + 0.4, R - maxHalfX) - pl.x;
      } else if (opts.cylinderFlatSides.includes("right")) {
        dx = Math.min(prop.model.width - wall - flatD - 0.4, R + maxHalfX) - pl.width - pl.x;
      }
      const nx = pl.x + dx;
      const halfX = Math.max(Math.abs(nx - R), Math.abs(nx + pl.width - R));
      const maxHalfY = halfX < innerR ? Math.sqrt(innerR * innerR - halfX * halfX) : 0;
      let dy = 0;
      if (opts.cylinderFlatSides.includes("front")) {
        dy = Math.max(wall + flatD + 0.4, R - maxHalfY) - pl.y;
      } else if (opts.cylinderFlatSides.includes("back")) {
        dy = Math.min(prop.model.depth - wall - flatD - 0.4, R + maxHalfY) - pl.depth - pl.y;
      }
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        const shifted = shiftModelAndPlacements(
          prop.model,
          prop.placements,
          Math.round(dx * 10) / 10,
          Math.round(dy * 10) / 10,
          0,
          0,
        );
        prop = { ...prop, model: shifted.model, placements: shifted.placements };
      }
    }
    return prop;
  }

  if (slopedFace) {
    const consoleLid: LidStyle = lid === "open" ? "open" : "snap";
    const rectCfg = buildEnclosureConfig(pcbs, "box", layout, consoleLid, screwOpts, {
      ...thicknessOpts,
      gasketGroove: false,
      verticalMount: false,
      slopedFace: false,
    });
    return { ...rectCfg, model: { ...rectCfg.model, slopeAngleDeg: 20 } };
  }

  if (form === "box" && opts.dinRailClip && !opts.slopedFace) {
    const rectCfg = buildEnclosureConfig(pcbs, "box", layout, lid, screwOpts, {
      ...thicknessOpts,
      dinRailClip: false,
      verticalMount: false,
    });
    const minDinD = opts.dinRailSize === 15 ? 30 : 44;
    let dinModel: EnclosureModel = {
      ...rectCfg.model,
      dinRailClip: true,
      dinRailSize: opts.dinRailSize ?? 35,
      dinClipWidth: opts.dinClipWidth ?? 20,
    };
    let dinPlacements = rectCfg.placements;
    if (dinModel.depth < minDinD) {
      const extraD = minDinD - dinModel.depth;
      const shifted = shiftModelAndPlacements(
        dinModel,
        dinPlacements,
        0,
        Math.round((extraD / 2) * 10) / 10,
        0,
        extraD,
      );
      dinModel = { ...shifted.model, dinRailClip: true };
      dinPlacements = shifted.placements;
    }
    return { placements: dinPlacements, model: dinModel };
  }

  if (opts.verticalMount) return buildTowerConfig(pcbs, layout, lid, screwOpts, opts);

  const hasRealPorts = pcbs.some((p) => p.ports && p.ports.length > 0);
  const tightMargin = hasRealPorts ? 1 : 3;
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;

  if (lid === "screws") {
    return applyEnclosureModifiers(
      buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT),
      opts,
    );
  }

  const base = makeProposal(pcbs, effectiveLayout, {
    marginX: tightMargin,
    marginY: tightMargin,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness: opts.wallT,
  });

  if (lid === "slide")
    return applyEnclosureModifiers(applySlideClosure(base, opts.lidT, opts.slideLockScrew, screwOpts?.size), opts);
  if (lid === "hinge" || lid === "swivel" || lid === "thread") {
    return applyEnclosureModifiers({ ...base, model: { ...base.model, lidClosure: lid } }, opts);
  }
  if (lid === "clamshell") {
    if (opts.clamshellScrews) {
      const screwed = buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT);
      return applyEnclosureModifiers(
        {
          placements: screwed.placements,
          model: { ...screwed.model, lidClosure: "clamshell", clamshellScrews: true },
        },
        opts,
      );
    }
    return applyEnclosureModifiers(
      {
        placements: base.placements,
        model: { ...base.model, lidClosure: "clamshell" },
      },
      opts,
    );
  }
  if (lid === "open") {
    return applyEnclosureModifiers(
      {
        placements: base.placements,
        model: { ...base.model, lidClosure: "open" },
      },
      opts,
    );
  }
  return applyEnclosureModifiers(base, opts);
}
