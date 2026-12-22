import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  type EnclosureFeature,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { getCylinderFlatSpec } from "../../cad/enclosure/enclosureMetrics";
import { computeEdgeDistances, type EdgeKey, type SizeKey } from "../../cad/enclosure/measure";
import { layoutStrokeText } from "../../cad/enclosure/strokeFont";
import { buildTtfTextPolygons, measureTextBox } from "../../cad/enclosure/ttfFont";
import { dimBadge1, dimBadge2, dimBadge3, dimBadge4, pane3d } from "../dom";
import { state, type PlacingItem } from "../state";
import type { ThreeViewport } from "./threeViewport";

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

export function wallCenterAndNormal(
  wall: WallSide,
  u: number,
  z: number,
): { center: THREE.Vector3; normal: THREE.Vector3 } {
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

export function computeFeatureBox3D(f: EnclosureFeature, lidOffset: { x: number; y: number }): FeatureBox3D | null {
  const flatMirror = state.lidViewMode === "flat";
  const lidY = (y: number) => (flatMirror ? state.model.depth - y : y + lidOffset.y);
  if (f.kind === "standoff") {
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
  if (f.kind === "lid-cutout" || f.kind === "lid-button") {
    return {
      center: new THREE.Vector3(f.x + lidOffset.x, lidY(f.y), getLidTopWorldZ()),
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
  if (f.kind === "text" || f.kind === "svg") {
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
  return null;
}

export function rebuildGhostGroup(ghostGroup: THREE.Group, item: PlacingItem): void {
  while (ghostGroup.children.length > 0) {
    const ch = ghostGroup.children[0];
    ghostGroup.remove(ch);
    if (ch instanceof THREE.Mesh || ch instanceof THREE.LineSegments) ch.geometry.dispose();
  }
  const shape = item.kind === "hole" ? item.shape : item.kind === "standoff" ? "round" : "rect";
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
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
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
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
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

export function createDimensionGuides(viewport: ThreeViewport, getLidVisualOffset: () => { x: number; y: number }) {
  const { scene, camera } = viewport;
  const dimLinesMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const dimLinesGeom = new THREE.BufferGeometry();
  const dimLines = new THREE.LineSegments(dimLinesGeom, dimLinesMat);
  dimLines.visible = false;
  dimLines.renderOrder = 13;
  dimLines.frustumCulled = false;
  scene.add(dimLines);

  const badges = [dimBadge1, dimBadge2, dimBadge3, dimBadge4];
  const makeSizeBadge = () => {
    if (typeof document === "undefined") {
      return {
        style: { display: "none" },
        classList: { add() {}, remove() {}, toggle() {} },
        onclick: null,
      } as unknown as HTMLElement;
    }
    const el = document.createElement("div");
    el.className = "dim-badge";
    pane3d.appendChild(el);
    return el;
  };
  const sizeBadgeA = makeSizeBadge();
  const sizeBadgeB = makeSizeBadge();
  const allBadges = [...badges, sizeBadgeA, sizeBadgeB];
  let editingBadgeIdx = -1;

  function hide() {
    editingBadgeIdx = -1;
    dimLines.visible = false;
    for (const b of allBadges) {
      b.style.display = "none";
      b.classList.remove("editable", "locked");
      b.onclick = null;
      b.textContent = "";
    }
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
    el.style.display = el.classList.contains("editable") ? "inline-flex" : "block";
  }

  function appendArrowHeads(pts: THREE.Vector3[], a: THREE.Vector3, b: THREE.Vector3, normal?: THREE.Vector3) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 2.5) return;
    dir.divideScalar(len);
    const n =
      normal && Math.abs(dir.dot(normal)) < 0.9
        ? normal
        : Math.abs(dir.z) < 0.9
          ? new THREE.Vector3(0, 0, 1)
          : new THREE.Vector3(1, 0, 0);
    const perp = new THREE.Vector3().crossVectors(dir, n).normalize();
    const s = Math.min(1.6, len * 0.22);
    const w = s * 0.45;
    const tipA = a.clone().addScaledVector(dir, s);
    const tipB = b.clone().addScaledVector(dir, -s);
    pts.push(
      a,
      tipA.clone().addScaledVector(perp, w),
      a,
      tipA.clone().addScaledVector(perp, -w),
      b,
      tipB.clone().addScaledVector(perp, w),
      b,
      tipB.clone().addScaledVector(perp, -w),
    );
  }

  function showFourBadges(segs: [THREE.Vector3, THREE.Vector3, number, boolean][], normal?: THREE.Vector3) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 4; i++) {
      const seg = segs[i];
      if (!seg) {
        badges[i].style.display = "none";
        continue;
      }
      const [a, b, dist, centered] = seg;
      pts.push(a, b);
      appendArrowHeads(pts, a, b, normal);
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

  const LOCK_SVG_CLOSED =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
  const LOCK_SVG_OPEN =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.6-1.4"/></svg>';

  function bindEditableBadge(
    el: HTMLElement,
    idx: number,
    dist: number,
    label: string,
    onCommit: (v: number) => void,
    locked = false,
    onToggleLock?: () => void,
  ) {
    el.classList.add("editable");
    el.style.display = "inline-flex";
    el.classList.toggle("locked", locked);
    el.textContent = "";
    const valSpan = document.createElement("span");
    valSpan.textContent = label;
    el.appendChild(valSpan);
    if (onToggleLock) {
      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "dim-lock-btn";
      lockBtn.title = locked ? "Unlock" : "Lock";
      lockBtn.innerHTML = locked ? LOCK_SVG_CLOSED : LOCK_SVG_OPEN;
      for (const evt of ["pointerdown", "mousedown", "dblclick"] as const) {
        lockBtn.addEventListener(evt, (e) => e.stopPropagation());
      }
      lockBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onToggleLock();
      });
      el.appendChild(lockBtn);
    }
    el.onclick = (ev) => {
      ev.stopPropagation();
      if (locked || editingBadgeIdx === idx) return;
      editingBadgeIdx = idx;
      el.textContent = "";
      const input = document.createElement("input");
      input.type = "number";
      input.className = "dim-badge-input";
      input.min = "0";
      input.step = "0.5";
      input.value = String(Math.round(dist * 10) / 10);
      for (const evt of ["pointerdown", "mousedown", "click", "dblclick"] as const) {
        input.addEventListener(evt, (e) => e.stopPropagation());
      }
      let done = false;
      const finish = (commit: boolean) => {
        if (done) return;
        done = true;
        editingBadgeIdx = -1;
        const val = Number(input.value);
        el.textContent = label;
        if (commit && Number.isFinite(val) && val >= 0) {
          onCommit(val);
        }
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      });
      input.addEventListener("blur", () => finish(true));
      el.appendChild(input);
      input.focus();
      input.select();
    };
  }

  function showEditableFeatureDimensions(
    f: EnclosureFeature,
    box: FeatureBox3D,
    lidOffset: { x: number; y: number },
    onEdit: (edge: EdgeKey, newDist: number) => void,
    onEditSize?: (dim: SizeKey, newValue: number) => void,
    lockedDims?: readonly string[],
    onToggleLock?: (key: string) => void,
  ) {
    if (f.kind === "text" || f.kind === "svg") return;
    const hw = box.w / 2;
    const hh = box.h / 2;
    const c = box.center.clone().addScaledVector(box.normal, 0.35);
    let segs: [THREE.Vector3, THREE.Vector3, number, boolean, EdgeKey][];
    if (Math.abs(box.normal.z) > 0.7) {
      const ox = box.onLid ? lidOffset.x : 0;
      const oy = box.onLid ? lidOffset.y : 0;
      const flatMirror = box.onLid && state.lidViewMode === "flat";
      const localY = flatMirror ? state.model.depth - c.y : c.y - oy;
      const localX = c.x - ox;
      const dL = Math.max(0, localX - hw);
      const dR = Math.max(0, state.model.width - (localX + hw));
      const dY0 = Math.max(0, localY - hh);
      const dY1 = Math.max(0, state.model.depth - (localY + hh));
      const cX = Math.abs(dL - dR) < 0.2;
      const cY = Math.abs(dY0 - dY1) < 0.2;
      const edgeY0 = flatMirror ? state.model.depth : oy;
      const edgeY1 = flatMirror ? 0 : state.model.depth + oy;
      const signY = flatMirror ? -1 : 1;
      segs = [
        [new THREE.Vector3(c.x - hw, c.y, c.z), new THREE.Vector3(ox, c.y, c.z), dL, cX, "minX"],
        [new THREE.Vector3(c.x + hw, c.y, c.z), new THREE.Vector3(ox + state.model.width, c.y, c.z), dR, cX, "maxX"],
        [new THREE.Vector3(c.x, c.y - signY * hh, c.z), new THREE.Vector3(c.x, edgeY0, c.z), dY0, cY, "minY"],
        [new THREE.Vector3(c.x, c.y + signY * hh, c.z), new THREE.Vector3(c.x, edgeY1, c.z), dY1, cY, "maxY"],
      ];
    } else if (Math.abs(box.normal.x) > 0.7) {
      const dF = Math.max(0, c.y - hw);
      const dB = Math.max(0, state.model.depth - (c.y + hw));
      const dBot = Math.max(0, c.z - hh);
      const dTop = Math.max(0, state.model.height - (c.z + hh));
      const c1 = Math.abs(dF - dB) < 0.2;
      const c2 = Math.abs(dBot - dTop) < 0.2;
      segs = [
        [new THREE.Vector3(c.x, c.y - hw, c.z), new THREE.Vector3(c.x, 0, c.z), dF, c1, "minY"],
        [new THREE.Vector3(c.x, c.y + hw, c.z), new THREE.Vector3(c.x, state.model.depth, c.z), dB, c1, "maxY"],
        [new THREE.Vector3(c.x, c.y, c.z - hh), new THREE.Vector3(c.x, c.y, 0), dBot, c2, "minZ"],
        [new THREE.Vector3(c.x, c.y, c.z + hh), new THREE.Vector3(c.x, c.y, state.model.height), dTop, c2, "maxZ"],
      ];
    } else {
      const dL = Math.max(0, c.x - hw);
      const dR = Math.max(0, state.model.width - (c.x + hw));
      const dBot = Math.max(0, c.z - hh);
      const dTop = Math.max(0, state.model.height - (c.z + hh));
      const c1 = Math.abs(dL - dR) < 0.2;
      const c2 = Math.abs(dBot - dTop) < 0.2;
      segs = [
        [new THREE.Vector3(c.x - hw, c.y, c.z), new THREE.Vector3(0, c.y, c.z), dL, c1, "minX"],
        [new THREE.Vector3(c.x + hw, c.y, c.z), new THREE.Vector3(state.model.width, c.y, c.z), dR, c1, "maxX"],
        [new THREE.Vector3(c.x, c.y, c.z - hh), new THREE.Vector3(c.x, c.y, 0), dBot, c2, "minZ"],
        [new THREE.Vector3(c.x, c.y, c.z + hh), new THREE.Vector3(c.x, c.y, state.model.height), dTop, c2, "maxZ"],
      ];
    }
    showFourBadges(
      segs.map(([a, b, d, cent]) => [a, b, d, cent]),
      box.normal,
    );
    const lockedSet = new Set(lockedDims ?? []);
    const toggle = (key: string) => (onToggleLock ? () => onToggleLock(key) : undefined);
    for (let i = 0; i < segs.length; i++) {
      const dist = segs[i][2];
      const edge = segs[i][4];
      bindEditableBadge(
        badges[i],
        i,
        dist,
        `${dist.toFixed(1)} mm`,
        (v) => onEdit(edge, v),
        lockedSet.has(edge),
        toggle(edge),
      );
    }
    sizeBadgeA.style.display = "none";
    sizeBadgeB.style.display = "none";
    if (!onEditSize) return;
    if (box.isRound) {
      const label = `Ø ${box.w.toFixed(1)} mm`;
      positionBadge(sizeBadgeA, c, label, false);
      bindEditableBadge(
        sizeBadgeA,
        4,
        box.w,
        label,
        (v) => onEditSize("diameter", v),
        lockedSet.has("diameter"),
        toggle("diameter"),
      );
    } else if (Math.abs(box.normal.z) > 0.7) {
      const labelW = `L ${box.w.toFixed(1)} mm`;
      const labelH = `H ${box.h.toFixed(1)} mm`;
      positionBadge(sizeBadgeA, new THREE.Vector3(c.x - hw * 0.55, c.y - hh, c.z), labelW, false);
      positionBadge(sizeBadgeB, new THREE.Vector3(c.x + hw, c.y + hh * 0.55, c.z), labelH, false);
      bindEditableBadge(
        sizeBadgeA,
        4,
        box.w,
        labelW,
        (v) => onEditSize("width", v),
        lockedSet.has("width"),
        toggle("width"),
      );
      bindEditableBadge(
        sizeBadgeB,
        5,
        box.h,
        labelH,
        (v) => onEditSize("height", v),
        lockedSet.has("height"),
        toggle("height"),
      );
    } else if (Math.abs(box.normal.x) > 0.7) {
      const labelW = `L ${box.w.toFixed(1)} mm`;
      const labelH = `H ${box.h.toFixed(1)} mm`;
      positionBadge(sizeBadgeA, new THREE.Vector3(c.x, c.y - hw * 0.55, c.z - hh), labelW, false);
      positionBadge(sizeBadgeB, new THREE.Vector3(c.x, c.y + hw, c.z + hh * 0.55), labelH, false);
      bindEditableBadge(
        sizeBadgeA,
        4,
        box.w,
        labelW,
        (v) => onEditSize("width", v),
        lockedSet.has("width"),
        toggle("width"),
      );
      bindEditableBadge(
        sizeBadgeB,
        5,
        box.h,
        labelH,
        (v) => onEditSize("height", v),
        lockedSet.has("height"),
        toggle("height"),
      );
    } else {
      const labelW = `L ${box.w.toFixed(1)} mm`;
      const labelH = `H ${box.h.toFixed(1)} mm`;
      positionBadge(sizeBadgeA, new THREE.Vector3(c.x - hw * 0.55, c.y, c.z - hh), labelW, false);
      positionBadge(sizeBadgeB, new THREE.Vector3(c.x + hw, c.y, c.z + hh * 0.55), labelH, false);
      bindEditableBadge(
        sizeBadgeA,
        4,
        box.w,
        labelW,
        (v) => onEditSize("width", v),
        lockedSet.has("width"),
        toggle("width"),
      );
      bindEditableBadge(
        sizeBadgeB,
        5,
        box.h,
        labelH,
        (v) => onEditSize("height", v),
        lockedSet.has("height"),
        toggle("height"),
      );
    }
  }

  return {
    hide,
    setLines,
    positionBadge,
    updatePlacementDimensions,
    updatePcbDragDimensions,
    showEditableFeatureDimensions,
  };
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
