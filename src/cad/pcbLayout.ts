import {
  getScrewSpec,
  getSlideEntryWall,
  getSlideLockScrewPos,
  type EnclosureModel,
  type ScrewSize,
} from "./enclosure";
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
import { buildCylinderProposal, buildTowerProposal } from "./pcbVerticalProposals";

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

export function generateEnclosureProposals(pcbs: PcbSpec[], layout: MultiLayout = "col"): EnclosureProposal[] {
  if (pcbs.length === 0) return [];
  const hasRealPorts = pcbs.some((p) => p.ports && p.ports.length > 0);
  const tightMargin = hasRealPorts ? 1 : 3;
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;

  const base = makeProposal("snap", "Emboîté", "Compact, zéro vis, prises au ras", pcbs, effectiveLayout, {
    marginX: tightMargin,
    marginY: tightMargin,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
  });

  const slide: EnclosureProposal = {
    id: "slide",
    title: "Coulissant (glissière)",
    description: "Couvercle sur rail, zéro vis, prises au ras",
    placements: structuredClone(base.placements),
    // +3 mm height so the underside of the sliding lid (height - 3.9) clears the tallest components by ~2 mm
    model: { ...structuredClone(base.model), height: base.model.height + 3, lidClosure: "slide" },
  };

  const screwBase =
    pcbs.length > 1 && effectiveLayout !== "stack"
      ? makeProposal("screws_base", "4 vis M3", "", pcbs, effectiveLayout, {
          marginX: tightMargin,
          marginY: tightMargin,
          gap: 12, // 12 mm gap between PCBs to fit an M3 post (Ø6 mm) while keeping ports flush against the walls
          extraWiringX: 0,
          extraHeight: 0,
          screws: false,
        })
      : base;
  const screwAdj = adjustLayoutForLidClosure(
    structuredClone(screwBase.model),
    structuredClone(screwBase.placements),
    "screws",
    null,
  );
  const screws: EnclosureProposal = {
    id: "screws",
    title: "4 vis M3",
    description: "Colonnes M3 auto-placées, prises au ras",
    placements: screwAdj.placements,
    model: screwAdj.model,
  };

  const clamshell: EnclosureProposal = {
    id: "clamshell",
    title: "2 demi-coques",
    description: "Ouvert en U, insertion facile USB-C",
    placements: structuredClone(base.placements),
    model: { ...structuredClone(base.model), lidClosure: "clamshell" },
  };

  const cylinder = buildCylinderProposal(pcbs);
  const tower = buildTowerProposal(pcbs);

  const open: EnclosureProposal = {
    id: "open",
    title: "Sans couvercle",
    description: "Boîtier complet sans couvercle",
    placements: structuredClone(base.placements),
    model: { ...structuredClone(base.model), lidClosure: "open" },
  };

  return [base, slide, screws, clamshell, tower, cylinder, open];
}

interface ResolvedConfigOpts {
  wallT: number;
  lidT: number;
  reinforced: boolean;
  slideLockScrew: boolean;
  cornerStyle: CornerStyle;
  cornerSize?: number;
  customWidth?: number;
  customDepth?: number;
  customHeight?: number;
  keyholeMounts: boolean;
  gasketGroove: boolean;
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
  const height =
    opts.customHeight && opts.customHeight > 0 ? Math.max(12, Math.round(opts.customHeight * 10) / 10) : p.model.height;
  return {
    ...p,
    model: {
      ...p.model,
      height,
      profileShape,
      cornerRadius,
      lidThickness: opts.lidT,
      reinforced: opts.reinforced || undefined,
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
  const depth = form === "din" ? Math.max(44, rawDepth) : rawDepth;
  const height = Math.max(12, Math.round((opts.customHeight ?? 35) * 10) / 10);
  const effLid: LidStyle =
    form === "console"
      ? lid === "open"
        ? "open"
        : "snap"
      : isRound && (lid === "slide" || lid === "clamshell")
        ? "snap"
        : form === "tower" && lid === "clamshell"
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
    floorThickness: Math.max(2, opts.wallT),
    cornerRadius: isRound ? width / 2 : 3,
    profileShape: isRound ? "cylinder" : "rounded",
    lidClosure: effLid,
    screwSize: effLid === "screws" || (effLid === "slide" && opts.slideLockScrew) ? screwSize : undefined,
    screwCount: effLid === "screws" ? screwCount : undefined,
    slideLockScrew: effLid === "slide" && opts.slideLockScrew ? true : undefined,
    slopeAngleDeg: form === "console" ? 20 : undefined,
    dinRailClip: form === "din" ? true : undefined,
    features: [],
  };
  return applyEnclosureModifiers(
    {
      id: `free_${form}_${effLid}`,
      title: "Boîtier libre",
      description: `${width}×${depth}×${height} mm`,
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
    return applyEnclosureModifiers({ ...tower, id: "tower_open", model: { ...tower.model, lidClosure: "open" } }, opts);
  }
  if (lid === "slide") {
    return applyEnclosureModifiers(
      {
        ...tower,
        id: "tower_slide",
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
        ...tower,
        id: "tower_screws",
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
  const base = makeProposal("screws_base", "Vis", "", pcbs, effectiveLayout, {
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
    id: "screws",
    title: `${count} vis ${size}`,
    description: `Colonnes ${size} auto-placées`,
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
    ...base,
    id: "slide",
    title: "Coulissant (glissière)",
    description: "Couvercle sur rail, zéro vis, prises au ras",
    placements: slidePlacements,
    model: slideModel,
  };
}

export function buildEnclosureConfig(
  pcbs: PcbSpec[],
  form: BoxForm,
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts?: { size: ScrewSize; count: 2 | 4 | 6 },
  thicknessOpts?: {
    wall?: number;
    lid?: number;
    reinforced?: boolean;
    slideLockScrew?: boolean;
    cornerStyle?: CornerStyle;
    cornerSize?: number;
    customWidth?: number;
    customDepth?: number;
    customHeight?: number;
    keyholeMounts?: boolean;
    gasketGroove?: boolean;
  },
): EnclosureProposal {
  const gasketGroove = Boolean(thicknessOpts?.gasketGroove) && form !== "console";
  const opts: ResolvedConfigOpts = {
    wallT: Math.max(gasketGroove ? 3 : 1.2, thicknessOpts?.wall ?? 2),
    lidT: Math.max(1.2, thicknessOpts?.lid ?? 2.4),
    reinforced: Boolean(thicknessOpts?.reinforced),
    slideLockScrew: Boolean(thicknessOpts?.slideLockScrew),
    cornerStyle: thicknessOpts?.cornerStyle ?? "rounded",
    cornerSize: thicknessOpts?.cornerSize,
    customWidth: thicknessOpts?.customWidth,
    customDepth: thicknessOpts?.customDepth,
    customHeight: thicknessOpts?.customHeight,
    keyholeMounts: Boolean(thicknessOpts?.keyholeMounts),
    gasketGroove,
  };

  if (pcbs.length === 0) return buildFreeBoxConfig(form, lid, screwOpts, opts);
  if (form === "round")
    return applyEnclosureModifiers(buildRoundFlatProposal(pcbs, layout, lid, screwOpts, opts.wallT), opts);

  if (form === "console") {
    const consoleLid: LidStyle = lid === "open" ? "open" : "snap";
    const rectCfg = buildEnclosureConfig(pcbs, "box", layout, consoleLid, screwOpts, {
      ...thicknessOpts,
      gasketGroove: false,
    });
    return { ...rectCfg, id: "console", title: "Pupitre incliné", model: { ...rectCfg.model, slopeAngleDeg: 20 } };
  }

  if (form === "din") {
    const rectCfg = buildEnclosureConfig(pcbs, "box", layout, lid, screwOpts, thicknessOpts);
    const minDinD = 44;
    let dinModel: EnclosureModel = { ...rectCfg.model, dinRailClip: true };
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
    return { ...rectCfg, id: "din", title: "Rail DIN 35 mm", placements: dinPlacements, model: dinModel };
  }

  if (form === "tower") return buildTowerConfig(pcbs, layout, lid, screwOpts, opts);

  const hasRealPorts = pcbs.some((p) => p.ports && p.ports.length > 0);
  const tightMargin = hasRealPorts ? 1 : 3;
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;

  if (lid === "screws") {
    return applyEnclosureModifiers(
      buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT),
      opts,
    );
  }

  const base = makeProposal("snap", "Emboîté", "Compact, zéro vis, prises au ras", pcbs, effectiveLayout, {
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
  if (lid === "clamshell") {
    return applyEnclosureModifiers(
      {
        ...base,
        id: "clamshell",
        title: "2 demi-coques",
        description: "S'ouvre en 2 coques, accès complet",
        model: { ...base.model, lidClosure: "clamshell" },
      },
      opts,
    );
  }
  if (lid === "open") {
    return applyEnclosureModifiers(
      {
        ...base,
        id: "open",
        title: "Sans couvercle",
        description: "Boîtier complet sans couvercle",
        model: { ...base.model, lidClosure: "open" },
      },
      opts,
    );
  }
  return applyEnclosureModifiers(base, opts);
}
