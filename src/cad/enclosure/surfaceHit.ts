import { clamp, r1 } from "../math";
import type { EnclosureFeature, EnclosureModel, SurfaceHit, TextMode, WallSide } from "./enclosureTypes";
import type { TextAlign, TextFont } from "./strokeFont";
import { measureTextBox } from "./ttfFont";

const FACE_LABELS: Record<"lid" | WallSide, string> = {
  lid: "Lid",
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
};

function resolveLidOrWallCoords(
  hit: SurfaceHit,
  model: EnclosureModel,
  halfW: number,
  halfH: number,
): { face: "lid" | WallSide; u: number; v: number; faceLabel: string } {
  const padU = model.wallThickness + halfW + 1;
  const padV = model.wallThickness + halfH + 1;
  if (hit.onLid || (Math.abs(hit.nz) > 0.7 && hit.z > model.height * 0.5)) {
    return {
      face: "lid",
      u: r1(clamp(hit.x, padU, Math.max(padU, model.width - padU))),
      v: r1(clamp(hit.y, padV, Math.max(padV, model.depth - padV))),
      faceLabel: FACE_LABELS.lid,
    };
  }
  const minZ = model.floorThickness + halfH + 1;
  const maxZ = Math.max(minZ, model.height - halfH - 1);
  const v = r1(clamp(hit.z, minZ, maxZ));
  if (Math.abs(hit.nx) >= Math.abs(hit.ny)) {
    const face: WallSide = hit.x < model.width / 2 ? "left" : "right";
    return {
      face,
      u: r1(clamp(hit.y, padU, Math.max(padU, model.depth - padU))),
      v,
      faceLabel: FACE_LABELS[face],
    };
  }
  const face: WallSide = hit.y < model.depth / 2 ? "front" : "back";
  return {
    face,
    u: r1(clamp(hit.x, padU, Math.max(padU, model.width - padU))),
    v,
    faceLabel: FACE_LABELS[face],
  };
}

/** Converts a 3D surface hit (wall, lid, or open floor) into a cutout feature. */
export function featureFromSurfaceHit(
  id: string,
  width: number,
  hit: SurfaceHit,
  model: EnclosureModel,
  height: number = width,
  shape: "round" | "rect" | "slot" = "round",
  depth?: number,
): { feature: EnclosureFeature; faceLabel: string } {
  const halfW = width / 2;
  const halfH = height / 2;
  const padX = model.wallThickness + halfW + 1;
  const padY = model.wallThickness + halfH + 1;
  const depthProp = depth && depth > 0 ? { depth } : {};

  if (!hit.onLid && hit.nz > 0.7 && hit.z <= model.height * 0.5 && (model.lidClosure === "open" || !model.hollow)) {
    const x = r1(clamp(hit.x, padX, Math.max(padX, model.width - padX)));
    const y = r1(clamp(hit.y, padY, Math.max(padY, model.depth - padY)));
    if (shape === "round") {
      return { feature: { id, kind: "hole", x, y, diameter: width, ...depthProp }, faceLabel: "Floor" };
    }
    return { feature: { id, kind: "cutout", x, y, width, height, ...depthProp }, faceLabel: "Floor" };
  }

  const { face, u, v, faceLabel } = resolveLidOrWallCoords(hit, model, halfW, halfH);
  if (face === "lid") {
    return {
      feature: { id, kind: "lid-cutout", x: u, y: v, width, height, shape, ...depthProp },
      faceLabel,
    };
  }
  return {
    feature: { id, kind: "wall-cutout", wall: face, pos: u, z: v, width, height, shape, ...depthProp },
    faceLabel,
  };
}

/** Projects a 3D surface raycast hit onto a `screen-clamp` feature centered at the hit point. */
export function screenClampFeatureFromSurfaceHit(
  id: string,
  dims: { windowWidth: number; windowHeight: number; pcbWidth: number; pcbHeight: number; pcbThickness: number },
  hit: SurfaceHit,
  model: EnclosureModel,
): { feature: Extract<EnclosureFeature, { kind: "screen-clamp" }>; faceLabel: string } {
  const { face, u, v, faceLabel } = resolveLidOrWallCoords(hit, model, dims.pcbWidth / 2, dims.pcbHeight / 2);
  return {
    feature: {
      id,
      kind: "screen-clamp",
      face,
      u,
      v,
      ...dims,
      clearance: 0.3,
      pocketDepth: 0.6,
      lipWidth: 2.5,
      clampThickness: 2.4,
      screwCount: 4,
      screwSize: "M2.5",
      heatSetInserts: false,
      rotation: 0,
    },
    faceLabel,
  };
}

/** Projects a 3D wall raycast hit onto an external `sma-bracket` antenna shelf feature. */
export function smaBracketFeatureFromSurfaceHit(
  id: string,
  dims: { width: number; depth: number; thickness: number; holeDiameter: number; cableHoleDiameter: number },
  hit: SurfaceHit,
  model: EnclosureModel,
): { feature: Extract<EnclosureFeature, { kind: "sma-bracket" }>; faceLabel: string } | null {
  const { face, u, faceLabel } = resolveLidOrWallCoords(hit, model, dims.width / 2, dims.thickness / 2);
  if (face === "lid") return null;
  const minV = model.floorThickness + dims.thickness + 1;
  const v = r1(clamp(hit.z, minV, Math.max(minV, model.height)));
  return {
    feature: { id, kind: "sma-bracket", face, u, v, ...dims },
    faceLabel,
  };
}

export interface TextSurfaceHitOpts {
  id: string;
  text: string;
  fontSize: number;
  hit: SurfaceHit;
  model: EnclosureModel;
  rotation?: number;
  align?: TextAlign;
  mode?: TextMode;
  font?: TextFont;
}

/** Projects a 3D surface raycast hit onto a wall or lid engraving feature with safe edge margins. */
export function textFeatureFromSurfaceHit({
  id,
  text,
  fontSize,
  hit,
  model,
  rotation = 0,
  align = "center",
  mode = "engrave",
  font = "sans",
}: TextSurfaceHitOpts): { feature: Extract<EnclosureFeature, { kind: "text" }>; faceLabel: string } {
  const measured = measureTextBox(text, fontSize, font);
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const halfW = (quarterTurn ? measured.height : measured.width) / 2;
  const halfH = (quarterTurn ? measured.width : measured.height) / 2;
  const { face, u, v, faceLabel } = resolveLidOrWallCoords(hit, model, halfW, halfH);
  return {
    feature: { id, kind: "text", face, text, u, v, fontSize, depth: 0.6, rotation, align, mode, font },
    faceLabel,
  };
}

export interface SvgSurfaceHitOpts {
  id: string;
  name: string;
  polygons: readonly (readonly (readonly number[])[])[];
  aspect: number;
  fillRule: "EvenOdd" | "NonZero";
  size: number;
  depth: number;
  hit: SurfaceHit;
  model: EnclosureModel;
  rotation?: number;
  mode?: TextMode;
}

/** Projects a 3D surface raycast hit onto a valid SVG icon/logo placement on the lid or side walls. */
export function svgFeatureFromSurfaceHit({
  id,
  name,
  polygons,
  aspect,
  fillRule,
  size,
  depth,
  hit,
  model,
  rotation = 0,
  mode = "engrave",
}: SvgSurfaceHitOpts): { feature: Extract<EnclosureFeature, { kind: "svg" }>; faceLabel: string } {
  const safeAspect = clamp(aspect, 0.1, 10);
  const rawW = safeAspect >= 1 ? size : size * safeAspect;
  const rawH = safeAspect >= 1 ? size / safeAspect : size;
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const halfW = (quarterTurn ? rawH : rawW) / 2;
  const halfH = (quarterTurn ? rawW : rawH) / 2;
  const { face, u, v, faceLabel } = resolveLidOrWallCoords(hit, model, halfW, halfH);
  return {
    feature: { id, kind: "svg", face, name, polygons, aspect: safeAspect, fillRule, u, v, size, depth, rotation, mode },
    faceLabel,
  };
}
