import * as THREE from "three";
import { getSmaBracketVerticalSpan } from "../../cad/enclosure/smaBracket";
import type { PlacingItem } from "../state";
import { layoutStrokeText } from "../../cad/enclosure/strokeFont";
import { buildTtfTextPolygons } from "../../cad/enclosure/ttfFont";
import type { FeatureBox3D } from "./featureBox3d";
export { computeFeatureBox3D, getLidTopWorldZ, type FeatureBox3D } from "./featureBox3d";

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
