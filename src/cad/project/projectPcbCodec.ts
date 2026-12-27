import { CadError } from "../errors";
import type { PcbButton, PcbHole, PcbPort } from "../importers/pcbImport";
import type { PcbSpec } from "../pcb/pcbLayout";
import { isFiniteNum, isPositiveNum, isRecord, isSafeRecordKey, isWallSide } from "./projectFeatureCodec";
import type { SavedPcb3dSource } from "./projectTypes";

const SAFE_PHOTO_DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_PHOTO_DATA_URL_CHARS = 2 * 1024 * 1024;

function parsePhotoDataUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_PHOTO_DATA_URL_CHARS || !SAFE_PHOTO_DATA_URL_RE.test(raw)) {
    throw new CadError("ERR_PROJECT_PCB", "Invalid PCB photo in project file.");
  }
  return raw;
}

function parsePcbHoles(raw: unknown): PcbHole[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting holes in project file.");
  return raw.map((h): PcbHole => {
    if (!isRecord(h) || !isFiniteNum(h.x) || !isFiniteNum(h.y) || !isPositiveNum(h.diameter)) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting hole in project file.");
    }
    return { x: h.x, y: h.y, diameter: h.diameter };
  });
}

function parsePcbPorts(raw: unknown): PcbPort[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB ports in project file.");
  return raw.map((p): PcbPort => {
    if (
      !isRecord(p) ||
      !isWallSide(p.wall) ||
      !isFiniteNum(p.pos) ||
      typeof p.label !== "string" ||
      !isPositiveNum(p.width) ||
      !isPositiveNum(p.height) ||
      !isFiniteNum(p.centerAbovePcb) ||
      (p.shape !== "rect" && p.shape !== "slot")
    ) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB port in project file.");
    }
    return {
      wall: p.wall,
      pos: p.pos,
      label: p.label,
      width: p.width,
      height: p.height,
      centerAbovePcb: p.centerAbovePcb,
      shape: p.shape,
    };
  });
}

function parsePcbButtons(raw: unknown): PcbButton[] {
  if (!Array.isArray(raw)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-buttons in project file.");
  return raw.map((b): PcbButton => {
    if (
      !isRecord(b) ||
      !isFiniteNum(b.x) ||
      !isFiniteNum(b.y) ||
      typeof b.label !== "string" ||
      (b.shape !== "round" && b.shape !== "rect") ||
      !isPositiveNum(b.capDiameter) ||
      b.capDiameter > 200 ||
      (b.capHeight !== undefined && (!isPositiveNum(b.capHeight) || b.capHeight > 200)) ||
      !isPositiveNum(b.actuatorHeight) ||
      b.actuatorHeight > 200
    ) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-button in project file.");
    }
    return {
      x: b.x,
      y: b.y,
      label: b.label,
      shape: b.shape,
      capDiameter: b.capDiameter,
      ...(b.capHeight !== undefined ? { capHeight: b.capHeight } : {}),
      actuatorHeight: b.actuatorHeight,
    };
  });
}

function isValidPcbBase(raw: unknown): raw is Record<string, unknown> & {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  holeInset: number;
} {
  return (
    isRecord(raw) &&
    typeof raw.id === "string" &&
    raw.id.length > 0 &&
    typeof raw.name === "string" &&
    raw.name.length > 0 &&
    isPositiveNum(raw.width) &&
    raw.width <= 1000 &&
    isPositiveNum(raw.depth) &&
    raw.depth <= 1000 &&
    isPositiveNum(raw.height) &&
    raw.height <= 500 &&
    isFiniteNum(raw.holeInset) &&
    raw.holeInset >= 0
  );
}

function applyOptionalPcbThickness(spec: PcbSpec, value: unknown): void {
  if (value === undefined) return;
  if (!isPositiveNum(value)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB thickness in project file.");
  spec.thickness = value;
}

/** Validates and parses a single PCB specification entry from a `.casesmith.json` project file. */
export function parsePcbSpec(raw: unknown): PcbSpec {
  if (!isValidPcbBase(raw)) {
    throw new CadError("ERR_PROJECT_PCB", "Invalid PCB specification in project file.");
  }

  const spec: PcbSpec = {
    id: raw.id,
    name: raw.name,
    width: raw.width,
    depth: raw.depth,
    height: raw.height,
    holeInset: raw.holeInset,
  };
  applyOptionalPcbThickness(spec, raw.thickness);
  if (raw.rotationDeg !== undefined) {
    if (!isFiniteNum(raw.rotationDeg)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB rotation in project file.");
    spec.rotationDeg = raw.rotationDeg;
  }
  if (raw.flippedFace !== undefined) {
    if (typeof raw.flippedFace !== "boolean")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mirror option in project file.");
    spec.flippedFace = raw.flippedFace;
  }
  if (raw.holes !== undefined) spec.holes = parsePcbHoles(raw.holes);
  if (raw.ports !== undefined) spec.ports = parsePcbPorts(raw.ports);
  if (raw.photoDataUrl !== undefined) spec.photoDataUrl = parsePhotoDataUrl(raw.photoDataUrl);
  if (raw.manualPos !== undefined) {
    if (!isRecord(raw.manualPos) || !isFiniteNum(raw.manualPos.x) || !isFiniteNum(raw.manualPos.y)) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid manual PCB position in project file.");
    }
    spec.manualPos = { x: raw.manualPos.x, y: raw.manualPos.y };
  }
  if (raw.buttons !== undefined) spec.buttons = parsePcbButtons(raw.buttons);
  return spec;
}

/** Validates and parses the `pcb3dSources` map of embedded Wavefront OBJ/MTL 3D PCB models. */
export function parsePcb3dSources(raw: unknown): Record<string, SavedPcb3dSource> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model sources in project file.");
  const out: Record<string, SavedPcb3dSource> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isSafeRecordKey(key) || !isRecord(val) || typeof val.name !== "string" || typeof val.objText !== "string") {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    const entry: SavedPcb3dSource = { name: val.name, objText: val.objText };
    if (val.mtlText !== undefined) {
      if (typeof val.mtlText !== "string")
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D material in project file.");
      entry.mtlText = val.mtlText;
    }
    if (val.jsonOrigin !== undefined) {
      if (!isRecord(val.jsonOrigin) || !isFiniteNum(val.jsonOrigin.minX) || !isFiniteNum(val.jsonOrigin.maxY)) {
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model origin in project file.");
      }
      entry.jsonOrigin = { minX: val.jsonOrigin.minX, maxY: val.jsonOrigin.maxY };
    }
    out[key] = entry;
  }
  return out;
}
