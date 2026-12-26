import * as THREE from "three";
import { getSmaBracketVerticalSpan } from "../../cad/enclosure/smaBracket";
import { computeEdgeDistances } from "../../cad/enclosure/measure";
import { dimBadge1, dimBadge2, dimBadge3, dimBadge4, pane3d } from "../dom";
import { state } from "../state";
import { deoverlapBadges } from "./badgeLayout";
import { createEditableDimBadgeRenderer } from "./editableDimBadges";
import type { ThreeViewport } from "./threeViewport";

function appendArrowHeads(pts: THREE.Vector3[], a: THREE.Vector3, b: THREE.Vector3, normal?: THREE.Vector3): void {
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

function makeSizeBadge(): HTMLElement {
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
}

/** Creates 3D dimension guide lines and screen-space badges for placement, dragging, and selected element editing. */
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
  const sizeBadgeA = makeSizeBadge();
  const sizeBadgeB = makeSizeBadge();
  const allBadges = [...badges, sizeBadgeA, sizeBadgeB];
  let editingBadgeIdx = -1;
  const badgeWorldPos = new Map<HTMLElement, THREE.Vector3>();

  function hide() {
    editingBadgeIdx = -1;
    badgeWorldPos.clear();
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
    if (pos && pos.count < points.length) dimLinesGeom.deleteAttribute("position");
    dimLinesGeom.setFromPoints(points);
    dimLinesGeom.setDrawRange(0, points.length);
    dimLines.visible = true;
  }

  function positionBadge(el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) {
    badgeWorldPos.set(el, worldPos.clone());
    const projected = worldPos.clone().project(camera);
    if (projected.z > 1) {
      el.style.display = "none";
      return;
    }
    el.style.left = `${((projected.x + 1) / 2) * pane3d.clientWidth}px`;
    el.style.top = `${((-projected.y + 1) / 2) * pane3d.clientHeight}px`;
    const valSpan = el.querySelector<HTMLElement>(":scope > span");
    if (valSpan && el.querySelector(":scope > .dim-lock-btn")) {
      valSpan.textContent = text;
    } else {
      el.textContent = text;
    }
    el.classList.toggle("centered", centered);
    el.style.display = el.classList.contains("editable") ? "inline-flex" : "block";
  }

  /** Cheaply re-projects existing badges during camera orbit without rebuilding DOM or listeners. */
  function reposition() {
    if (badgeWorldPos.size === 0) return;
    const visible: HTMLElement[] = [];
    for (const [el, worldPos] of badgeWorldPos) {
      const projected = worldPos.clone().project(camera);
      if (projected.z > 1) {
        el.style.display = "none";
        continue;
      }
      el.style.left = `${((projected.x + 1) / 2) * pane3d.clientWidth}px`;
      el.style.top = `${((-projected.y + 1) / 2) * pane3d.clientHeight}px`;
      el.style.display = el.classList.contains("editable") ? "inline-flex" : "block";
      visible.push(el);
    }
    deoverlapBadges(visible, pane3d.clientWidth, pane3d.clientHeight);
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
      if (item.kind === "sma-bracket") {
        const span = getSmaBracketVerticalSpan({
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
        });
        hw = span.width / 2;
        hh = span.totalH / 2;
        localPt.z -= hh;
        p.z -= hh;
      } else {
        const swapped =
          (item.kind === "text" || item.kind === "svg" || item.kind === "screen-clamp") &&
          Math.abs(item.rotation ?? 0) % 180 === 90;
        hw = (swapped ? item.height : item.width) / 2;
        hh = (swapped ? item.width : item.height) / 2;
      }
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
    } else if (state.model.profileShape === "cylinder") {
      // A curved cylinder wall has no left/right edges — show only top/bottom vertical distances
      const dB = Math.max(0, localPt.z - hh);
      const dT = Math.max(0, state.model.height - (localPt.z + hh));
      const c2 = Math.abs(dB - dT) < 0.2;
      showFourBadges([
        [new THREE.Vector3(p.x, p.y, p.z - hh), new THREE.Vector3(p.x, p.y, 0), dB, c2],
        [new THREE.Vector3(p.x, p.y, p.z + hh), new THREE.Vector3(p.x, p.y, state.model.height), dT, c2],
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

  const { showEditableFeatureDimensions } = createEditableDimBadgeRenderer({
    badges,
    sizeBadgeA,
    sizeBadgeB,
    getEditingBadgeIdx: () => editingBadgeIdx,
    setEditingBadgeIdx: (idx) => {
      editingBadgeIdx = idx;
    },
    positionBadge,
    showFourBadges,
  });

  return {
    hide,
    reposition,
    setLines,
    positionBadge,
    updatePlacementDimensions,
    updatePcbDragDimensions,
    showEditableFeatureDimensions,
  };
}
