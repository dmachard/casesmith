import {
  getLidButtonMetrics,
  getScrewSpec,
  type EnclosureFeature,
  type EnclosureModel,
  type LidClosure,
  type PcbCornerCradle,
  type WallShelfLedge,
  type WallSide,
} from "../enclosure/enclosure";
import {
  clampPcbPosition,
  shiftModelAndPlacements,
  type BoxPadding,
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

function buildStandoffs(placements: PcbPlacement[], pcbs: PcbSpec[], standoffH: number, floor = 2): EnclosureFeature[] {
  const byId = new Map(pcbs.map((p) => [p.id, p]));
  const features: EnclosureFeature[] = [];
  let idx = 1;

  for (const pl of placements) {
    if (pl.vertical) continue;
    const plZ = pl.z ?? floor + standoffH;
    const hPost = Math.max(2, Math.round((plZ - floor) * 10) / 10);
    const spec = byId.get(pl.pcbId);
    // When imported PCB holes are available, place standoffs beneath them unless they would pass through a lower PCB.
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

    const fitsInEnvelope = (
      cx: number,
      cy: number,
      w: number,
      d: number,
      envMaxX: number,
      envMaxY: number,
    ): boolean => {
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
          candidates.push({ x: p.x + p.width + opts.gap, y: p.y }, { x: p.x, y: p.y + p.depth + opts.gap });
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

  const baseW = width;
  const baseD = depth;
  const hasCradle = pcbs.some((p) => usesCornerCradle(p));
  // Match addPcbCradles outer rim overhang (gap 0.25 + rimT 1.6 = 1.85 mm, rounded up to 1.9 for 0.1 mm grid).
  const minSideClearance = hasCradle ? 0.5 + CRADLE_WALL_EXTRA : 0.5;
  const minFitW = Math.max(
    20,
    Math.round((baseW - 2 * opts.marginX - opts.extraWiringX + 2 * minSideClearance) * 10) / 10,
  );
  const minFitD = Math.max(20, Math.round((baseD - 2 * opts.marginY + 2 * minSideClearance) * 10) / 10);
  if (opts.minWidth && opts.minWidth > 0) width = Math.max(minFitW, Math.round(opts.minWidth * 10) / 10);
  if (opts.minDepth && opts.minDepth > 0) depth = Math.max(minFitD, Math.round(opts.minDepth * 10) / 10);
  const expandDx = Math.round(((width - baseW) / 2) * 10) / 10;
  const expandDy = Math.round(((depth - baseD) / 2) * 10) / 10;
  if (expandDx !== 0 || expandDy !== 0) {
    for (const pl of placements) {
      pl.x = Math.round((pl.x + expandDx) * 10) / 10;
      pl.y = Math.round((pl.y + expandDy) * 10) / 10;
    }
  }

  const byId = new Map(pcbs.map((p) => [p.id, p]));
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

  const features = buildStandoffs(placements, pcbs, standoffH, floor);
  let portIdx = 1;

  // Add EasyEDA-detected ports for each PCB if the port faces an outer wall
  let hasCustomPorts = false;
  for (const pl of placements) {
    const spec = byId.get(pl.pcbId);
    if (!spec?.ports) continue;
    hasCustomPorts = true;
    if (spec.ports.length === 0) continue;
    const pcbTopZ = (pl.z ?? floor + standoffH) + 1.6;
    for (const u of spec.ports) {
      const touchesWall =
        (u.wall === "left" && pl.x <= wall + opts.marginX + 2) ||
        (u.wall === "right" && pl.x + pl.width >= width - wall - opts.marginX - opts.extraWiringX - 2) ||
        (u.wall === "front" && pl.y <= wall + opts.marginY + 2) ||
        (u.wall === "back" && pl.y + pl.depth >= depth - wall - opts.marginY - 2);
      if (!touchesWall) continue;
      const pos =
        u.wall === "front" || u.wall === "back"
          ? Math.round((pl.x + u.pos) * 10) / 10
          : Math.round((pl.y + u.pos) * 10) / 10;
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

  // Project PCB top-actuated push-buttons onto the lid unless obstructed by an upper stacked PCB
  for (const pl of placements) {
    if (pl.vertical) continue;
    const spec = byId.get(pl.pcbId);
    if (!spec?.buttons || spec.buttons.length === 0) continue;
    const plZ = pl.z ?? floor + standoffH;
    const pcbTopZ = plZ + 1.6;
    for (let i = 0; i < spec.buttons.length; i++) {
      const b = spec.buttons[i];
      const bx = Math.round((pl.x + b.x) * 10) / 10;
      const by = Math.round((pl.y + b.y) * 10) / 10;
      const bw = b.capDiameter;
      const bh = b.shape === "rect" ? (b.capHeight ?? b.capDiameter) : b.capDiameter;
      const obstructed = placements.some((other) => {
        if (other === pl || other.vertical) return false;
        const oz = other.z ?? floor + standoffH;
        if (oz <= plZ + 0.5) return false;
        return (
          bx + bw / 2 > other.x - 1 &&
          bx - bw / 2 < other.x + other.width + 1 &&
          by + bh / 2 > other.y - 1 &&
          by - bh / 2 < other.y + other.depth + 1
        );
      });
      if (obstructed) continue;
      features.push({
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
  return {
    placements,
    model: builtModel,
  };
}

function isScrewSpotClear(
  sx: number,
  sy: number,
  model: EnclosureModel,
  placements: PcbPlacement[],
  chosen: [number, number][],
  bossRadius: number,
): boolean {
  const minPcbDist = bossRadius + 2.2;
  for (const pl of placements) {
    const cx = Math.max(pl.x, Math.min(sx, pl.x + pl.width));
    const cy = Math.max(pl.y, Math.min(sy, pl.y + pl.depth));
    if (Math.hypot(sx - cx, sy - cy) < minPcbDist) return false;
  }
  const nearWall = model.wallThickness + bossRadius + 3.5;
  for (const f of model.features) {
    if (f.kind === "lid-button") {
      const m = getLidButtonMetrics(f, model);
      const minBtnDist = bossRadius + 1.0;
      if (f.shape === "round") {
        if (Math.hypot(sx - f.x, sy - f.y) < m.sleeveOutW / 2 + minBtnDist) return false;
      } else {
        if (Math.abs(sx - f.x) < m.sleeveOutW / 2 + minBtnDist && Math.abs(sy - f.y) < m.sleeveOutH / 2 + minBtnDist) {
          return false;
        }
      }
      continue;
    }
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
  targetCount: 2 | 4 | 6 = model.screwCount ?? 4,
): [number, number][] {
  const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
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
      if (
        cand1X >= inset &&
        cand1X <= maxX &&
        isScrewSpotClear(cand1X, c.y, model, placements, chosen, spec.bossRadius)
      ) {
        found = [Math.round(cand1X * 10) / 10, Math.round(c.y * 10) / 10];
        break;
      }
      const cand2Y = c.y + c.dy * step;
      if (
        cand2Y >= inset &&
        cand2Y <= maxY &&
        isScrewSpotClear(c.x, cand2Y, model, placements, chosen, spec.bossRadius)
      ) {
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
          chosen.length === 0 ? Infinity : Math.min(...chosen.map(([ox, oy]) => Math.hypot(cx - ox, cy - oy)));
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
  prevPad: BoxPadding | null = null,
): { model: EnclosureModel; placements: PcbPlacement[]; appliedPad: BoxPadding | null } {
  if (target === "screws") {
    const targetCount = model.screwCount ?? 4;
    const spec = getScrewSpec(model.screwSize, model.heatSetInserts);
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
    const usedWalls = new Set<WallSide>(model.features.filter((f) => f.kind === "wall-cutout").map((f) => f.wall));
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
      -(prevPad.front + prevPad.back),
    );
    return {
      model: { ...shifted.model, lidClosure: target, screwPositions: undefined },
      placements: shifted.placements,
      appliedPad: null,
    };
  }

  return { model: { ...model, lidClosure: target, screwPositions: undefined }, placements, appliedPad: null };
}
