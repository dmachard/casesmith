import * as THREE from "three";
import {
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  hasLid,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../cad/enclosure";
import { computeEdgeDistances } from "../cad/measure";
import type { SavedCustomItem } from "../cad/project";
import { layoutStrokeText, measureStrokeText } from "../cad/strokeFont";
import {
  customDiamInput,
  customDiamRow,
  customHoleBtn,
  customRectBtn,
  customRectH,
  customRectRow,
  customRectW,
  customTextAlignBtns,
  customTextBtn,
  customTextInput,
  customTextRow,
  customTextSize,
  dimBadge1,
  dimBadge2,
  pane3d,
  placeBarEl,
  placeBarLabelEl,
  placeHintEl,
  placeRotateBtn,
} from "./dom";
import { renderCustomHoles } from "./customPanel";
import { getRibMoveAxis, renderBoxElements } from "./elementsPanel";
import { setMovingPcb } from "./pcbPanel";
import { disposeSceneObject } from "./sceneHelpers";
import { state, type PlacingItem } from "./state";
import type { ThreeViewport } from "./threeViewport";
import { localizeAutoElement, t } from "./i18n";

export interface PlacementToolDeps {
  setMeasureMode: (active: boolean) => void;
  rebuild3D: () => void;
  getLidVisualOffset: () => { x: number; y: number };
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
  getCustomFeatureBox3D: (f: EnclosureFeature) => {
    center: THREE.Vector3;
    normal: THREE.Vector3;
    w: number;
    h: number;
    isRound: boolean;
    onLid: boolean;
  } | null;
  setMovingRib: (el: BoxAutoElement | null) => void;
  refreshCustomHighlight: () => void;
}

/**
 * Manages 3D placement ghost previews, live edge-distance dimension guides/badges,
 * rib/auto-element moving mode, and selection highlight overlays in Three.js.
 */
export function createPlacementTool(viewport: ThreeViewport, deps: PlacementToolDeps): PlacementTool {
  const { scene, camera, renderer } = viewport;

  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  scene.add(ghostGroup);

  const dimLinesMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const dimLinesGeom = new THREE.BufferGeometry();
  const dimLines = new THREE.LineSegments(dimLinesGeom, dimLinesMat);
  dimLines.visible = false;
  dimLines.renderOrder = 13;
  scene.add(dimLines);

  const customHighlightGroup = new THREE.Group();
  scene.add(customHighlightGroup);

  function hidePlacementGuides() {
    ghostGroup.visible = false;
    dimLines.visible = false;
    dimBadge1.style.display = "none";
    dimBadge2.style.display = "none";
  }

  function setDimGuideLines(points: THREE.Vector3[]) {
    dimLinesGeom.setFromPoints(points);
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

  function updatePlacementDimensions(point: THREE.Vector3, normal: THREE.Vector3, onLid: boolean) {
    const p = point.clone().addScaledVector(normal, 0.3);
    const lidOffset = deps.getLidVisualOffset();
    const localPt = onLid
      ? { x: point.x - lidOffset.x, y: point.y - lidOffset.y, z: point.z }
      : { x: point.x, y: point.y, z: point.z };
    const dims = computeEdgeDistances(localPt, normal, onLid, state.model);

    let e1: THREE.Vector3;
    let e2: THREE.Vector3;
    if (dims.plane === "lid") {
      e1 = new THREE.Vector3(dims.axis1.edgeCoord + lidOffset.x, p.y, p.z);
      e2 = new THREE.Vector3(p.x, dims.axis2.edgeCoord + lidOffset.y, p.z);
    } else if (dims.plane === "lr") {
      e1 = new THREE.Vector3(p.x, dims.axis1.edgeCoord, p.z);
      e2 = new THREE.Vector3(p.x, p.y, dims.axis2.edgeCoord);
    } else {
      e1 = new THREE.Vector3(dims.axis1.edgeCoord, p.y, p.z);
      e2 = new THREE.Vector3(p.x, p.y, dims.axis2.edgeCoord);
    }

    dimLinesGeom.setFromPoints([p, e1, p, e2]);
    dimLines.visible = true;
    const mid1 = p.clone().lerp(e1, 0.5);
    const mid2 = p.clone().lerp(e2, 0.5);
    positionBadge(dimBadge1, mid1, `${dims.axis1.dist.toFixed(1)} mm`, false);
    positionBadge(dimBadge2, mid2, `${dims.axis2.dist.toFixed(1)} mm`, false);
  }

  function updatePcbDragDimensions(x: number, y: number, w: number, d: number, z: number) {
    const wall = state.model.wallThickness;
    const distLeft = Math.max(0, x - wall);
    const distRight = Math.max(0, state.model.width - wall - (x + w));
    const useLeft = distLeft <= distRight;
    const xPcb = useLeft ? x : x + w;
    const xWall = useLeft ? wall : state.model.width - wall;
    const distX = useLeft ? distLeft : distRight;

    const distFront = Math.max(0, y - wall);
    const distBack = Math.max(0, state.model.depth - wall - (y + d));
    const useFront = distFront <= distBack;
    const yPcb = useFront ? y : y + d;
    const yWall = useFront ? wall : state.model.depth - wall;
    const distY = useFront ? distFront : distBack;

    const p1a = new THREE.Vector3(xPcb, y + d / 2, z);
    const p1b = new THREE.Vector3(xWall, y + d / 2, z);
    const p2a = new THREE.Vector3(x + w / 2, yPcb, z);
    const p2b = new THREE.Vector3(x + w / 2, yWall, z);

    dimLinesGeom.setFromPoints([p1a, p1b, p2a, p2b]);
    dimLines.visible = true;
    positionBadge(dimBadge1, p1a.clone().lerp(p1b, 0.5), `${distX.toFixed(1)} mm`, false);
    positionBadge(dimBadge2, p2a.clone().lerp(p2b, 0.5), `${distY.toFixed(1)} mm`, false);
  }

  function rebuildGhost(item: PlacingItem) {
    while (ghostGroup.children.length > 0) {
      const ch = ghostGroup.children[0];
      ghostGroup.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.LineSegments) ch.geometry.dispose();
    }
    const shape = item.kind === "text" ? "rect" : item.shape;
    if (shape === "rect" || shape === "slot") {
      const isText = item.kind === "text";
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
        const { segments, strokeWidth } = layoutStrokeText(item.text, item.fontSize, item.align);
        const rad = (item.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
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
    } else {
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
  }

  function rotateCurrentPlacement() {
    if (!state.placingHole) return;
    if (
      state.placingHole.kind === "hole" &&
      (state.placingHole.shape === "rect" || state.placingHole.shape === "slot")
    ) {
      setPlacingHole({ ...state.placingHole, width: state.placingHole.height, height: state.placingHole.width });
    } else if (state.placingHole.kind === "text") {
      const nextRot = (state.placingHole.rotation + 90) % 360;
      setPlacingHole({
        ...state.placingHole,
        width: state.placingHole.height,
        height: state.placingHole.width,
        rotation: nextRot,
      });
    }
  }

  function setPlacingHole(next: PlacingItem | null, restoreBackupOnCancel = true) {
    if (next && state.measureActive) deps.setMeasureMode(false);
    if (!next && restoreBackupOnCancel && state.editingAutoPortBackup) {
      state.model.features.push(state.editingAutoPortBackup);
      state.editingAutoPortBackup = null;
      renderBoxElements();
      deps.rebuild3D();
    }
    if (!next && restoreBackupOnCancel && state.editingBackup) {
      // Cancelling an edit -> restore original item in place
      state.doc.customHoles.push(state.editingBackup);
      state.model.features.push(state.editingBackup.feature);
      state.editingBackup = null;
      renderCustomHoles();
      deps.rebuild3D();
    }
    state.placingHole = next;
    pane3d.style.cursor = next ? "crosshair" : "";
    placeHintEl.style.display = next ? "block" : "none";
    placeBarEl.style.display = next ? "flex" : "none";
    customHoleBtn.classList.toggle("selected", Boolean(next && next.kind === "hole" && next.shape === "round"));
    customRectBtn.classList.toggle("selected", Boolean(next && next.kind === "hole" && next.shape === "rect"));
    customTextBtn.classList.toggle("selected", Boolean(next && next.kind === "text"));
    if (next) {
      const canRotate = next.kind === "text" || next.shape === "rect" || next.shape === "slot";
      placeRotateBtn.style.display = canRotate ? "inline-flex" : "none";
      placeBarLabelEl.textContent =
        next.kind === "text"
          ? `"${next.text.replace(/\s+/g, " ").toUpperCase()}" (${next.fontSize} mm • ${next.rotation}°)`
          : next.shape === "round"
            ? `${next.label} Ø${next.width} mm`
            : `${next.label} ${next.width}×${next.height} mm`;
      rebuildGhost(next);
    } else {
      hidePlacementGuides();
    }
    refreshCustomHighlight();
  }

  function startEditingItem(item: SavedCustomItem) {
    if (state.editingBackup) setPlacingHole(null, true);
    state.editingBackup = item;
    state.doc.customHoles = state.doc.customHoles.filter((h) => h.id !== item.id);
    state.model.features = state.model.features.filter((f) => f.id !== item.id);
    renderCustomHoles();
    deps.rebuild3D();

    const f = item.feature;
    customDiamRow.style.display = "none";
    customRectRow.style.display = "none";
    customTextRow.style.display = "none";

    if (f.kind === "text") {
      customTextInput.value = f.text;
      customTextSize.value = String(f.fontSize);
      state.currentTextAlign = f.align ?? "center";
      for (const b of customTextAlignBtns) b.classList.toggle("selected", b.dataset.align === state.currentTextAlign);
      customTextRow.style.display = "flex";
      const dims = measureStrokeText(f.text, f.fontSize);
      const rot = f.rotation ?? 0;
      const swapped = Math.abs(rot) % 180 === 90;
      setPlacingHole({
        kind: "text",
        text: f.text,
        fontSize: f.fontSize,
        width: Math.max(4, swapped ? dims.height : dims.width),
        height: Math.max(4, swapped ? dims.width : dims.height),
        rotation: rot,
        align: state.currentTextAlign,
      });
    } else if ((f.kind === "wall-cutout" || f.kind === "lid-cutout") && (f.shape === "rect" || f.shape === "slot")) {
      customRectW.value = String(f.width);
      customRectH.value = String(f.height);
      customRectRow.style.display = "flex";
      setPlacingHole({ kind: "hole", label: item.label, width: f.width, height: f.height, shape: f.shape });
    } else if (f.kind === "wall-cutout" || f.kind === "lid-cutout") {
      customDiamInput.value = String(f.width);
      customDiamRow.style.display = "flex";
      setPlacingHole({ kind: "hole", label: item.label, width: f.width, height: f.width, shape: "round" });
    }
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

  function getCustomFeatureBox3D(f: EnclosureFeature): {
    center: THREE.Vector3;
    normal: THREE.Vector3;
    w: number;
    h: number;
    isRound: boolean;
    onLid: boolean;
  } | null {
    const lidOffset = deps.getLidVisualOffset();
    if (f.kind === "lid-cutout") {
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
      const center =
        f.wall === "front"
          ? new THREE.Vector3(f.pos, 0, f.z)
          : f.wall === "back"
            ? new THREE.Vector3(f.pos, state.model.depth, f.z)
            : f.wall === "left"
              ? new THREE.Vector3(0, f.pos, f.z)
              : new THREE.Vector3(state.model.width, f.pos, f.z);
      const normal =
        f.wall === "front"
          ? new THREE.Vector3(0, -1, 0)
          : f.wall === "back"
            ? new THREE.Vector3(0, 1, 0)
            : f.wall === "left"
              ? new THREE.Vector3(-1, 0, 0)
              : new THREE.Vector3(1, 0, 0);
      return { center, normal, w: f.width, h: f.height, isRound: f.shape === "round", onLid: false };
    }
    if (f.kind === "text") {
      const measured = measureStrokeText(f.text, f.fontSize);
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
      const center =
        f.face === "front"
          ? new THREE.Vector3(f.u, 0, f.v)
          : f.face === "back"
            ? new THREE.Vector3(f.u, state.model.depth, f.v)
            : f.face === "left"
              ? new THREE.Vector3(0, f.u, f.v)
              : new THREE.Vector3(state.model.width, f.u, f.v);
      const normal =
        f.face === "front"
          ? new THREE.Vector3(0, -1, 0)
          : f.face === "back"
            ? new THREE.Vector3(0, 1, 0)
            : f.face === "left"
              ? new THREE.Vector3(-1, 0, 0)
              : new THREE.Vector3(1, 0, 0);
      return { center, normal, w, h, isRound: false, onLid: false };
    }
    return null;
  }

  function setMovingRib(el: BoxAutoElement | null) {
    if (el) {
      if (state.measureActive) deps.setMeasureMode(false);
      if (state.placingHole) setPlacingHole(null);
      if (state.movingPcbId) setMovingPcb(null);
      const axis = getRibMoveAxis(el.id);
      state.movingRib = { id: el.id, axis, el, curX: el.box.cx, curY: el.box.cy };
      state.selectedCustomId = null;
      state.selectedBoxElemId = el.id;
      placeBarEl.style.display = "flex";
      placeRotateBtn.style.display = "none";
      placeBarLabelEl.textContent = t("status.placeElement", { name: localizeAutoElement(el).label });
      renderer.domElement.style.cursor = "crosshair";
    } else {
      state.movingRib = null;
      hidePlacementGuides();
      if (!state.measureActive && !state.placingHole && !state.movingPcbId) {
        placeBarEl.style.display = "none";
        renderer.domElement.style.cursor = "";
      }
    }
    renderBoxElements();
  }

  function refreshCustomHighlight() {
    while (customHighlightGroup.children.length > 0) {
      const c = customHighlightGroup.children[0];
      customHighlightGroup.remove(c);
      disposeSceneObject(c);
    }
    if (state.movingRib) {
      const { cx, cy, z0, w, d, h } = state.movingRib.el.box;
      const lidOffset = deps.getLidVisualOffset();
      const pad = 0.8;
      const boxGeom = new THREE.BoxGeometry(w + pad, d + pad, h + pad);
      const fill = new THREE.Mesh(
        boxGeom,
        new THREE.MeshBasicMaterial({
          color: 0x22c55e,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
          depthTest: false,
        }),
      );
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeom),
        new THREE.LineBasicMaterial({ color: 0x4ade80, depthTest: false }),
      );
      const basePx = state.movingRib.axis === "y" ? cx : state.movingRib.curX;
      const basePy = state.movingRib.axis === "x" ? cy : state.movingRib.curY;
      const px = state.movingRib.el.onLid ? basePx + lidOffset.x : basePx;
      const py = state.movingRib.el.onLid ? basePy + lidOffset.y : basePy;
      const pz = state.movingRib.el.onLid ? getLidTopWorldZ() - h / 2 : z0 + h / 2;
      fill.position.set(px, py, pz);
      wire.position.set(px, py, pz);
      fill.renderOrder = 11;
      wire.renderOrder = 12;
      customHighlightGroup.add(fill, wire);
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    if ((!state.selectedCustomId && !state.selectedBoxElemId) || state.placingHole) return;
    if (!state.selectedCustomId && state.selectedBoxElemId) {
      // Check if the selected item is an auto element (reinforcement, vent, lid screw)
      const autoEl = [
        ...computeReinforcementElements(state.model),
        ...computeVentElements(state.model),
        ...computeLidElements(state.model),
      ].find((e) => e.id === state.selectedBoxElemId);
      if (autoEl) {
        if (autoEl.onLid && (!state.showLid || !hasLid(state.model))) return;
        const { cx, cy, z0, w, d, h } = autoEl.box;
        const lidOffset = deps.getLidVisualOffset();
        const pad = 0.8;
        const boxGeom = new THREE.BoxGeometry(w + pad, d + pad, h + pad);
        const fill = new THREE.Mesh(
          boxGeom,
          new THREE.MeshBasicMaterial({
            color: 0xf97316,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            depthTest: false,
          }),
        );
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(boxGeom),
          new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false }),
        );
        const posX = autoEl.onLid ? cx + lidOffset.x : cx;
        const posY = autoEl.onLid ? cy + lidOffset.y : cy;
        const posZ = autoEl.onLid ? getLidTopWorldZ() - h / 2 : z0 + h / 2;
        fill.position.set(posX, posY, posZ);
        wire.position.set(posX, posY, posZ);
        fill.renderOrder = 11;
        wire.renderOrder = 12;
        customHighlightGroup.add(fill, wire);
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
    const box = getCustomFeatureBox3D(targetFeature);
    if (!box) return;
    if (box.onLid && (!state.showLid || !hasLid(state.model))) return;

    const pad = 1.8;
    const holder = new THREE.Group();
    if (box.isRound) {
      const r = box.w / 2 + 0.5;
      const fill = new THREE.Mesh(
        new THREE.CircleGeometry(r, 32),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
          depthTest: false,
        }),
      );
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r, r + 1.1, 32),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, depthTest: false }),
      );
      fill.renderOrder = 11;
      ring.renderOrder = 12;
      holder.add(fill, ring);
    } else {
      const geom = new THREE.PlaneGeometry(box.w + pad, box.h + pad);
      const fill = new THREE.Mesh(
        geom,
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
          depthTest: false,
        }),
      );
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(geom),
        new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false }),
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
    customHighlightGroup.add(holder);
    renderer.shadowMap.needsUpdate = true;
  }

  return {
    ghostGroup,
    hidePlacementGuides,
    setDimGuideLines,
    positionBadge,
    updatePlacementDimensions,
    updatePcbDragDimensions,
    rotateCurrentPlacement,
    setPlacingHole,
    startEditingItem,
    getLidTopWorldZ,
    getCustomFeatureBox3D,
    setMovingRib,
    refreshCustomHighlight,
  };
}
