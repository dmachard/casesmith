import { CadError } from "../errors";
import {
  addArcExtremaFromAngle,
  computePointBounds,
  inferConnectorPort,
  inferPushButton,
  isAngleOnArc,
  normalizeAngle,
  placePortOnBoardEdge,
  round1,
  type PcbButton,
  type PcbHole,
  type PcbImportGeometry,
  type PcbPort,
  type Point2D,
} from "./pcbImport";

const MAX_KICAD_CHARS = 20 * 1024 * 1024;
const MAX_SEXPR_DEPTH = 256;

type SExpr = string | SExpr[];

class SExprParseError extends Error {}

function readQuotedSExprString(source: string, start: number): { value: string; nextIndex: number } {
  let index = start + 1;
  let value = "";
  while (index < source.length) {
    const current = source[index++];
    if (current === '"') return { value, nextIndex: index };
    if (current === "\\") {
      if (index >= source.length) break;
      const escaped = source[index++];
      value += escaped === "n" ? "\n" : escaped === "r" ? "\r" : escaped === "t" ? "\t" : escaped;
    } else {
      value += current;
    }
  }
  throw new SExprParseError("Unterminated string in KiCad file.");
}

function readSExprAtom(source: string, index: number): { value: string; nextIndex: number } {
  const start = index;
  while (index < source.length && !/[\s();]/.test(source[index])) index++;
  if (index === start) throw new SExprParseError("Invalid token in KiCad file.");
  return { value: source.slice(start, index), nextIndex: index };
}

function parseSExpression(source: string): SExpr {
  const roots: SExpr[] = [];
  const stack: SExpr[][] = [roots];
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index++;
    } else if (char === ";") {
      while (index < source.length && source[index] !== "\n") index++;
    } else if (char === "(") {
      if (stack.length >= MAX_SEXPR_DEPTH) throw new SExprParseError("KiCad expression nesting is too deep.");
      const list: SExpr[] = [];
      stack[stack.length - 1].push(list);
      stack.push(list);
      index++;
    } else if (char === ")") {
      if (stack.length === 1) throw new SExprParseError("Unexpected closing parenthesis in KiCad file.");
      stack.pop();
      index++;
    } else if (char === '"') {
      const str = readQuotedSExprString(source, index);
      stack[stack.length - 1].push(str.value);
      index = str.nextIndex;
    } else {
      const tok = readSExprAtom(source, index);
      stack[stack.length - 1].push(tok.value);
      index = tok.nextIndex;
    }
  }
  if (stack.length !== 1 || roots.length !== 1 || !Array.isArray(roots[0])) {
    throw new SExprParseError("Unbalanced or incomplete KiCad expression.");
  }
  return roots[0];
}

function isList(value: SExpr | undefined): value is SExpr[] {
  return Array.isArray(value);
}

function atom(value: SExpr | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function child(node: SExpr[], name: string): SExpr[] | undefined {
  return node.find((entry): entry is SExpr[] => isList(entry) && entry[0] === name);
}

function children(node: SExpr[], name: string): SExpr[][] {
  return node.filter((entry): entry is SExpr[] => isList(entry) && entry[0] === name);
}

function numberAt(node: SExpr[], index: number): number | null {
  const value = atom(node[index]);
  if (value === null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function pointChild(node: SExpr[], name: string): Point2D | null {
  const point = child(node, name);
  if (!point) return null;
  const x = numberAt(point, 1);
  const y = numberAt(point, 2);
  return x === null || y === null ? null : { x, y };
}

function addArcPoints(points: Point2D[], start: Point2D, mid: Point2D, end: Point2D): void {
  points.push(start, mid, end);
  const determinant = 2 * (start.x * (mid.y - end.y) + mid.x * (end.y - start.y) + end.x * (start.y - mid.y));
  if (Math.abs(determinant) < 1e-9) return;

  const startLength = start.x ** 2 + start.y ** 2;
  const midLength = mid.x ** 2 + mid.y ** 2;
  const endLength = end.x ** 2 + end.y ** 2;
  const centerX =
    (startLength * (mid.y - end.y) + midLength * (end.y - start.y) + endLength * (start.y - mid.y)) / determinant;
  const centerY =
    (startLength * (end.x - mid.x) + midLength * (start.x - end.x) + endLength * (mid.x - start.x)) / determinant;
  const radius = Math.hypot(start.x - centerX, start.y - centerY);
  const startAngle = Math.atan2(start.y - centerY, start.x - centerX);
  const midAngle = Math.atan2(mid.y - centerY, mid.x - centerX);
  const endAngle = Math.atan2(end.y - centerY, end.x - centerX);
  const counterclockwiseSweep = normalizeAngle(endAngle - startAngle);
  const midProgress = normalizeAngle(midAngle - startAngle);
  const sweep =
    midProgress <= counterclockwiseSweep + 1e-9 ? counterclockwiseSweep : counterclockwiseSweep - Math.PI * 2;

  for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
    if (isAngleOnArc(angle, startAngle, sweep)) {
      points.push({ x: centerX + radius * Math.cos(angle), y: centerY + radius * Math.sin(angle) });
    }
  }
}

function appendArcOutlinePoints(points: Point2D[], entry: SExpr[]): void {
  const start = pointChild(entry, "start");
  const mid = pointChild(entry, "mid");
  const end = pointChild(entry, "end");
  if (!start || !end) return;
  if (mid) {
    addArcPoints(points, start, mid, end);
    return;
  }
  points.push(start, end);
  const degrees = child(entry, "angle") ? numberAt(child(entry, "angle")!, 1) : null;
  if (degrees !== null) addArcExtremaFromAngle(points, start, end, degrees);
}

function appendCircleOutlinePoints(points: Point2D[], entry: SExpr[]): void {
  const center = pointChild(entry, "center");
  const end = pointChild(entry, "end");
  if (!center || !end) return;
  const radius = Math.hypot(end.x - center.x, end.y - center.y);
  if (radius > 0) {
    points.push(
      { x: center.x - radius, y: center.y },
      { x: center.x + radius, y: center.y },
      { x: center.x, y: center.y - radius },
      { x: center.x, y: center.y + radius },
    );
  }
}

function appendPolyOutlinePoints(points: Point2D[], entry: SExpr[]): void {
  const vertices = child(entry, "pts");
  if (!vertices) return;
  for (const xy of children(vertices, "xy")) {
    const x = numberAt(xy, 1);
    const y = numberAt(xy, 2);
    if (x !== null && y !== null) points.push({ x, y });
  }
}

function outlinePoints(board: SExpr[]): Point2D[] {
  const points: Point2D[] = [];
  for (const entry of board) {
    if (!isList(entry)) continue;
    const kind = atom(entry[0]);
    if (!kind || !kind.startsWith("gr_") || atom(child(entry, "layer")?.[1]) !== "Edge.Cuts") continue;

    if (kind === "gr_line" || kind === "gr_rect") {
      const start = pointChild(entry, "start");
      const end = pointChild(entry, "end");
      if (start && end) points.push(start, end);
    } else if (kind === "gr_poly") {
      appendPolyOutlinePoints(points, entry);
    } else if (kind === "gr_arc") {
      appendArcOutlinePoints(points, entry);
    } else if (kind === "gr_circle") {
      appendCircleOutlinePoints(points, entry);
    }
  }
  return points;
}

function footprintProperty(footprint: SExpr[], name: string): string {
  for (const property of children(footprint, "property")) {
    if (atom(property[1]) === name) return atom(property[2]) ?? "";
  }
  return "";
}

function footprintOffset(point: Point2D, origin: Point2D, degrees: number): Point2D {
  const radians = (degrees * Math.PI) / 180;
  return {
    x: origin.x + point.x * Math.cos(radians) - point.y * Math.sin(radians),
    y: origin.y + point.x * Math.sin(radians) + point.y * Math.cos(radians),
  };
}

function isInsidePcbBounds(pos: Point2D, bounds: { minX: number; maxX: number; minY: number; maxY: number }): boolean {
  return (
    pos.x >= bounds.minX - 0.01 &&
    pos.x <= bounds.maxX + 0.01 &&
    pos.y >= bounds.minY - 0.01 &&
    pos.y <= bounds.maxY + 0.01
  );
}

function collectMountHolesFromFootprint(
  footprint: SExpr[],
  originX: number,
  originY: number,
  rotation: number,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  seenHoles: Set<string>,
  holes: PcbHole[],
): void {
  for (const pad of children(footprint, "pad")) {
    const padType = atom(pad[2]);
    if (padType !== "thru_hole" && padType !== "np_thru_hole") continue;
    const drill = child(pad, "drill");
    if (!drill || atom(drill[1]) === "oval") continue;
    const diameter = numberAt(drill, 1);
    if (diameter === null || diameter < 1.5 || diameter > 12) continue;

    const localAt = child(pad, "at");
    const local = { x: localAt ? (numberAt(localAt, 1) ?? 0) : 0, y: localAt ? (numberAt(localAt, 2) ?? 0) : 0 };
    const pos = footprintOffset(local, { x: originX, y: originY }, rotation);
    if (!isInsidePcbBounds(pos, bounds)) continue;
    const hole = { x: round1(pos.x - bounds.minX), y: round1(bounds.maxY - pos.y), diameter: round1(diameter) };
    const key = `${hole.x}:${hole.y}:${hole.diameter}`;
    if (!seenHoles.has(key)) {
      seenHoles.add(key);
      holes.push(hole);
    }
  }
}

function readFootprintIdentity(footprint: SExpr[]): string {
  return [
    atom(footprint[1]) ?? "",
    footprintProperty(footprint, "Value"),
    atom(child(footprint, "descr")?.[1]) ?? "",
    atom(child(footprint, "tags")?.[1]) ?? "",
  ].join(" ");
}

function processKicadFootprint(
  footprint: SExpr[],
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  width: number,
  depth: number,
  out: { holes: PcbHole[]; seenHoles: Set<string>; usbPorts: PcbPort[]; buttons: PcbButton[] },
): void {
  const at = child(footprint, "at");
  const originX = at ? numberAt(at, 1) : null;
  const originY = at ? numberAt(at, 2) : null;
  if (originX === null || originY === null) return;
  const identity = readFootprintIdentity(footprint);
  const reference = footprintProperty(footprint, "Reference");
  const bx = originX - bounds.minX;
  const by = bounds.maxY - originY;
  const connector = inferConnectorPort(`${identity} ${reference}`);
  if (connector) {
    const port = placePortOnBoardEdge(bx, by, width, depth, connector);
    if (port) out.usbPorts.push(port);
  }
  const buttonHint = inferPushButton(identity, reference);
  if (buttonHint && bx >= 0 && bx <= width && by >= 0 && by <= depth) {
    out.buttons.push({ x: round1(bx), y: round1(by), ...buttonHint });
  }
  if (/mount(?:ing)?[\s_-]*hole|screw[\s_-]*hole/i.test(identity)) {
    collectMountHolesFromFootprint(
      footprint,
      originX,
      originY,
      at ? (numberAt(at, 3) ?? 0) : 0,
      bounds,
      out.seenHoles,
      out.holes,
    );
  }
}

function collectFootprintData(
  board: SExpr[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  width: number,
  depth: number,
): { holes: PcbHole[]; usbPorts: PcbPort[]; buttons: PcbButton[] } {
  const out = {
    holes: [] as PcbHole[],
    seenHoles: new Set<string>(),
    usbPorts: [] as PcbPort[],
    buttons: [] as PcbButton[],
  };
  const bounds = { minX, maxX, minY, maxY };
  for (const footprint of [...children(board, "footprint"), ...children(board, "module")]) {
    processKicadFootprint(footprint, bounds, width, depth, out);
  }
  return { holes: out.holes, usbPorts: out.usbPorts, buttons: out.buttons };
}

/** Parses a KiCad `.kicad_pcb` S-expression board file into normalized outline bounds, mounting holes, and edge ports. */
export function parseKicadPcb(raw: string): PcbImportGeometry {
  if (raw.length > MAX_KICAD_CHARS) {
    throw new CadError("ERR_KICAD_TOO_LARGE", "KiCad board file exceeds the supported size limit.");
  }

  let parsed: SExpr;
  try {
    parsed = parseSExpression(raw);
  } catch (error) {
    if (error instanceof SExprParseError) {
      throw new CadError("ERR_KICAD_FORMAT", "Invalid KiCad PCB file.");
    }
    throw error;
  }
  if (!isList(parsed) || atom(parsed[0]) !== "kicad_pcb") {
    throw new CadError("ERR_KICAD_BOARD", "This file does not contain a KiCad PCB board.");
  }

  const points = outlinePoints(parsed);
  if (points.length < 2) {
    throw new CadError("ERR_KICAD_OUTLINE", "KiCad PCB outline not found on the Edge.Cuts layer.");
  }

  const { minX, maxX, minY, maxY } = computePointBounds(points);

  const width = round1(maxX - minX);
  const depth = round1(maxY - minY);
  if (width < 5 || depth < 5) {
    throw new CadError("ERR_KICAD_DIMS", "KiCad PCB dimensions are too small or invalid.");
  }

  const { holes, usbPorts, buttons } = collectFootprintData(parsed, minX, maxX, minY, maxY, width, depth);
  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts, buttons };
}
