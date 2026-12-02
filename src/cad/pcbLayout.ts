import {
  getScrewSpec,
  getSlideEntryWall,
  getSlideLockScrewPos,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type PcbCornerCradle,
  type ScrewSize,
  type VerticalPcbGuide,
  type WallShelfLedge,
  type WallSide,
} from "./enclosure";
import type { EasyEdaHole, EasyEdaUsbPort } from "./easyeda";

export interface PcbSpec {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  holeInset: number;
  /** User rotation in 90° steps (0, 90, 180, 270) */
  rotationDeg?: number;
  /** Board flipped component-side down (horizontal mirror) */
  flippedFace?: boolean;
  holes?: EasyEdaHole[];
  ports?: EasyEdaUsbPort[];
  /** Cropped photo (data URL) mapped onto the top 3D face (breakout photo import) */
  photoDataUrl?: string;
  /** Freeform absolute position (mm) chosen by the user in 3D */
  manualPos?: { x: number; y: number };
}

/**
 * Clamps a PCB's (x, y) position inside the enclosure walls
 * and prevents overlap with other already-placed PCBs.
 */
export function clampPcbPosition(
  x: number,
  y: number,
  pcbW: number,
  pcbD: number,
  boxW: number,
  boxD: number,
  wall: number,
  profileShape: "rounded" | "cylinder" = "rounded",
  obstacles?: { x: number; y: number; width: number; depth: number }[],
  fallback?: { x: number; y: number },
  gap: number = 1.5
): { x: number; y: number } {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const pad = wall + 0.5;
  const minX = pad;
  const maxX = Math.max(minX, boxW - pad - pcbW);
  const minY = pad;
  const maxY = Math.max(minY, boxD - pad - pcbD);
  const clampBox = (ax: number, ay: number): [number, number] => {
    let bx = Math.max(minX, Math.min(maxX, ax));
    let by = Math.max(minY, Math.min(maxY, ay));
    if (profileShape === "cylinder") {
      const R = Math.min(boxW, boxD) / 2 - pad;
      const halfDiag = Math.hypot(pcbW / 2, pcbD / 2);
      const maxCenterR = Math.max(0, R - halfDiag);
      const dx = bx + pcbW / 2 - boxW / 2;
      const dy = by + pcbD / 2 - boxD / 2;
      const dist = Math.hypot(dx, dy);
      if (dist > maxCenterR && dist > 1e-6) {
        bx = boxW / 2 + (dx / dist) * maxCenterR - pcbW / 2;
        by = boxD / 2 + (dy / dist) * maxCenterR - pcbD / 2;
      }
    }
    return [bx, by];
  };

  let [cx, cy] = clampBox(x, y);
  if (!obstacles || obstacles.length === 0) {
    return { x: r1(cx), y: r1(cy) };
  }

  const hitsAny = (ax: number, ay: number) =>
    obstacles.some(
      (o) => ax < o.x + o.width + gap - 1e-4 && ax + pcbW + gap - 1e-4 > o.x && ay < o.y + o.depth + gap - 1e-4 && ay + pcbD + gap - 1e-4 > o.y
    );

  if (!hitsAny(cx, cy)) {
    return { x: r1(cx), y: r1(cy) };
  }

  // Find the position flush against a neighboring PCB edge closest to the cursor (smooth sliding)
  const candidates: [number, number][] = [];
  for (const o of obstacles) {
    const left = o.x - pcbW - gap;
    const right = o.x + o.width + gap;
    const below = o.y - pcbD - gap;
    const above = o.y + o.depth + gap;
    candidates.push(
      [left, cy],
      [right, cy],
      [cx, below],
      [cx, above],
      [left, below],
      [left, above],
      [right, below],
      [right, above]
    );
  }

  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (const [rawAx, rawAy] of candidates) {
    const [ax, ay] = clampBox(rawAx, rawAy);
    if (hitsAny(ax, ay)) continue;
    const d = Math.hypot(ax - cx, ay - cy);
    if (d < bestDist) {
      bestDist = d;
      best = [ax, ay];
    }
  }

  if (best) {
    return { x: r1(best[0]), y: r1(best[1]) };
  }
  if (fallback) {
    const [fx, fy] = clampBox(fallback.x, fallback.y);
    return { x: r1(fx), y: r1(fy) };
  }
  return { x: r1(cx), y: r1(cy) };
}

/**
 * Rotates a PCB by +90° (counter-clockwise): swaps W/D and rotates all its holes and ports.
 */
export function rotatePcbSpec90(pcb: PcbSpec): PcbSpec {
  const W = pcb.width;
  const D = pcb.depth;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const holes = pcb.holes?.map((h) => ({
    ...h,
    x: r1(D - h.y),
    y: r1(h.x),
  }));

  const ports = pcb.ports?.map((u) => {
    if (u.wall === "front") return { ...u, wall: "right" as WallSide, pos: r1(u.pos) };
    if (u.wall === "right") return { ...u, wall: "back" as WallSide, pos: r1(D - u.pos) };
    if (u.wall === "back") return { ...u, wall: "left" as WallSide, pos: r1(u.pos) };
    return { ...u, wall: "front" as WallSide, pos: r1(D - u.pos) };
  });

  const manualPos = pcb.manualPos
    ? {
        x: r1(pcb.manualPos.x + (W - D) / 2),
        y: r1(pcb.manualPos.y + (D - W) / 2),
      }
    : undefined;

  return {
    ...pcb,
    width: D,
    depth: W,
    rotationDeg: ((pcb.rotationDeg ?? 0) + 90) % 360,
    holes,
    ports,
    manualPos,
  };
}

/**
 * Flips a PCB face-over (left <-> right mirror): mirrors hole X coordinates and ports.
 * Preserves canonical form (flipX then rotationDeg) via F ∘ R^k = R^(-k) ∘ F.
 */
export function flipPcbSpecX(pcb: PcbSpec): PcbSpec {
  const W = pcb.width;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const holes = pcb.holes?.map((h) => ({
    ...h,
    x: r1(W - h.x),
  }));

  const ports = pcb.ports?.map((u) => {
    if (u.wall === "left") return { ...u, wall: "right" as WallSide };
    if (u.wall === "right") return { ...u, wall: "left" as WallSide };
    return { ...u, pos: r1(W - u.pos) };
  });

  return {
    ...pcb,
    rotationDeg: (360 - ((pcb.rotationDeg ?? 0) % 360)) % 360,
    flippedFace: !pcb.flippedFace,
    holes,
    ports,
  };
}

export type MultiLayout = "col" | "row" | "stack";
export type BoxForm = "box" | "round" | "din" | "console" | "tower";
export type CornerStyle = "rounded" | "chamfer" | "square";
export type LidStyle = "snap" | "slide" | "screws" | "clamshell" | "open";

export interface PcbPlacement {
  pcbId: string;
  name: string;
  x: number;
  y: number;
  z?: number;
  vertical?: boolean;
  cylinderVertical?: boolean;
  /** In vertical/cylinder mode: flips the PCB (top <-> bottom) to point ports upward */
  flipped?: boolean;
  width: number;
  depth: number;
}

export interface EnclosureProposal {
  id: string;
  title: string;
  description: string;
  model: EnclosureModel;
  placements: PcbPlacement[];
}

function isInsideAnyLowerPcb(x: number, y: number, z: number, placements: PcbPlacement[]): boolean {
  for (const other of placements) {
    if (other.vertical || other.cylinderVertical) continue;
    const oz = other.z ?? 7;
    if (oz >= z - 0.5) continue;
    // 4 mm clearance around the lower PCB so the Ø6 mm standoff touches neither the board nor its components
    if (x >= other.x - 4 && x <= other.x + other.width + 4 && y >= other.y - 4 && y <= other.y + other.depth + 4) {
      return true;
    }
  }
  return false;
}

function buildStandoffs(
  placements: PcbPlacement[],
  pcbs: PcbSpec[],
  standoffH: number,
  floor = 2
): EnclosureFeature[] {
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  const features: EnclosureFeature[] = [];
  let idx = 1;

  for (const pl of placements) {
    if (pl.vertical || pl.cylinderVertical) continue;
    const plZ = pl.z ?? floor + standoffH;
    const hPost = Math.max(2, Math.round((plZ - floor) * 10) / 10);
    const spec = byId.get(pl.pcbId);
    // If the PCB comes from EasyEDA with real holes, place standoffs directly beneath them (unless they would pass through a lower PCB)
    if (spec?.holes && spec.holes.length > 0) {
      for (const h of spec.holes) {
        const hx = Math.round((pl.x + h.x) * 10) / 10;
        const hy = Math.round((pl.y + h.y) * 10) / 10;
        if (isInsideAnyLowerPcb(hx, hy, plZ, placements)) continue;
        const bore = Math.round(Math.max(1.8, Math.min(4.0, h.diameter - 0.4)) * 10) / 10;
        features.push({
          id: `st_${pl.pcbId}_${idx++}`,
          kind: "standoff",
          x: hx,
          y: hy,
          outerDiameter: Math.round(Math.max(5.5, bore + 3.0) * 10) / 10,
          holeDiameter: bore,
          height: hPost,
        });
      }
      continue;
    }

    const inset = spec?.holeInset ?? 3;
    if (inset <= 0 || pl.width < inset * 2 + 4 || pl.depth < inset * 2 + 4) continue;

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
      features.push({
        id: `st_${pl.pcbId}_${idx++}`,
        kind: "standoff",
        x: rx,
        y: ry,
        outerDiameter: 6,
        holeDiameter: 2.8,
        height: hPost,
      });
    }
  }
  return features;
}

function buildUpperShelfLedges(
  placements: PcbPlacement[],
  width: number,
  depth: number,
  wall: number,
  floor: number,
  standoffH: number
): WallShelfLedge[] {
  const ledges: WallShelfLedge[] = [];
  for (const pl of placements) {
    if (pl.vertical || pl.cylinderVertical) continue;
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

function buildHolelessCradles(
  placements: PcbPlacement[],
  pcbs: PcbSpec[],
  floor: number,
  standoffH: number
): PcbCornerCradle[] {
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  const cradles: PcbCornerCradle[] = [];
  for (const pl of placements) {
    if (pl.vertical || pl.cylinderVertical) continue;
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

function makeProposal(
  id: string,
  title: string,
  description: string,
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
  }
): EnclosureProposal {
  const wall = Math.max(1.2, opts.wallThickness ?? 2);
  const floor = wall;
  const standoffH = 5;
  const topClearance = 3;

  const placements: PcbPlacement[] = [];
  let cursor = wall + (layout === "row" ? opts.marginX : opts.marginY);
  let maxCross = 0;
  let maxPcbH = 0;
  let zCursor = floor + standoffH;

  if (layout === "stack") {
    // Place auto-positioned PCBs first, then freeform ones (prevents rotating a freeform PCB from shifting its neighbors)
    const orderedPcbs = [...pcbs.filter((p) => !p.manualPos), ...pcbs.filter((p) => Boolean(p.manualPos))];
    for (const pcb of orderedPcbs) {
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
  } else {
    const isRow = layout === "row";
    const minX = wall + opts.marginX;
    const minY = wall + opts.marginY;
    maxCross = Math.max(0, ...pcbs.map((p) => (isRow ? p.depth : p.width)));

    const fitsInEnvelope = (cx: number, cy: number, w: number, d: number, envMaxX: number, envMaxY: number): boolean => {
      if (cx < minX || cy < minY || cx + w > envMaxX + 1e-6 || cy + d > envMaxY + 1e-6) return false;
      for (const p of placements) {
        const sep =
          cx + w + opts.gap <= p.x + 1e-6 ||
          p.x + p.width + opts.gap <= cx + 1e-6 ||
          cy + d + opts.gap <= p.y + 1e-6 ||
          p.y + p.depth + opts.gap <= cy + 1e-6;
        if (!sep) return false;
      }
      return true;
    };

    // Place auto-positioned PCBs first, then freeform ones (prevents rotating a freeform PCB from shifting its neighbors)
    const orderedPcbs = [...pcbs.filter((p) => !p.manualPos), ...pcbs.filter((p) => Boolean(p.manualPos))];
    for (const pcb of orderedPcbs) {
      maxPcbH = Math.max(maxPcbH, pcb.height);
      const mainSize = isRow ? pcb.width : pcb.depth;
      const blockedByPort = (pcb.ports ?? []).some((u) => (isRow ? u.wall === "front" : u.wall === "left"));

      let placed: { x: number; y: number } | null = null;
      if (!blockedByPort && placements.length > 0) {
        const currentMainEnd = cursor - opts.gap;
        const envMaxX = isRow ? currentMainEnd : minX + maxCross;
        const envMaxY = isRow ? minY + maxCross : currentMainEnd;
        const candidates: { x: number; y: number }[] = [];
        for (const p of placements) {
          candidates.push(
            { x: p.x + p.width + opts.gap, y: p.y },
            { x: p.x, y: p.y + p.depth + opts.gap }
          );
        }
        // Sort valid candidates to pack the existing bounding box as tightly as possible
        candidates.sort((a, b) => (isRow ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
        for (const c of candidates) {
          if (fitsInEnvelope(c.x, c.y, pcb.width, pcb.depth, envMaxX, envMaxY)) {
            placed = c;
            break;
          }
        }
      }

      let px: number;
      let py: number;
      if (placed) {
        px = placed.x;
        py = placed.y;
      } else {
        px = isRow ? cursor : minX;
        py = isRow ? minY : cursor;
        cursor += mainSize + opts.gap;
      }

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
  }

  let width: number;
  let depth: number;
  let height: number;
  if (layout === "stack") {
    const maxW = Math.max(...pcbs.map((p) => p.width));
    const maxD = Math.max(...pcbs.map((p) => p.depth));
    width = Math.ceil(maxW + 2 * (opts.marginX + wall) + opts.extraWiringX);
    depth = Math.ceil(maxD + 2 * (opts.marginY + wall));
    height = Math.ceil(zCursor - 5 + topClearance + opts.extraHeight);
  } else {
    const mainMargin = layout === "row" ? opts.marginX : opts.marginY;
    const crossMargin = layout === "row" ? opts.marginY : opts.marginX;
    const totalMain = cursor - opts.gap + mainMargin + wall;
    const totalCross = maxCross + 2 * (crossMargin + wall);
    width = Math.ceil((layout === "row" ? totalMain : totalCross) + opts.extraWiringX);
    depth = Math.ceil(layout === "row" ? totalCross : totalMain);
    height = Math.ceil(floor + standoffH + maxPcbH + topClearance + opts.extraHeight);
  }

  const byId = new Map(pcbs.map((p) => [p.id, p]));
  for (const pl of placements) {
    const pos = byId.get(pl.pcbId)?.manualPos;
    if (!pos) continue;
    const others = placements.filter((o) => o !== pl);
    const clamped = clampPcbPosition(
      pos.x,
      pos.y,
      pl.width,
      pl.depth,
      width,
      depth,
      wall,
      "rounded",
      others,
      { x: pl.x, y: pl.y }
    );
    pl.x = clamped.x;
    pl.y = clamped.y;
  }

  const features = buildStandoffs(placements, pcbs, standoffH, floor);
  let portIdx = 1;

  // Add EasyEDA-detected ports for each PCB if the port faces an outer wall
  let hasCustomPorts = false;
  for (const pl of placements) {
    const spec = byId.get(pl.pcbId);
    if (!spec?.ports || spec.ports.length === 0) continue;
    hasCustomPorts = true;
    const pcbTopZ = (pl.z ?? floor + standoffH) + 1.6;
    for (const u of spec.ports) {
      const touchesWall =
        (u.wall === "left" && pl.x <= wall + opts.marginX + 2) ||
        (u.wall === "right" && pl.x + pl.width >= width - wall - opts.marginX - opts.extraWiringX - 2) ||
        (u.wall === "front" && pl.y <= wall + opts.marginY + 2) ||
        (u.wall === "back" && pl.y + pl.depth >= depth - wall - opts.marginY - 2);
      if (!touchesWall) continue;
      const pos = u.wall === "front" || u.wall === "back" ? Math.round((pl.x + u.pos) * 10) / 10 : Math.round((pl.y + u.pos) * 10) / 10;
      features.push({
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

  // Fallback for generic manual PCBs without EasyEDA ports: 1 default USB-C on the 1st PCB
  if (!hasCustomPorts && placements.length > 0) {
    const first = placements[0];
    const pcbTopZ = (first.z ?? floor + standoffH) + 1.6;
    features.push({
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
  return {
    id,
    title,
    description,
    placements,
    model: builtModel,
  };
}

export interface BoxPadding {
  left: number;
  right: number;
  front: number;
  back: number;
}

function shiftModelAndPlacements(
  model: EnclosureModel,
  placements: PcbPlacement[],
  dx: number,
  dy: number,
  dw: number,
  dd: number
): { model: EnclosureModel; placements: PcbPlacement[] } {
  const nextModel: EnclosureModel = {
    ...model,
    width: Math.max(10, Math.round((model.width + dw) * 10) / 10),
    depth: Math.max(10, Math.round((model.depth + dd) * 10) / 10),
    pcbCradles: model.pcbCradles?.map((c) => ({
      ...c,
      x: Math.round((c.x + dx) * 10) / 10,
      y: Math.round((c.y + dy) * 10) / 10,
    })),
    features: model.features.map((f) => {
      if (f.kind === "wall-cutout") {
        const shift = f.wall === "front" || f.wall === "back" ? dx : dy;
        return { ...f, pos: Math.round((f.pos + shift) * 10) / 10 };
      }
      if (f.kind === "text") {
        const du = f.face === "left" || f.face === "right" ? dy : dx;
        const dv = f.face === "lid" ? dy : 0;
        return {
          ...f,
          u: Math.round((f.u + du) * 10) / 10,
          v: Math.round((f.v + dv) * 10) / 10,
        };
      }
      return {
        ...f,
        x: Math.round((f.x + dx) * 10) / 10,
        y: Math.round((f.y + dy) * 10) / 10,
      };
    }),
  };
  const nextPlacements = placements.map((pl) => ({
    ...pl,
    x: Math.round((pl.x + dx) * 10) / 10,
    y: Math.round((pl.y + dy) * 10) / 10,
  }));
  return { model: nextModel, placements: nextPlacements };
}

function isScrewSpotClear(
  sx: number,
  sy: number,
  model: EnclosureModel,
  placements: PcbPlacement[],
  chosen: [number, number][],
  bossRadius: number
): boolean {
  const minPcbDist = bossRadius + 2.2;
  for (const pl of placements) {
    const cx = Math.max(pl.x, Math.min(sx, pl.x + pl.width));
    const cy = Math.max(pl.y, Math.min(sy, pl.y + pl.depth));
    if (Math.hypot(sx - cx, sy - cy) < minPcbDist) return false;
  }
  const nearWall = model.wallThickness + bossRadius + 3.5;
  for (const f of model.features) {
    if (f.kind !== "wall-cutout") continue;
    const minPortDist = f.width / 2 + bossRadius + 1.5;
    if (f.wall === "left" && sx <= nearWall && Math.abs(sy - f.pos) < minPortDist) return false;
    if (f.wall === "right" && sx >= model.width - nearWall && Math.abs(sy - f.pos) < minPortDist) return false;
    if (f.wall === "front" && sy <= nearWall && Math.abs(sx - f.pos) < minPortDist) return false;
    if (f.wall === "back" && sy >= model.depth - nearWall && Math.abs(sx - f.pos) < minPortDist) return false;
  }
  for (const [ox, oy] of chosen) {
    if (Math.hypot(sx - ox, sy - oy) < 14) return false;
  }
  return true;
}

/**
 * Finds N positions (2, 4, or 6) for screw posts along the interior walls
 * while avoiding all PCBs and ports.
 */
export function findSmartScrewPositions(
  model: EnclosureModel,
  placements: PcbPlacement[],
  targetCount: 2 | 4 | 6 = model.screwCount ?? 4
): [number, number][] {
  const spec = getScrewSpec(model.screwSize);
  const inset = model.wallThickness + spec.bossRadius - 0.4;
  const maxX = model.width - inset;
  const maxY = model.depth - inset;
  if (maxX <= inset + 8 || maxY <= inset + 8) return [];

  const allCorners: { x: number; y: number; dx: number; dy: number }[] =
    targetCount === 2
      ? [
          { x: inset, y: inset, dx: 1, dy: 1 },
          { x: maxX, y: maxY, dx: -1, dy: -1 },
        ]
      : [
          { x: inset, y: inset, dx: 1, dy: 1 },
          { x: maxX, y: inset, dx: -1, dy: 1 },
          { x: inset, y: maxY, dx: 1, dy: -1 },
          { x: maxX, y: maxY, dx: -1, dy: -1 },
        ];

  const chosen: [number, number][] = [];
  for (const c of allCorners) {
    if (isScrewSpotClear(c.x, c.y, model, placements, chosen, spec.bossRadius)) {
      chosen.push([Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10]);
      continue;
    }
    let found: [number, number] | null = null;
    const maxStep = Math.max(model.width, model.depth);
    for (let step = 3; step <= maxStep && !found; step += 3) {
      const cand1X = c.x + c.dx * step;
      if (cand1X >= inset && cand1X <= maxX && isScrewSpotClear(cand1X, c.y, model, placements, chosen, spec.bossRadius)) {
        found = [Math.round(cand1X * 10) / 10, Math.round(c.y * 10) / 10];
        break;
      }
      const cand2Y = c.y + c.dy * step;
      if (cand2Y >= inset && cand2Y <= maxY && isScrewSpotClear(c.x, cand2Y, model, placements, chosen, spec.bossRadius)) {
        found = [Math.round(c.x * 10) / 10, Math.round(cand2Y * 10) / 10];
        break;
      }
    }
    if (found) chosen.push(found);
  }

  // Fill up to targetCount (2, 4, or 6) with the best free spots around the perimeter
  if (chosen.length < targetCount) {
    const candidates: [number, number][] = [];
    for (let x = inset; x <= maxX; x += 3) {
      candidates.push([Math.round(x * 10) / 10, Math.round(inset * 10) / 10]);
      candidates.push([Math.round(x * 10) / 10, Math.round(maxY * 10) / 10]);
    }
    for (let y = inset; y <= maxY; y += 3) {
      candidates.push([Math.round(inset * 10) / 10, Math.round(y * 10) / 10]);
      candidates.push([Math.round(maxX * 10) / 10, Math.round(y * 10) / 10]);
    }
    while (chosen.length < targetCount) {
      let best: [number, number] | null = null;
      let bestDist = -1;
      for (const [cx, cy] of candidates) {
        if (!isScrewSpotClear(cx, cy, model, placements, chosen, spec.bossRadius)) continue;
        const minD =
          chosen.length === 0
            ? Infinity
            : Math.min(...chosen.map(([ox, oy]) => Math.hypot(cx - ox, cy - oy)));
        if (minD > bestDist) {
          bestDist = minD;
          best = [cx, cy];
        }
      }
      if (!best) break;
      chosen.push(best);
    }
  }
  return chosen;
}

/**
 * Adapts the enclosure to the chosen lid closure style:
 * - "screws": places M3 posts in free zones without pushing ports away when possible,
 *   expanding only portless walls when needed.
 * - other modes ("snap", "slide", "clamshell", "open"): restores the original compact size.
 */
export function adjustLayoutForLidClosure(
  model: EnclosureModel,
  placements: PcbPlacement[],
  target: LidClosure,
  prevPad: BoxPadding | null = null
): { model: EnclosureModel; placements: PcbPlacement[]; appliedPad: BoxPadding | null } {
  if (target === "screws") {
    const targetCount = model.screwCount ?? 4;
    const spec = getScrewSpec(model.screwSize);
    if (placements.length === 0) {
      return { model: { ...model, lidClosure: "screws", screwPositions: undefined }, placements, appliedPad: prevPad };
    }

    // 1. First try fitting N posts cleanly inside the current enclosure (0 expansion)
    const direct = findSmartScrewPositions(model, placements, targetCount);
    if (direct.length === targetCount) {
      return {
        model: { ...model, lidClosure: "screws", screwPositions: direct },
        placements,
        appliedPad: prevPad,
      };
    }

    // 2. Otherwise, expand only portless walls first to keep ports flush (1 mm)
    const usedWalls = new Set<WallSide>(
      model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall)
    );
    const minX = Math.min(...placements.map((p) => p.x));
    const minY = Math.min(...placements.map((p) => p.y));
    const maxX = Math.max(...placements.map((p) => p.x + p.width));
    const maxY = Math.max(...placements.map((p) => p.y + p.depth));
    const req = model.wallThickness + spec.minPcbMargin;

    let left = !usedWalls.has("left") ? Math.max(0, Math.ceil(req - minX)) : 0;
    let right = !usedWalls.has("right") ? Math.max(0, Math.ceil(maxX + req - model.width)) : 0;
    let front = !usedWalls.has("front") ? Math.max(0, Math.ceil(req - minY)) : 0;
    let back = !usedWalls.has("back") ? Math.max(0, Math.ceil(maxY + req - model.depth)) : 0;

    let shifted = shiftModelAndPlacements(model, placements, left, front, left + right, front + back);
    let spots = findSmartScrewPositions(shifted.model, shifted.placements, targetCount);

    // 3. Last resort (ports on 3 or 4 sides): expand the axis with fewer ports
    if (spots.length < targetCount) {
      let xPorts = 0;
      let yPorts = 0;
      for (const f of model.features) {
        if (f.kind !== "wall-cutout") continue;
        if (f.wall === "left" || f.wall === "right") xPorts++;
        else yPorts++;
      }
      if (xPorts > yPorts) {
        front = Math.max(front, Math.max(0, Math.ceil(req - minY)));
        back = Math.max(back, Math.max(0, Math.ceil(maxY + req - model.depth)));
      } else {
        left = Math.max(left, Math.max(0, Math.ceil(req - minX)));
        right = Math.max(right, Math.max(0, Math.ceil(maxX + req - model.width)));
      }
      shifted = shiftModelAndPlacements(model, placements, left, front, left + right, front + back);
      spots = findSmartScrewPositions(shifted.model, shifted.placements, targetCount);
    }

    const totalPad: BoxPadding = {
      left: (prevPad?.left ?? 0) + left,
      right: (prevPad?.right ?? 0) + right,
      front: (prevPad?.front ?? 0) + front,
      back: (prevPad?.back ?? 0) + back,
    };
    return {
      model: {
        ...shifted.model,
        lidClosure: "screws",
        screwPositions: spots.length === targetCount ? spots : undefined,
      },
      placements: shifted.placements,
      appliedPad: totalPad.left + totalPad.right + totalPad.front + totalPad.back > 0 ? totalPad : null,
    };
  }

  if (prevPad && (prevPad.left || prevPad.right || prevPad.front || prevPad.back)) {
    const shifted = shiftModelAndPlacements(
      model,
      placements,
      -prevPad.left,
      -prevPad.front,
      -(prevPad.left + prevPad.right),
      -(prevPad.front + prevPad.back)
    );
    return {
      model: { ...shifted.model, lidClosure: target, screwPositions: undefined },
      placements: shifted.placements,
      appliedPad: null,
    };
  }

  return { model: { ...model, lidClosure: target, screwPositions: undefined }, placements, appliedPad: null };
}

function buildTowerProposal(pcbs: PcbSpec[], layout: MultiLayout = "col", wallThickness = 2): EnclosureProposal {
  const wall = Math.max(1.2, wallThickness);
  const floor = wall;
  // 2 mm side clearance so a ~1.5 mm protruding USB-C can slide in from the top without snagging the wall
  const marginX = 2;
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));

  const topGap = 1;
  let width: number;
  let depth: number;
  let height: number;
  if (layout === "row" && pcbs.length > 1) {
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * 6;
    width = Math.ceil(sumW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + 5 + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + maxD + topGap);
  } else if (layout === "stack" && pcbs.length > 1) {
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * 5;
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + 5 + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + sumD + topGap);
  } else {
    const totalThickness = pcbs.reduce((s, p) => s + p.height + 5, 0);
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(totalThickness + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + maxD + topGap);
  }

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  let yCursor = wall + 3;
  let xCursor = wall + marginX;
  let zCursor = floor + 2;
  let portIdx = 1;

  for (const pcb of pcbs) {
    const ports = pcb.ports ?? [];
    const frontCount = ports.filter((u) => u.wall === "front").length;
    const backCount = ports.filter((u) => u.wall === "back").length;
    const flipped = frontCount > backCount;
    const hasTopPort = ports.some((u) => (flipped ? u.wall === "front" : u.wall === "back"));

    const plX = layout === "row" && pcbs.length > 1 ? xCursor : wall + marginX;
    // Align top of PCBs with top-facing ports 1 mm below the lid (bottom stop in the U-rail)
    const pcbZ =
      layout === "stack" && pcbs.length > 1
        ? zCursor
        : hasTopPort
          ? Math.max(floor + 2, Math.round((height - topGap - pcb.depth) * 10) / 10)
          : floor + 2;
    const baseY = layout === "col" || pcbs.length === 1 ? yCursor : wall + 3;
    const pcbY = flipped
      ? Math.round(baseY * 10) / 10
      : Math.round((baseY + pcb.height) * 10) / 10;
    const slotCenter = flipped ? pcbY + 0.8 : pcbY - 0.8;

    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: plX,
      y: pcbY,
      z: pcbZ,
      vertical: true,
      flipped,
      width: pcb.width,
      depth: pcb.depth,
    });
    verticalGuides.push({
      axis: "x",
      slotCenter: Math.round(slotCenter * 10) / 10,
      spanStart: plX,
      spanEnd: plX + pcb.width,
      zStart: layout === "stack" && pcbZ > floor + 3 ? pcbZ - 1 : floor,
      zEnd: pcbZ + pcb.depth,
      pcbBottomZ: layout !== "stack" && pcbZ > floor + 0.5 ? pcbZ : undefined,
    });

    for (const u of ports) {
      const compOffset = 1.6 + u.centerAbovePcb;
      const portY = Math.round((flipped ? pcbY + compOffset : pcbY - compOffset) * 10) / 10;
      if (u.wall === "left" || u.wall === "right") {
        const portZ = flipped ? pcbZ + (pcb.depth - u.pos) : pcbZ + u.pos;
        features.push({
          id: `tport_${pcb.id}_${portIdx++}`,
          kind: "wall-cutout",
          wall: u.wall,
          pos: portY,
          z: Math.round(portZ * 10) / 10,
          width: u.height,
          height: u.width,
          shape: u.shape,
        });
      } else {
        const facesTop = flipped ? u.wall === "front" : u.wall === "back";
        const portX = Math.round((plX + u.pos) * 10) / 10;
        if (facesTop) {
          features.push({
            id: `tlid_${pcb.id}_${portIdx++}`,
            kind: "lid-cutout",
            x: portX,
            y: portY,
            width: u.width,
            height: u.height,
            shape: u.shape,
          });
        } else {
          features.push({
            id: `tbot_${pcb.id}_${portIdx++}`,
            kind: "cutout",
            x: portX,
            y: portY,
            width: u.width,
            height: u.height,
          });
        }
      }
    }
    yCursor += pcb.height + 5;
    xCursor += pcb.width + 6;
    zCursor += pcb.depth + 5;
  }

  return {
    id: "tower",
    title: "Tour verticale",
    description: "PCB glissés dans rails internes + socle",
    placements,
    model: {
      width,
      depth,
      height,
      hollow: true,
      wallThickness: wall,
      floorThickness: floor,
      cornerRadius: 3,
      lidClosure: "tower",
      stabilizerFoot: true,
      verticalGuides,
      features,
    },
  };
}

function buildCylinderProposal(pcbs: PcbSpec[], layout: MultiLayout = "col", wallThickness = 2): EnclosureProposal {
  const wall = Math.max(1.2, wallThickness);
  const floor = wall;
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));

  const topGap = 1;
  let innerDia: number;
  let height: number;
  if (layout === "stack" && pcbs.length > 1) {
    // Stacked along Z -> tall, slim cylindrical tube!
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * 5;
    innerDia = Math.ceil(Math.hypot(maxD, maxH + 2) + 3);
    height = Math.ceil(floor + 2 + sumW + topGap);
  } else if (layout === "row" && pcbs.length > 1) {
    // Lined up along Y -> same X plane, wider
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * 5;
    innerDia = Math.ceil(Math.hypot(sumD, maxH + 2) + 3);
    height = Math.ceil(floor + 2 + maxW + topGap);
  } else {
    const totalThickness = pcbs.reduce((s, p) => s + p.height + 4, -4);
    innerDia = Math.ceil(Math.hypot(maxD, totalThickness + 2) + 3);
    height = Math.ceil(floor + 2 + maxW + topGap);
  }

  const dia = innerDia + 2 * wall;
  const R = dia / 2;
  const rIn = innerDia / 2;

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  let portIdx = 1;

  const backToBack = layout === "col" && pcbs.length === 2;
  const centerX = backToBack ? R + (pcbs[1].height - pcbs[0].height) / 2 : R;
  const totalThickness = pcbs.reduce((s, p) => s + p.height + 4, -4);
  let xCursor = R - totalThickness / 2;
  const totalRowD = pcbs.reduce((s, p) => s + p.depth, 0) + Math.max(0, pcbs.length - 1) * 5;
  let yRowCursor = R - totalRowD / 2;
  let zStackCursor = floor + 2;

  for (let i = 0; i < pcbs.length; i++) {
    const pcb = pcbs[i];
    const ports = pcb.ports ?? [];
    const leftCount = ports.filter((u) => u.wall === "left").length;
    const rightCount = ports.filter((u) => u.wall === "right").length;
    const flipped = backToBack ? i === 0 : leftCount > rightCount;

    let pcbX: number;
    let dxMax: number;
    if (backToBack) {
      pcbX = Math.round((i === 0 ? centerX + 2 : centerX - 2) * 10) / 10;
      dxMax = Math.abs(pcbX - R);
    } else if (layout === "stack" || layout === "row") {
      const startX = R - pcb.height / 2;
      pcbX = Math.round((flipped ? startX : startX + pcb.height) * 10) / 10;
      dxMax = pcb.height / 2;
    } else {
      pcbX = flipped
        ? Math.round(xCursor * 10) / 10
        : Math.round((xCursor + pcb.height) * 10) / 10;
      dxMax = Math.max(Math.abs(xCursor - R), Math.abs(xCursor + pcb.height - R));
    }
    const halfChord = Math.sqrt(Math.max(0, (rIn - 0.8) ** 2 - dxMax ** 2));

    let rawY = R - pcb.depth / 2;
    if (layout === "row" && pcbs.length > 1) {
      rawY = yRowCursor;
    } else {
      const hasFrontPort = ports.some((u) => u.wall === "front");
      const hasBackPort = ports.some((u) => u.wall === "back");
      if (hasFrontPort && !hasBackPort && halfChord * 2 >= pcb.depth) {
        rawY = R - halfChord;
      } else if (hasBackPort && !hasFrontPort && halfChord * 2 >= pcb.depth) {
        rawY = R + halfChord - pcb.depth;
      }
    }
    const pcbY = Math.round(rawY * 10) / 10;
    const hasTopPort = ports.some((u) => (flipped ? u.wall === "left" : u.wall === "right"));
    const pcbZ =
      layout === "stack" && pcbs.length > 1
        ? zStackCursor
        : hasTopPort
          ? Math.max(floor + 2, Math.round((height - topGap - pcb.width) * 10) / 10)
          : floor + 2;
    const slotCenter = flipped ? pcbX + 0.8 : pcbX - 0.8;

    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: pcbX,
      y: pcbY,
      z: pcbZ,
      cylinderVertical: true,
      flipped,
      width: pcb.width,
      depth: pcb.depth,
    });
    verticalGuides.push({
      axis: "y",
      slotCenter: Math.round(slotCenter * 10) / 10,
      spanStart: pcbY,
      spanEnd: pcbY + pcb.depth,
      zStart: layout === "stack" && pcbZ > floor + 3 ? pcbZ - 1 : floor,
      zEnd: pcbZ + pcb.width,
      pcbBottomZ: layout !== "stack" && pcbZ > floor + 0.5 ? pcbZ : undefined,
    });

    for (const u of ports) {
      const compOffset = 1.6 + u.centerAbovePcb;
      const portX = Math.round((flipped ? pcbX + compOffset : pcbX - compOffset) * 10) / 10;
      if (u.wall === "front" || u.wall === "back") {
        const portZ = flipped ? pcbZ + (pcb.width - u.pos) : pcbZ + u.pos;
        features.push({
          id: `cport_${pcb.id}_${portIdx++}`,
          kind: "wall-cutout",
          wall: u.wall,
          pos: portX,
          z: Math.round(portZ * 10) / 10,
          width: u.height,
          height: u.width,
          shape: u.shape,
        });
      } else {
        const facesTop = flipped ? u.wall === "left" : u.wall === "right";
        const portY = Math.round((pcbY + u.pos) * 10) / 10;
        if (facesTop) {
          features.push({
            id: `clid_${pcb.id}_${portIdx++}`,
            kind: "lid-cutout",
            x: portX,
            y: portY,
            width: u.height,
            height: u.width,
            shape: u.shape,
          });
        } else {
          features.push({
            id: `cbot_${pcb.id}_${portIdx++}`,
            kind: "cutout",
            x: portX,
            y: portY,
            width: u.height,
            height: u.width,
          });
        }
      }
    }
    xCursor += pcb.height + 4;
    yRowCursor += pcb.depth + 5;
    zStackCursor += pcb.width + 5;
  }

  return {
    id: "cylinder",
    title: "Cylindre vertical",
    description: `Tube Ø${dia} mm avec rails internes PCB`,
    placements,
    model: {
      width: dia,
      depth: dia,
      height,
      hollow: true,
      wallThickness: wall,
      floorThickness: floor,
      cornerRadius: 0,
      profileShape: "cylinder",
      lidClosure: "snap",
      verticalGuides,
      features,
    },
  };
}

export function generateEnclosureProposals(
  pcbs: PcbSpec[],
  layout: MultiLayout = "col"
): EnclosureProposal[] {
  if (pcbs.length === 0) return [];
  const hasRealPorts = pcbs.some((p) => p.ports && p.ports.length > 0);
  const tightMargin = hasRealPorts ? 1 : 3;
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;

  const base = makeProposal(
    "snap",
    "Emboîté",
    "Compact, zéro vis, prises au ras",
    pcbs,
    effectiveLayout,
    {
      marginX: tightMargin,
      marginY: tightMargin,
      gap: 4,
      extraWiringX: 0,
      extraHeight: 0,
      screws: false,
    }
  );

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
    null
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

/**
 * Builds an enclosure by independently combining:
 * - form   : "box" (rectangular) | "tower" (vertical tower) | "cylinder" (vertical cylinder)
 * - layout : "col" | "row" | "stack" (multi-PCB in rectangular mode)
 * - lid    : "snap" | "slide" | "screws" | "clamshell" | "open"
 */
function buildRoundFlatProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts?: { size: ScrewSize; count: 2 | 4 | 6 },
  wallThickness = 2
): EnclosureProposal {
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;
  const base = makeProposal("round_base", "Rond", "", pcbs, effectiveLayout, {
    marginX: 1,
    marginY: 1,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness,
  });

  const wall = base.model.wallThickness;
  const minX = Math.min(...base.placements.map((p) => p.x));
  const minY = Math.min(...base.placements.map((p) => p.y));
  const maxX = Math.max(...base.placements.map((p) => p.x + p.width));
  const maxY = Math.max(...base.placements.map((p) => p.y + p.depth));
  const spanW = maxX - minX;
  const spanD = maxY - minY;

  const isScrews = lid === "screws";
  const screwSize = screwOpts?.size ?? "M3";
  const screwCount = screwOpts?.count ?? 4;
  const spec = getScrewSpec(screwSize);
  const extraR = isScrews ? spec.bossRadius * 2 + 2 : 2;
  const innerDia = Math.ceil(Math.hypot(spanW, spanD) + 2 * extraR);
  const dia = innerDia + 2 * wall;
  const dx = Math.round((dia / 2 - (minX + spanW / 2)) * 10) / 10;
  const dy = Math.round((dia / 2 - (minY + spanD / 2)) * 10) / 10;

  const shiftedPlacements = base.placements.map((pl) => ({
    ...pl,
    x: Math.round((pl.x + dx) * 10) / 10,
    y: Math.round((pl.y + dy) * 10) / 10,
  }));
  const shiftedFeatures = base.model.features.map((f) => {
    if (f.kind === "wall-cutout") {
      const shift = f.wall === "front" || f.wall === "back" ? dx : dy;
      return { ...f, pos: Math.round((f.pos + shift) * 10) / 10 };
    }
    if (f.kind === "text") return f;
    return { ...f, x: Math.round((f.x + dx) * 10) / 10, y: Math.round((f.y + dy) * 10) / 10 };
  });

  const effectiveLid: LidClosure = lid === "open" ? "open" : lid === "screws" ? "screws" : "snap";

  return {
    id: "round",
    title: "Rond (galet)",
    description: `Boîtier rond Ø${dia} mm à plat`,
    placements: shiftedPlacements,
    model: {
      ...base.model,
      width: dia,
      depth: dia,
      height: base.model.height,
      cornerRadius: 0,
      profileShape: "cylinder",
      lidClosure: effectiveLid,
      pcbCradles: base.model.pcbCradles?.map((c) => ({
        ...c,
        x: Math.round((c.x + dx) * 10) / 10,
        y: Math.round((c.y + dy) * 10) / 10,
      })),
      screwSize: isScrews ? screwSize : undefined,
      screwCount: isScrews ? screwCount : undefined,
      features: shiftedFeatures,
    },
  };
}

function buildShapedFlatProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  shape: "octagon",
  screwOpts?: { size: ScrewSize; count: 2 | 4 | 6 },
  wallThickness = 2
): EnclosureProposal {
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;
  const base = makeProposal(`${shape}_base`, shape, "", pcbs, effectiveLayout, {
    marginX: 2,
    marginY: 2,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness,
  });

  const wall = base.model.wallThickness;
  const minX = Math.min(...base.placements.map((p) => p.x));
  const minY = Math.min(...base.placements.map((p) => p.y));
  const maxX = Math.max(...base.placements.map((p) => p.x + p.width));
  const maxY = Math.max(...base.placements.map((p) => p.y + p.depth));
  const spanW = maxX - minX;
  const spanD = maxY - minY;

  const isScrews = lid === "screws";
  const screwSize = screwOpts?.size ?? "M3";
  const screwCount = screwOpts?.count ?? 4;
  const spec = getScrewSpec(screwSize);
  const screwPad = isScrews ? Math.ceil(spec.bossRadius * 2 + 2) : 2;

  const wallPorts = base.model.features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout"
  );
  const lrPorts = wallPorts.filter((p) => p.wall === "left" || p.wall === "right").length;
  const fbPorts = wallPorts.filter((p) => p.wall === "front" || p.wall === "back").length;
  const hasLeftPort = wallPorts.some((p) => p.wall === "left");
  const hasRightPort = wallPorts.some((p) => p.wall === "right");
  const hasFrontPort = wallPorts.some((p) => p.wall === "front");
  const hasBackPort = wallPorts.some((p) => p.wall === "back");

  // Octagon (16% chamfer on all 4 corners): a PCB corner stays inside if padX + padY >= c + 2.
  // Pin the primary port axis at 1.5 mm and guarantee the other axis >= c + 2 for zero overhang.
  const flatLR = lrPorts >= fbPorts;
  const estMinor = Math.min(spanW, spanD) + 2 * (wall + screwPad);
  const estC = Math.ceil(estMinor * 0.20) + 3;
  const padL = flatLR && hasLeftPort ? 1.5 : Math.max(screwPad, estC);
  const padR = flatLR && hasRightPort ? 1.5 : Math.max(screwPad, estC);
  const padF = !flatLR && hasFrontPort ? 1.5 : Math.max(screwPad, estC);
  const padB = !flatLR && hasBackPort ? 1.5 : Math.max(screwPad, estC);
  let outW = Math.ceil(spanW + 2 * wall + padL + padR);
  let outD = Math.ceil(spanD + 2 * wall + padF + padB);
  // Verify the actual chamfer (16% of min(outW, outD)) satisfies padX + padY >= realC + 2
  const realC = Math.max(1.5, Math.min(outW, outD) * 0.16);
  const minCrossPad = Math.ceil(realC + 2.5);
  const finalPadL = flatLR && hasLeftPort ? 1.5 : Math.max(padL, minCrossPad);
  const finalPadR = flatLR && hasRightPort ? 1.5 : Math.max(padR, minCrossPad);
  const finalPadF = !flatLR && hasFrontPort ? 1.5 : Math.max(padF, minCrossPad);
  const finalPadB = !flatLR && hasBackPort ? 1.5 : Math.max(padB, minCrossPad);
  outW = Math.ceil(spanW + 2 * wall + finalPadL + finalPadR);
  outD = Math.ceil(spanD + 2 * wall + finalPadF + finalPadB);
  const dx = Math.round((wall + finalPadL - minX) * 10) / 10;
  const dy = Math.round((wall + finalPadF - minY) * 10) / 10;

  const shiftedPlacements = base.placements.map((pl) => ({
    ...pl,
    x: Math.round((pl.x + dx) * 10) / 10,
    y: Math.round((pl.y + dy) * 10) / 10,
  }));

  // Push each PCB with a port flush against its perpendicular flat wall (if space permits)
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  {
    const cx = outW / 2;
    const cy = outD / 2;
    const inset = wall + 1.2;
    const octC = Math.max(1.5, Math.min(outW, outD) * 0.16);

    const pointInside = (px: number, py: number): boolean => {
      const adx = Math.abs(px - cx);
      const ady = Math.abs(py - cy);
      return (
        adx <= outW / 2 - inset + 1e-4 &&
        ady <= outD / 2 - inset + 1e-4 &&
        adx + ady <= outW / 2 + outD / 2 - octC - inset * 1.4142 + 1e-4
      );
    };

    const rectValid = (idx: number, rx: number, ry: number, rw: number, rd: number): boolean => {
      if (
        !pointInside(rx, ry) ||
        !pointInside(rx + rw, ry) ||
        !pointInside(rx, ry + rd) ||
        !pointInside(rx + rw, ry + rd)
      ) {
        return false;
      }
      const gap = 2.5;
      for (let j = 0; j < shiftedPlacements.length; j++) {
        if (j === idx) continue;
        const o = shiftedPlacements[j];
        const sep =
          rx + rw + gap <= o.x ||
          o.x + o.width + gap <= rx ||
          ry + rd + gap <= o.y ||
          o.y + o.depth + gap <= ry;
        if (!sep) return false;
      }
      return true;
    };

    const slideToward = (idx: number, dirX: number, dirY: number, maxDist: number) => {
      const pl = shiftedPlacements[idx];
      let lo = 0;
      let hi = maxDist;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        if (rectValid(idx, pl.x + dirX * mid, pl.y + dirY * mid, pl.width, pl.depth)) lo = mid;
        else hi = mid;
      }
      if (lo > 0.2) {
        pl.x = Math.round((pl.x + dirX * lo) * 10) / 10;
        pl.y = Math.round((pl.y + dirY * lo) * 10) / 10;
      }
    };

    for (let i = 0; i < shiftedPlacements.length; i++) {
      const pl = shiftedPlacements[i];
      const spec = byId.get(pl.pcbId);
      if (spec?.manualPos) continue;
      const ports = spec?.ports ?? [];
      if (ports.length === 0) continue;
      if (ports.some((u) => u.wall === "left")) slideToward(i, -1, 0, outW);
      else if (ports.some((u) => u.wall === "right")) slideToward(i, 1, 0, outW);
      if (ports.some((u) => u.wall === "front")) slideToward(i, 0, -1, outD);
      else if (ports.some((u) => u.wall === "back")) slideToward(i, 0, 1, outD);
    }
  }

  // Rebuild standoffs, cradles, and port cutouts from final flush positions
  const floor = base.model.floorThickness;
  const standoffH = 5;
  const finalFeatures = buildStandoffs(shiftedPlacements, pcbs, standoffH, floor);
  let portIdx = 1;
  let hasCustomPorts = false;
  for (const pl of shiftedPlacements) {
    const spec = byId.get(pl.pcbId);
    if (!spec?.ports || spec.ports.length === 0) continue;
    hasCustomPorts = true;
    const pcbTopZ = (pl.z ?? floor + standoffH) + 1.6;
    for (const u of spec.ports) {
      const pos = u.wall === "front" || u.wall === "back" ? Math.round((pl.x + u.pos) * 10) / 10 : Math.round((pl.y + u.pos) * 10) / 10;
      finalFeatures.push({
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
  if (!hasCustomPorts && shiftedPlacements.length > 0) {
    const first = shiftedPlacements[0];
    const pcbTopZ = (first.z ?? floor + standoffH) + 1.6;
    finalFeatures.push({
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
  const finalCradles = buildHolelessCradles(shiftedPlacements, pcbs, floor, standoffH);

  const effectiveLid: LidClosure = lid === "open" ? "open" : lid === "screws" ? "screws" : "snap";

  return {
    id: shape,
    title: "Octogonal",
    description: `Boîtier octogonal ${outW}×${outD} mm`,
    placements: shiftedPlacements,
    model: {
      ...base.model,
      width: outW,
      depth: outD,
      height: base.model.height,
      cornerRadius: 0,
      profileShape: shape,
      lidClosure: effectiveLid,
      pcbCradles: finalCradles.length > 0 ? finalCradles : undefined,
      screwSize: isScrews ? screwSize : undefined,
      screwCount: isScrews ? screwCount : undefined,
      features: finalFeatures,
    },
  };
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
    opts.customHeight && opts.customHeight > 0
      ? Math.max(12, Math.round(opts.customHeight * 10) / 10)
      : p.model.height;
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
  opts: ResolvedConfigOpts
): EnclosureProposal {
  const isRound = form === "round";
  const width = Math.max(20, Math.round((opts.customWidth ?? 80) * 10) / 10);
  const rawDepth = isRound ? width : Math.max(20, Math.round((opts.customDepth ?? 60) * 10) / 10);
  const depth = form === "din" ? Math.max(44, rawDepth) : rawDepth;
  const height = Math.max(12, Math.round((opts.customHeight ?? 35) * 10) / 10);
  const effLid: LidStyle =
    form === "console"
      ? lid === "open" ? "open" : "snap"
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
    opts
  );
}

function buildTowerConfig(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  opts: ResolvedConfigOpts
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
          screwSize: opts.slideLockScrew ? screwOpts?.size ?? "M3" : undefined,
          slideLockScrew: opts.slideLockScrew || undefined,
        },
      },
      opts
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
      opts
    );
  }
  return applyEnclosureModifiers(tower, opts);
}

function buildScrewsBoxConfig(
  pcbs: PcbSpec[],
  effectiveLayout: MultiLayout,
  tightMargin: number,
  screwOpts: { size: ScrewSize; count: 2 | 4 | 6 } | undefined,
  wallT: number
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
    null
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
  screwSize: ScrewSize | undefined
): EnclosureProposal {
  let slideModel: EnclosureModel = {
    ...base.model,
    height: base.model.height + Math.ceil(lidT + 0.6),
    lidClosure: "slide",
    screwSize: slideLockScrew ? screwSize ?? "M3" : undefined,
    slideLockScrew: slideLockScrew || undefined,
  };
  let slidePlacements = base.placements;
  if (slideLockScrew) {
    const spec = getScrewSpec(slideModel.screwSize);
    const [sx, sy] = getSlideLockScrewPos(slideModel);
    const rClear = spec.bossRadius + 0.8;
    const hitsPcb = slidePlacements.some(
      (pl) => sx + rClear > pl.x && sx - rClear < pl.x + pl.width && sy + rClear > pl.y && sy - rClear < pl.y + pl.depth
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
  }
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
  if (form === "round") return applyEnclosureModifiers(buildRoundFlatProposal(pcbs, layout, lid, screwOpts, opts.wallT), opts);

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
      const shifted = shiftModelAndPlacements(dinModel, dinPlacements, 0, Math.round((extraD / 2) * 10) / 10, 0, extraD);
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
    return applyEnclosureModifiers(buildScrewsBoxConfig(pcbs, effectiveLayout, tightMargin, screwOpts, opts.wallT), opts);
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

  if (lid === "slide") return applyEnclosureModifiers(applySlideClosure(base, opts.lidT, opts.slideLockScrew, screwOpts?.size), opts);
  if (lid === "clamshell") {
    return applyEnclosureModifiers(
      { ...base, id: "clamshell", title: "2 demi-coques", description: "S'ouvre en 2 coques, accès complet", model: { ...base.model, lidClosure: "clamshell" } },
      opts
    );
  }
  if (lid === "open") {
    return applyEnclosureModifiers(
      { ...base, id: "open", title: "Sans couvercle", description: "Boîtier complet sans couvercle", model: { ...base.model, lidClosure: "open" } },
      opts
    );
  }
  return applyEnclosureModifiers(base, opts);
}
