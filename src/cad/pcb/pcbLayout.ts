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
import { clamp, r1 } from "../math";
import { applyEnclosureModifiers, resolveConfigOpts, type BuildThicknessOpts } from "./pcbConfigModifiers";
import { buildRoundFlatProposal } from "./pcbFlatProposals";
import { makeProposal } from "./pcbMountHelpers";
import { adjustLayoutForLidClosure, findSmartScrewPositions } from "./pcbScrewPositions";
import {
  DEFAULT_PCB_THICKNESS_MM,
  clampPcbPosition,
  flipPcbSpecX,
  getPcbThickness,
  rotatePcbSpec90,
  shiftModelAndPlacements,
  type BoxForm,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
} from "./pcbTransform";
import { buildTowerProposal } from "./pcbVerticalProposals";

export {
  DEFAULT_PCB_THICKNESS_MM,
  adjustLayoutForLidClosure,
  clampPcbPosition,
  findSmartScrewPositions,
  flipPcbSpecX,
  getPcbThickness,
  rotatePcbSpec90,
  type BoxForm,
  type CornerStyle,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
};

export interface ResolvedConfigOpts {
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
  lidButtonSleeves?: boolean;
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
  enclosureWidth?: number;
  enclosureDepth?: number;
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

function resolveFreeBoxLid(form: BoxForm, lid: LidStyle, isSloped: boolean): LidStyle {
  if (isSloped) return lid === "open" ? "open" : "snap";
  const isRound = form === "round";
  if (isRound && (lid === "slide" || lid === "hinge")) return "snap";
  if (!isRound && lid === "thread") return "snap";
  return lid;
}

function buildFreeBoxDinProps(form: BoxForm, opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  if (form !== "box" || !opts.dinRailClip) return {};
  return { dinRailClip: true, dinRailSize: opts.dinRailSize, dinClipWidth: opts.dinClipWidth };
}

function buildFreeBoxLidProps(
  effLid: EnclosureModel["lidClosure"],
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts,
): Partial<EnclosureModel> {
  const isClamshellScrews = effLid === "clamshell" && opts.clamshellScrews;
  const isSlideLock = effLid === "slide" && opts.slideLockScrew;
  const useScrews = effLid === "screws" || isClamshellScrews;
  return {
    lidClosure: effLid,
    screwSize: useScrews || isSlideLock ? (screwOpts?.size ?? "M3") : undefined,
    screwCount: useScrews ? (screwOpts?.count ?? 4) : undefined,
    slideLockScrew: isSlideLock || undefined,
    clamshellScrews: isClamshellScrews || undefined,
    swivelMode: effLid === "swivel" ? opts.swivelMode : undefined,
  };
}

function buildFreeBoxConfig(
  form: BoxForm,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts,
): EnclosureProposal {
  const isRound = form === "round";
  const width = Math.max(20, r1(opts.customWidth ?? 80));
  const rawDepth = isRound ? width : Math.max(20, r1(opts.customDepth ?? 60));
  const depth = form === "box" && opts.dinRailClip ? Math.max(44, rawDepth) : rawDepth;
  const height = Math.max(12, r1(opts.customHeight ?? 35));
  const isSloped = form === "box" && opts.slopedFace;
  const effLid = resolveFreeBoxLid(form, lid, isSloped);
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
    ...buildFreeBoxLidProps(effLid, screwOpts, opts),
    slopeAngleDeg: isSloped ? opts.slopeAngleDeg : undefined,
    ...buildFreeBoxDinProps(form, opts),
    features: [],
  };
  return applyEnclosureModifiers({ placements: [], model: freeModel }, opts);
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
    const padY = Math.ceil(getScrewSpec(size).bossRadius * 2 + 2);
    const shiftedModel: EnclosureModel = {
      ...tower.model,
      depth: tower.model.depth + 2 * padY,
      lidClosure: "screws",
      screwSize: size,
      screwCount: count,
      verticalGuides: tower.model.verticalGuides?.map((g) => ({ ...g, slotCenter: r1(g.slotCenter + padY) })),
      features: tower.model.features.map((f) => {
        if (f.kind === "wall-cutout" && (f.wall === "left" || f.wall === "right")) {
          return { ...f, pos: r1(f.pos + padY) };
        }
        if (f.kind === "lid-cutout" || f.kind === "cutout") {
          return { ...f, y: r1(f.y + padY) };
        }
        return f;
      }),
    };
    const shiftedPlacements = tower.placements.map((pl) => ({ ...pl, y: r1(pl.y + padY) }));
    return applyEnclosureModifiers({ placements: shiftedPlacements, model: shiftedModel }, opts);
  }
  return applyEnclosureModifiers(tower, opts);
}

function buildScrewsBoxConfig(
  pcbs: PcbSpec[],
  effectiveLayout: MultiLayout,
  tightMargin: number,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  wallT: number,
  minSize?: { width?: number; depth?: number },
): EnclosureProposal {
  const size = screwOpts?.size ?? "M3";
  const count = screwOpts?.count ?? 4;
  const screwGap = Math.ceil(getScrewSpec(size).bossRadius * 2 + 6);
  const base = makeProposal(pcbs, effectiveLayout, {
    marginX: tightMargin,
    marginY: tightMargin,
    gap: pcbs.length > 1 && effectiveLayout !== "stack" ? screwGap : 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness: wallT,
    minWidth: minSize?.width,
    minDepth: minSize?.depth,
  });
  const adj = adjustLayoutForLidClosure(
    { ...structuredClone(base.model), screwSize: size, screwCount: count },
    structuredClone(base.placements),
    "screws",
    null,
  );
  return { placements: adj.placements, model: adj.model };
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
  return { placements: slidePlacements, model: slideModel };
}

function shiftRoundProposalForFlats(
  prop: EnclosureProposal,
  pcbs: PcbSpec[],
  opts: ResolvedConfigOpts,
): EnclosureProposal {
  if (!opts.cylinderFlatSides?.length || prop.placements.length !== 1 || pcbs[0]?.manualPos) return prop;
  const pl = prop.placements[0]!;
  const R = prop.model.width / 2;
  const wall = prop.model.wallThickness;
  const flatD = opts.cylinderFlatDepth ?? 4;
  const innerR = Math.max(2, R - wall - 0.4);
  const halfY = Math.max(Math.abs(pl.y - R), Math.abs(pl.y + pl.depth - R));
  const maxHalfX = halfY < innerR ? Math.sqrt(innerR * innerR - halfY * halfY) : 0;
  let dx = 0;
  if (opts.cylinderFlatSides.includes("left")) dx = Math.max(wall + flatD + 0.4, R - maxHalfX) - pl.x;
  else if (opts.cylinderFlatSides.includes("right"))
    dx = Math.min(prop.model.width - wall - flatD - 0.4, R + maxHalfX) - pl.width - pl.x;
  const nx = pl.x + dx;
  const halfX = Math.max(Math.abs(nx - R), Math.abs(nx + pl.width - R));
  const maxHalfY = halfX < innerR ? Math.sqrt(innerR * innerR - halfX * halfX) : 0;
  let dy = 0;
  if (opts.cylinderFlatSides.includes("front")) dy = Math.max(wall + flatD + 0.4, R - maxHalfY) - pl.y;
  else if (opts.cylinderFlatSides.includes("back"))
    dy = Math.min(prop.model.depth - wall - flatD - 0.4, R + maxHalfY) - pl.depth - pl.y;
  if (Math.abs(dx) <= 0.05 && Math.abs(dy) <= 0.05) return prop;
  const shifted = shiftModelAndPlacements(prop.model, prop.placements, r1(dx), r1(dy), 0, 0);
  return { ...prop, model: shifted.model, placements: shifted.placements };
}

function buildDinBoxConfig(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  thicknessOpts: BuildThicknessOpts | undefined,
  opts: ResolvedConfigOpts,
): EnclosureProposal {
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
    const shifted = shiftModelAndPlacements(dinModel, dinPlacements, 0, r1(extraD / 2), 0, extraD);
    dinModel = { ...shifted.model, dinRailClip: true };
    dinPlacements = shifted.placements;
  }
  return { placements: dinPlacements, model: dinModel };
}

function buildRectBoxConfig(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts,
): EnclosureProposal {
  const hasRealPorts = pcbs.some((p) => p.ports && p.ports.length > 0);
  const tightMargin = hasRealPorts ? 1 : 3;
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;
  const minSize = { width: opts.enclosureWidth, depth: opts.enclosureDepth };
  if (lid === "screws") return buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT, minSize);
  if (lid === "clamshell" && opts.clamshellScrews) {
    const screwed = buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT, minSize);
    return {
      placements: screwed.placements,
      model: { ...screwed.model, lidClosure: "clamshell", clamshellScrews: true },
    };
  }
  const base = makeProposal(pcbs, effectiveLayout, {
    marginX: tightMargin,
    marginY: tightMargin,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness: opts.wallT,
    minWidth: minSize.width,
    minDepth: minSize.depth,
  });
  if (lid === "slide") return applySlideClosure(base, opts.lidT, opts.slideLockScrew, screwOpts?.size);
  if (lid === "hinge" || lid === "swivel" || lid === "thread" || lid === "clamshell" || lid === "open") {
    return { placements: base.placements, model: { ...base.model, lidClosure: lid } };
  }
  return base;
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
  return clamp(r1(rawDepth), 2, r1(R * 0.75));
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
  thicknessOpts?: BuildThicknessOpts,
): EnclosureProposal {
  const opts = resolveConfigOpts(form, thicknessOpts);
  if (pcbs.length === 0) return buildFreeBoxConfig(form, lid, screwOpts, opts);
  if (form === "round") {
    const prop = applyEnclosureModifiers(buildRoundFlatProposal(pcbs, layout, lid, screwOpts, opts.wallT), opts);
    return shiftRoundProposalForFlats(prop, pcbs, opts);
  }
  if (opts.slopedFace) {
    const consoleLid: LidStyle = lid === "open" ? "open" : "snap";
    const rectCfg = buildEnclosureConfig(pcbs, "box", layout, consoleLid, screwOpts, {
      ...thicknessOpts,
      gasketGroove: false,
      verticalMount: false,
      slopedFace: false,
    });
    return { ...rectCfg, model: { ...rectCfg.model, slopeAngleDeg: 20 } };
  }
  if (opts.dinRailClip) return buildDinBoxConfig(pcbs, layout, lid, screwOpts, thicknessOpts, opts);
  if (opts.verticalMount) return buildTowerConfig(pcbs, layout, lid, screwOpts, opts);
  return applyEnclosureModifiers(buildRectBoxConfig(pcbs, layout, lid, screwOpts, opts), opts);
}
