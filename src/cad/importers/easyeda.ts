import { CadError } from "../errors";
import { r1 as round1 } from "../math";
import {
  inferConnectorPort,
  inferPushButton,
  placePortOnBoardEdge,
  type ConnectorPortHint,
  type PcbButton,
  type PcbImportGeometry,
  type PcbHole,
  type PcbPort,
} from "./pcbImport";

const EASY_TO_MM = 0.254; // 1 EasyEDA Standard unit = 10 mil = 0.254 mm
const MAX_EASYEDA_SHAPES = 100_000;

export type EasyEdaPcb = PcbImportGeometry;

function isEasyEdaSchematic(doc: Record<string, unknown>): boolean {
  const head = typeof doc.head === "object" && doc.head !== null ? (doc.head as Record<string, unknown>) : null;
  return (
    doc.docType === "5" ||
    doc.docType === "1" ||
    head?.docType === "1" ||
    head?.docType === "5" ||
    (Array.isArray(doc.schematics) && !Array.isArray(doc.pcbs) && !Array.isArray(doc.shape))
  );
}

function unwrapEasyEdaDoc(doc: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(doc.pcbs) && doc.pcbs.length > 0 && typeof doc.pcbs[0] === "object" && doc.pcbs[0] !== null) {
    const firstPcb = doc.pcbs[0] as Record<string, unknown>;
    return (firstPcb.dataStr && typeof firstPcb.dataStr === "object" ? firstPcb.dataStr : firstPcb) as Record<
      string,
      unknown
    >;
  }
  return doc.dataStr && typeof doc.dataStr === "object" ? (doc.dataStr as Record<string, unknown>) : doc;
}

interface EasyEdaParsedShapes {
  outlinePts: [number, number][];
  rawHoles: { x: number; y: number; dMm: number }[];
  rawPorts: { x: number; y: number; hint: ConnectorPortHint }[];
  rawButtons: { x: number; y: number; hint: Omit<PcbButton, "x" | "y"> }[];
}

type EasyEdaShapeHandler = (parts: string[], entry: string, acc: EasyEdaParsedShapes) => void;

const EASYEDA_SHAPE_HANDLERS: Record<string, EasyEdaShapeHandler> = {
  TRACK(parts, _entry, acc) {
    if (parts[2] !== "10" || !parts[4]) return;
    const nums = parts[4]
      .trim()
      .split(/\s+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n));
    for (let i = 0; i + 1 < nums.length; i += 2) acc.outlinePts.push([nums[i], nums[i + 1]]);
  },
  ARC(parts, _entry, acc) {
    if (parts[2] !== "10" || !parts[4]) return;
    const matches = parts[4].match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (matches.length >= 2) acc.outlinePts.push([matches[0], matches[1]]);
    if (matches.length >= 9) acc.outlinePts.push([matches[matches.length - 2], matches[matches.length - 1]]);
  },
  RECT(parts, _entry, acc) {
    if (parts[5] !== "10") return;
    const [x, y, w, h] = [Number(parts[1]), Number(parts[2]), Number(parts[3]), Number(parts[4])];
    if (![x, y, w, h].some(Number.isNaN)) acc.outlinePts.push([x, y], [x + w, y + h]);
  },
  HOLE(parts, _entry, acc) {
    const [x, y, r] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    if (![x, y, r].some(Number.isNaN) && r > 0) acc.rawHoles.push({ x, y, dMm: r * 2 * EASY_TO_MM });
  },
  PAD(parts, _entry, acc) {
    const [x, y, holeR] = [Number(parts[2]), Number(parts[3]), Number(parts[9])];
    const dMm = holeR * 2 * EASY_TO_MM;
    if (![x, y, holeR].some(Number.isNaN) && dMm >= 2.0) acc.rawHoles.push({ x, y, dMm });
  },
  LIB(parts, entry, acc) {
    const [x, y] = [Number(parts[1]), Number(parts[2])];
    if (Number.isNaN(x) || Number.isNaN(y)) return;
    const attrStr = entry.split("#@$")[0].split("~")[3] ?? "";
    const pkgMatch = attrStr.match(/package`([^`]+)`/i);
    const hint = inferConnectorPort(pkgMatch ? pkgMatch[1] : attrStr);
    if (hint) acc.rawPorts.push({ x, y, hint });
    const buttonHint = inferPushButton(attrStr, attrStr.match(/Prefix`([^`]+)`/i)?.[1] ?? "");
    if (buttonHint) acc.rawButtons.push({ x, y, hint: buttonHint });
  },
};
EASYEDA_SHAPE_HANDLERS.FOOTPRINT = EASYEDA_SHAPE_HANDLERS.LIB;

function parseEasyEdaShapeEntry(entry: string, acc: EasyEdaParsedShapes): void {
  const parts = entry.split("~");
  EASYEDA_SHAPE_HANDLERS[parts[0]]?.(parts, entry, acc);
}

function resolveEasyEdaBounds(
  outlinePts: [number, number][],
  doc: Record<string, unknown>,
): { minX: number; maxX: number; minY: number; maxY: number } {
  if (outlinePts.length >= 2) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of outlinePts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { minX, maxX, minY, maxY };
  }
  if (doc.BBox && typeof doc.BBox === "object") {
    const bb = doc.BBox as Record<string, unknown>;
    const [bx, by, bw, bh] = [Number(bb.x), Number(bb.y), Number(bb.width), Number(bb.height)];
    if ([bx, by, bw, bh].some(Number.isNaN) || bw <= 0 || bh <= 0) {
      throw new CadError("ERR_EASYEDA_OUTLINE", "EasyEDA PCB outline not found (layer 10 or BBox).");
    }
    return { minX: bx, maxX: bx + bw, minY: by, maxY: by + bh };
  }
  throw new CadError(
    "ERR_EASYEDA_NOT_PCB",
    "This file does not look like an EasyEDA PCB (neither layer 10 nor BBox found).",
  );
}

function extractEasyEdaShapes(doc: Record<string, unknown>): string[] {
  if (!Array.isArray(doc.shape)) return [];
  if (doc.shape.length > MAX_EASYEDA_SHAPES) {
    throw new CadError("ERR_EASYEDA_JSON", `EasyEDA PCB file is too large (exceeds ${MAX_EASYEDA_SHAPES} shapes).`);
  }
  return (doc.shape as unknown[]).filter((s): s is string => typeof s === "string");
}

/** Parses an EasyEDA PCB JSON export (Standard or Pro wrapper) into board dimensions, mounting holes, and USB ports. */
export function parseEasyEdaJson(raw: unknown): EasyEdaPcb {
  if (!raw || typeof raw !== "object") {
    throw new CadError("ERR_EASYEDA_JSON", "Invalid EasyEDA JSON file.");
  }
  const initialDoc = raw as Record<string, unknown>;
  if (isEasyEdaSchematic(initialDoc)) {
    throw new CadError(
      "ERR_EASYEDA_SCHEMATIC",
      "This file is an EasyEDA Schematic (not a PCB). Open the PCB tab in EasyEDA, then click File → Export → EasyEDA…",
    );
  }
  const doc = unwrapEasyEdaDoc(initialDoc);
  const shapes = extractEasyEdaShapes(doc);
  const parsed: EasyEdaParsedShapes = { outlinePts: [], rawHoles: [], rawPorts: [], rawButtons: [] };
  for (const entry of shapes) parseEasyEdaShapeEntry(entry, parsed);

  const { minX, maxX, minY, maxY } = resolveEasyEdaBounds(parsed.outlinePts, doc);
  const width = round1((maxX - minX) * EASY_TO_MM);
  const depth = round1((maxY - minY) * EASY_TO_MM);
  if (width < 5 || depth < 5) {
    throw new CadError("ERR_EASYEDA_DIMS", "EasyEDA PCB dimensions are too small or invalid.");
  }

  const holes: PcbHole[] = parsed.rawHoles
    .filter((h) => h.dMm >= 1.5 && h.dMm <= 12)
    .map((h) => ({
      x: round1((h.x - minX) * EASY_TO_MM),
      y: round1((maxY - h.y) * EASY_TO_MM),
      diameter: round1(h.dMm),
    }))
    .filter((h) => h.x >= 0 && h.x <= width && h.y >= 0 && h.y <= depth);

  const usbPorts: PcbPort[] = [];
  for (const u of parsed.rawPorts) {
    const port = placePortOnBoardEdge((u.x - minX) * EASY_TO_MM, (maxY - u.y) * EASY_TO_MM, width, depth, u.hint);
    if (port) usbPorts.push(port);
  }

  const buttons: PcbButton[] = [];
  for (const b of parsed.rawButtons) {
    const bx = round1((b.x - minX) * EASY_TO_MM);
    const by = round1((maxY - b.y) * EASY_TO_MM);
    if (bx >= 0 && bx <= width && by >= 0 && by <= depth) buttons.push({ x: bx, y: by, ...b.hint });
  }

  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts, buttons };
}
