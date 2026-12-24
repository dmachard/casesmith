import { findSmartScrewPositions } from "./pcbScrewPositions";
export { adjustLayoutForLidClosure, findSmartScrewPositions } from "./pcbScrewPositions";

import {
  type EnclosureFeature,
  type EnclosureModel,
  type PcbCornerCradle,
  type WallShelfLedge,
} from "../enclosure/enclosure";
import {
  clampPcbPosition,
  getPcbThickness,
  type EnclosureProposal,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
} from "./pcbTransform";

function isInsideAnyLowerPcb(x: number, y: number, z: number, placements: PcbPlacement[]): boolean {
  for (const other of placements) {
    if (other.vertical) continue;
    const oz = other.z ?? 7;
    if (oz >= z - 0.5) continue;
    // 4 mm clearance around the lower PCB so the Ø6 mm standoff touches neither the board nor its components
    if (x >= other.x - 4 && x <= other.x + other.width + 4 && y >= other.y - 4 && y <= other.y + other.depth + 4) {
      return true;
    }
  }
  return false;
}

function collectPcbStandoffs(
  pl: PcbPlacement,
  spec: PcbSpec | undefined,
  placements: PcbPlacement[],
  plZ: number,
  hPost: number,
  nextId: () => string,
): EnclosureFeature[] {
  const features: EnclosureFeature[] = [];
  if (spec?.holes && spec.holes.length > 0) {
    for (const h of spec.holes) {
      const hx = Math.round((pl.x + h.x) * 10) / 10;
      const hy = Math.round((pl.y + h.y) * 10) / 10;
      if (isInsideAnyLowerPcb(hx, hy, plZ, placements)) continue;
      const bore = Math.round(Math.max(1.8, Math.min(4.0, h.diameter - 0.4)) * 10) / 10;
      features.push({
        id: nextId(),
        kind: "standoff",
        x: hx,
        y: hy,
        outerDiameter: Math.round(Math.max(5.5, bore + 3.0) * 10) / 10,
        holeDiameter: bore,
        height: hPost,
      });
    }
    return features;
  }
  const inset = spec?.holeInset ?? 3;
  if (inset <= 0 || pl.width < inset * 2 + 4 || pl.depth < inset * 2 + 4) return features;
  const corners: [number, number][] = [
    [pl.x + inset, pl.y + inset],
    [pl.x + pl.width - inset, pl.y + inset],
    [pl.x + inset, pl.y + pl.depth - inset],
    [pl.x + pl.width - inset, pl.y + pl.depth - inset],
  ];
  for (const [cx, cy] of corners) {
    const rx = Math.round(cx * 10) / 10;
    const ry = Math.round(cy * 10) / 10;
    if (isInsideAnyLowerPcb(rx, ry, plZ, placements)) continue;
    features.push({ id: nextId(), kind: "standoff", x: rx, y: ry, outerDiameter: 6, holeDiameter: 2.8, height: hPost });
  }
  return features;
}

function buildStandoffs(placements: PcbPlacement[], pcbs: PcbSpec[], standoffH: number, floor = 2): EnclosureFeature[] {
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  const features: EnclosureFeature[] = [];
  let idx = 1;
  for (const pl of placements) {
    if (pl.vertical) continue;
    const plZ = pl.z ?? floor + standoffH;
    const hPost = Math.max(2, Math.round((plZ - floor) * 10) / 10);
    features.push(
      ...collectPcbStandoffs(pl, byId.get(pl.pcbId), placements, plZ, hPost, () => `st_${pl.pcbId}_${idx++}`),
    );
  }
  return features;
}

function buildUpperShelfLedges(
  placements: PcbPlacement[],
  width: number,
  depth: number,
  wall: number,
  floor: number,
  standoffH: number,
): WallShelfLedge[] {
  const ledges: WallShelfLedge[] = [];
  for (const pl of placements) {
    if (pl.vertical) continue;
    const plZ = pl.z ?? floor + standoffH;
    if (plZ <= floor + standoffH + 1) continue;
    // Add a 3.2 mm wall support ledge on each wall supporting the upper PCB
    if (pl.x <= wall + 3) {
      ledges.push({ wall: "left", spanStart: pl.y + 2, spanEnd: pl.y + pl.depth - 2, zTop: plZ, depth: 3.2 });
    }
    if (pl.x + pl.width >= width - wall - 3) {
      ledges.push({ wall: "right", spanStart: pl.y + 2, spanEnd: pl.y + pl.depth - 2, zTop: plZ, depth: 3.2 });
    }
    if (pl.y <= wall + 3) {
      ledges.push({ wall: "front", spanStart: pl.x + 2, spanEnd: pl.x + pl.width - 2, zTop: plZ, depth: 3.2 });
    }
    if (pl.y + pl.depth >= depth - wall - 3) {
      ledges.push({ wall: "back", spanStart: pl.x + 2, spanEnd: pl.x + pl.width - 2, zTop: plZ, depth: 3.2 });
    }
  }
  return ledges;
}

/** Extra clearance beyond `clampPcbPosition`'s 0.5 mm wall pad so cradle rims (gap 0.25 + rimT 1.6 = 1.85 mm) stay outside walls. */
export const CRADLE_WALL_EXTRA = 1.4;

/** Returns true when a PCB uses corner cradles instead of mounting holes/standoffs. */
export function usesCornerCradle(
  spec: { readonly holes?: readonly unknown[]; readonly holeInset: number } | undefined,
): boolean {
  return Boolean(spec) && !(spec!.holes && spec!.holes.length > 0) && !(spec!.holeInset > 0);
}

function buildHolelessCradles(
  placements: PcbPlacement[],
  pcbs: PcbSpec[],
  floor: number,
  standoffH: number,
): PcbCornerCradle[] {
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  const cradles: PcbCornerCradle[] = [];
  for (const pl of placements) {
    if (pl.vertical) continue;
    const plZ = pl.z ?? floor + standoffH;
    if (plZ > floor + standoffH + 1) continue;
    const spec = byId.get(pl.pcbId);
    const hasHoles = Boolean(spec?.holes && spec.holes.length > 0) || Boolean(spec && spec.holeInset > 0);
    if (!hasHoles) {
      cradles.push({ x: pl.x, y: pl.y, width: pl.width, depth: pl.depth, z: plZ });
    }
  }
  return cradles;
}

function orderPcbsForPacking(pcbs: PcbSpec[]): PcbSpec[] {
  // Place auto-positioned PCBs first, then freeform ones (prevents rotating a freeform PCB from shifting its neighbors)
  return [...pcbs.filter((p) => !p.manualPos), ...pcbs.filter((p) => Boolean(p.manualPos))];
}

function packStackLayout(
  pcbs: PcbSpec[],
  wall: number,
  floor: number,
  standoffH: number,
  opts: { marginX: number; marginY: number },
): { placements: PcbPlacement[]; zCursor: number } {
  const placements: PcbPlacement[] = [];
  let zCursor = floor + standoffH;
  for (const pcb of orderPcbsForPacking(pcbs)) {
    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: wall + opts.marginX,
      y: wall + opts.marginY,
      z: zCursor,
      width: pcb.width,
      depth: pcb.depth,
    });
    zCursor += pcb.height + 5;
  }
  return { placements, zCursor };
}

function fitsPlanarEnvelope(
  cx: number,
  cy: number,
  w: number,
  d: number,
  minX: number,
  minY: number,
  envMaxX: number,
  envMaxY: number,
  gap: number,
  placements: PcbPlacement[],
): boolean {
  if (cx < minX || cy < minY || cx + w > envMaxX + 1e-6 || cy + d > envMaxY + 1e-6) return false;
  return placements.every(
    (p) =>
      cx + w + gap <= p.x + 1e-6 ||
      p.x + p.width + gap <= cx + 1e-6 ||
      cy + d + gap <= p.y + 1e-6 ||
      p.y + p.depth + gap <= cy + 1e-6,
  );
}

function packPlanarLayout(
  pcbs: PcbSpec[],
  layout: "row" | "col",
  wall: number,
  floor: number,
  standoffH: number,
  opts: { marginX: number; marginY: number; gap: number },
): { placements: PcbPlacement[]; cursor: number; maxCross: number; maxPcbH: number } {
  const isRow = layout === "row";
  const minX = wall + opts.marginX;
  const minY = wall + opts.marginY;
  const maxCross = Math.max(0, ...pcbs.map((p) => (isRow ? p.depth : p.width)));
  const placements: PcbPlacement[] = [];
  let cursor = wall + (isRow ? opts.marginX : opts.marginY);
  let maxPcbH = 0;

  for (const pcb of orderPcbsForPacking(pcbs)) {
    maxPcbH = Math.max(maxPcbH, pcb.height);
    const mainSize = isRow ? pcb.width : pcb.depth;
    const blockedByPort = (pcb.ports ?? []).some((u) => (isRow ? u.wall === "front" : u.wall === "left"));
    let placed: { x: number; y: number } | null = null;
    if (!blockedByPort && placements.length > 0) {
      const envMaxX = isRow ? cursor - opts.gap : minX + maxCross;
      const envMaxY = isRow ? minY + maxCross : cursor - opts.gap;
      const candidates = placements
        .flatMap((p) => [
          { x: p.x + p.width + opts.gap, y: p.y },
          { x: p.x, y: p.y + p.depth + opts.gap },
        ])
        .sort((a, b) => (isRow ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
      placed =
        candidates.find((c) =>
          fitsPlanarEnvelope(c.x, c.y, pcb.width, pcb.depth, minX, minY, envMaxX, envMaxY, opts.gap, placements),
        ) ?? null;
    }
    const px = placed ? placed.x : isRow ? cursor : minX;
    const py = placed ? placed.y : isRow ? minY : cursor;
    if (!placed) cursor += mainSize + opts.gap;
    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: Math.round(px * 10) / 10,
      y: Math.round(py * 10) / 10,
      z: floor + standoffH,
      width: pcb.width,
      depth: pcb.depth,
    });
  }
  return { placements, cursor, maxCross, maxPcbH };
}

function applyMinFootprintPadding(
  width: number,
  depth: number,
  pcbs: PcbSpec[],
  placements: PcbPlacement[],
  opts: { marginX: number; marginY: number; extraWiringX: number; minWidth?: number; minDepth?: number },
): { width: number; depth: number } {
  const baseW = width;
  const baseD = depth;
  const hasCradle = pcbs.some((p) => usesCornerCradle(p));
  const minSideClearance = hasCradle ? 0.5 + CRADLE_WALL_EXTRA : 0.5;
  const minFitW = Math.max(
    20,
    Math.round((baseW - 2 * opts.marginX - opts.extraWiringX + 2 * minSideClearance) * 10) / 10,
  );
  const minFitD = Math.max(20, Math.round((baseD - 2 * opts.marginY + 2 * minSideClearance) * 10) / 10);
  const nextW = opts.minWidth && opts.minWidth > 0 ? Math.max(minFitW, Math.round(opts.minWidth * 10) / 10) : width;
  const nextD = opts.minDepth && opts.minDepth > 0 ? Math.max(minFitD, Math.round(opts.minDepth * 10) / 10) : depth;
  const expandDx = Math.round(((nextW - baseW) / 2) * 10) / 10;
  const expandDy = Math.round(((nextD - baseD) / 2) * 10) / 10;
  if (expandDx !== 0 || expandDy !== 0) {
    for (const pl of placements) {
      pl.x = Math.round((pl.x + expandDx) * 10) / 10;
      pl.y = Math.round((pl.y + expandDy) * 10) / 10;
    }
  }
  return { width: nextW, depth: nextD };
}

function applyManualPcbPositions(
  placements: PcbPlacement[],
  byId: Map<string, PcbSpec>,
  width: number,
  depth: number,
  wall: number,
  floor: number,
  standoffH: number,
): void {
  for (const pl of placements) {
    const spec = byId.get(pl.pcbId);
    const pos = spec?.manualPos;
    if (!pos) continue;
    const plZ = pl.z ?? floor + standoffH;
    const others = placements.filter((o) => o !== pl && Math.abs((o.z ?? floor + standoffH) - plZ) < 1);
    const effectiveWall = !pl.vertical && usesCornerCradle(spec) ? wall + CRADLE_WALL_EXTRA : wall;
    const clamped = clampPcbPosition(pos.x, pos.y, pl.width, pl.depth, width, depth, effectiveWall, "rounded", others, {
      x: pl.x,
      y: pl.y,
    });
    pl.x = clamped.x;
    pl.y = clamped.y;
  }
}

function portTouchesWall(
  wallSide: NonNullable<PcbSpec["ports"]>[number]["wall"],
  pl: PcbPlacement,
  width: number,
  depth: number,
  wall: number,
  opts: { marginX: number; marginY: number; extraWiringX: number },
): boolean {
  if (wallSide === "left") return pl.x <= wall + opts.marginX + 2;
  if (wallSide === "right") return pl.x + pl.width >= width - wall - opts.marginX - opts.extraWiringX - 2;
  if (wallSide === "front") return pl.y <= wall + opts.marginY + 2;
  return pl.y + pl.depth >= depth - wall - opts.marginY - 2;
}

function collectProposalPorts(
  placements: PcbPlacement[],
  byId: Map<string, PcbSpec>,
  width: number,
  depth: number,
  wall: number,
  floor: number,
  standoffH: number,
  opts: { marginX: number; marginY: number; extraWiringX: number },
): EnclosureFeature[] {
  const out: EnclosureFeature[] = [];
  let portIdx = 1;
  let hasCustomPorts = false;
  for (const pl of placements) {
    const spec = byId.get(pl.pcbId);
    if (!spec?.ports) continue;
    hasCustomPorts = true;
    const pcbTopZ = (pl.z ?? floor + standoffH) + getPcbThickness(spec);
    for (const u of spec.ports) {
      if (!portTouchesWall(u.wall, pl, width, depth, wall, opts)) continue;
      const pos =
        u.wall === "front" || u.wall === "back"
          ? Math.round((pl.x + u.pos) * 10) / 10
          : Math.round((pl.y + u.pos) * 10) / 10;
      out.push({
        id: `port_${pl.pcbId}_${portIdx++}`,
        kind: "wall-cutout",
        wall: u.wall,
        pos,
        z: Math.round((pcbTopZ + u.centerAbovePcb) * 10) / 10,
        width: u.width,
        height: u.height,
        shape: u.shape,
      });
    }
  }
  if (!hasCustomPorts && placements.length > 0) {
    const first = placements[0];
    const pcbTopZ = (first.z ?? floor + standoffH) + getPcbThickness(byId.get(first.pcbId));
    out.push({
      id: `usb_${first.pcbId}`,
      kind: "wall-cutout",
      wall: "left",
      pos: Math.round((first.y + first.depth / 2) * 10) / 10,
      z: Math.round((pcbTopZ + 1.6) * 10) / 10,
      width: 11.5,
      height: 5.2,
      shape: "slot",
    });
  }
  return out;
}

function collectProposalButtons(
  placements: PcbPlacement[],
  byId: Map<string, PcbSpec>,
  floor: number,
  standoffH: number,
): EnclosureFeature[] {
  const out: EnclosureFeature[] = [];
  for (const pl of placements) {
    if (pl.vertical) continue;
    const spec = byId.get(pl.pcbId);
    if (!spec?.buttons || spec.buttons.length === 0) continue;
    const plZ = pl.z ?? floor + standoffH;
    const pcbTopZ = plZ + getPcbThickness(spec);
    for (let i = 0; i < spec.buttons.length; i++) {
      const b = spec.buttons[i];
      const bx = Math.round((pl.x + b.x) * 10) / 10;
      const by = Math.round((pl.y + b.y) * 10) / 10;
      const bw = b.capDiameter;
      const bh = b.shape === "rect" ? (b.capHeight ?? b.capDiameter) : b.capDiameter;
      const obstructed = placements.some((other) => {
        if (other === pl || other.vertical) return false;
        if ((other.z ?? floor + standoffH) <= plZ + 0.5) return false;
        return (
          bx + bw / 2 > other.x - 1 &&
          bx - bw / 2 < other.x + other.width + 1 &&
          by + bh / 2 > other.y - 1 &&
          by - bh / 2 < other.y + other.depth + 1
        );
      });
      if (obstructed) continue;
      out.push({
        id: `lid_btn_${pl.pcbId}_${i + 1}`,
        kind: "lid-button",
        x: bx,
        y: by,
        shape: b.shape,
        width: bw,
        height: bh,
        contactZ: Math.round((pcbTopZ + b.actuatorHeight) * 10) / 10,
      });
    }
  }
  return out;
}

function packProposalEnvelope(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  wall: number,
  floor: number,
  standoffH: number,
  topClearance: number,
  opts: { marginX: number; marginY: number; gap: number; extraWiringX: number; extraHeight: number },
): { placements: PcbPlacement[]; rawW: number; rawD: number; height: number } {
  if (layout === "stack") {
    const stacked = packStackLayout(pcbs, wall, floor, standoffH, opts);
    return {
      placements: stacked.placements,
      rawW: Math.ceil(Math.max(...pcbs.map((p) => p.width)) + 2 * (opts.marginX + wall) + opts.extraWiringX),
      rawD: Math.ceil(Math.max(...pcbs.map((p) => p.depth)) + 2 * (opts.marginY + wall)),
      height: Math.ceil(stacked.zCursor - 5 + topClearance + opts.extraHeight),
    };
  }
  const planar = packPlanarLayout(pcbs, layout, wall, floor, standoffH, opts);
  const isRow = layout === "row";
  const totalMain = planar.cursor - opts.gap + (isRow ? opts.marginX : opts.marginY) + wall;
  const totalCross = planar.maxCross + 2 * ((isRow ? opts.marginY : opts.marginX) + wall);
  return {
    placements: planar.placements,
    rawW: Math.ceil((isRow ? totalMain : totalCross) + opts.extraWiringX),
    rawD: Math.ceil(isRow ? totalCross : totalMain),
    height: Math.ceil(floor + standoffH + planar.maxPcbH + topClearance + opts.extraHeight),
  };
}

/** Packs one or more PCBs according to `layout` (`row`, `col`, `stack`) and synthesizes standoffs, cradles, and port cutouts. */
export function makeProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  opts: {
    marginX: number;
    marginY: number;
    gap: number;
    extraWiringX: number;
    extraHeight: number;
    screws?: boolean;
    wallThickness?: number;
    minWidth?: number;
    minDepth?: number;
  },
): EnclosureProposal {
  const wall = Math.max(1.2, opts.wallThickness ?? 2);
  const floor = wall;
  const standoffH = 5;
  const topClearance = 3;

  const packed = packProposalEnvelope(pcbs, layout, wall, floor, standoffH, topClearance, opts);
  const { placements } = packed;
  let height = packed.height;
  const { width, depth } = applyMinFootprintPadding(packed.rawW, packed.rawD, pcbs, placements, opts);
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  applyManualPcbPositions(placements, byId, width, depth, wall, floor, standoffH);

  const features = [
    ...buildStandoffs(placements, pcbs, standoffH, floor),
    ...collectProposalPorts(placements, byId, width, depth, wall, floor, standoffH, opts),
    ...collectProposalButtons(placements, byId, floor, standoffH),
  ];
  const maxContactZ = features.reduce(
    (max, f) => (f.kind === "lid-button" ? Math.max(max, f.contactZ) : max),
    -Infinity,
  );
  if (Number.isFinite(maxContactZ)) {
    height = Math.max(height, Math.ceil(maxContactZ + 5.5 + opts.extraHeight));
  }

  const shelfLedges = layout === "stack" ? buildUpperShelfLedges(placements, width, depth, wall, floor, standoffH) : [];
  const pcbCradles = buildHolelessCradles(placements, pcbs, floor, standoffH);
  const useScrews = opts.screws ?? (opts.marginX >= 6 || opts.marginY >= 6);
  const builtModel: EnclosureModel = {
    width,
    depth,
    height,
    hollow: true,
    wallThickness: wall,
    floorThickness: floor,
    cornerRadius: useScrews ? 4 : 3,
    lidClosure: useScrews ? "screws" : "snap",
    shelfLedges: shelfLedges.length > 0 ? shelfLedges : undefined,
    pcbCradles: pcbCradles.length > 0 ? pcbCradles : undefined,
    features,
  };
  if (useScrews) {
    const smart = findSmartScrewPositions(builtModel, placements);
    if (smart.length === 4) builtModel.screwPositions = smart;
  }
  return { placements, model: builtModel };
}
