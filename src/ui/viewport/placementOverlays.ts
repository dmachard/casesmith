import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  type EnclosureFeature,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { getCylinderFlatSpec } from "../../cad/enclosure/enclosureMetrics";
import { getSmaBracketVerticalSpan } from "../../cad/enclosure/smaBracket";
import { state, type PlacingItem } from "../state";
export { createDimensionGuides } from "./dimensionGuides";

import { layoutStrokeText } from "../../cad/enclosure/strokeFont";
import { buildTtfTextPolygons, measureTextBox } from "../../cad/enclosure/ttfFont";

export interface FeatureBox3D {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  w: number;
  h: number;
  isRound: boolean;
  onLid: boolean;
}

export function getLidTopWorldZ(): number {
  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
  if (state.lidViewMode === "flat") return lidT;
  const slope = getConsoleSlopeMetrics(state.model);
  if (slope.angleDeg > 0.1) {
    return (slope.frontH + slope.backH) / 2 + lidT + (state.lidExploded ? 15 : 0);
  }
  if (state.model.lidClosure === "slide") {
    return getSlideGrooveMetrics(state.model).grooveZ + 0.15 + lidT;
  }
  if (state.model.lidClosure === "clamshell") {
    return state.model.height + (state.lidExploded ? 15 : 0);
  }
  return state.model.height + lidT + (state.lidExploded ? 15 : 0);
}

function wallCenterAndNormal(wall: WallSide, u: number, z: number): { center: THREE.Vector3; normal: THREE.Vector3 } {
  const m = state.model;
  if (m.profileShape === "cylinder") {
    const flat = getCylinderFlatSpec(m);
    if (flat?.sides.includes(wall)) {
      const sag = flat.depth;
      if (wall === "front") return { center: new THREE.Vector3(u, sag, z), normal: new THREE.Vector3(0, -1, 0) };
      if (wall === "back")
        return { center: new THREE.Vector3(u, m.depth - sag, z), normal: new THREE.Vector3(0, 1, 0) };
      if (wall === "left") return { center: new THREE.Vector3(sag, u, z), normal: new THREE.Vector3(-1, 0, 0) };
      return { center: new THREE.Vector3(m.width - sag, u, z), normal: new THREE.Vector3(1, 0, 0) };
    }
    const R = Math.min(m.width, m.depth) / 2;
    const du = Math.max(-R + 2, Math.min(R - 2, u - R));
    const ratio = du / R;
    const ortho = Math.sqrt(Math.max(0, 1 - ratio * ratio));
    let nx = 0;
    let ny = 0;
    if (wall === "front") {
      nx = ratio;
      ny = -ortho;
    } else if (wall === "back") {
      nx = ratio;
      ny = ortho;
    } else if (wall === "left") {
      nx = -ortho;
      ny = ratio;
    } else {
      nx = ortho;
      ny = ratio;
    }
    return {
      center: new THREE.Vector3(m.width / 2 + R * nx, m.depth / 2 + R * ny, z),
      normal: new THREE.Vector3(nx, ny, 0),
    };
  }
  if (wall === "front") return { center: new THREE.Vector3(u, 0, z), normal: new THREE.Vector3(0, -1, 0) };
  if (wall === "back") return { center: new THREE.Vector3(u, m.depth, z), normal: new THREE.Vector3(0, 1, 0) };
  if (wall === "left") return { center: new THREE.Vector3(0, u, z), normal: new THREE.Vector3(-1, 0, 0) };
  return { center: new THREE.Vector3(m.width, u, z), normal: new THREE.Vector3(1, 0, 0) };
}

function computeStandoffBox3D(
  f: Extract<EnclosureFeature, { kind: "standoff" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D {
  if (f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right") {
    const pos = f.pos ?? (f.face === "front" || f.face === "back" ? state.model.width / 2 : state.model.depth / 2);
    const { center, normal } = wallCenterAndNormal(f.face, pos, f.z ?? state.model.height / 2);
    return { center, normal, w: f.outerDiameter, h: f.outerDiameter, isRound: true, onLid: false };
  }
  const onLid = Boolean(f.onLid || f.face === "lid");
  const z = onLid ? getLidTopWorldZ() : f.side === "outer" ? 0 : (state.model.floorThickness ?? 2.4);
  return {
    center: new THREE.Vector3(onLid ? f.x + lidOffset.x : f.x, onLid ? lidY(f.y) : f.y, z),
    normal: new THREE.Vector3(0, 0, 1),
    w: f.outerDiameter,
    h: f.outerDiameter,
    isRound: true,
    onLid,
  };
}

function computeTextOrSvgBox3D(
  f: Extract<EnclosureFeature, { kind: "text" | "svg" }>,
  lidOffset: { x: number; y: number },
): FeatureBox3D {
  const raw =
    f.kind === "text"
      ? measureTextBox(f.text, f.fontSize, f.font ?? "sans")
      : {
          width: f.aspect >= 1 ? f.size : f.size * f.aspect,
          height: f.aspect >= 1 ? f.size / f.aspect : f.size,
        };
  const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
  const w = Math.max(4, swapped ? raw.height : raw.width);
  const h = Math.max(4, swapped ? raw.width : raw.height);
  if (f.face === "lid") {
    return {
      center: new THREE.Vector3(f.u + lidOffset.x, f.v + lidOffset.y, getLidTopWorldZ()),
      normal: new THREE.Vector3(0, 0, 1),
      w,
      h,
      isRound: false,
      onLid: true,
    };
  }
  const { center, normal } = wallCenterAndNormal(f.face, f.u, f.v);
  return { center, normal, w, h, isRound: false, onLid: false };
}

const FACE_DEFAULT_ANGLE_DEG: Record<WallSide, number> = {
  right: 0,
  back: 90,
  left: 180,
  front: -90,
};

function computeScreenClampBox3D(
  f: Extract<EnclosureFeature, { kind: "screen-clamp" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D {
  const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
  const w = swapped ? f.pcbHeight : f.pcbWidth;
  const h = swapped ? f.pcbWidth : f.pcbHeight;
  if (f.face === "lid") {
    return {
      center: new THREE.Vector3(f.u + lidOffset.x, lidY(f.v), getLidTopWorldZ()),
      normal: new THREE.Vector3(0, 0, 1),
      w,
      h,
      isRound: false,
      onLid: true,
    };
  }
  const isChord = state.model.profileShape === "cylinder" && !getCylinderFlatSpec(state.model)?.sides.includes(f.face);
  if (isChord) {
    const deg = f.angleDeg ?? FACE_DEFAULT_ANGLE_DEG[f.face];
    const rad = (deg * Math.PI) / 180;
    const R = Math.min(state.model.width, state.model.depth) / 2;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);
    return {
      center: new THREE.Vector3(state.model.width / 2 + nx * R, state.model.depth / 2 + ny * R, f.v),
      normal: new THREE.Vector3(nx, ny, 0),
      w,
      h,
      isRound: false,
      onLid: false,
    };
  }
  const { center, normal } = wallCenterAndNormal(f.face, f.u, f.v);
  return { center, normal, w, h, isRound: false, onLid: false };
}

type Box3DResolver<K extends EnclosureFeature["kind"]> = (
  f: Extract<EnclosureFeature, { kind: K }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
) => FeatureBox3D | null;

const lidRectBox3D = (
  f: Extract<EnclosureFeature, { kind: "lid-cutout" | "lid-button" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D => ({
  center: new THREE.Vector3(f.x + lidOffset.x, lidY(f.y), getLidTopWorldZ()),
  normal: new THREE.Vector3(0, 0, 1),
  w: f.width,
  h: f.height,
  isRound: f.shape === "round",
  onLid: true,
});

const BOX3D_RESOLVERS: { [K in EnclosureFeature["kind"]]: Box3DResolver<K> } = {
  hole: () => null,
  cutout: () => null,
  standoff: (f, lidOffset, lidY) => computeStandoffBox3D(f, lidOffset, lidY),
  "lid-cutout": lidRectBox3D,
  "lid-button": lidRectBox3D,
  "wall-cutout": (f) => {
    const { center, normal } = wallCenterAndNormal(f.wall, f.pos, f.z);
    return { center, normal, w: f.width, h: f.height, isRound: f.shape === "round", onLid: false };
  },
  text: (f, lidOffset) => computeTextOrSvgBox3D(f, lidOffset),
  svg: (f, lidOffset) => computeTextOrSvgBox3D(f, lidOffset),
  "screen-clamp": (f, lidOffset, lidY) => computeScreenClampBox3D(f, lidOffset, lidY),
  "sma-bracket": (f) => {
    const { width, totalH, centerV } = getSmaBracketVerticalSpan(f);
    const { center, normal } = wallCenterAndNormal(f.face, f.u, centerV);
    return { center, normal, w: width, h: totalH, isRound: false, onLid: false };
  },
};

export function computeFeatureBox3D(f: EnclosureFeature, lidOffset: { x: number; y: number }): FeatureBox3D | null {
  const flatMirror = state.lidViewMode === "flat";
  const lidY = (y: number) => (flatMirror ? state.model.depth - y : y + lidOffset.y);
  const resolve = BOX3D_RESOLVERS[f.kind] as Box3DResolver<EnclosureFeature["kind"]>;
  return resolve(f, lidOffset, lidY);
}

const GHOST_MATS = {
  textStroke: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false }),
  whiteLine: new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }),
  amberLine: new THREE.LineBasicMaterial({ color: 0xfbbf24, depthTest: false }),
  blueLine: new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false }),
  textFill: new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthTest: false,
  }),
  blueRectFill: new THREE.MeshBasicMaterial({
    color: 0x2563eb,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthTest: false,
  }),
  blueRoundFill: new THREE.MeshBasicMaterial({
    color: 0x2563eb,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    depthTest: false,
  }),
  blueRing: new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, depthTest: false }),
} as const;

function addGhostTextPreview(ghostGroup: THREE.Group, item: Extract<PlacingItem, { kind: "text" }>): void {
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ttfGroups = buildTtfTextPolygons(item.text, item.fontSize, item.align, item.font);
  if (ttfGroups !== null) {
    for (const rings of ttfGroups) {
      for (const ring of rings) {
        const pts = ring.map(([ox, oy]) => new THREE.Vector3(ox * cos - oy * sin, ox * sin + oy * cos, 0.05));
        const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), GHOST_MATS.whiteLine);
        loop.renderOrder = 12;
        ghostGroup.add(loop);
      }
    }
    return;
  }
  const { segments, strokeWidth } = layoutStrokeText(item.text, item.fontSize, item.align, item.font);
  for (const [ox1, oy1, ox2, oy2] of segments) {
    const x1 = ox1 * cos - oy1 * sin;
    const y1 = ox1 * sin + oy1 * cos;
    const x2 = ox2 * cos - oy2 * sin;
    const y2 = ox2 * sin + oy2 * cos;
    const len = Math.hypot(x2 - x1, y2 - y1);
    const segMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(strokeWidth, len + strokeWidth), strokeWidth),
      GHOST_MATS.textStroke,
    );
    segMesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0.05);
    segMesh.rotation.z = Math.atan2(y2 - y1, x2 - x1);
    segMesh.renderOrder = 12;
    ghostGroup.add(segMesh);
  }
}

function addGhostSvgPreview(ghostGroup: THREE.Group, item: Extract<PlacingItem, { kind: "svg" }>): void {
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const linePts: number[] = [];
  for (const poly of item.polygons) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      const sx1 = ax * item.size;
      const sy1 = ay * item.size;
      const sx2 = bx * item.size;
      const sy2 = by * item.size;
      linePts.push(
        sx1 * cos - sy1 * sin,
        sx1 * sin + sy1 * cos,
        0.08,
        sx2 * cos - sy2 * sin,
        sx2 * sin + sy2 * cos,
        0.08,
      );
    }
  }
  if (linePts.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(linePts, 3));
    const lines = new THREE.LineSegments(geom, GHOST_MATS.whiteLine);
    lines.renderOrder = 12;
    ghostGroup.add(lines);
  }
}

function addGhostScreenWindowPreview(
  ghostGroup: THREE.Group,
  item: Extract<PlacingItem, { kind: "screen-clamp" }>,
): void {
  const swapped = Math.abs(item.rotation) % 180 === 90;
  const winGeom = new THREE.PlaneGeometry(
    swapped ? item.windowHeight : item.windowWidth,
    swapped ? item.windowWidth : item.windowHeight,
  );
  const winBorder = new THREE.LineSegments(new THREE.EdgesGeometry(winGeom), GHOST_MATS.amberLine);
  winGeom.dispose();
  const maxL = Math.max(0, item.pcbWidth - item.windowWidth);
  const maxT = Math.max(0, item.pcbHeight - item.windowHeight);
  const ml = item.windowMarginLeft === undefined ? maxL / 2 : Math.max(0, Math.min(maxL, item.windowMarginLeft));
  const mt = item.windowMarginTop === undefined ? maxT / 2 : Math.max(0, Math.min(maxT, item.windowMarginTop));
  const ox0 = ml + item.windowWidth / 2 - item.pcbWidth / 2;
  const oy0 = item.pcbHeight / 2 - mt - item.windowHeight / 2;
  const rad = (item.rotation * Math.PI) / 180;
  winBorder.position.set(ox0 * Math.cos(rad) - oy0 * Math.sin(rad), ox0 * Math.sin(rad) + oy0 * Math.cos(rad), 0.08);
  winBorder.renderOrder = 12;
  ghostGroup.add(winBorder);
}

function getGhostRectMetrics(item: PlacingItem): { h: number; offsetY: number } {
  if (item.kind !== "sma-bracket") return { h: item.height, offsetY: 0 };
  const h = getSmaBracketVerticalSpan({
    id: "",
    kind: "sma-bracket",
    face: "front",
    u: 0,
    v: 999,
    width: item.width,
    depth: item.depth,
    thickness: item.thickness,
    holeDiameter: item.holeDiameter,
    cableHoleDiameter: item.cableHoleDiameter,
  }).totalH;
  return { h, offsetY: -h / 2 };
}

export function rebuildGhostGroup(ghostGroup: THREE.Group, item: PlacingItem): void {
  while (ghostGroup.children.length > 0) {
    const ch = ghostGroup.children[0];
    ghostGroup.remove(ch);
    if (ch instanceof THREE.Mesh || ch instanceof THREE.Line) ch.geometry.dispose();
  }
  const shape = item.kind === "hole" ? item.shape : item.kind === "standoff" ? "round" : "rect";
  if (shape === "rect" || shape === "slot") {
    const isText = item.kind === "text" || item.kind === "svg";
    const { h: ghostH, offsetY } = getGhostRectMetrics(item);
    const planeGeom = new THREE.PlaneGeometry(item.width, ghostH);
    const fill = new THREE.Mesh(planeGeom, isText ? GHOST_MATS.textFill : GHOST_MATS.blueRectFill);
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(planeGeom),
      isText ? GHOST_MATS.amberLine : GHOST_MATS.blueLine,
    );
    fill.position.y = offsetY;
    border.position.y = offsetY;
    fill.renderOrder = 10;
    border.renderOrder = 11;
    ghostGroup.add(fill, border);

    // True-thickness preview (high-visibility white on dark background) for readability on any PLA color
    if (item.kind === "text") addGhostTextPreview(ghostGroup, item);
    else if (item.kind === "svg") addGhostSvgPreview(ghostGroup, item);
    else if (item.kind === "screen-clamp") addGhostScreenWindowPreview(ghostGroup, item);
    return;
  }

  const rad = item.width / 2;
  const fill = new THREE.Mesh(new THREE.CircleGeometry(rad, 32), GHOST_MATS.blueRoundFill);
  const ring = new THREE.Mesh(new THREE.RingGeometry(rad, rad + 0.65, 32), GHOST_MATS.blueRing);
  fill.renderOrder = 10;
  ring.renderOrder = 11;
  ghostGroup.add(fill, ring);
}

export function addBoxHighlight(
  group: THREE.Group,
  dims: { w: number; d: number; h: number },
  pos: { x: number; y: number; z: number },
  colors: { fill: number; wire: number; opacity: number },
): void {
  const pad = 0.8;
  const boxGeom = new THREE.BoxGeometry(dims.w + pad, dims.d + pad, dims.h + pad);
  const fill = new THREE.Mesh(
    boxGeom,
    new THREE.MeshBasicMaterial({
      color: colors.fill,
      transparent: true,
      opacity: colors.opacity,
      depthWrite: false,
      depthTest: false,
    }),
  );
  const wire = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeom),
    new THREE.LineBasicMaterial({ color: colors.wire, depthTest: false }),
  );
  fill.position.set(pos.x, pos.y, pos.z);
  wire.position.set(pos.x, pos.y, pos.z);
  fill.renderOrder = 11;
  wire.renderOrder = 12;
  group.add(fill, wire);
}

export function buildFeatureHighlightGroup(
  box: FeatureBox3D,
  colors: { fill: number; wire: number; opacity: number } = { fill: 0xf97316, wire: 0xfacc15, opacity: 0.34 },
): THREE.Group {
  const pad = 0;
  const holder = new THREE.Group();
  if (box.isRound) {
    const r = box.w / 2;
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(r, 32),
      new THREE.MeshBasicMaterial({
        color: colors.fill,
        transparent: true,
        opacity: colors.opacity,
        side: THREE.FrontSide,
        depthWrite: false,
        depthTest: true,
      }),
    );
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
    }
    const ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: colors.wire, depthTest: false }),
    );
    fill.renderOrder = 11;
    ring.renderOrder = 12;
    holder.add(fill, ring);
  } else {
    const geom = new THREE.PlaneGeometry(box.w + pad, box.h + pad);
    const fill = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({
        color: colors.fill,
        transparent: true,
        opacity: colors.opacity,
        side: THREE.FrontSide,
        depthWrite: false,
        depthTest: true,
      }),
    );
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({ color: colors.wire, depthTest: false }),
    );
    fill.renderOrder = 11;
    border.renderOrder = 12;
    holder.add(fill, border);
  }
  holder.position.copy(box.center).addScaledVector(box.normal, 0.35);
  if (Math.abs(box.normal.z) > 0.9) holder.up.set(0, 1, 0);
  else holder.up.set(0, 0, 1);
  holder.lookAt(box.center.clone().add(box.normal));
  return holder;
}

/**
 * Manages 3D placement ghost previews, live edge-distance dimension guides/badges,
 * rib/auto-element moving mode, and selection highlight overlays in Three.js.
 */

export function createForbiddenFrameMesh(
  spanW: number,
  spanH: number,
  holeX0: number,
  holeX1: number,
  holeY0: number,
  holeY1: number,
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(spanW, 0);
  shape.lineTo(spanW, spanH);
  shape.lineTo(0, spanH);
  shape.closePath();
  if (holeX1 > holeX0 + 0.5 && holeY1 > holeY0 + 0.5) {
    const hole = new THREE.Path();
    hole.moveTo(holeX0, holeY0);
    hole.lineTo(holeX0, holeY1);
    hole.lineTo(holeX1, holeY1);
    hole.lineTo(holeX1, holeY0);
    hole.closePath();
    shape.holes.push(hole);
  }
  return new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
}
