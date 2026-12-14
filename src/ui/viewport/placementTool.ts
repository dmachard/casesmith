import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  hasLid,
  type BoxAutoElement,
  type EnclosureFeature,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { computeEdgeDistances } from "../../cad/enclosure/measure";
import type { SavedCustomItem } from "../../cad/project/project";
import { layoutStrokeText, measureStrokeText } from "../../cad/enclosure/strokeFont";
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
  customTextModeBtns,
  customTextFontBtns,
  customTextRow,
  customTextSize,
  dimBadge1,
  dimBadge2,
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
  if (wall === "front") return { center: new THREE.Vector3(u, 0, z), normal: new THREE.Vector3(0, -1, 0) };
  if (wall === "back")
    return { center: new THREE.Vector3(u, state.model.depth, z), normal: new THREE.Vector3(0, 1, 0) };
  if (wall === "left") return { center: new THREE.Vector3(0, u, z), normal: new THREE.Vector3(-1, 0, 0) };
  return { center: new THREE.Vector3(state.model.width, u, z), normal: new THREE.Vector3(1, 0, 0) };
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
      const { segments, strokeWidth } = layoutStrokeText(item.text, item.fontSize, item.align, item.font);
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

function buildFeatureHighlightGroup(box: FeatureBox3D): THREE.Group {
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
  }

  function setLines(points: THREE.Vector3[]) {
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
    const lidOffset = getLidVisualOffset();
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

    setLines([p, e1, p, e2]);
    positionBadge(dimBadge1, p.clone().lerp(e1, 0.5), `${dims.axis1.dist.toFixed(1)} mm`, false);
    positionBadge(dimBadge2, p.clone().lerp(e2, 0.5), `${dims.axis2.dist.toFixed(1)} mm`, false);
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

    setLines([p1a, p1b, p2a, p2b]);
    positionBadge(dimBadge1, p1a.clone().lerp(p1b, 0.5), `${distX.toFixed(1)} mm`, false);
    positionBadge(dimBadge2, p2a.clone().lerp(p2b, 0.5), `${distY.toFixed(1)} mm`, false);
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

    const placing = next.mode === "placing" ? next.item : null;
    placeHintEl.style.display = placing ? "block" : "none";
    customHoleBtn.classList.toggle(
      "selected",
      Boolean(placing && placing.kind === "hole" && placing.shape === "round"),
    );
    customRectBtn.classList.toggle("selected", Boolean(placing && placing.kind === "hole" && placing.shape === "rect"));
    customTextBtn.classList.toggle("selected", Boolean(placing && placing.kind === "text"));

    if (placing) {
      pane3d.style.cursor = "crosshair";
      renderer.domElement.style.cursor = "";
      placeBarEl.style.display = "flex";
      const canRotate = placing.kind === "text" || placing.shape === "rect" || placing.shape === "slot";
      placeRotateBtn.style.display = canRotate ? "inline-flex" : "none";
      placeBarLabelEl.textContent =
        placing.kind === "text"
          ? `"${placing.text.replace(/\s+/g, " ").toUpperCase()}" (${placing.fontSize} mm • ${placing.rotation}°)`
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

    let placingItem: PlacingItem | null = null;
    if (f.kind === "text") {
      customTextInput.value = f.text;
      customTextSize.value = String(f.fontSize);
      state.currentTextAlign = f.align ?? "center";
      for (const b of customTextAlignBtns) b.classList.toggle("selected", b.dataset.align === state.currentTextAlign);
      state.currentTextMode = f.mode ?? "engrave";
      for (const b of customTextModeBtns) b.classList.toggle("selected", b.dataset.mode === state.currentTextMode);
      state.currentTextFont = f.font ?? "sans";
      for (const b of customTextFontBtns) b.classList.toggle("selected", b.dataset.font === state.currentTextFont);
      customTextRow.style.display = "flex";
      const dims = measureStrokeText(f.text, f.fontSize, state.currentTextFont);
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
    } else if ((f.kind === "wall-cutout" || f.kind === "lid-cutout") && (f.shape === "rect" || f.shape === "slot")) {
      customRectW.value = String(f.width);
      customRectH.value = String(f.height);
      customRectRow.style.display = "flex";
      placingItem = { kind: "hole", label: item.label, width: f.width, height: f.height, shape: f.shape };
    } else if (f.kind === "wall-cutout" || f.kind === "lid-cutout") {
      customDiamInput.value = String(f.width);
      customDiamRow.style.display = "flex";
      placingItem = { kind: "hole", label: item.label, width: f.width, height: f.width, shape: "round" };
    }

    if (!placingItem) return;
    enterPlacingTool(placingItem, { kind: "custom", backup: item });
    renderCustomHoles();
    deps.rebuild3D();
  }

  function getCustomFeatureBox3D(f: EnclosureFeature): FeatureBox3D | null {
    return computeFeatureBox3D(f, deps.getLidVisualOffset());
  }

  function setMovingRib(el: BoxAutoElement | null) {
    if (el) {
      enterMovingRibTool(el, getRibMoveAxis(el.id));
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
      const basePx = movingRib.axis === "y" ? cx : movingRib.curX;
      const basePy = movingRib.axis === "x" ? cy : movingRib.curY;
      addBoxHighlight(
        customHighlightGroup,
        { w, d, h },
        {
          x: movingRib.el.onLid ? basePx + lidOffset.x : basePx,
          y: movingRib.el.onLid ? basePy + lidOffset.y : basePy,
          z: movingRib.el.onLid ? getLidTopWorldZ() - h / 2 : movingRib.axis === "xz" ? movingRib.curZ : z0 + h / 2,
        },
        { fill: 0x22c55e, wire: 0x4ade80, opacity: 0.36 },
      );
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    if ((!state.selectedCustomId && !state.selectedBoxElemId) || state.tool.mode === "placing") return;
    if (!state.selectedCustomId && state.selectedBoxElemId) {
      // Check if the selected item is an auto element (reinforcement, divider, vent, lid screw)
      const autoEl = [
        ...computeReinforcementElements(state.model),
        ...computeDividerElements(state.model),
        ...computeVentElements(state.model),
        ...computeLidElements(state.model),
      ].find((e) => e.id === state.selectedBoxElemId);
      if (autoEl) {
        if (autoEl.onLid && (!state.showLid || !hasLid(state.model))) return;
        const { cx, cy, z0, w, d, h } = autoEl.box;
        const lidOffset = deps.getLidVisualOffset();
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

    customHighlightGroup.add(buildFeatureHighlightGroup(box));
    renderer.shadowMap.needsUpdate = true;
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
  };
}
