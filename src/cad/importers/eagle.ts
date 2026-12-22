import { XMLParser, XMLValidator } from "fast-xml-parser";
import { CadError } from "../errors";
import {
  addArcExtremaFromAngle,
  computePointBounds,
  inferConnectorPort,
  inferPushButton,
  placePortOnBoardEdge,
  round1,
  type PcbButton,
  type PcbHole,
  type PcbImportGeometry,
  type PcbPort,
  type Point2D,
} from "./pcbImport";

const MAX_EAGLE_XML_CHARS = 20 * 1024 * 1024;
const parser = new XMLParser({
  attributeNamePrefix: "",
  ignoreAttributes: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
});

type XmlRecord = Record<string, unknown>;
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

function appendEagleWireAndRectPoints(plain: XmlRecord, points: Point2D[]): void {
  for (const wire of records(plain.wire)) {
    if (stringAttribute(wire, "layer") !== "20") continue;
    const [x1, y1, x2, y2] = [
      numberAttribute(wire, "x1"),
      numberAttribute(wire, "y1"),
      numberAttribute(wire, "x2"),
      numberAttribute(wire, "y2"),
    ];
    if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
    const start = { x: x1, y: y1 };
    const end = { x: x2, y: y2 };
    points.push(start, end);
    const curve = numberAttribute(wire, "curve");
    if (curve !== null) addArcExtremaFromAngle(points, start, end, curve);
  }
  for (const rect of records(plain.rectangle)) {
    if (stringAttribute(rect, "layer") !== "20") continue;
    const [x1, y1, x2, y2] = [
      numberAttribute(rect, "x1"),
      numberAttribute(rect, "y1"),
      numberAttribute(rect, "x2"),
      numberAttribute(rect, "y2"),
    ];
    if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
    points.push({ x: x1, y: y1 }, { x: x1, y: y2 }, { x: x2, y: y1 }, { x: x2, y: y2 });
  }
}

function outlinePoints(plain: XmlRecord): Point2D[] {
  const points: Point2D[] = [];
  appendEagleWireAndRectPoints(plain, points);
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
    const parsedVertices = records(polygon.vertex).flatMap((vertex) => {
      const x = numberAttribute(vertex, "x");
      const y = numberAttribute(vertex, "y");
      return x === null || y === null ? [] : [{ point: { x, y }, curve: numberAttribute(vertex, "curve") ?? 0 }];
    });
    for (let index = 0; index < parsedVertices.length; index++) {
      const current = parsedVertices[index];
      const next = parsedVertices[(index + 1) % parsedVertices.length];
      points.push(current.point);
      if (current.curve) addArcExtremaFromAngle(points, current.point, next.point, current.curve);
    }
  }
  return points;
}

function rotatedOffset(x: number, y: number, rotation: string): Point2D {
  const mirrored = /M/i.test(rotation);
  const degrees = Number(rotation.match(/-?\d+(?:\.\d+)?/)?.[0] ?? 0);
  const mirroredX = mirrored ? -x : x;
  const radians = (degrees * Math.PI) / 180;
  return {
    x: mirroredX * Math.cos(radians) - y * Math.sin(radians),
    y: mirroredX * Math.sin(radians) + y * Math.cos(radians),
  };
}

function deduplicateHoles(rawHoles: RawHole[], minX: number, maxX: number, minY: number, maxY: number): PcbHole[] {
  const holes: PcbHole[] = [];
  const seen = new Set<string>();
  for (const hole of rawHoles) {
    if (hole.diameter < 1.5 || hole.diameter > 12) continue;
    if (hole.x < minX || hole.x > maxX || hole.y < minY || hole.y > maxY) continue;
    const parsed = { x: round1(hole.x - minX), y: round1(hole.y - minY), diameter: round1(hole.diameter) };
    const key = `${parsed.x}:${parsed.y}:${parsed.diameter}`;
    if (!seen.has(key)) {
      seen.add(key);
      holes.push(parsed);
    }
  }
  return holes;
}

function buildEaglePackageMap(board: XmlRecord): Map<string, XmlRecord> {
  const packages = new Map<string, XmlRecord>();
  for (const library of records(asRecord(board.libraries)?.library)) {
    const libraryName = stringAttribute(library, "name");
    for (const pkg of records(asRecord(library.packages)?.package)) {
      packages.set(`${libraryName}:${stringAttribute(pkg, "name")}`, pkg);
    }
  }
  return packages;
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

  const packages = buildEaglePackageMap(board);
  for (const element of records(asRecord(board.elements)?.element)) {
    const pkg = packages.get(`${stringAttribute(element, "library")}:${stringAttribute(element, "package")}`);
    const originX = numberAttribute(element, "x");
    const originY = numberAttribute(element, "y");
    if (!pkg || originX === null || originY === null) continue;
    const rotation = stringAttribute(element, "rot");
    const addPackageHole = (hole: XmlRecord) => {
      const diameter = numberAttribute(hole, "drill");
      if (diameter === null) return;
      const offset = rotatedOffset(numberAttribute(hole, "x") ?? 0, numberAttribute(hole, "y") ?? 0, rotation);
      rawHoles.push({ x: originX + offset.x, y: originY + offset.y, diameter });
    };
    for (const hole of records(pkg.hole)) addPackageHole(hole);
    if (/MOUNT(?:ING)?[\s_-]*HOLE/i.test([element.name, element.value, element.package].map(String).join(" "))) {
      for (const pad of records(pkg.pad)) {
        if (numberAttribute(pad, "drill") !== null) addPackageHole(pad);
      }
    }
  }
  return deduplicateHoles(rawHoles, minX, maxX, minY, maxY);
}

function collectEaglePortsAndButtons(
  board: XmlRecord,
  minX: number,
  minY: number,
  width: number,
  depth: number,
): { usbPorts: PcbPort[]; buttons: PcbButton[] } {
  const usbPorts: PcbPort[] = [];
  const buttons: PcbButton[] = [];
  for (const element of records(asRecord(board.elements)?.element)) {
    const x = numberAttribute(element, "x");
    const y = numberAttribute(element, "y");
    if (x === null || y === null) continue;
    const idText = [element.name, element.value, element.package, element.library].map(String).join(" ");
    const connector = inferConnectorPort(idText);
    if (connector) {
      const port = placePortOnBoardEdge(x - minX, y - minY, width, depth, connector);
      if (port) usbPorts.push(port);
    }
    const buttonHint = inferPushButton(
      [element.value, element.package, element.library].map(String).join(" "),
      stringAttribute(element, "name"),
    );
    if (buttonHint) {
      const bx = round1(x - minX);
      const by = round1(y - minY);
      if (bx >= 0 && bx <= width && by >= 0 && by <= depth) buttons.push({ x: bx, y: by, ...buttonHint });
    }
  }
  return { usbPorts, buttons };
}

/** Parses an Autodesk EAGLE `.brd` XML board file into normalized outline bounds, mounting holes, and edge ports. */
export function parseEagleBrd(raw: string): PcbImportGeometry {
  if (raw.length > MAX_EAGLE_XML_CHARS) {
    throw new CadError("ERR_EAGLE_TOO_LARGE", "Eagle board file exceeds the supported size limit.");
  }

  const xml = raw.replace(/<!DOCTYPE\s+eagle\s+SYSTEM\s+["'][^"']*["']\s*>/i, "");
  if (XMLValidator.validate(xml) !== true) {
    throw new CadError("ERR_EAGLE_XML", "Invalid Eagle board XML.");
  }

  const document = asRecord(parser.parse(xml));
  const board = asRecord(asRecord(asRecord(document?.eagle)?.drawing)?.board);
  const plain = asRecord(board?.plain);
  if (!board || !plain) {
    throw new CadError("ERR_EAGLE_BOARD", "This file does not contain an Eagle PCB board.");
  }

  const points = outlinePoints(plain);
  if (points.length < 2) {
    throw new CadError("ERR_EAGLE_OUTLINE", "Eagle PCB outline not found on Dimension layer 20.");
  }
  const { minX, maxX, minY, maxY } = computePointBounds(points);
  const width = round1(maxX - minX);
  const depth = round1(maxY - minY);
  if (width < 5 || depth < 5) {
    throw new CadError("ERR_EAGLE_DIMS", "Eagle PCB dimensions are too small or invalid.");
  }

  const holes = collectHoles(plain, board, minX, maxX, minY, maxY);
  const { usbPorts, buttons } = collectEaglePortsAndButtons(board, minX, minY, width, depth);
  return { width, depth, originMinX: minX, originMaxY: maxY, holes, usbPorts, buttons };
}
