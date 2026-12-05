import { CadError } from "./errors";
import {
  inferConnectorPort,
  placePortOnBoardEdge,
  type PcbHole,
  type PcbImportGeometry,
  type PcbPort,
} from "./pcbImport";

const MAX_KICAD_CHARS = 20 * 1024 * 1024;
const MAX_SEXPR_DEPTH = 256;

type SExpr = string | SExpr[];
interface Point {
  x: number;
  y: number;
}

class SExprParseError extends Error {}

function parseSExpression(source: string): SExpr {
  const roots: SExpr[] = [];
  const stack: SExpr[][] = [roots];
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index++;
      continue;
    }
    if (char === ";") {
      while (index < source.length && source[index] !== "\n") index++;
      continue;
    }
    if (char === "(") {
      if (stack.length >= MAX_SEXPR_DEPTH) throw new SExprParseError("KiCad expression nesting is too deep.");
      const list: SExpr[] = [];
      stack[stack.length - 1].push(list);
      stack.push(list);
      index++;
      continue;
    }
    if (char === ")") {
      if (stack.length === 1) throw new SExprParseError("Unexpected closing parenthesis in KiCad file.");
      stack.pop();
      index++;
      continue;
    }
    if (char === '"') {
      index++;
      let value = "";
      let closed = false;
      while (index < source.length) {
        const current = source[index++];
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === "\\") {
          if (index >= source.length) break;
          const escaped = source[index++];
          value += escaped === "n" ? "\n" : escaped === "r" ? "\r" : escaped === "t" ? "\t" : escaped;
        } else {
          value += current;
        }
      }
      if (!closed) throw new SExprParseError("Unterminated string in KiCad file.");
      stack[stack.length - 1].push(value);
      continue;
    }

    const start = index;
    while (index < source.length && !/[\s();]/.test(source[index])) index++;
    if (index === start) throw new SExprParseError("Invalid token in KiCad file.");
    stack[stack.length - 1].push(source.slice(start, index));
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

function pointChild(node: SExpr[], name: string): Point | null {
  const point = child(node, name);
  if (!point) return null;
  const x = numberAt(point, 1);
  const y = numberAt(point, 2);
  return x === null || y === null ? null : { x, y };
}

function normalizeAngle(angle: number): number {
  const fullTurn = Math.PI * 2;
  return ((angle % fullTurn) + fullTurn) % fullTurn;
}

function isAngleOnArc(angle: number, startAngle: number, sweep: number): boolean {
  const progress = sweep >= 0 ? normalizeAngle(angle - startAngle) : normalizeAngle(startAngle - angle);
  return progress <= Math.abs(sweep) + 1e-9;
}

function addArcPoints(points: Point[], start: Point, mid: Point, end: Point): void {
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

function addArcPointsFromAngle(points: Point[], start: Point, end: Point, angleDegrees: number): void {
  const sweep = (angleDegrees * Math.PI) / 180;
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const chord = Math.hypot(chordX, chordY);
  if (!Number.isFinite(sweep) || Math.abs(sweep) < 1e-8 || chord < 1e-8) {
    points.push(start, end);
    return;
  }

  const halfSweep = sweep / 2;
  const tangent = Math.tan(halfSweep);
  const sine = Math.sin(halfSweep);
  if (Math.abs(tangent) < 1e-8 || Math.abs(sine) < 1e-8) {
    points.push(start, end);
    return;
  }

  const radius = chord / (2 * Math.abs(sine));
  const offset = chord / (2 * tangent);
  const midpointX = (start.x + end.x) / 2;
  const midpointY = (start.y + end.y) / 2;
  const centerX = midpointX - (chordY / chord) * offset;
  const centerY = midpointY + (chordX / chord) * offset;
  const startAngle = Math.atan2(start.y - centerY, start.x - centerX);
  points.push(start, end);

  for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
    if (Math.abs(sweep) >= Math.PI * 2 - 1e-9 || isAngleOnArc(angle, startAngle, sweep)) {
      points.push({ x: centerX + radius * Math.cos(angle), y: centerY + radius * Math.sin(angle) });
    }
  }
}

function outlinePoints(board: SExpr[]): Point[] {
  const points: Point[] = [];
  for (const entry of board) {
    if (!isList(entry)) continue;
    const kind = atom(entry[0]);
    if (!kind || !kind.startsWith("gr_") || atom(child(entry, "layer")?.[1]) !== "Edge.Cuts") continue;

    if (kind === "gr_line" || kind === "gr_rect") {
      const start = pointChild(entry, "start");
      const end = pointChild(entry, "end");
      if (start && end) points.push(start, end);
    } else if (kind === "gr_poly") {
      const vertices = child(entry, "pts");
      if (vertices) {
        for (const xy of children(vertices, "xy")) {
          const x = numberAt(xy, 1);
          const y = numberAt(xy, 2);
          if (x !== null && y !== null) points.push({ x, y });
        }
      }
    } else if (kind === "gr_arc") {
      const start = pointChild(entry, "start");
      const mid = pointChild(entry, "mid");
      const end = pointChild(entry, "end");
      if (start && end) {
        if (mid) {
          addArcPoints(points, start, mid, end);
        } else {
          const angle = child(entry, "angle");
          const degrees = angle ? numberAt(angle, 1) : null;
          if (degrees === null) points.push(start, end);
          else addArcPointsFromAngle(points, start, end, degrees);
        }
      }
    } else if (kind === "gr_circle") {
      const center = pointChild(entry, "center");
      const end = pointChild(entry, "end");
      if (!center || !end) continue;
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
  }
  return points;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function footprintProperty(footprint: SExpr[], name: string): string {
  for (const property of children(footprint, "property")) {
    if (atom(property[1]) === name) return atom(property[2]) ?? "";
  }
  return "";
}

function footprintOffset(point: Point, origin: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  return {
    x: origin.x + point.x * Math.cos(radians) - point.y * Math.sin(radians),
    y: origin.y + point.x * Math.sin(radians) + point.y * Math.cos(radians),
  };
}

function collectFootprintData(
  board: SExpr[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  width: number,
  depth: number,
): { holes: PcbHole[]; usbPorts: PcbPort[] } {
  const holes: PcbHole[] = [];
  const seenHoles = new Set<string>();
  const usbPorts: PcbPort[] = [];

  for (const footprint of [...children(board, "footprint"), ...children(board, "module")]) {
    const name = atom(footprint[1]) ?? "";
    const value = footprintProperty(footprint, "Value");
    const reference = footprintProperty(footprint, "Reference");
    const description = atom(child(footprint, "descr")?.[1]) ?? "";
    const tags = atom(child(footprint, "tags")?.[1]) ?? "";
    const identity = [name, value, description, tags].join(" ");
    const at = child(footprint, "at");
    const originX = at ? numberAt(at, 1) : null;
    const originY = at ? numberAt(at, 2) : null;
    if (originX === null || originY === null) continue;
    const rotation = at ? (numberAt(at, 3) ?? 0) : 0;

    const connector = inferConnectorPort([identity, reference].join(" "));
    if (connector) {
      const port = placePortOnBoardEdge(originX - minX, maxY - originY, width, depth, connector);
      if (port) usbPorts.push(port);
    }

    if (!/mount(?:ing)?[\s_-]*hole|screw[\s_-]*hole/i.test(identity)) continue;
    for (const pad of children(footprint, "pad")) {
      const padType = atom(pad[2]);
      if (padType !== "thru_hole" && padType !== "np_thru_hole") continue;
      const drill = child(pad, "drill");
      if (!drill || atom(drill[1]) === "oval") continue;
      const diameter = numberAt(drill, 1);
      if (diameter === null || diameter < 1.5 || diameter > 12) continue;

      const localAt = child(pad, "at");
      const local = {
        x: localAt ? (numberAt(localAt, 1) ?? 0) : 0,
        y: localAt ? (numberAt(localAt, 2) ?? 0) : 0,
      };
      const position = footprintOffset(local, { x: originX, y: originY }, rotation);
      if (
        position.x < minX - 0.01 ||
        position.x > maxX + 0.01 ||
        position.y < minY - 0.01 ||
        position.y > maxY + 0.01
      ) {
        continue;
      }

      const hole = {
        x: round1(position.x - minX),
        y: round1(maxY - position.y),
        diameter: round1(diameter),
      };
      const key = `${hole.x}:${hole.y}:${hole.diameter}`;
      if (!seenHoles.has(key)) {
        seenHoles.add(key);
        holes.push(hole);
      }
    }
  }

  return { holes, usbPorts };
}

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

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  const width = round1(maxX - minX);
  const depth = round1(maxY - minY);
  if (width < 5 || depth < 5) {
    throw new CadError("ERR_KICAD_DIMS", "KiCad PCB dimensions are too small or invalid.");
  }

  const { holes, usbPorts } = collectFootprintData(parsed, minX, maxX, minY, maxY, width, depth);
  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts };
}
