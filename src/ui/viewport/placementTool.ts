import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  getWallElementMoveBounds,
  hasLid,
  type BoxAutoElement,
  type EnclosureFeature,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { getCylinderFlatSpec } from "../../cad/enclosure/enclosureTypes";
import { computeEdgeDistances } from "../../cad/enclosure/measure";
import type { SavedCustomItem } from "../../cad/project/project";
import { layoutStrokeText } from "../../cad/enclosure/strokeFont";
import {
  buildTtfTextPolygons,
  ensureTtfFontLoaded,
  isTtfFontLoaded,
  measureTextBox,
} from "../../cad/enclosure/ttfFont";
import {
  customDiamInput,
  customDiamDepth,
  customDiamRow,
  customHoleBtn,
  customRectBtn,
  customRectH,
  customRectDepth,
  customRectRow,
  customRectW,
  customTextAlignBtns,
  customTextBtn,
  customTextInput,
  customTextModeBtns,
  customTextFontSelect,
  customTextRow,
  customTextSize,
  customSvgBtn,
  customSvgDepth,
  customSvgModeBtns,
  customSvgRow,
  customSvgSize,
  dimBadge1,
  dimBadge2,
  dimBadge3,
  dimBadge4,
  pane3d,
  placeBarEl,
  placeBarLabelEl,
  placeHintEl,
  placeRotateBtn,
} from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { getRibMoveAxis, renderBoxElements } from "../panels/elementsPanel";
import { disposeSceneObject } from "./sceneHelpers";
import {
  cancelActiveTool,
  enterMovingRibTool,
  enterPlacingTool,
  onToolChange,
  rotateToolPlacement,
  state,
  type PlacingItem,
} from "../state";
import type { ThreeViewport } from "./threeViewport";
import { localizeAutoElement, t } from "../i18n";

export interface PlacementToolDeps {
  rebuild3D: () => void;
  getLidVisualOffset: () => { x: number; y: number };
}

export interface FeatureBox3D {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  w: number;
  h: number;
  isRound: boolean;
  onLid: boolean;
}

export interface PlacementTool {
  ghostGroup: THREE.Group;
  hidePlacementGuides: () => void;
  setDimGuideLines: (points: THREE.Vector3[]) => void;
  positionBadge: (el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) => void;
  updatePlacementDimensions: (point: THREE.Vector3, normal: THREE.Vector3, onLid: boolean) => void;
  updatePcbDragDimensions: (x: number, y: number, w: number, d: number, z: number) => void;
  rotateCurrentPlacement: () => void;
  setPlacingHole: (next: PlacingItem | null, restoreBackupOnCancel?: boolean) => void;
  startEditingItem: (item: SavedCustomItem) => void;
  getLidTopWorldZ: () => number;
  getCustomFeatureBox3D: (f: EnclosureFeature) => FeatureBox3D | null;
  setMovingRib: (el: BoxAutoElement | null) => void;
  refreshCustomHighlight: () => void;
  setHoverHighlight?: (
    target:
      { kind: "feature"; id: string; feature: EnclosureFeature } | { kind: "auto"; element: BoxAutoElement } | null,
  ) => void;
}

function getLidTopWorldZ(): number {
  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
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

function computeFeatureBox3D(f: EnclosureFeature, lidOffset: { x: number; y: number }): FeatureBox3D | null {
  if (f.kind === "lid-cutout" || f.kind === "lid-button") {
    return {
      center: new THREE.Vector3(f.x + lidOffset.x, f.y + lidOffset.y, getLidTopWorldZ()),
      normal: new THREE.Vector3(0, 0, 1),
      w: f.width,
      h: f.height,
      isRound: f.shape === "round",
      onLid: true,
    };
  }
  if (f.kind === "wall-cutout") {
    const { center, normal } = wallCenterAndNormal(f.wall, f.pos, f.z);
    return { center, normal, w: f.width, h: f.height, isRound: f.shape === "round", onLid: false };
  }
  if (f.kind === "text") {
    const font = f.font ?? "sans";
    const measured = measureTextBox(f.text, f.fontSize, font);
    const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
    const w = Math.max(4, swapped ? measured.height : measured.width);
    const h = Math.max(4, swapped ? measured.width : measured.height);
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
  if (f.kind === "svg") {
    const rawW = f.aspect >= 1 ? f.size : f.size * f.aspect;
    const rawH = f.aspect >= 1 ? f.size / f.aspect : f.size;
    const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
    const w = Math.max(4, swapped ? rawH : rawW);
    const h = Math.max(4, swapped ? rawW : rawH);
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
  return null;
}

function rebuildGhostGroup(ghostGroup: THREE.Group, item: PlacingItem): void {
  while (ghostGroup.children.length > 0) {
    const ch = ghostGroup.children[0];
    ghostGroup.remove(ch);
    if (ch instanceof THREE.Mesh || ch instanceof THREE.LineSegments) ch.geometry.dispose();
  }
  const shape = item.kind === "hole" ? item.shape : "rect";
  if (shape === "rect" || shape === "slot") {
    const isText = item.kind === "text" || item.kind === "svg";
    const planeGeom = new THREE.PlaneGeometry(item.width, item.height);
    const fill = new THREE.Mesh(
      planeGeom,
      new THREE.MeshBasicMaterial({
        color: isText ? 0x0f172a : 0x2563eb,
        transparent: true,
        opacity: isText ? 0.42 : 0.22,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(planeGeom),
      new THREE.LineBasicMaterial({ color: isText ? 0xfbbf24 : 0x2563eb, depthTest: false }),
    );
    fill.renderOrder = 10;
    border.renderOrder = 11;
    ghostGroup.add(fill, border);

    // True-thickness preview (high-visibility white on dark background) for readability on any PLA color
    if (item.kind === "text") {
      const rad = (item.rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ttfGroups = buildTtfTextPolygons(item.text, item.fontSize, item.align, item.font);
      if (ttfGroups !== null) {
        const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false });
        for (const rings of ttfGroups) {
          for (const ring of rings) {
            const pts = ring.map(([ox, oy]) => new THREE.Vector3(ox * cos - oy * sin, ox * sin + oy * cos, 0.05));
            const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
            loop.renderOrder = 12;
            ghostGroup.add(loop);
          }
        }
      } else {
        const { segments, strokeWidth } = layoutStrokeText(item.text, item.fontSize, item.align, item.font);
        const strokeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false });
        for (const [ox1, oy1, ox2, oy2] of segments) {
          const x1 = ox1 * cos - oy1 * sin;
          const y1 = ox1 * sin + oy1 * cos;
          const x2 = ox2 * cos - oy2 * sin;
          const y2 = ox2 * sin + oy2 * cos;
          const len = Math.hypot(x2 - x1, y2 - y1);
          const segMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(Math.max(strokeWidth, len + strokeWidth), strokeWidth),
            strokeMat,
          );
          segMesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0.05);
          segMesh.rotation.z = Math.atan2(y2 - y1, x2 - x1);
          segMesh.renderOrder = 12;
          ghostGroup.add(segMesh);
        }
      }
    } else if (item.kind === "svg") {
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
        const lines = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }));
        lines.renderOrder = 12;
        ghostGroup.add(lines);
      }
    }
    return;
  }

  const rad = item.width / 2;
  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(rad, 32),
    new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthTest: false,
    }),
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(rad, rad + 0.65, 32),
    new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, depthTest: false }),
  );
  fill.renderOrder = 10;
  ring.renderOrder = 11;
  ghostGroup.add(fill, ring);
}

function addBoxHighlight(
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

function buildFeatureHighlightGroup(
  box: FeatureBox3D,
  colors: { fill: number; wire: number; opacity: number } = { fill: 0xf97316, wire: 0xfacc15, opacity: 0.34 },
): THREE.Group {
  const pad = 1.8;
  const holder = new THREE.Group();
  if (box.isRound) {
    const r = box.w / 2 + 0.5;
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(r, 32),
      new THREE.MeshBasicMaterial({
        color: colors.fill,
        transparent: true,
        opacity: colors.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 1.1, 32),
      new THREE.MeshBasicMaterial({ color: colors.wire, side: THREE.DoubleSide, depthTest: false }),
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
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({ color: colors.wire, depthTest: false }),
    );
    const outerBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(box.w + pad + 1.2, box.h + pad + 1.2)),
      new THREE.LineBasicMaterial({ color: 0xf97316, depthTest: false }),
    );
    fill.renderOrder = 11;
    border.renderOrder = 12;
    outerBorder.renderOrder = 12;
    holder.add(fill, border, outerBorder);
  }
  holder.position.copy(box.center).addScaledVector(box.normal, 0.35);
  if (Math.abs(box.normal.z) > 0.9) holder.up.set(0, 1, 0);
  else holder.up.set(0, 0, 1);
  holder.lookAt(box.center.clone().add(box.normal));
  return holder;
}

function createDimensionGuides(viewport: ThreeViewport, getLidVisualOffset: () => { x: number; y: number }) {
  const { scene, camera } = viewport;
  const dimLinesMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const dimLinesGeom = new THREE.BufferGeometry();
  const dimLines = new THREE.LineSegments(dimLinesGeom, dimLinesMat);
  dimLines.visible = false;
  dimLines.renderOrder = 13;
  scene.add(dimLines);

  function hide() {
    dimLines.visible = false;
    dimBadge1.style.display = "none";
    dimBadge2.style.display = "none";
    dimBadge3.style.display = "none";
    dimBadge4.style.display = "none";
  }

  function setLines(points: THREE.Vector3[]) {
    const pos = dimLinesGeom.getAttribute("position");
    if (pos && pos.count < points.length) {
      dimLinesGeom.deleteAttribute("position");
    }
    dimLinesGeom.setFromPoints(points);
    dimLinesGeom.setDrawRange(0, points.length);
    dimLines.visible = true;
  }

  function positionBadge(el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) {
    const projected = worldPos.clone().project(camera);
    if (projected.z > 1) {
      el.style.display = "none";
      return;
    }
    const x = ((projected.x + 1) / 2) * pane3d.clientWidth;
    const y = ((-projected.y + 1) / 2) * pane3d.clientHeight;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    el.classList.toggle("centered", centered);
    el.style.display = "block";
  }

  function showFourBadges(segs: [THREE.Vector3, THREE.Vector3, number, boolean][]) {
    const badges = [dimBadge1, dimBadge2, dimBadge3, dimBadge4];
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 4; i++) {
      const seg = segs[i];
      if (!seg) {
        badges[i].style.display = "none";
        continue;
      }
      const [a, b, dist, centered] = seg;
      pts.push(a, b);
      positionBadge(badges[i], a.clone().lerp(b, 0.5), `${dist.toFixed(1)} mm`, centered);
    }
    setLines(pts);
  }

  function updatePlacementDimensions(point: THREE.Vector3, normal: THREE.Vector3, onLid: boolean) {
    const p = point.clone().addScaledVector(normal, 0.3);
    const lidOffset = getLidVisualOffset();
    const localPt = onLid
      ? { x: point.x - lidOffset.x, y: point.y - lidOffset.y, z: point.z }
      : { x: point.x, y: point.y, z: point.z };
    const dims = computeEdgeDistances(localPt, normal, onLid, state.model);

    let hw = 0;
    let hh = 0;
    if (state.tool.mode === "placing") {
      const item = state.tool.item;
      const swapped = item.kind === "text" && (item.rotation === 90 || item.rotation === 270);
      hw = (swapped ? item.height : item.width) / 2;
      hh = (swapped ? item.width : item.height) / 2;
    }

    if (dims.plane === "lid") {
      const dL = Math.max(0, localPt.x - hw);
      const dR = Math.max(0, state.model.width - (localPt.x + hw));
      const dF = Math.max(0, localPt.y - hh);
      const dB = Math.max(0, state.model.depth - (localPt.y + hh));
      const cX = Math.abs(dL - dR) < 0.2;
      const cY = Math.abs(dF - dB) < 0.2;
      showFourBadges([
        [new THREE.Vector3(p.x - hw, p.y, p.z), new THREE.Vector3(lidOffset.x, p.y, p.z), dL, cX],
        [new THREE.Vector3(p.x + hw, p.y, p.z), new THREE.Vector3(state.model.width + lidOffset.x, p.y, p.z), dR, cX],
        [new THREE.Vector3(p.x, p.y - hh, p.z), new THREE.Vector3(p.x, lidOffset.y, p.z), dF, cY],
        [new THREE.Vector3(p.x, p.y + hh, p.z), new THREE.Vector3(p.x, state.model.depth + lidOffset.y, p.z), dB, cY],
      ]);
    } else if (dims.plane === "lr") {
      const d1 = Math.max(0, localPt.y - hw);
      const d2 = Math.max(0, state.model.depth - (localPt.y + hw));
      const dB = Math.max(0, localPt.z - hh);
      const dT = Math.max(0, state.model.height - (localPt.z + hh));
      const c1 = Math.abs(d1 - d2) < 0.2;
      const c2 = Math.abs(dB - dT) < 0.2;
      showFourBadges([
        [new THREE.Vector3(p.x, p.y - hw, p.z), new THREE.Vector3(p.x, 0, p.z), d1, c1],
        [new THREE.Vector3(p.x, p.y + hw, p.z), new THREE.Vector3(p.x, state.model.depth, p.z), d2, c1],
        [new THREE.Vector3(p.x, p.y, p.z - hh), new THREE.Vector3(p.x, p.y, 0), dB, c2],
        [new THREE.Vector3(p.x, p.y, p.z + hh), new THREE.Vector3(p.x, p.y, state.model.height), dT, c2],
      ]);
    } else {
      const dL = Math.max(0, localPt.x - hw);
      const dR = Math.max(0, state.model.width - (localPt.x + hw));
      const dB = Math.max(0, localPt.z - hh);
      const dT = Math.max(0, state.model.height - (localPt.z + hh));
      const c1 = Math.abs(dL - dR) < 0.2;
      const c2 = Math.abs(dB - dT) < 0.2;
      showFourBadges([
        [new THREE.Vector3(p.x - hw, p.y, p.z), new THREE.Vector3(0, p.y, p.z), dL, c1],
        [new THREE.Vector3(p.x + hw, p.y, p.z), new THREE.Vector3(state.model.width, p.y, p.z), dR, c1],
        [new THREE.Vector3(p.x, p.y, p.z - hh), new THREE.Vector3(p.x, p.y, 0), dB, c2],
        [new THREE.Vector3(p.x, p.y, p.z + hh), new THREE.Vector3(p.x, p.y, state.model.height), dT, c2],
      ]);
    }
  }

  function updatePcbDragDimensions(x: number, y: number, w: number, d: number, z: number) {
    const wall = state.model.wallThickness;
    const distLeft = Math.max(0, x - wall);
    const distRight = Math.max(0, state.model.width - wall - (x + w));
    const distFront = Math.max(0, y - wall);
    const distBack = Math.max(0, state.model.depth - wall - (y + d));
    const cX = Math.abs(distLeft - distRight) < 0.2;
    const cY = Math.abs(distFront - distBack) < 0.2;
    const ym = y + d / 2;
    const xm = x + w / 2;
    showFourBadges([
      [new THREE.Vector3(x, ym, z), new THREE.Vector3(wall, ym, z), distLeft, cX],
      [new THREE.Vector3(x + w, ym, z), new THREE.Vector3(state.model.width - wall, ym, z), distRight, cX],
      [new THREE.Vector3(xm, y, z), new THREE.Vector3(xm, wall, z), distFront, cY],
      [new THREE.Vector3(xm, y + d, z), new THREE.Vector3(xm, state.model.depth - wall, z), distBack, cY],
    ]);
  }

  return { hide, setLines, positionBadge, updatePlacementDimensions, updatePcbDragDimensions };
}

/**
 * Manages 3D placement ghost previews, live edge-distance dimension guides/badges,
 * rib/auto-element moving mode, and selection highlight overlays in Three.js.
 */
export function createPlacementTool(viewport: ThreeViewport, deps: PlacementToolDeps): PlacementTool {
  const { scene, renderer } = viewport;

  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  scene.add(ghostGroup);

  const guides = createDimensionGuides(viewport, deps.getLidVisualOffset);

  const customHighlightGroup = new THREE.Group();
  scene.add(customHighlightGroup);
  const hoverHighlightGroup = new THREE.Group();
  scene.add(hoverHighlightGroup);
  let lastHoverKey: string | null = null;

  function hidePlacementGuides() {
    ghostGroup.visible = false;
    guides.hide();
  }

  function rotateCurrentPlacement() {
    rotateToolPlacement();
  }

  onToolChange(({ prev, next, restoredBackup }) => {
    if (restoredBackup?.kind === "autoPort") {
      renderBoxElements();
      deps.rebuild3D();
    } else if (restoredBackup?.kind === "custom") {
      renderCustomHoles();
      deps.rebuild3D();
    }

    if (next.mode !== "idle") {
      setHoverHighlight(null);
    }

    const placing = next.mode === "placing" ? next.item : null;
    placeHintEl.style.display = placing ? "block" : "none";
    customHoleBtn.classList.toggle(
      "selected",
      Boolean(placing && placing.kind === "hole" && placing.shape === "round"),
    );
    customRectBtn.classList.toggle("selected", Boolean(placing && placing.kind === "hole" && placing.shape === "rect"));
    customTextBtn.classList.toggle("selected", Boolean(placing && placing.kind === "text"));
    customSvgBtn.classList.toggle("selected", Boolean(placing && placing.kind === "svg"));

    if (placing) {
      pane3d.style.cursor = "crosshair";
      renderer.domElement.style.cursor = "";
      placeBarEl.style.display = "flex";
      const canRotate = placing.kind !== "hole" || placing.shape === "rect" || placing.shape === "slot";
      placeRotateBtn.style.display = canRotate ? "inline-flex" : "none";
      placeBarLabelEl.textContent =
        placing.kind === "text"
          ? `"${placing.text.replace(/\s+/g, " ").toUpperCase()}" (${placing.fontSize} mm • ${placing.rotation}°)`
          : placing.kind === "svg"
            ? `${placing.name} (${placing.size} mm • ${placing.rotation}°)`
            : placing.shape === "round"
              ? `${placing.label} Ø${placing.width} mm`
              : `${placing.label} ${placing.width}×${placing.height} mm`;
      rebuildGhostGroup(ghostGroup, placing);
    } else if (prev.mode === "placing") {
      hidePlacementGuides();
    }

    if (next.mode === "movingRib") {
      pane3d.style.cursor = "";
      renderer.domElement.style.cursor = "crosshair";
      placeBarEl.style.display = "flex";
      placeRotateBtn.style.display = "none";
      placeBarLabelEl.textContent = t("status.placeElement", { name: localizeAutoElement(next.el).label });
      renderBoxElements();
    } else if (prev.mode === "movingRib") {
      hidePlacementGuides();
      renderBoxElements();
    }

    if (next.mode === "idle") {
      pane3d.style.cursor = "";
      renderer.domElement.style.cursor = "";
      placeBarEl.style.display = "none";
    }

    refreshCustomHighlight();
  });

  function setPlacingHole(next: PlacingItem | null, restoreBackupOnCancel = true) {
    if (next) {
      enterPlacingTool(next, null);
    } else if (state.tool.mode === "placing") {
      cancelActiveTool({ restoreBackup: restoreBackupOnCancel });
    }
  }

  function startEditingItem(item: SavedCustomItem) {
    const f = item.feature;
    customDiamRow.style.display = "none";
    customRectRow.style.display = "none";
    customTextRow.style.display = "none";
    customSvgRow.style.display = "none";

    let placingItem: PlacingItem | null = null;
    if (f.kind === "text") {
      customTextInput.value = f.text;
      customTextSize.value = String(f.fontSize);
      state.currentTextAlign = f.align ?? "center";
      for (const b of customTextAlignBtns) b.classList.toggle("selected", b.dataset.align === state.currentTextAlign);
      state.currentTextMode = f.mode ?? "engrave";
      for (const b of customTextModeBtns) b.classList.toggle("selected", b.dataset.mode === state.currentTextMode);
      state.currentTextFont = f.font ?? "sans";
      customTextFontSelect.value = state.currentTextFont;
      customTextRow.style.display = "flex";
      const dims = measureTextBox(f.text, f.fontSize, state.currentTextFont);
      const rot = f.rotation ?? 0;
      const swapped = Math.abs(rot) % 180 === 90;
      placingItem = {
        kind: "text",
        text: f.text,
        fontSize: f.fontSize,
        width: Math.max(4, swapped ? dims.height : dims.width),
        height: Math.max(4, swapped ? dims.width : dims.height),
        rotation: rot,
        align: state.currentTextAlign,
        mode: state.currentTextMode,
        font: state.currentTextFont,
      };
    } else if (f.kind === "svg") {
      customSvgSize.value = String(f.size);
      customSvgDepth.value = String(f.depth);
      const mode = f.mode ?? "engrave";
      for (const b of customSvgModeBtns) b.classList.toggle("selected", b.dataset.mode === mode);
      customSvgRow.style.display = "flex";
      const rawW = f.aspect >= 1 ? f.size : f.size * f.aspect;
      const rawH = f.aspect >= 1 ? f.size / f.aspect : f.size;
      const rot = f.rotation ?? 0;
      const swapped = Math.abs(rot) % 180 === 90;
      placingItem = {
        kind: "svg",
        name: f.name,
        polygons: f.polygons,
        aspect: f.aspect,
        fillRule: f.fillRule ?? "EvenOdd",
        size: f.size,
        depth: f.depth,
        width: Math.max(4, swapped ? rawH : rawW),
        height: Math.max(4, swapped ? rawW : rawH),
        rotation: rot,
        mode,
      };
    } else if ((f.kind === "wall-cutout" || f.kind === "lid-cutout") && (f.shape === "rect" || f.shape === "slot")) {
      customRectW.value = String(f.width);
      customRectH.value = String(f.height);
      customRectDepth.value = String(f.depth ?? 0);
      customRectRow.style.display = "flex";
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.width,
        height: f.height,
        shape: f.shape,
        ...(f.depth ? { depth: f.depth } : {}),
      };
    } else if (f.kind === "wall-cutout" || f.kind === "lid-cutout") {
      customDiamInput.value = String(f.width);
      customDiamDepth.value = String(f.depth ?? 0);
      customDiamRow.style.display = "flex";
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.width,
        height: f.width,
        shape: "round",
        ...(f.depth ? { depth: f.depth } : {}),
      };
    } else if (f.kind === "hole") {
      customDiamInput.value = String(f.diameter);
      customDiamDepth.value = String(f.depth ?? 0);
      customDiamRow.style.display = "flex";
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.diameter,
        height: f.diameter,
        shape: "round",
        ...(f.depth ? { depth: f.depth } : {}),
      };
    } else if (f.kind === "cutout") {
      customRectW.value = String(f.width);
      customRectH.value = String(f.height);
      customRectDepth.value = String(f.depth ?? 0);
      customRectRow.style.display = "flex";
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.width,
        height: f.height,
        shape: "rect",
        ...(f.depth ? { depth: f.depth } : {}),
      };
    }

    if (!placingItem) return;
    enterPlacingTool(placingItem, { kind: "custom", backup: item });
    renderCustomHoles();
    deps.rebuild3D();
  }

  function getCustomFeatureBox3D(f: EnclosureFeature): FeatureBox3D | null {
    return computeFeatureBox3D(f, deps.getLidVisualOffset());
  }

  function expandGroupedMountElement(el: BoxAutoElement): BoxAutoElement {
    if (el.id !== "__tabs__" && el.id !== "__feet__") return el;
    const isFrontBack = (state.model.mountingTabPlacement ?? "sides") === "frontBack";
    const groupEls = computeMountAutoElements(state.model).filter((m) =>
      el.id === "__tabs__"
        ? m.id === "__tabs__" && (isFrontBack ? Math.abs(m.box.cy - el.box.cy) < 1 : Math.abs(m.box.cx - el.box.cx) < 1)
        : m.id === "__feet__",
    );
    if (groupEls.length <= 1) return el;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ge of groupEls) {
      minX = Math.min(minX, ge.box.cx - ge.box.w / 2);
      maxX = Math.max(maxX, ge.box.cx + ge.box.w / 2);
      minY = Math.min(minY, ge.box.cy - ge.box.d / 2);
      maxY = Math.max(maxY, ge.box.cy + ge.box.d / 2);
    }
    return {
      ...el,
      box: {
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        z0: el.box.z0,
        w: maxX - minX,
        d: maxY - minY,
        h: el.box.h,
      },
    };
  }

  function setMovingRib(el: BoxAutoElement | null) {
    if (el) {
      const grouped = expandGroupedMountElement(el);
      enterMovingRibTool(grouped, getRibMoveAxis(grouped.id));
    } else if (state.tool.mode === "movingRib") {
      cancelActiveTool();
    }
  }

  function refreshCustomHighlight() {
    while (customHighlightGroup.children.length > 0) {
      const c = customHighlightGroup.children[0];
      customHighlightGroup.remove(c);
      disposeSceneObject(c);
    }
    if (state.tool.mode === "movingRib") {
      const movingRib = state.tool;
      const { cx, cy, z0, w, d, h } = movingRib.el.box;
      const lidOffset = deps.getLidVisualOffset();
      // Draw a single seamless red forbidden-margin frame flush on the outer wall face during XZ/YZ drags
      if ((movingRib.axis === "xz" || movingRib.axis === "yz") && !movingRib.el.onLid) {
        const isXz = movingRib.axis === "xz";
        const { span, wallH, slotSpan, minCenterH, maxCenterH, minCenterZ, maxCenterZ } = getWallElementMoveBounds(
          state.model,
          movingRib.el,
          movingRib.axis,
        );
        // Match the hole exactly to the outer edge of the green highlight box so green never enters red
        const holeX0 = Math.max(0, minCenterH - slotSpan / 2);
        const holeX1 = Math.min(span, maxCenterH + slotSpan / 2);
        const holeZ0 = Math.max(0, minCenterZ - h / 2);
        const holeZ1 = Math.min(wallH, maxCenterZ + h / 2);

        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(span, 0);
        shape.lineTo(span, wallH);
        shape.lineTo(0, wallH);
        shape.closePath();

        if (holeX1 > holeX0 + 0.5 && holeZ1 > holeZ0 + 0.5) {
          const hole = new THREE.Path();
          hole.moveTo(holeX0, holeZ0);
          hole.lineTo(holeX0, holeZ1);
          hole.lineTo(holeX1, holeZ1);
          hole.lineTo(holeX1, holeZ0);
          hole.closePath();
          shape.holes.push(hole);
        }

        const geom = new THREE.ShapeGeometry(shape);
        const mat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const frame = new THREE.Mesh(geom, mat);
        if (isXz) {
          const isBack = cy > state.model.depth / 2;
          frame.rotation.x = Math.PI / 2;
          frame.position.set(0, isBack ? state.model.depth + 0.08 : -0.08, 0);
        } else {
          const isRight = cx > state.model.width / 2;
          frame.rotation.order = "ZYX";
          frame.rotation.x = Math.PI / 2;
          frame.rotation.z = Math.PI / 2;
          frame.position.set(isRight ? state.model.width + 0.08 : -0.08, 0, 0);
        }
        customHighlightGroup.add(frame);
      } else if (
        movingRib.axis === "xy" &&
        (movingRib.id === "__feet__" || movingRib.id.startsWith("__foot_")) &&
        !movingRib.el.onLid
      ) {
        const margin = state.model.wallThickness + 1;
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(state.model.width, 0);
        shape.lineTo(state.model.width, state.model.depth);
        shape.lineTo(0, state.model.depth);
        shape.closePath();
        const x0 = margin;
        const x1 = state.model.width - margin;
        const y0 = margin;
        const y1 = state.model.depth - margin;
        if (x1 > x0 + 0.5 && y1 > y0 + 0.5) {
          const hole = new THREE.Path();
          hole.moveTo(x0, y0);
          hole.lineTo(x0, y1);
          hole.lineTo(x1, y1);
          hole.lineTo(x1, y0);
          hole.closePath();
          shape.holes.push(hole);
        }
        const frame = new THREE.Mesh(
          new THREE.ShapeGeometry(shape),
          new THREE.MeshBasicMaterial({
            color: 0xef4444,
            transparent: true,
            opacity: 0.24,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        frame.position.set(0, 0, -0.08);
        customHighlightGroup.add(frame);
      }
      const basePx = movingRib.axis === "y" ? cx : movingRib.curX;
      const basePy = movingRib.axis === "x" ? cy : movingRib.curY;
      addBoxHighlight(
        customHighlightGroup,
        { w, d, h },
        {
          x: movingRib.el.onLid ? basePx + lidOffset.x : basePx,
          y: movingRib.el.onLid ? basePy + lidOffset.y : basePy,
          z: movingRib.el.onLid
            ? getLidTopWorldZ() - h / 2
            : movingRib.axis === "xz" || movingRib.axis === "yz"
              ? movingRib.curZ
              : z0 + h / 2,
        },
        { fill: 0x22c55e, wire: 0x4ade80, opacity: 0.36 },
      );
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    if ((!state.selectedCustomId && !state.selectedBoxElemId) || state.tool.mode === "placing") return;
    if (!state.selectedCustomId && state.selectedBoxElemId) {
      // Check if the selected item is an auto element (reinforcement, divider, vent, mount, lid screw)
      const autoEls = [
        ...computeReinforcementElements(state.model),
        ...computeDividerElements(state.model),
        ...computeVentElements(state.model),
        ...computeMountAutoElements(state.model),
        ...computeLidElements(state.model),
      ].filter((e) => e.id === state.selectedBoxElemId);
      if (autoEls.length > 0) {
        const lidOffset = deps.getLidVisualOffset();
        for (const autoEl of autoEls) {
          if (autoEl.onLid && (!state.showLid || !hasLid(state.model))) continue;
          const { cx, cy, z0, w, d, h } = autoEl.box;
          addBoxHighlight(
            customHighlightGroup,
            { w, d, h },
            {
              x: autoEl.onLid ? cx + lidOffset.x : cx,
              y: autoEl.onLid ? cy + lidOffset.y : cy,
              z: autoEl.onLid ? getLidTopWorldZ() - h / 2 : z0 + h / 2,
            },
            { fill: 0xf97316, wire: 0xfacc15, opacity: 0.34 },
          );
        }
        renderer.shadowMap.needsUpdate = true;
        return;
      }
    }
    let targetFeature: EnclosureFeature | undefined;
    if (state.selectedCustomId) {
      targetFeature = state.doc.customHoles.find((h) => h.id === state.selectedCustomId)?.feature;
    } else if (state.selectedBoxElemId) {
      targetFeature = state.model.features.find((f) => f.id === state.selectedBoxElemId);
    }
    if (!targetFeature) return;
    if (targetFeature.kind === "text") {
      const font = targetFeature.font ?? "sans";
      if (!isTtfFontLoaded(font)) {
        void ensureTtfFontLoaded(font).then((ok) => {
          if (ok) refreshCustomHighlight();
        });
      }
    }
    const box = getCustomFeatureBox3D(targetFeature);
    if (!box) return;
    if (box.onLid && (!state.showLid || !hasLid(state.model))) return;

    customHighlightGroup.add(buildFeatureHighlightGroup(box));
    renderer.shadowMap.needsUpdate = true;
  }

  function setHoverHighlight(
    target:
      { kind: "feature"; id: string; feature: EnclosureFeature } | { kind: "auto"; element: BoxAutoElement } | null,
  ) {
    const nextKey = target ? (target.kind === "auto" ? `a:${target.element.id}` : `f:${target.id}`) : null;
    if (nextKey === lastHoverKey) return;
    lastHoverKey = nextKey;
    while (hoverHighlightGroup.children.length > 0) {
      const c = hoverHighlightGroup.children[0];
      hoverHighlightGroup.remove(c);
      disposeSceneObject(c);
    }
    if (!target) return;
    if (target.kind === "auto") {
      const allAuto = [
        ...computeReinforcementElements(state.model),
        ...computeDividerElements(state.model),
        ...computeVentElements(state.model),
        ...computeMountAutoElements(state.model),
        ...computeLidElements(state.model),
      ].filter((e) => e.id === target.element.id);
      const list = allAuto.length > 0 ? allAuto : [target.element];
      const lidOffset = deps.getLidVisualOffset();
      for (const el of list) {
        if (el.onLid && (!state.showLid || !hasLid(state.model))) continue;
        const { cx, cy, z0, w, d, h } = el.box;
        addBoxHighlight(
          hoverHighlightGroup,
          { w, d, h },
          {
            x: el.onLid ? cx + lidOffset.x : cx,
            y: el.onLid ? cy + lidOffset.y : cy,
            z: el.onLid ? getLidTopWorldZ() - h / 2 : z0 + h / 2,
          },
          { fill: 0x38bdf8, wire: 0x0284c7, opacity: 0.22 },
        );
      }
      return;
    }
    const box = getCustomFeatureBox3D(target.feature);
    if (!box) return;
    if (box.onLid && (!state.showLid || !hasLid(state.model))) return;
    hoverHighlightGroup.add(buildFeatureHighlightGroup(box, { fill: 0x38bdf8, wire: 0x0284c7, opacity: 0.26 }));
  }

  return {
    ghostGroup,
    hidePlacementGuides,
    setDimGuideLines: guides.setLines,
    positionBadge: guides.positionBadge,
    updatePlacementDimensions: guides.updatePlacementDimensions,
    updatePcbDragDimensions: guides.updatePcbDragDimensions,
    rotateCurrentPlacement,
    setPlacingHole,
    startEditingItem,
    getLidTopWorldZ,
    getCustomFeatureBox3D,
    setMovingRib,
    refreshCustomHighlight,
    setHoverHighlight,
  };
}
