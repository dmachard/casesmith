import { XMLParser, XMLValidator } from "fast-xml-parser";
import { CadError } from "./errors";
import { inferConnectorPort, placePortOnBoardEdge, type PcbHole, type PcbImportGeometry } from "./pcbImport";

const MAX_EAGLE_XML_CHARS = 20 * 1024 * 1024;
const parser = new XMLParser({
  attributeNamePrefix: "",
  ignoreAttributes: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
});

type XmlRecord = Record<string, unknown>;
type Point = { x: number; y: number };
type RawHole = { x: number; y: number; diameter: number };

function asRecord(value: unknown): XmlRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as XmlRecord) : null;
}

function records(value: unknown): XmlRecord[] {
  if (Array.isArray(value)) return value.map(asRecord).filter((record): record is XmlRecord => record !== null);
  const record = asRecord(value);
  return record ? [record] : [];
}

function numberValue(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function numberAttribute(node: XmlRecord, name: string): number | null {
  return numberValue(node[name]);
}

function stringAttribute(node: XmlRecord, name: string): string {
  const value = node[name];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeAngle(angle: number): number {
  const fullTurn = Math.PI * 2;
  return ((angle % fullTurn) + fullTurn) % fullTurn;
}

function isAngleOnArc(angle: number, startAngle: number, sweep: number): boolean {
  const progress = sweep >= 0 ? normalizeAngle(angle - startAngle) : normalizeAngle(startAngle - angle);
  return progress <= Math.abs(sweep) + 1e-9;
}

function addArcExtrema(points: Point[], start: Point, end: Point, curveDegrees: number): void {
  const sweep = (curveDegrees * Math.PI) / 180;
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const chord = Math.hypot(chordX, chordY);
  if (!Number.isFinite(sweep) || Math.abs(sweep) < 1e-8 || chord < 1e-8) return;

  const halfSweep = sweep / 2;
  const sine = Math.sin(halfSweep);
  const tangent = Math.tan(halfSweep);
  if (Math.abs(sine) < 1e-8 || Math.abs(tangent) < 1e-8) return;

  const radius = chord / (2 * Math.abs(sine));
  const offset = chord / (2 * tangent);
  const midpointX = (start.x + end.x) / 2;
  const midpointY = (start.y + end.y) / 2;
  const centerX = midpointX - (chordY / chord) * offset;
  const centerY = midpointY + (chordX / chord) * offset;
  const startAngle = Math.atan2(start.y - centerY, start.x - centerX);

  for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
    if (Math.abs(sweep) >= Math.PI * 2 - 1e-9 || isAngleOnArc(angle, startAngle, sweep)) {
      points.push({ x: centerX + radius * Math.cos(angle), y: centerY + radius * Math.sin(angle) });
    }
  }
}

function outlinePoints(plain: XmlRecord): Point[] {
  const points: Point[] = [];

  for (const wire of records(plain.wire)) {
    if (stringAttribute(wire, "layer") !== "20") continue;
    const x1 = numberAttribute(wire, "x1");
    const y1 = numberAttribute(wire, "y1");
    const x2 = numberAttribute(wire, "x2");
    const y2 = numberAttribute(wire, "y2");
    if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
    const start = { x: x1, y: y1 };
    const end = { x: x2, y: y2 };
    points.push(start, end);
    const curve = numberAttribute(wire, "curve");
    if (curve !== null) addArcExtrema(points, start, end, curve);
  }

  for (const rectangle of records(plain.rectangle)) {
    if (stringAttribute(rectangle, "layer") !== "20") continue;
    const x1 = numberAttribute(rectangle, "x1");
    const y1 = numberAttribute(rectangle, "y1");
    const x2 = numberAttribute(rectangle, "x2");
    const y2 = numberAttribute(rectangle, "y2");
    if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
    points.push({ x: x1, y: y1 }, { x: x1, y: y2 }, { x: x2, y: y1 }, { x: x2, y: y2 });
  }

  for (const circle of records(plain.circle)) {
    if (stringAttribute(circle, "layer") !== "20") continue;
    const x = numberAttribute(circle, "x");
    const y = numberAttribute(circle, "y");
    const radius = numberAttribute(circle, "radius");
    if (x === null || y === null || radius === null || radius <= 0) continue;
    points.push({ x: x - radius, y }, { x: x + radius, y }, { x, y: y - radius }, { x, y: y + radius });
  }

  for (const polygon of records(plain.polygon)) {
    if (stringAttribute(polygon, "layer") !== "20") continue;
    const vertices = records(polygon.vertex);
    const parsedVertices = vertices.flatMap((vertex) => {
      const x = numberAttribute(vertex, "x");
      const y = numberAttribute(vertex, "y");
      return x === null || y === null ? [] : [{ point: { x, y }, curve: numberAttribute(vertex, "curve") ?? 0 }];
    });
    for (let index = 0; index < parsedVertices.length; index++) {
      const current = parsedVertices[index];
      const next = parsedVertices[(index + 1) % parsedVertices.length];
      points.push(current.point);
      if (current.curve) addArcExtrema(points, current.point, next.point, current.curve);
    }
  }

  return points;
}

function rotatedOffset(x: number, y: number, rotation: string): Point {
  const mirrored = /M/i.test(rotation);
  const degrees = Number(rotation.match(/-?\d+(?:\.\d+)?/)?.[0] ?? 0);
  const mirroredX = mirrored ? -x : x;
  const radians = (degrees * Math.PI) / 180;
  return {
    x: mirroredX * Math.cos(radians) - y * Math.sin(radians),
    y: mirroredX * Math.sin(radians) + y * Math.cos(radians),
  };
}

function collectHoles(
  plain: XmlRecord,
  board: XmlRecord,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): PcbHole[] {
  const rawHoles: RawHole[] = [];
  for (const hole of records(plain.hole)) {
    const x = numberAttribute(hole, "x");
    const y = numberAttribute(hole, "y");
    const diameter = numberAttribute(hole, "drill");
    if (x !== null && y !== null && diameter !== null) rawHoles.push({ x, y, diameter });
  }

  const libraries = records(asRecord(board.libraries)?.library);
  const packages = new Map<string, XmlRecord>();
  for (const library of libraries) {
    const libraryName = stringAttribute(library, "name");
    for (const pkg of records(asRecord(library.packages)?.package)) {
      packages.set(`${libraryName}:${stringAttribute(pkg, "name")}`, pkg);
    }
  }

  for (const element of records(asRecord(board.elements)?.element)) {
    const elementName = [element.name, element.value, element.package].map(String).join(" ");
    const packageName = stringAttribute(element, "package");
    const libraryName = stringAttribute(element, "library");
    const pkg = packages.get(`${libraryName}:${packageName}`);
    if (!pkg) continue;

    const originX = numberAttribute(element, "x");
    const originY = numberAttribute(element, "y");
    if (originX === null || originY === null) continue;
    const rotation = stringAttribute(element, "rot");
    const addPackageHole = (hole: XmlRecord) => {
      const x = numberAttribute(hole, "x") ?? 0;
      const y = numberAttribute(hole, "y") ?? 0;
      const diameter = numberAttribute(hole, "drill");
      if (diameter === null) return;
      const offset = rotatedOffset(x, y, rotation);
      rawHoles.push({ x: originX + offset.x, y: originY + offset.y, diameter });
    };

    for (const hole of records(pkg.hole)) addPackageHole(hole);
    if (/MOUNT(?:ING)?[\s_-]*HOLE/i.test(elementName)) {
      for (const pad of records(pkg.pad)) {
        if (numberAttribute(pad, "drill") !== null) addPackageHole(pad);
      }
    }
  }

  const holes: PcbHole[] = [];
  const seen = new Set<string>();
  for (const hole of rawHoles) {
    if (hole.diameter < 1.5 || hole.diameter > 12) continue;
    if (hole.x < minX || hole.x > maxX || hole.y < minY || hole.y > maxY) continue;
    const parsed = {
      x: round1(hole.x - minX),
      y: round1(hole.y - minY),
      diameter: round1(hole.diameter),
    };
    const key = `${parsed.x}:${parsed.y}:${parsed.diameter}`;
    if (!seen.has(key)) {
      seen.add(key);
      holes.push(parsed);
    }
  }
  return holes;
}

export function parseEagleBrd(raw: string): PcbImportGeometry {
  if (raw.length > MAX_EAGLE_XML_CHARS) {
    throw new CadError("ERR_EAGLE_TOO_LARGE", "Eagle board file exceeds the supported size limit.");
  }

  const xml = raw.replace(/<!DOCTYPE\s+eagle\s+SYSTEM\s+["'][^"']*["']\s*>/i, "");
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new CadError("ERR_EAGLE_XML", "Invalid Eagle board XML.");
  }

  const document = asRecord(parser.parse(xml));
  const drawing = asRecord(asRecord(document?.eagle)?.drawing);
  const board = asRecord(drawing?.board);
  const plain = asRecord(board?.plain);
  if (!board || !plain) {
    throw new CadError("ERR_EAGLE_BOARD", "This file does not contain an Eagle PCB board.");
  }

  const points = outlinePoints(plain);
  if (points.length < 2) {
    throw new CadError("ERR_EAGLE_OUTLINE", "Eagle PCB outline not found on Dimension layer 20.");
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
    throw new CadError("ERR_EAGLE_DIMS", "Eagle PCB dimensions are too small or invalid.");
  }

  const holes = collectHoles(plain, board, minX, maxX, minY, maxY);
  const usbPorts = [];
  for (const element of records(asRecord(board.elements)?.element)) {
    const connector = inferConnectorPort(
      [element.name, element.value, element.package, element.library].map(String).join(" "),
    );
    if (!connector) continue;
    const x = numberAttribute(element, "x");
    const y = numberAttribute(element, "y");
    if (x === null || y === null) continue;
    const port = placePortOnBoardEdge(x - minX, y - minY, width, depth, connector);
    if (port) usbPorts.push(port);
  }

  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts };
}
