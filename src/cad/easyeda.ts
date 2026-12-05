import type { EnclosureFeature, WallSide } from "./enclosure";
import { CadError } from "./errors";
import type { EnclosureProposal } from "./pcbLayout";

const EASY_TO_MM = 0.254; // 1 EasyEDA Standard unit = 10 mil = 0.254 mm

export interface EasyEdaHole {
  x: number;
  y: number;
  diameter: number;
}

export interface EasyEdaUsbPort {
  wall: WallSide;
  pos: number;
  label: string;
  width: number;
  height: number;
  centerAbovePcb: number;
  shape: "rect" | "slot";
}

export interface EasyEdaPcb {
  width: number;
  depth: number;
  originMinX: number;
  originMaxY: number;
  holes: EasyEdaHole[];
  usbPorts: EasyEdaUsbPort[];
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function parseEasyEdaJson(raw: unknown): EasyEdaPcb {
  if (!raw || typeof raw !== "object") {
    throw new CadError("ERR_EASYEDA_JSON", "Fichier JSON EasyEDA invalide.");
  }
  let doc = raw as Record<string, unknown>;

  // Detect an EasyEDA Schematic export (no PCB geometry inside)
  if (
    doc.docType === "5" ||
    doc.docType === "1" ||
    (typeof doc.head === "object" &&
      doc.head !== null &&
      ((doc.head as Record<string, unknown>).docType === "1" ||
        (doc.head as Record<string, unknown>).docType === "5")) ||
    (Array.isArray(doc.schematics) && !Array.isArray(doc.pcbs) && !Array.isArray(doc.shape))
  ) {
    throw new CadError(
      "ERR_EASYEDA_SCHEMATIC",
      "Ce fichier est un Schéma électrique EasyEDA (pas un PCB). Ouvre l'onglet PCB dans EasyEDA puis fais Fichier → Exporter → EasyEDA...",
    );
  }

  // Unwrap if PCB is nested inside pcbs[0].dataStr or dataStr
  if (Array.isArray(doc.pcbs) && doc.pcbs.length > 0 && typeof doc.pcbs[0] === "object" && doc.pcbs[0] !== null) {
    const firstPcb = doc.pcbs[0] as Record<string, unknown>;
    doc = (firstPcb.dataStr && typeof firstPcb.dataStr === "object" ? firstPcb.dataStr : firstPcb) as Record<
      string,
      unknown
    >;
  } else if (doc.dataStr && typeof doc.dataStr === "object") {
    doc = doc.dataStr as Record<string, unknown>;
  }

  const shapes = Array.isArray(doc.shape)
    ? (doc.shape as unknown[]).filter((s): s is string => typeof s === "string")
    : [];

  const outlinePts: [number, number][] = [];
  const rawHoles: { x: number; y: number; dMm: number }[] = [];
  const rawPorts: {
    x: number;
    y: number;
    label: string;
    w: number;
    h: number;
    centerAbovePcb: number;
    shape: "rect" | "slot";
    maxEdgeDist: number;
  }[] = [];

  for (const entry of shapes) {
    const parts = entry.split("~");
    const kind = parts[0];

    // PCB outline (BoardOutLine = layer 10)
    if (kind === "TRACK" && parts[2] === "10" && parts[4]) {
      const nums = parts[4]
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => !Number.isNaN(n));
      for (let i = 0; i + 1 < nums.length; i += 2) {
        outlinePts.push([nums[i], nums[i + 1]]);
      }
    } else if (kind === "ARC" && parts[2] === "10" && parts[4]) {
      const matches = parts[4].match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      // M x1 y1 A rx ry rot large sweep x2 y2
      if (matches.length >= 2) outlinePts.push([matches[0], matches[1]]);
      if (matches.length >= 9) outlinePts.push([matches[matches.length - 2], matches[matches.length - 1]]);
    } else if (kind === "RECT" && parts[5] === "10") {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const w = Number(parts[3]);
      const h = Number(parts[4]);
      if (![x, y, w, h].some(Number.isNaN)) {
        outlinePts.push([x, y], [x + w, y + h]);
      }
    } else if (kind === "HOLE") {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const r = Number(parts[3]);
      if (![x, y, r].some(Number.isNaN) && r > 0) {
        rawHoles.push({ x, y, dMm: r * 2 * EASY_TO_MM });
      }
    } else if (kind === "PAD") {
      const x = Number(parts[2]);
      const y = Number(parts[3]);
      const holeR = Number(parts[9]);
      const dMm = holeR * 2 * EASY_TO_MM;
      if (![x, y, holeR].some(Number.isNaN) && dMm >= 2.0) {
        rawHoles.push({ x, y, dMm });
      }
    } else if (kind === "LIB" || kind === "FOOTPRINT") {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const upper = entry.toUpperCase();
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        // Dimensions including cable overmold clearance + exact center height above the PCB
        if (upper.includes("TYPE-C") || upper.includes("TYPEC") || upper.includes("USB-C") || upper.includes("USBC")) {
          rawPorts.push({ x, y, label: "USB-C", w: 11.5, h: 5.2, centerAbovePcb: 1.6, shape: "slot", maxEdgeDist: 9 });
        } else if (upper.includes("MICRO") && upper.includes("USB")) {
          rawPorts.push({
            x,
            y,
            label: "Micro-USB",
            w: 10.0,
            h: 5.0,
            centerAbovePcb: 1.5,
            shape: "slot",
            maxEdgeDist: 9,
          });
        } else if (upper.includes("MINI") && upper.includes("USB")) {
          rawPorts.push({
            x,
            y,
            label: "Mini-USB",
            w: 10.5,
            h: 5.8,
            centerAbovePcb: 2.0,
            shape: "slot",
            maxEdgeDist: 9,
          });
        } else if (upper.includes("USB")) {
          rawPorts.push({ x, y, label: "USB-A", w: 15.0, h: 7.5, centerAbovePcb: 3.5, shape: "rect", maxEdgeDist: 9 });
        } else if (upper.includes("S2B-PH") || upper.includes("JST") || upper.includes("CONN")) {
          rawPorts.push({
            x,
            y,
            label: "JST / Conn",
            w: 9.0,
            h: 6.0,
            centerAbovePcb: 2.8,
            shape: "rect",
            maxEdgeDist: 9,
          });
        } else if (upper.includes("JACK") || upper.includes("BARREL") || upper.includes("TERMINAL")) {
          rawPorts.push({
            x,
            y,
            label: "Alim / Bornier",
            w: 10.0,
            h: 8.0,
            centerAbovePcb: 4.0,
            shape: "rect",
            maxEdgeDist: 9,
          });
        } else if (upper.includes("SW-") || upper.includes("SWITCH") || upper.includes("SLIDE")) {
          rawPorts.push({
            x,
            y,
            label: "Interrupteur",
            w: 9.0,
            h: 5.0,
            centerAbovePcb: 2.5,
            shape: "rect",
            maxEdgeDist: 4,
          });
        }
      }
    }
  }

  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;

  if (outlinePts.length >= 2) {
    minX = Math.min(...outlinePts.map((p) => p[0]));
    maxX = Math.max(...outlinePts.map((p) => p[0]));
    minY = Math.min(...outlinePts.map((p) => p[1]));
    maxY = Math.max(...outlinePts.map((p) => p[1]));
  } else if (doc.BBox && typeof doc.BBox === "object") {
    const bb = doc.BBox as Record<string, unknown>;
    const bx = Number(bb.x);
    const by = Number(bb.y);
    const bw = Number(bb.width);
    const bh = Number(bb.height);
    if ([bx, by, bw, bh].some(Number.isNaN) || bw <= 0 || bh <= 0) {
      throw new CadError("ERR_EASYEDA_OUTLINE", "Contour PCB EasyEDA introuvable (layer 10 ou BBox).");
    }
    minX = bx;
    maxX = bx + bw;
    minY = by;
    maxY = by + bh;
  } else {
    throw new CadError(
      "ERR_EASYEDA_NOT_PCB",
      "Ce fichier ne semble pas être un PCB EasyEDA (ni layer 10 ni BBox détectés).",
    );
  }

  const width = round1((maxX - minX) * EASY_TO_MM);
  const depth = round1((maxY - minY) * EASY_TO_MM);
  if (width < 5 || depth < 5) {
    throw new CadError("ERR_EASYEDA_DIMS", "Dimensions du PCB EasyEDA trop petites ou invalides.");
  }

  // Convert holes to local CAD coordinates (bottom-left PCB origin, Y pointing up)
  const holes: EasyEdaHole[] = rawHoles
    .filter((h) => h.dMm >= 1.5 && h.dMm <= 12)
    .map((h) => ({
      x: round1((h.x - minX) * EASY_TO_MM),
      y: round1((maxY - h.y) * EASY_TO_MM),
      diameter: round1(h.dMm),
    }))
    .filter((h) => h.x >= 0 && h.x <= width && h.y >= 0 && h.y <= depth);

  // Detect only connectors genuinely near the PCB edge (<= 6 mm from edge)
  const usbPorts: EasyEdaUsbPort[] = [];
  for (const u of rawPorts) {
    const ux = (u.x - minX) * EASY_TO_MM;
    const uy = (maxY - u.y) * EASY_TO_MM;
    const candidates: { wall: WallSide; dist: number; pos: number }[] = [
      { wall: "left", dist: Math.abs(ux), pos: round1(uy) },
      { wall: "right", dist: Math.abs(width - ux), pos: round1(uy) },
      { wall: "front", dist: Math.abs(uy), pos: round1(ux) },
      { wall: "back", dist: Math.abs(depth - uy), pos: round1(ux) },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    if (candidates[0].dist <= u.maxEdgeDist) {
      usbPorts.push({
        wall: candidates[0].wall,
        pos: candidates[0].pos,
        label: u.label,
        width: u.w,
        height: u.h,
        centerAbovePcb: u.centerAbovePcb,
        shape: u.shape,
      });
    }
  }

  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts };
}

export function enclosureFromEasyEda(
  pcb: EasyEdaPcb,
  opts: { name?: string; height?: number; margin?: number } = {},
): EnclosureProposal {
  const wall = 2;
  const floor = 2;
  const standoffH = 4;
  const pcbThick = 1.6;
  // Realistic 1 mm clearance around the PCB so edge connectors sit flush with the wall
  const margin = opts.margin ?? 1;
  const pcbHeight = opts.height ?? 20;
  const name = opts.name ?? "PCB EasyEDA";

  const boxW = round1(pcb.width + 2 * (wall + margin));
  const boxD = round1(pcb.depth + 2 * (wall + margin));
  const boxH = Math.ceil(floor + standoffH + pcbThick + pcbHeight + 2);
  const offsetX = round1(wall + margin);
  const offsetY = round1(wall + margin);
  const pcbTopZ = floor + standoffH + pcbThick;

  const features: EnclosureFeature[] = [];

  // PCB standoffs aligned directly beneath EasyEDA mounting holes
  pcb.holes.forEach((h, i) => {
    const bore = round1(Math.max(1.8, Math.min(4.0, h.diameter - 0.4)));
    features.push({
      id: `eda_st_${i + 1}`,
      kind: "standoff",
      x: round1(offsetX + h.x),
      y: round1(offsetY + h.y),
      outerDiameter: round1(Math.max(5.5, bore + 3.0)),
      holeDiameter: bore,
      height: standoffH,
    });
  });

  // Wall cutouts centered directly on the connector axis (above the top PCB surface)
  pcb.usbPorts.forEach((u, i) => {
    const pos = u.wall === "front" || u.wall === "back" ? round1(offsetX + u.pos) : round1(offsetY + u.pos);
    features.push({
      id: `eda_port_${i + 1}`,
      kind: "wall-cutout",
      wall: u.wall,
      pos,
      z: round1(pcbTopZ + u.centerAbovePcb),
      width: u.width,
      height: u.height,
      shape: u.shape,
    });
  });

  return {
    id: "easyeda",
    title: `Boîtier ${name}`,
    description: `${pcb.width}×${pcb.depth} mm • jeu ${margin} mm • ${pcb.holes.length} plots • ${pcb.usbPorts.length} prise(s)`,
    placements: [
      {
        pcbId: "easyeda_pcb",
        name,
        x: offsetX,
        y: offsetY,
        width: pcb.width,
        depth: pcb.depth,
      },
    ],
    model: {
      width: boxW,
      depth: boxD,
      height: boxH,
      hollow: true,
      wallThickness: wall,
      floorThickness: floor,
      cornerRadius: 3,
      lidClosure: margin >= 6 ? "screws" : "snap",
      features,
    },
  };
}
