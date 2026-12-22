import { clamp, r1 } from "../math";
import type { EnclosureModel } from "../enclosure/enclosure";
import type { ResolvedConfigOpts } from "./pcbLayout";
import type { BoxForm, EnclosureProposal } from "./pcbTransform";

export type BuildThicknessOpts = Partial<Omit<ResolvedConfigOpts, "wallT" | "floorT" | "lidT">> & {
  wall?: number;
  floor?: number;
  lid?: number;
};

function resolveHingeStyle(raw: BuildThicknessOpts["hingeStyle"]): ResolvedConfigOpts["hingeStyle"] {
  if (raw === "pin" || raw === "clip") return raw;
  return "snap";
}

function resolveHingeLatchEdge(raw: BuildThicknessOpts["hingeLatchEdge"]): ResolvedConfigOpts["hingeLatchEdge"] {
  if (raw === "square" || raw === "chamfer") return raw;
  return "rounded";
}

function resolveClampedOpt(val: number | undefined, min: number, max: number, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? clamp(val, min, max) : fallback;
}

function resolveShellOptDefaults(form: BoxForm, raw?: BuildThicknessOpts) {
  const slopedFace = form === "box" && Boolean(raw?.slopedFace);
  const gasketGroove = Boolean(raw?.gasketGroove) && !slopedFace;
  return {
    wallT: Math.max(gasketGroove ? 3 : 1.2, raw?.wall ?? 2),
    floorT: raw?.floor !== undefined ? Math.max(1.2, raw.floor) : undefined,
    lidT: Math.max(1.2, raw?.lid ?? 2.4),
    reinforced: Boolean(raw?.reinforced),
    reinforcedExterior: Boolean(raw?.reinforcedExterior),
    wallFlutes: Boolean(raw?.wallFlutes),
    wallPattern: raw?.wallPattern ?? "flutes",
    wallVentPattern: raw?.wallVentPattern ?? "slots",
    lidVentPattern: raw?.lidVentPattern ?? "slots",
    baseChamfer: Boolean(raw?.baseChamfer),
    baseChamferSize: raw?.baseChamferSize ?? 0.6,
    cornerStyle: raw?.cornerStyle ?? "rounded",
    cornerSize: raw?.cornerSize,
    cylinderFlatSides: raw?.cylinderFlatSides,
    cylinderFlatDepth: raw?.cylinderFlatDepth,
    customWidth: raw?.customWidth,
    customDepth: raw?.customDepth,
    customHeight: raw?.customHeight,
    enclosureWidth: raw?.enclosureWidth,
    enclosureDepth: raw?.enclosureDepth,
    gasketGroove,
    verticalMount: Boolean(raw?.verticalMount) && !slopedFace,
    slopedFace,
    slopeAngleDeg: raw?.slopeAngleDeg ?? 20,
  };
}

function resolveLidOptDefaults(raw?: BuildThicknessOpts) {
  return {
    lidChamfer: Boolean(raw?.lidChamfer),
    lidChamferSize: raw?.lidChamferSize ?? 0.6,
    lidFlutes: Boolean(raw?.lidFlutes),
    lidBorder: Boolean(raw?.lidBorder),
    lidBorderMode: raw?.lidBorderMode ?? "emboss",
    lidRibs: Boolean(raw?.lidRibs),
    lidPattern: raw?.lidPattern ?? "flutes",
    lidPryNotch: Boolean(raw?.lidPryNotch),
    domedLid: Boolean(raw?.domedLid),
    magnetClosure: Boolean(raw?.magnetClosure),
    magnetSize: (raw?.magnetSize === "8x3" ? "8x3" : "6x2") as "6x2" | "8x3",
    slideLockScrew: Boolean(raw?.slideLockScrew),
    slideOuter: Boolean(raw?.slideOuter),
    slideStyle: raw?.slideStyle ?? (raw?.slideOuter ? "outer" : "inner"),
    slideThumbNotch: Boolean(raw?.slideThumbNotch),
    snapLatches: Boolean(raw?.snapLatches),
    clamshellScrews: Boolean(raw?.clamshellScrews),
    swivelMode: raw?.swivelMode ?? "screw",
    screwsInverted: Boolean(raw?.screwsInverted),
    heatSetInserts: Boolean(raw?.heatSetInserts),
  };
}

function resolveHingeOptDefaults(raw?: BuildThicknessOpts) {
  return {
    hingeCount: (raw?.hingeCount === 2 ? 2 : raw?.hingeCount === 3 ? 3 : 1) as 1 | 2 | 3,
    hingeStyle: resolveHingeStyle(raw?.hingeStyle),
    hingePinDiameter: resolveClampedOpt(raw?.hingePinDiameter, 1.0, 4.0, 1.75),
    hingeLatch: Boolean(raw?.hingeLatch),
    hingeLatchStyle: (raw?.hingeLatchStyle === "pocket" ? "pocket" : "tab") as "tab" | "pocket",
    hingeLatchEdge: resolveHingeLatchEdge(raw?.hingeLatchEdge),
    hingeStop: Boolean(raw?.hingeStop),
    hingeStopAngle: resolveClampedOpt(raw?.hingeStopAngle, 85, 145, 95),
  };
}

function resolveMountOptDefaults(raw?: BuildThicknessOpts) {
  return {
    feet: Boolean(raw?.feet),
    feetHeight: raw?.feetHeight ?? 4,
    feetCount: raw?.feetCount ?? 4,
    feetDiameter: raw?.feetDiameter ?? 10,
    feetLinked: raw?.feetLinked === undefined ? true : Boolean(raw.feetLinked),
    stackable: Boolean(raw?.stackable),
    handles: Boolean(raw?.handles),
    handleStyle: raw?.handleStyle ?? "side",
    handlePlacement: raw?.handlePlacement,
    handleLinked: raw?.handleLinked === undefined ? true : Boolean(raw.handleLinked),
    handleWidth: raw?.handleWidth,
    handleHeight: raw?.handleHeight,
    dividers: Boolean(raw?.dividers),
    dividerDir: raw?.dividerDir ?? "vertical",
    dividerCount: raw?.dividerCount ?? 3,
    dividerThickness: raw?.dividerThickness ?? 1.5,
    keyholeMounts: Boolean(raw?.keyholeMounts),
    dinRailClip: Boolean(raw?.dinRailClip),
    dinRailSize: raw?.dinRailSize ?? 35,
    dinClipWidth: raw?.dinClipWidth ?? 20,
    mountingTabs: raw?.mountingTabs,
    mountingTabScrewSize: raw?.mountingTabScrewSize ?? "M4",
    mountingTabPlacement: raw?.mountingTabPlacement ?? "sides",
    mountingTabCount: raw?.mountingTabCount ?? 2,
    mountingTabLinked: raw?.mountingTabLinked === undefined ? true : Boolean(raw.mountingTabLinked),
  };
}

export function resolveConfigOpts(form: BoxForm, raw?: BuildThicknessOpts): ResolvedConfigOpts {
  return {
    ...resolveShellOptDefaults(form, raw),
    ...resolveLidOptDefaults(raw),
    ...resolveHingeOptDefaults(raw),
    ...resolveMountOptDefaults(raw),
  };
}

function resolveProfileCorners(
  model: EnclosureModel,
  opts: ResolvedConfigOpts,
): Pick<EnclosureModel, "profileShape" | "cornerRadius"> {
  if (model.profileShape === "cylinder") {
    return { profileShape: model.profileShape, cornerRadius: model.cornerRadius ?? 3 };
  }
  const hasSize = Boolean(opts.cornerSize && opts.cornerSize > 0);
  if (opts.cornerStyle === "square") return { profileShape: "rounded", cornerRadius: 0 };
  if (opts.cornerStyle === "chamfer") return { profileShape: "octagon", cornerRadius: hasSize ? opts.cornerSize! : 6 };
  return { profileShape: "rounded", cornerRadius: hasSize ? opts.cornerSize! : 3 };
}

function resolveLidSurfaceMods(opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  return {
    lidThickness: opts.lidT,
    lidChamfer: opts.lidChamfer || undefined,
    lidChamferSize: opts.lidChamfer ? opts.lidChamferSize : undefined,
    lidFlutes: opts.lidFlutes || undefined,
    lidBorder: opts.lidBorder || undefined,
    lidBorderMode: opts.lidBorder ? opts.lidBorderMode : undefined,
    lidRibs: opts.lidRibs || undefined,
    lidPattern: opts.lidFlutes ? opts.lidPattern : undefined,
    lidPryNotch: opts.lidPryNotch || undefined,
    domedLid: opts.domedLid || undefined,
    magnetClosure: opts.magnetClosure || undefined,
    magnetSize: opts.magnetClosure ? opts.magnetSize : undefined,
  };
}

function resolveLidClosureMods(model: EnclosureModel, opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  const c = model.lidClosure;
  const hasScrews = c === "screws" || (c === "clamshell" && model.clamshellScrews);
  const isSlide = c === "slide";
  const isHinge = c === "hinge";
  const hasLatch = isHinge && opts.hingeLatch;
  return {
    screwsInverted: hasScrews && opts.screwsInverted ? true : undefined,
    slideOuter: isSlide && opts.slideStyle === "outer" ? true : undefined,
    slideStyle: isSlide ? opts.slideStyle : undefined,
    slideThumbNotch: isSlide && opts.slideThumbNotch ? true : undefined,
    snapLatches: c === "snap" && opts.snapLatches ? true : undefined,
    hingeCount: isHinge ? opts.hingeCount : undefined,
    hingeStyle: isHinge && opts.hingeStyle !== "snap" ? opts.hingeStyle : undefined,
    hingePinDiameter: isHinge && opts.hingeStyle === "pin" ? opts.hingePinDiameter : undefined,
    hingeLatch: hasLatch ? true : undefined,
    hingeLatchStyle: hasLatch && opts.hingeLatchStyle === "pocket" ? "pocket" : undefined,
    hingeLatchEdge: hasLatch && opts.hingeLatchEdge !== "rounded" ? opts.hingeLatchEdge : undefined,
    hingeStop: isHinge && opts.hingeStop ? true : undefined,
    hingeStopAngle: isHinge && opts.hingeStop ? opts.hingeStopAngle : undefined,
    swivelMode: c === "swivel" ? opts.swivelMode : undefined,
  };
}

function resolveLidModifiers(model: EnclosureModel, opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  return { ...resolveLidSurfaceMods(opts), ...resolveLidClosureMods(model, opts) };
}

function resolveFeetAndHandleMods(opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  return {
    feet: opts.feet || undefined,
    feetHeight: opts.feet ? opts.feetHeight : undefined,
    feetCount: opts.feet ? opts.feetCount : undefined,
    feetDiameter: opts.feet ? opts.feetDiameter : undefined,
    feetLinked: opts.feet && opts.feetLinked === false ? false : undefined,
    stackable: opts.stackable || undefined,
    handles: opts.handles || undefined,
    handleStyle: opts.handles ? opts.handleStyle : undefined,
    handlePlacement: opts.handles ? opts.handlePlacement : undefined,
    handleLinked: opts.handles && !opts.handleLinked ? false : undefined,
    handleWidth: opts.handles ? opts.handleWidth : undefined,
    handleHeight: opts.handles ? opts.handleHeight : undefined,
  };
}

function resolveShellModifiers(p: EnclosureProposal, opts: ResolvedConfigOpts): Partial<EnclosureModel> {
  const model = p.model;
  const hasTabs = Boolean(model.mountingTabs || opts.mountingTabs);
  return {
    cylinderFlatSides: opts.cylinderFlatSides?.length ? opts.cylinderFlatSides : undefined,
    cylinderFlatDepth: opts.cylinderFlatDepth,
    floorThickness: opts.floorT ?? model.floorThickness,
    heatSetInserts: opts.heatSetInserts || undefined,
    reinforced: opts.reinforced || undefined,
    reinforcedExterior: opts.reinforced && opts.reinforcedExterior ? true : undefined,
    wallFlutes: opts.wallFlutes || undefined,
    wallPattern: opts.wallFlutes ? opts.wallPattern : undefined,
    wallVentPattern: opts.wallVentPattern,
    lidVentPattern: opts.lidVentPattern,
    baseChamfer: opts.baseChamfer || undefined,
    baseChamferSize: opts.baseChamfer ? opts.baseChamferSize : undefined,
    ...resolveFeetAndHandleMods(opts),
    dividers: opts.dividers || undefined,
    dividerDir: opts.dividers ? opts.dividerDir : undefined,
    dividerCount: opts.dividers ? opts.dividerCount : undefined,
    dividerThickness: opts.dividers ? opts.dividerThickness : undefined,
    mountingTabScrewSize: hasTabs ? opts.mountingTabScrewSize : undefined,
    mountingTabPlacement: hasTabs ? opts.mountingTabPlacement : undefined,
    mountingTabCount: hasTabs ? opts.mountingTabCount : undefined,
    mountingTabLinked: hasTabs && opts.mountingTabLinked === false ? false : undefined,
    slopeAngleDeg: model.slopeAngleDeg !== undefined ? opts.slopeAngleDeg : undefined,
    keyholeMounts: opts.keyholeMounts || undefined,
    gasketGroove: opts.gasketGroove || undefined,
    pcbZones:
      opts.reinforced && p.placements.length > 0
        ? p.placements.map((pl) => ({ x: pl.x, y: pl.y, width: pl.width, depth: pl.depth }))
        : undefined,
  };
}

function shiftFeatureForFootprint(
  f: EnclosureModel["features"][number],
  dx: number,
  dy: number,
): EnclosureModel["features"][number] {
  if (f.kind === "wall-cutout") {
    const delta = f.wall === "front" || f.wall === "back" ? dx : dy;
    return delta === 0 ? f : { ...f, pos: r1(f.pos + delta) };
  }
  if (
    f.kind === "hole" ||
    f.kind === "cutout" ||
    f.kind === "standoff" ||
    f.kind === "lid-cutout" ||
    f.kind === "lid-button"
  ) {
    return { ...f, x: r1(f.x + dx), y: r1(f.y + dy) };
  }
  return f;
}

function applyMinFootprintOverride(p: EnclosureProposal, opts: ResolvedConfigOpts): EnclosureProposal {
  if (p.placements.length === 0) return p;
  const isRound = p.model.profileShape === "cylinder";
  const reqW = opts.enclosureWidth && opts.enclosureWidth > 0 ? r1(opts.enclosureWidth) : p.model.width;
  const reqD = isRound
    ? reqW
    : opts.enclosureDepth && opts.enclosureDepth > 0
      ? r1(opts.enclosureDepth)
      : p.model.depth;
  const width = Math.max(p.model.width, reqW);
  const depth = Math.max(p.model.depth, reqD);
  const dx = r1((width - p.model.width) / 2);
  const dy = r1((depth - p.model.depth) / 2);
  if (dx === 0 && dy === 0) return p;
  return {
    ...p,
    placements: p.placements.map((pl) => ({ ...pl, x: r1(pl.x + dx), y: r1(pl.y + dy) })),
    model: {
      ...p.model,
      width,
      depth,
      features: p.model.features.map((f) => shiftFeatureForFootprint(f, dx, dy)),
      pcbCradles: p.model.pcbCradles?.map((c) => ({ ...c, x: r1(c.x + dx), y: r1(c.y + dy) })),
      shelfLedges: p.model.shelfLedges?.map((l) => {
        const delta = l.wall === "front" || l.wall === "back" ? dx : dy;
        return delta === 0 ? l : { ...l, spanStart: r1(l.spanStart + delta), spanEnd: r1(l.spanEnd + delta) };
      }),
    },
  };
}

export function applyEnclosureModifiers(p: EnclosureProposal, opts: ResolvedConfigOpts): EnclosureProposal {
  const expanded = applyMinFootprintOverride(p, opts);
  const isStacked =
    expanded.placements.length > 1 && new Set(expanded.placements.map((pl) => Math.round((pl.z ?? 0) * 10))).size > 1;
  const rawHeight =
    opts.customHeight && opts.customHeight > 0 ? Math.max(12, r1(opts.customHeight)) : expanded.model.height;
  // Never let a saved customHeight shrink a multi-tier stacked enclosure below its PCBs, shelf ledges, or slide groove
  const height = isStacked ? Math.max(rawHeight, expanded.model.height) : rawHeight;
  return {
    ...expanded,
    model: {
      ...expanded.model,
      height,
      ...resolveProfileCorners(expanded.model, opts),
      ...resolveShellModifiers(expanded, opts),
      ...resolveLidModifiers(expanded.model, opts),
    },
  };
}
