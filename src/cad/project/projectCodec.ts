import type {
  EnclosureFeature,
  MountingTabPlacement,
  ScrewSize,
  VentilationMode,
  VentPattern,
  WallPattern,
  WallSide,
} from "../enclosure/enclosure";
import { isValidTextFont, type TextAlign } from "../enclosure/strokeFont";
import { CadError, type CadErrorCode } from "../errors";
import type { PcbButton, PcbHole, PcbPort } from "../importers/pcbImport";
import type { BoxForm, CornerStyle, LidStyle, MultiLayout, PcbSpec } from "../pcb/pcbLayout";
import {
  createDefaultProjectConfig,
  createEmptyAutoElementEdits,
  type AutoElementEdits,
  type ProjectFileData,
  type SavedCustomItem,
  type SavedPcb3dSource,
} from "./project";

const WALL_PATTERNS: readonly WallPattern[] = [
  "flutes",
  "rings",
  "chevron",
  "diamond",
  "geo",
  "dots",
  "hex",
  "waves",
  "triangles",
  "grid",
  "weave",
  "scales",
  "voronoi",
];
function isWallPattern(val: unknown): val is WallPattern {
  return typeof val === "string" && WALL_PATTERNS.includes(val as WallPattern);
}
const WALL_SIDES: readonly WallSide[] = ["front", "back", "left", "right"];
const CUTOUT_SHAPES = ["rect", "round", "slot"] as const;
const TEXT_ALIGNS: readonly TextAlign[] = ["left", "center", "right"];
const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_RECORD_KEYS.has(key);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPositiveNum(v: unknown): v is number {
  return isFiniteNum(v) && v > 0;
}

function isWallSide(v: unknown): v is WallSide {
  return WALL_SIDES.includes(v as WallSide);
}

function isCutoutShape(v: unknown): v is "rect" | "round" | "slot" {
  return (CUTOUT_SHAPES as readonly unknown[]).includes(v);
}

function parsePcbSpec(raw: unknown): PcbSpec {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    raw.id.length === 0 ||
    typeof raw.name !== "string" ||
    raw.name.length === 0 ||
    !isPositiveNum(raw.width) ||
    raw.width > 1000 ||
    !isPositiveNum(raw.depth) ||
    raw.depth > 1000 ||
    !isPositiveNum(raw.height) ||
    raw.height > 500 ||
    !isFiniteNum(raw.holeInset) ||
    raw.holeInset < 0
  ) {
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

  if (raw.rotationDeg !== undefined) {
    if (!isFiniteNum(raw.rotationDeg)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB rotation in project file.");
    spec.rotationDeg = raw.rotationDeg;
  }
  if (raw.flippedFace !== undefined) {
    if (typeof raw.flippedFace !== "boolean")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mirror option in project file.");
    spec.flippedFace = raw.flippedFace;
  }
  if (raw.holes !== undefined) {
    if (!Array.isArray(raw.holes)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting holes in project file.");
    spec.holes = raw.holes.map((h): PcbHole => {
      if (!isRecord(h) || !isFiniteNum(h.x) || !isFiniteNum(h.y) || !isPositiveNum(h.diameter)) {
        throw new CadError("ERR_PROJECT_PCB", "Invalid PCB mounting hole in project file.");
      }
      return { x: h.x, y: h.y, diameter: h.diameter };
    });
  }
  if (raw.ports !== undefined) {
    if (!Array.isArray(raw.ports)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB ports in project file.");
    spec.ports = raw.ports.map((p): PcbPort => {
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
  if (raw.photoDataUrl !== undefined) {
    if (typeof raw.photoDataUrl !== "string")
      throw new CadError("ERR_PROJECT_PCB", "Invalid PCB photo in project file.");
    spec.photoDataUrl = raw.photoDataUrl;
  }
  if (raw.manualPos !== undefined) {
    if (!isRecord(raw.manualPos) || !isFiniteNum(raw.manualPos.x) || !isFiniteNum(raw.manualPos.y)) {
      throw new CadError("ERR_PROJECT_PCB", "Invalid manual PCB position in project file.");
    }
    spec.manualPos = { x: raw.manualPos.x, y: raw.manualPos.y };
  }
  if (raw.buttons !== undefined) {
    if (!Array.isArray(raw.buttons)) throw new CadError("ERR_PROJECT_PCB", "Invalid PCB push-buttons in project file.");
    spec.buttons = raw.buttons.map((b): PcbButton => {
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
  return spec;
}

function parseEnclosureFeature(
  raw: unknown,
  errorCode: CadErrorCode = "ERR_PROJECT_CUSTOM_HOLE",
  errorMessage = "Invalid custom feature in project file.",
): EnclosureFeature {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) {
    throw new CadError(errorCode, errorMessage);
  }
  switch (raw.kind) {
    case "hole":
      if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.diameter)) break;
      return {
        id: raw.id,
        kind: "hole",
        x: raw.x,
        y: raw.y,
        diameter: raw.diameter,
        ...(isPositiveNum(raw.depth) ? { depth: raw.depth } : {}),
      };
    case "cutout":
      if (!isFiniteNum(raw.x) || !isFiniteNum(raw.y) || !isPositiveNum(raw.width) || !isPositiveNum(raw.height)) break;
      return {
        id: raw.id,
        kind: "cutout",
        x: raw.x,
        y: raw.y,
        width: raw.width,
        height: raw.height,
        ...(isPositiveNum(raw.depth) ? { depth: raw.depth } : {}),
      };
    case "standoff":
      if (
        !isFiniteNum(raw.x) ||
        !isFiniteNum(raw.y) ||
        !isPositiveNum(raw.outerDiameter) ||
        !isFiniteNum(raw.holeDiameter) ||
        raw.holeDiameter < 0 ||
        !isPositiveNum(raw.height)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "standoff",
        x: raw.x,
        y: raw.y,
        outerDiameter: raw.outerDiameter,
        holeDiameter: raw.holeDiameter,
        height: raw.height,
      };
    case "wall-cutout":
      if (
        !isWallSide(raw.wall) ||
        !isFiniteNum(raw.pos) ||
        !isFiniteNum(raw.z) ||
        !isPositiveNum(raw.width) ||
        !isPositiveNum(raw.height) ||
        !isCutoutShape(raw.shape)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "wall-cutout",
        wall: raw.wall,
        pos: raw.pos,
        z: raw.z,
        width: raw.width,
        height: raw.height,
        shape: raw.shape,
        ...(isPositiveNum(raw.depth) ? { depth: raw.depth } : {}),
      };
    case "lid-cutout":
      if (
        !isFiniteNum(raw.x) ||
        !isFiniteNum(raw.y) ||
        !isPositiveNum(raw.width) ||
        !isPositiveNum(raw.height) ||
        !isCutoutShape(raw.shape)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "lid-cutout",
        x: raw.x,
        y: raw.y,
        width: raw.width,
        height: raw.height,
        shape: raw.shape,
        ...(isPositiveNum(raw.depth) ? { depth: raw.depth } : {}),
      };
    case "lid-button":
      if (
        !isFiniteNum(raw.x) ||
        !isFiniteNum(raw.y) ||
        (raw.shape !== "round" && raw.shape !== "rect") ||
        !isPositiveNum(raw.width) ||
        raw.width > 200 ||
        !isPositiveNum(raw.height) ||
        raw.height > 200 ||
        !isFiniteNum(raw.contactZ)
      ) {
        break;
      }
      return {
        id: raw.id,
        kind: "lid-button",
        x: raw.x,
        y: raw.y,
        shape: raw.shape,
        width: raw.width,
        height: raw.height,
        contactZ: raw.contactZ,
      };
    case "text": {
      if (
        (raw.face !== "lid" && !isWallSide(raw.face)) ||
        typeof raw.text !== "string" ||
        raw.text.trim().length === 0 ||
        !isFiniteNum(raw.u) ||
        !isFiniteNum(raw.v) ||
        !isPositiveNum(raw.fontSize) ||
        !isPositiveNum(raw.depth)
      ) {
        break;
      }
      const feat: Extract<EnclosureFeature, { kind: "text" }> = {
        id: raw.id,
        kind: "text",
        face: raw.face,
        text: raw.text,
        u: raw.u,
        v: raw.v,
        fontSize: raw.fontSize,
        depth: raw.depth,
      };
      if (raw.rotation !== undefined) {
        if (!isFiniteNum(raw.rotation)) break;
        feat.rotation = raw.rotation;
      }
      if (raw.align !== undefined) {
        if (!TEXT_ALIGNS.includes(raw.align as TextAlign)) break;
        feat.align = raw.align as TextAlign;
      }
      if (raw.mode !== undefined) {
        if (raw.mode !== "engrave" && raw.mode !== "emboss" && raw.mode !== "cutout") break;
        feat.mode = raw.mode;
      }
      if (raw.font !== undefined) {
        if (!isValidTextFont(raw.font)) break;
        feat.font = raw.font;
      }
      return feat;
    }
    case "svg": {
      if (
        (raw.face !== "lid" && !isWallSide(raw.face)) ||
        typeof raw.name !== "string" ||
        !Array.isArray(raw.polygons) ||
        raw.polygons.length === 0 ||
        !isFiniteNum(raw.u) ||
        !isFiniteNum(raw.v) ||
        !isPositiveNum(raw.size) ||
        !isPositiveNum(raw.depth) ||
        !isPositiveNum(raw.aspect)
      ) {
        break;
      }
      const polygons: [number, number][][] = [];
      let validPolys = true;
      for (const poly of raw.polygons) {
        if (!Array.isArray(poly) || poly.length < 3) {
          validPolys = false;
          break;
        }
        const pts: [number, number][] = [];
        for (const pt of poly) {
          if (!Array.isArray(pt) || pt.length < 2 || !isFiniteNum(pt[0]) || !isFiniteNum(pt[1])) {
            validPolys = false;
            break;
          }
          pts.push([pt[0], pt[1]]);
        }
        if (!validPolys) break;
        polygons.push(pts);
      }
      if (!validPolys) break;
      const feat: Extract<EnclosureFeature, { kind: "svg" }> = {
        id: raw.id,
        kind: "svg",
        face: raw.face,
        name: raw.name,
        polygons,
        aspect: raw.aspect,
        u: raw.u,
        v: raw.v,
        size: raw.size,
        depth: raw.depth,
      };
      if (raw.fillRule === "EvenOdd" || raw.fillRule === "NonZero") feat.fillRule = raw.fillRule;
      if (raw.rotation !== undefined) {
        if (!isFiniteNum(raw.rotation)) break;
        feat.rotation = raw.rotation;
      }
      if (raw.mode !== undefined) {
        if (raw.mode !== "engrave" && raw.mode !== "emboss" && raw.mode !== "cutout") break;
        feat.mode = raw.mode;
      }
      return feat;
    }
  }
  throw new CadError(errorCode, errorMessage);
}

function parseSavedCustomItem(raw: unknown): SavedCustomItem {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    raw.id.length === 0 ||
    typeof raw.label !== "string" ||
    typeof raw.sizeText !== "string" ||
    typeof raw.faceLabel !== "string"
  ) {
    throw new CadError("ERR_PROJECT_CUSTOM_HOLE", "Invalid custom cutout in project file.");
  }
  return {
    id: raw.id,
    label: raw.label,
    sizeText: raw.sizeText,
    faceLabel: raw.faceLabel,
    feature: parseEnclosureFeature(raw.feature),
  };
}

function parsePcb3dSources(raw: unknown): Record<string, SavedPcb3dSource> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model sources in project file.");
  }
  const out: Record<string, SavedPcb3dSource> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isSafeRecordKey(key)) {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    if (!isRecord(val) || typeof val.name !== "string" || typeof val.objText !== "string") {
      throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D model in project file.");
    }
    const entry: SavedPcb3dSource = { name: val.name, objText: val.objText };
    if (val.mtlText !== undefined) {
      if (typeof val.mtlText !== "string") {
        throw new CadError("ERR_PROJECT_3D_SOURCE", "Invalid 3D material in project file.");
      }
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

function parseAutoElementEdits(raw: unknown): AutoElementEdits {
  const invalid = () =>
    new CadError("ERR_PROJECT_AUTO_ELEMENT_EDITS", "Invalid automatic element edits in project file.");
  if (raw === undefined) return createEmptyAutoElementEdits();
  if (!isRecord(raw)) throw invalid();

  const suppressedIds = raw.suppressedIds === undefined ? [] : raw.suppressedIds;
  const featureOverridesRaw = raw.featureOverrides === undefined ? {} : raw.featureOverrides;
  const ribPositionOverridesRaw = raw.ribPositionOverrides === undefined ? {} : raw.ribPositionOverrides;
  if (
    !Array.isArray(suppressedIds) ||
    suppressedIds.some((id) => typeof id !== "string" || id.length === 0) ||
    !isRecord(featureOverridesRaw) ||
    !isRecord(ribPositionOverridesRaw)
  ) {
    throw invalid();
  }

  const featureOverrides: Record<string, EnclosureFeature> = {};
  for (const [id, featureRaw] of Object.entries(featureOverridesRaw)) {
    if (!isSafeRecordKey(id)) throw invalid();
    const feature = parseEnclosureFeature(
      featureRaw,
      "ERR_PROJECT_AUTO_ELEMENT_EDITS",
      "Invalid automatic element edits in project file.",
    );
    if (feature.id !== id) throw invalid();
    featureOverrides[id] = feature;
  }

  const ribPositionOverrides: Record<string, number> = {};
  for (const [id, position] of Object.entries(ribPositionOverridesRaw)) {
    if (!isSafeRecordKey(id) || !isFiniteNum(position)) throw invalid();
    ribPositionOverrides[id] = position;
  }

  return {
    suppressedIds: [...suppressedIds],
    featureOverrides,
    ribPositionOverrides,
  };
}

/**
 * Parses and validates a `.casesmith.json` project file,
 * clamping numeric fields to safe bounds.
 */
export function parseProject(rawText: string): ProjectFileData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CadError("ERR_PROJECT_JSON", "Invalid project JSON file.");
  }
  if (!isRecord(parsed)) {
    throw new CadError("ERR_PROJECT_FORMAT", "Unrecognized project format.");
  }
  const obj = parsed;
  if (obj.app !== "casesmith" || obj.version !== 1 || !Array.isArray(obj.pcbs)) {
    throw new CadError("ERR_PROJECT_NOT_CASESMITH", "This file is not a Casesmith project (.casesmith.json).");
  }
  const pcbs = obj.pcbs.map(parsePcbSpec);
  if (obj.customHoles !== undefined && !Array.isArray(obj.customHoles)) {
    throw new CadError("ERR_PROJECT_CUSTOM_HOLE", "Invalid custom cutout list in project file.");
  }
  const customHoles = obj.customHoles ? obj.customHoles.map(parseSavedCustomItem) : [];
  const pcb3dSources = parsePcb3dSources(obj.pcb3dSources);
  const autoElementEdits = parseAutoElementEdits(obj.autoElementEdits);

  const def = createDefaultProjectConfig();
  const validLayouts: MultiLayout[] = ["col", "row", "stack"];
  const validVents: VentilationMode[] = ["none", "lid", "sides", "both"];
  const validVentPatterns: VentPattern[] = ["slots", "hex", "dots", "grid", "diagonal"];
  const validForms: BoxForm[] = ["box", "round"];
  const validCorners: CornerStyle[] = ["rounded", "chamfer", "square"];
  const validLids: LidStyle[] = ["snap", "slide", "screws", "clamshell", "hinge", "swivel", "thread", "open"];
  const validScrewSizes: ScrewSize[] = ["M2", "M2.5", "M3", "M4", "M5"];
  const validScrewCounts = [2, 4, 6] as const;

  const rawForm = obj.boxForm;
  const isLegacyDin = rawForm === "din";
  const boxForm: BoxForm = validForms.includes(rawForm as BoxForm) ? (rawForm as BoxForm) : def.boxForm;
  const cornerStyle: CornerStyle = validCorners.includes(obj.cornerStyle as CornerStyle)
    ? (obj.cornerStyle as CornerStyle)
    : def.cornerStyle;

  const cylinderFlatSides: WallSide[] = Array.isArray(obj.cylinderFlatSides)
    ? (obj.cylinderFlatSides.filter((s): s is WallSide => isWallSide(s)) as WallSide[])
    : [];

  return {
    app: "casesmith",
    version: 1,
    freeBox: Boolean(obj.freeBox) || pcbs.length === 0,
    pcbs,
    boxForm,
    cylinderFlatSides,
    cylinderFlatDepth:
      isFiniteNum(obj.cylinderFlatDepth) && obj.cylinderFlatDepth >= 2 && obj.cylinderFlatDepth <= 40
        ? obj.cylinderFlatDepth
        : def.cylinderFlatDepth,
    lidStyle: validLids.includes(obj.lidStyle as LidStyle) ? (obj.lidStyle as LidStyle) : def.lidStyle,
    splitLid: Boolean(obj.splitLid),
    screwSize: validScrewSizes.includes(obj.screwSize as ScrewSize) ? (obj.screwSize as ScrewSize) : def.screwSize,
    screwCount: validScrewCounts.includes(obj.screwCount as 2 | 4 | 6) ? (obj.screwCount as 2 | 4 | 6) : def.screwCount,
    screwsInverted: Boolean(obj.screwsInverted),
    heatSetInserts: Boolean(obj.heatSetInserts),
    slideLockScrew: Boolean(obj.slideLockScrew),
    slideOuter: obj.slideStyle === "outer" || Boolean(obj.slideOuter),
    slideStyle:
      obj.slideStyle === "inner" || obj.slideStyle === "outer" || obj.slideStyle === "flush"
        ? obj.slideStyle
        : obj.slideOuter
          ? "outer"
          : "inner",
    slideThumbNotch: Boolean(obj.slideThumbNotch),
    snapLatches: Boolean(obj.snapLatches),
    hingeCount: obj.hingeCount === 2 ? 2 : obj.hingeCount === 3 ? 3 : 1,
    hingeStyle: obj.hingeStyle === "pin" ? "pin" : obj.hingeStyle === "clip" ? "clip" : "snap",
    hingePinDiameter:
      isFiniteNum(obj.hingePinDiameter) && obj.hingePinDiameter >= 1.0 && obj.hingePinDiameter <= 4.0
        ? obj.hingePinDiameter
        : def.hingePinDiameter,
    hingeLatch: Boolean(obj.hingeLatch),
    hingeLatchStyle: obj.hingeLatchStyle === "pocket" ? "pocket" : "tab",
    hingeLatchEdge:
      obj.hingeLatchEdge === "square" ? "square" : obj.hingeLatchEdge === "chamfer" ? "chamfer" : "rounded",
    hingeStop: Boolean(obj.hingeStop),
    hingeStopAngle:
      isFiniteNum(obj.hingeStopAngle) && obj.hingeStopAngle >= 85 && obj.hingeStopAngle <= 145
        ? obj.hingeStopAngle
        : def.hingeStopAngle,
    clamshellScrews: Boolean(obj.clamshellScrews),
    swivelMode: obj.swivelMode === "snap" ? "snap" : def.swivelMode,
    wallThickness:
      isFiniteNum(obj.wallThickness) && obj.wallThickness >= 1.2 && obj.wallThickness <= 6
        ? obj.wallThickness
        : def.wallThickness,
    floorThickness:
      isFiniteNum(obj.floorThickness) && obj.floorThickness >= 1.2 && obj.floorThickness <= 6
        ? obj.floorThickness
        : isFiniteNum(obj.wallThickness) && obj.wallThickness >= 1.2 && obj.wallThickness <= 6
          ? Math.max(2, obj.wallThickness)
          : def.floorThickness,
    lidThickness:
      isFiniteNum(obj.lidThickness) && obj.lidThickness >= 1.2 && obj.lidThickness <= 6
        ? obj.lidThickness
        : def.lidThickness,
    lidClearance:
      isFiniteNum(obj.lidClearance) && obj.lidClearance > 0 && obj.lidClearance <= 1
        ? obj.lidClearance
        : def.lidClearance,
    cornerStyle,
    cornerSize: isFiniteNum(obj.cornerSize) && obj.cornerSize >= 0 && obj.cornerSize <= 25 ? obj.cornerSize : undefined,
    customWidth:
      isFiniteNum(obj.customWidth) && obj.customWidth >= 20 && obj.customWidth <= 300 ? obj.customWidth : undefined,
    customDepth:
      isFiniteNum(obj.customDepth) && obj.customDepth >= 20 && obj.customDepth <= 300 ? obj.customDepth : undefined,
    customHeight:
      isFiniteNum(obj.customHeight) && obj.customHeight >= 12 && obj.customHeight <= 300 ? obj.customHeight : undefined,
    multiLayout: validLayouts.includes(obj.multiLayout as MultiLayout)
      ? (obj.multiLayout as MultiLayout)
      : def.multiLayout,
    ventilation: validVents.includes(obj.ventilation as VentilationMode)
      ? (obj.ventilation as VentilationMode)
      : def.ventilation,
    wallVentCount:
      isFiniteNum(obj.wallVentCount) && obj.wallVentCount >= 1 && obj.wallVentCount <= 30
        ? Math.round(obj.wallVentCount)
        : def.wallVentCount,
    wallVentHeight:
      isFiniteNum(obj.wallVentHeight) && obj.wallVentHeight >= 4 && obj.wallVentHeight <= 80
        ? Math.round(obj.wallVentHeight * 10) / 10
        : def.wallVentHeight,
    wallVentPattern: validVentPatterns.includes(obj.wallVentPattern as VentPattern)
      ? (obj.wallVentPattern as VentPattern)
      : def.wallVentPattern,
    lidVentCount:
      isFiniteNum(obj.lidVentCount) && obj.lidVentCount >= 1 && obj.lidVentCount <= 24
        ? Math.round(obj.lidVentCount)
        : def.lidVentCount,
    lidVentLength:
      isFiniteNum(obj.lidVentLength) && obj.lidVentLength >= 6 && obj.lidVentLength <= 120
        ? Math.round(obj.lidVentLength * 10) / 10
        : def.lidVentLength,
    lidVentPattern: validVentPatterns.includes(obj.lidVentPattern as VentPattern)
      ? (obj.lidVentPattern as VentPattern)
      : def.lidVentPattern,
    mountingTabs: Boolean(obj.mountingTabs),
    mountingTabScrewSize: validScrewSizes.includes(obj.mountingTabScrewSize as ScrewSize)
      ? (obj.mountingTabScrewSize as ScrewSize)
      : def.mountingTabScrewSize,
    mountingTabPlacement:
      obj.mountingTabPlacement === "frontBack"
        ? ("frontBack" as MountingTabPlacement)
        : ("sides" as MountingTabPlacement),
    mountingTabCount: obj.mountingTabCount === 4 ? 4 : 2,
    mountingTabLinked: obj.mountingTabLinked === undefined ? true : Boolean(obj.mountingTabLinked),
    keyholeMounts: Boolean(obj.keyholeMounts),
    dinRailClip: Boolean(obj.dinRailClip) || isLegacyDin,
    dinRailSize: obj.dinRailSize === 15 ? 15 : 35,
    dinClipWidth:
      isFiniteNum(obj.dinClipWidth) && obj.dinClipWidth >= 10 && obj.dinClipWidth <= 40
        ? obj.dinClipWidth
        : def.dinClipWidth,
    gasketGroove: Boolean(obj.gasketGroove),
    reinforced: Boolean(obj.reinforced),
    reinforcedExterior: Boolean(obj.reinforcedExterior),
    wallFlutes: Boolean(obj.wallFlutes),
    wallPattern: isWallPattern(obj.wallPattern) ? obj.wallPattern : def.wallPattern,
    wallPatternMode:
      obj.wallPatternMode === "emboss" || obj.wallPatternMode === "cutout" ? obj.wallPatternMode : def.wallPatternMode,
    baseChamfer: Boolean(obj.baseChamfer),
    baseChamferSize:
      isFiniteNum(obj.baseChamferSize) && obj.baseChamferSize >= 0.2 && obj.baseChamferSize <= 2
        ? obj.baseChamferSize
        : def.baseChamferSize,
    lidChamfer: Boolean(obj.lidChamfer),
    lidChamferSize:
      isFiniteNum(obj.lidChamferSize) && obj.lidChamferSize >= 0.2 && obj.lidChamferSize <= 2
        ? obj.lidChamferSize
        : def.lidChamferSize,
    lidFlutes: Boolean(obj.lidFlutes),
    lidBorder: Boolean(obj.lidBorder),
    lidBorderMode: obj.lidBorderMode === "engrave" ? "engrave" : "emboss",
    lidRibs: Boolean(obj.lidRibs),
    lidPattern: isWallPattern(obj.lidPattern) ? obj.lidPattern : def.lidPattern,
    lidPatternMode:
      obj.lidPatternMode === "emboss" || obj.lidPatternMode === "cutout" ? obj.lidPatternMode : def.lidPatternMode,
    feet: Boolean(obj.feet),
    stackable: Boolean(obj.stackable),
    domedLid: Boolean(obj.domedLid),
    magnetClosure: Boolean(obj.magnetClosure),
    magnetSize: obj.magnetSize === "8x3" ? "8x3" : "6x2",
    feetHeight:
      isFiniteNum(obj.feetHeight) && obj.feetHeight >= 2 && obj.feetHeight <= 12 ? obj.feetHeight : def.feetHeight,
    feetCount:
      isFiniteNum(obj.feetCount) && obj.feetCount >= 2 && obj.feetCount <= 8
        ? Math.round(obj.feetCount)
        : def.feetCount,
    feetDiameter:
      isFiniteNum(obj.feetDiameter) && obj.feetDiameter >= 6 && obj.feetDiameter <= 25
        ? Math.round(obj.feetDiameter * 10) / 10
        : def.feetDiameter,
    feetLinked: obj.feetLinked === undefined ? true : Boolean(obj.feetLinked),
    handles: Boolean(obj.handles),
    handleStyle: obj.handleStyle === "frontNotch" ? "frontNotch" : "side",
    handlePlacement:
      obj.handlePlacement === "sides" ||
      obj.handlePlacement === "frontBack" ||
      obj.handlePlacement === "front" ||
      obj.handlePlacement === "back"
        ? obj.handlePlacement
        : undefined,
    handleLinked: obj.handleLinked === undefined ? true : Boolean(obj.handleLinked),
    handleWidth:
      isFiniteNum(obj.handleWidth) && obj.handleWidth >= 10 && obj.handleWidth <= 80
        ? Math.round(obj.handleWidth * 10) / 10
        : undefined,
    handleHeight:
      isFiniteNum(obj.handleHeight) && obj.handleHeight >= 5 && obj.handleHeight <= 25
        ? Math.round(obj.handleHeight * 10) / 10
        : undefined,
    lidPryNotch: Boolean(obj.lidPryNotch),
    dividers: Boolean(obj.dividers),
    dividerDir:
      obj.dividerDir === "vertical" || obj.dividerDir === "horizontal" || obj.dividerDir === "both"
        ? obj.dividerDir
        : def.dividerDir,
    dividerCount:
      isFiniteNum(obj.dividerCount) && obj.dividerCount >= 2 && obj.dividerCount <= 10
        ? Math.round(obj.dividerCount)
        : def.dividerCount,
    dividerThickness:
      isFiniteNum(obj.dividerThickness) && obj.dividerThickness >= 0.8 && obj.dividerThickness <= 4
        ? Math.round(obj.dividerThickness * 10) / 10
        : def.dividerThickness,
    dividerRounded: Boolean(obj.dividerRounded),
    dividerScoop: Boolean(obj.dividerScoop),
    verticalMount: Boolean(obj.verticalMount),
    slopedFace: Boolean(obj.slopedFace),
    slopeAngleDeg:
      isFiniteNum(obj.slopeAngleDeg) && obj.slopeAngleDeg >= 5 && obj.slopeAngleDeg <= 35
        ? obj.slopeAngleDeg
        : def.slopeAngleDeg,
    boxColor: isFiniteNum(obj.boxColor) ? obj.boxColor : def.boxColor,
    lidColor: isFiniteNum(obj.lidColor) ? obj.lidColor : def.lidColor,
    customHoles,
    pcb3dSources,
    autoElementEdits,
  };
}
