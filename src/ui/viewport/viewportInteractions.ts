import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  featureFromSurfaceHit,
  svgFeatureFromSurfaceHit,
  textFeatureFromSurfaceHit,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../../cad/enclosure/enclosure";
import { isVerticalPcbMount, type SavedCustomItem } from "../../cad/project/project";
import {
  deleteCustomFeature,
  isLidAutoElementId,
  patchBoxConfig,
  setAutoPortOverride,
  suppressAutoElement,
  upsertCustomFeature,
} from "../../cad/project/projectStore";
import {
  customDiamRow,
  customRectRow,
  customTextRow,
  dimBadge1,
  dimBadge2,
  editModeBadgeEl,
  placeCancelBtn,
  placeRotateBtn,
  selectionBadgeEl,
  toggleDimsBtn,
  toggleTouchEditBtn,
} from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { getAutoPortFeatures, isMovableRib, renderBoxElements, startEditingAutoPort } from "../panels/elementsPanel";
import type { MeasureTool } from "./measureTool";
import { rotateMovingPcb, setMovingPcb } from "../panels/pcbPanel";
import type { PlacementTool } from "./placementTool";
import type { SceneManager } from "./sceneManager";
import { cancelActiveTool, onToolChange, state } from "../state";
import type { ThreeViewport } from "./threeViewport";
import { actions } from "../actions";
import { createFaceDimensionController, type FaceDimensionController } from "./faceDimensions";
import { localizeAutoElement, t } from "../i18n";

export interface ViewportInteractionsDeps {
  placement: PlacementTool;
  sceneManager: SceneManager;
  getMeasureTool: () => MeasureTool | null;
  setMeasureMode: (active: boolean) => void;
  switchSidebarTab: (tab: "box" | "lid" | "custom") => void;
  recomputeProposals: (autoApply: boolean) => void;
  rebuild3D: () => void;
}

interface SurfaceHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  onLid: boolean;
}

export type HorizontalRaycaster = (e: PointerEvent, zPlane: number) => { x: number; y: number } | null;
type EnclosureRaycaster = (e: MouseEvent) => SurfaceHit | null;

function setPointerNdc(e: MouseEvent, domElement: HTMLElement, out: THREE.Vector2): void {
  const rect = domElement.getBoundingClientRect();
  out.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  out.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
}

function saveCustomItem(item: SavedCustomItem, isEditing: boolean): void {
  actions.dispatchProject(upsertCustomFeature(item, isEditing ? "Move custom feature" : "Add custom feature"));
}

function findNearestFeatureHit<T>(
  items: readonly T[],
  getFeature: (item: T) => EnclosureFeature,
  hit: SurfaceHit,
  placement: PlacementTool,
): T | null {
  let bestItem: T | null = null;
  let bestDist = Infinity;
  const pad = 3;
  for (const item of items) {
    const box = placement.getCustomFeatureBox3D(getFeature(item));
    if (!box || box.onLid !== hit.onLid || box.normal.dot(hit.normal) < 0.7) continue;
    const delta = hit.point.clone().sub(box.center);
    const inBounds = box.onLid
      ? Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.y) <= box.h / 2 + pad
      : Math.abs(box.normal.y) > 0.7
        ? Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad
        : Math.abs(delta.y) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad;
    if (!inBounds) continue;
    const dist = delta.length();
    if (dist < bestDist) {
      bestDist = dist;
      bestItem = item;
    }
  }
  return bestItem;
}

export type WallRaycaster = (e: MouseEvent, yPlane: number) => { x: number; z: number } | null;
export type SideWallRaycaster = (e: MouseEvent, xPlane: number) => { y: number; z: number } | null;

import {
  handlePcbDragEnd,
  handlePcbDragMove,
  handlePcbDragStart,
  handleRibDragCommit,
  handleRibDragMove,
} from "./viewportDrag";

function snapPlacementNormal(normal: THREE.Vector3, onLid: boolean, point?: THREE.Vector3): THREE.Vector3 {
  if (onLid && (state.model?.slopeAngleDeg ?? 0) <= 0.1) {
    return new THREE.Vector3(0, 0, 1);
  }
  if (!onLid && state.model?.profileShape === "cylinder" && Math.abs(normal.z) < 0.7) {
    return new THREE.Vector3(normal.x, normal.y, 0).normalize();
  }
  if (!onLid && Math.abs(normal.z) < 0.7) {
    if (point && state.model) {
      const { width, depth, wallThickness } = state.model;
      if (point.x > wallThickness && point.x < width - wallThickness) {
        if (point.y < wallThickness * 0.6) return new THREE.Vector3(0, -1, 0);
        if (point.y > depth - wallThickness * 0.6) return new THREE.Vector3(0, 1, 0);
      }
    }
    return Math.abs(normal.x) >= Math.abs(normal.y)
      ? new THREE.Vector3(Math.sign(normal.x) || 1, 0, 0)
      : new THREE.Vector3(0, Math.sign(normal.y) || 1, 0);
  }
  return normal;
}

export function snapToCenter(val: number, center: number, bypass = false): number {
  return !bypass && Math.abs(val - center) <= 2.0 ? Math.round(center * 10) / 10 : val;
}

function clampTextSpan(val: number, half: number, minEdge: number, maxEdge: number): number {
  return half * 2 < maxEdge - minEdge ? Math.max(minEdge + half, Math.min(maxEdge - half, val)) : val;
}

function snapPlacementPoint(
  point: THREE.Vector3,
  n: THREE.Vector3,
  onLid: boolean,
  lidOffset: { x: number; y: number },
  bypass: boolean,
): THREE.Vector3 {
  if (!state.model) return point;
  const out = point.clone();
  const { width, depth, height } = state.model;
  let hw = 0;
  let hh = 0;
  const isText = state.tool.mode === "placing" && state.tool.item.kind === "text";
  if (isText && state.tool.mode === "placing") {
    const item = state.tool.item;
    const swapped = item.kind === "text" && (item.rotation === 90 || item.rotation === 270);
    hw = (swapped ? item.height : item.width) / 2;
    hh = (swapped ? item.width : item.height) / 2;
  }
  if (onLid || Math.abs(n.z) > 0.7) {
    const ox = onLid ? lidOffset.x : 0;
    const oy = onLid ? lidOffset.y : 0;
    if (isText) {
      out.x = clampTextSpan(out.x, hw, ox, width + ox);
      out.y = clampTextSpan(out.y, hh, oy, depth + oy);
    }
    out.x = snapToCenter(out.x, width / 2 + ox, bypass);
    out.y = snapToCenter(out.y, depth / 2 + oy, bypass);
  } else if (Math.abs(n.x) >= Math.abs(n.y)) {
    if (isText) {
      out.y = clampTextSpan(out.y, hw, 0, depth);
      out.z = clampTextSpan(out.z, hh, 0, height);
    }
    out.y = snapToCenter(out.y, depth / 2, bypass);
    out.z = snapToCenter(out.z, height / 2, bypass);
  } else {
    if (isText) {
      out.x = clampTextSpan(out.x, hw, 0, width);
      out.z = clampTextSpan(out.z, hh, 0, height);
    }
    out.x = snapToCenter(out.x, width / 2, bypass);
    out.z = snapToCenter(out.z, height / 2, bypass);
  }
  return out;
}

function handlePlacementMove(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  const res = raycastEnclosure(e);
  if (!res) {
    deps.placement.hidePlacementGuides();
    return;
  }
  const n = snapPlacementNormal(res.normal, res.onLid, res.point);
  const pt = snapPlacementPoint(res.point, n, res.onLid, deps.sceneManager.getLidVisualOffset(), e.altKey);
  deps.placement.ghostGroup.visible = true;
  deps.placement.ghostGroup.position.copy(pt).addScaledVector(n, 0.25);
  // Align ghost top with +Z on the 4 vertical walls (and +Y on the lid) to match the 3D engraving exactly
  if (Math.abs(n.z) > 0.9) deps.placement.ghostGroup.up.set(0, 1, 0);
  else deps.placement.ghostGroup.up.set(0, 0, 1);
  deps.placement.ghostGroup.lookAt(pt.clone().add(n));
  deps.placement.updatePlacementDimensions(pt, n, res.onLid);
}

function handlePlacementCommit(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  if (state.tool.mode !== "placing") return;
  const { item: placingHole, editing } = state.tool;
  const res = raycastEnclosure(e);
  if (!res) return;

  const isEditingCustom = editing?.kind === "custom";
  const id = isEditingCustom ? editing.backup.id : `user_hole_${++state.customHoleSeq}`;
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const n = snapPlacementNormal(res.normal, res.onLid, res.point);
  const pt = snapPlacementPoint(res.point, n, res.onLid, lidOffset, e.altKey);
  const hitData = {
    x: res.onLid ? pt.x - lidOffset.x : pt.x,
    y: res.onLid ? pt.y - lidOffset.y : pt.y,
    z: pt.z,
    nx: res.normal.x,
    ny: res.normal.y,
    nz: res.normal.z,
    onLid: res.onLid,
  };

  if (placingHole.kind === "text") {
    const created = textFeatureFromSurfaceHit(
      id,
      placingHole.text,
      placingHole.fontSize,
      hitData,
      state.model,
      placingHole.rotation,
      placingHole.align,
      placingHole.mode,
      placingHole.font,
    );
    const rotSuffix = placingHole.rotation ? ` • ${placingHole.rotation}°` : "";
    const shortLabel = placingHole.text.replace(/\s+/g, " ").toUpperCase();
    saveCustomItem(
      {
        id,
        label: `"${shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel}"`,
        sizeText: `${placingHole.fontSize} mm${rotSuffix}`,
        faceLabel: created.faceLabel,
        feature: created.feature,
      },
      isEditingCustom,
    );
  } else if (placingHole.kind === "svg") {
    const created = svgFeatureFromSurfaceHit(
      id,
      placingHole.name,
      placingHole.polygons,
      placingHole.aspect,
      placingHole.fillRule,
      placingHole.size,
      placingHole.depth,
      hitData,
      state.model,
      placingHole.rotation,
      placingHole.mode,
    );
    const rotSuffix = placingHole.rotation ? ` • ${placingHole.rotation}°` : "";
    saveCustomItem(
      {
        id,
        label: placingHole.name,
        sizeText: `${placingHole.size} mm${rotSuffix}`,
        faceLabel: created.faceLabel,
        feature: created.feature,
      },
      isEditingCustom,
    );
  } else if (editing?.kind === "autoPort") {
    const autoId = editing.backup.id;
    const created = featureFromSurfaceHit(
      autoId,
      placingHole.width,
      hitData,
      state.model,
      placingHole.height,
      placingHole.shape,
    );
    cancelActiveTool({ restoreBackup: false });
    state.selectedBoxElemId = autoId;
    renderBoxElements();
    actions.dispatchProject(setAutoPortOverride(autoId, created.feature, "Move automatic port"));
    deps.recomputeProposals(true);
    return;
  } else {
    const created = featureFromSurfaceHit(
      id,
      placingHole.width,
      hitData,
      state.model,
      placingHole.height,
      placingHole.shape,
      placingHole.depth,
    );
    const depthSuffix = placingHole.depth ? ` × ${placingHole.depth}` : "";
    const sizeText =
      placingHole.shape === "rect" || placingHole.shape === "slot"
        ? `${placingHole.width}×${placingHole.height}${depthSuffix} mm`
        : `Ø${placingHole.width}${depthSuffix} mm`;
    saveCustomItem(
      {
        id,
        label: placingHole.label,
        sizeText,
        faceLabel: created.faceLabel,
        feature: created.feature,
      },
      isEditingCustom,
    );
  }
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  cancelActiveTool({ restoreBackup: false });
  renderCustomHoles();
  deps.recomputeProposals(true);
}

function findNearestAutoElementHit(hit: SurfaceHit, deps: ViewportInteractionsDeps): BoxAutoElement | null {
  const model = state.model;
  if (!model) return null;
  const lidOff = hit.onLid ? deps.sceneManager.getLidVisualOffset() : { x: 0, y: 0 };
  const px = hit.point.x - lidOff.x;
  const py = hit.point.y - lidOff.y;
  const pz = hit.point.z;
  const candidates = [
    ...computeVentElements(model),
    ...computeReinforcementElements(model),
    ...computeDividerElements(model),
    ...computeMountAutoElements(model),
    ...computeLidElements(model),
  ];
  const pad = 2.5;
  let bestEl: BoxAutoElement | null = null;
  let bestDist = Infinity;
  for (const el of candidates) {
    const onLid = isLidAutoElementId(el.id);
    if (onLid !== hit.onLid) continue;
    const { cx, cy, z0, w, d, h } = el.box;
    const cz = z0 + h / 2;
    if (Math.abs(px - cx) > w / 2 + pad || Math.abs(py - cy) > d / 2 + pad) continue;
    if (!onLid && Math.abs(pz - cz) > h / 2 + pad) continue;
    const dist = onLid ? Math.hypot(px - cx, py - cy) : Math.hypot(px - cx, py - cy, pz - cz);
    if (dist < bestDist) {
      bestDist = dist;
      bestEl = el;
    }
  }
  return bestEl;
}

type IdleHitTarget =
  | { kind: "custom"; item: SavedCustomItem }
  | { kind: "autoPort"; feature: EnclosureFeature }
  | { kind: "autoElem"; element: BoxAutoElement };

function pickIdleTarget(hit: SurfaceHit, deps: ViewportInteractionsDeps): IdleHitTarget | null {
  const bestItem = findNearestFeatureHit(state.doc.customHoles, (item) => item.feature, hit, deps.placement);
  if (bestItem) return { kind: "custom", item: bestItem };
  const bestAuto = findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement);
  if (bestAuto) return { kind: "autoPort", feature: bestAuto };
  const bestElem = findNearestAutoElementHit(hit, deps);
  if (bestElem) return { kind: "autoElem", element: bestElem };
  return null;
}

function formatTargetBadge(target: IdleHitTarget): string {
  if (target.kind === "custom") {
    return `${target.item.label} • ${target.item.sizeText}`;
  }
  if (target.kind === "autoPort") {
    return `${target.feature.kind} • ${target.feature.id}`;
  }
  const el = target.element;
  const mountBadgeKeys = {
    __tabs__: "elem.tabs",
    __din__: "elem.dinClip",
    __keyhole__: "elem.keyholes",
    __feet__: "elem.feet",
    __handles__: "elem.handles",
    __hinges__: "elem.hinges",
    __latches__: "elem.latches",
  } as const;
  if (el.id in mountBadgeKeys) {
    const key = mountBadgeKeys[el.id as keyof typeof mountBadgeKeys];
    return `${t(key)} • ${el.sizeText}`;
  }
  const loc = localizeAutoElement(el);
  return `${loc.label} • ${loc.sizeText}`;
}

function updateSelectionBadge(text: string | null, mode: "hover" | "selected" | null): void {
  if (!text || !mode) {
    selectionBadgeEl.style.display = "none";
    selectionBadgeEl.classList.toggle("hover", false);
    selectionBadgeEl.classList.toggle("selected", false);
    return;
  }
  selectionBadgeEl.textContent = text;
  selectionBadgeEl.classList.toggle("hover", mode === "hover");
  selectionBadgeEl.classList.toggle("selected", mode === "selected");
  selectionBadgeEl.style.display = "block";
}

function handleIdleHover(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  rendererDom: HTMLElement,
  deps: ViewportInteractionsDeps,
): void {
  if (!state.editMode3d) {
    rendererDom.style.cursor = "";
    return;
  }
  const hit = raycastEnclosure(e);
  const target = hit ? pickIdleTarget(hit, deps) : null;
  rendererDom.style.cursor = target ? "pointer" : "";
  if (!target) {
    deps.placement.setHoverHighlight?.(null);
    if (!state.selectedCustomId && !state.selectedBoxElemId) {
      updateSelectionBadge(null, null);
    }
  } else if (target.kind === "custom") {
    deps.placement.setHoverHighlight?.({ kind: "feature", id: target.item.id, feature: target.item.feature });
    updateSelectionBadge(formatTargetBadge(target), "hover");
  } else if (target.kind === "autoPort") {
    deps.placement.setHoverHighlight?.({ kind: "feature", id: target.feature.id, feature: target.feature });
    updateSelectionBadge(formatTargetBadge(target), "hover");
  } else {
    deps.placement.setHoverHighlight?.({ kind: "auto", element: target.element });
    updateSelectionBadge(formatTargetBadge(target), "hover");
  }
}

function handleIdleClick(
  e: MouseEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
  faceDims: FaceDimensionController,
): void {
  if (!state.editMode3d) return;
  const hit = raycastEnclosure(e);
  if (hit) {
    const target = pickIdleTarget(hit, deps);
    if (target?.kind === "custom") {
      faceDims.clear();
      state.selectedBoxElemId = null;
      state.selectedCustomId = target.item.id;
      updateSelectionBadge(formatTargetBadge(target), "selected");
      deps.switchSidebarTab("custom");
      renderBoxElements();
      renderCustomHoles();
      return;
    }
    if (target?.kind === "autoPort") {
      faceDims.clear();
      state.selectedCustomId = null;
      state.selectedBoxElemId = target.feature.id;
      updateSelectionBadge(formatTargetBadge(target), "selected");
      deps.switchSidebarTab(isLidAutoElementId(target.feature.id) ? "lid" : "box");
      renderCustomHoles();
      renderBoxElements();
      return;
    }
    if (target?.kind === "autoElem") {
      faceDims.clear();
      state.selectedCustomId = null;
      state.selectedBoxElemId = target.element.id;
      updateSelectionBadge(formatTargetBadge(target), "selected");
      deps.switchSidebarTab(isLidAutoElementId(target.element.id) ? "lid" : "box");
      renderCustomHoles();
      renderBoxElements();
      return;
    }
    if (state.selectedCustomId || state.selectedBoxElemId) {
      state.selectedCustomId = null;
      state.selectedBoxElemId = null;
      updateSelectionBadge(null, null);
      renderCustomHoles();
      renderBoxElements();
    }
    faceDims.showForHit(hit);
    return;
  }
  faceDims.clear();
  updateSelectionBadge(null, null);
  if (state.selectedCustomId || state.selectedBoxElemId) {
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    renderCustomHoles();
    renderBoxElements();
  }
}

function handleDoubleClick(
  e: MouseEvent,
  raycastEnclosure: EnclosureRaycaster,
  findPcbAtPointer: (e: MouseEvent) => string | null,
  deps: ViewportInteractionsDeps,
  onEmptyFace?: (hit: SurfaceHit) => void,
): void {
  if (state.tool.mode === "placing" || state.tool.mode === "measuring") return;

  // 1. Double-click on a cutout, engraved text, or auto enclosure port -> select and start 3D move
  const hit = raycastEnclosure(e);
  if (hit) {
    const bestItem = findNearestFeatureHit(state.doc.customHoles, (item) => item.feature, hit, deps.placement);
    if (bestItem) {
      if (!state.editMode3d) actions.setEditMode3d?.(true);
      deps.switchSidebarTab("custom");
      state.selectedBoxElemId = null;
      state.selectedCustomId = bestItem.id;
      deps.placement.startEditingItem(bestItem);
      return;
    }

    const bestAuto = findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement);
    if (bestAuto) {
      if (!state.editMode3d) actions.setEditMode3d?.(true);
      deps.switchSidebarTab(isLidAutoElementId(bestAuto.id) ? "lid" : "box");
      state.selectedCustomId = null;
      state.selectedBoxElemId = bestAuto.id;
      startEditingAutoPort(bestAuto);
      return;
    }

    const bestElem = findNearestAutoElementHit(hit, deps);
    if (bestElem && isMovableRib(bestElem)) {
      if (!state.editMode3d) actions.setEditMode3d?.(true);
      deps.switchSidebarTab(isLidAutoElementId(bestElem.id) ? "lid" : "box");
      state.selectedCustomId = null;
      state.selectedBoxElemId = bestElem.id;
      actions.setMovingRib(bestElem);
      return;
    }
  }

  // 2. Double-click on a PCB -> select and start 3D move
  const pcbId = findPcbAtPointer(e);
  if (pcbId) {
    if (!state.editMode3d) actions.setEditMode3d?.(true);
    deps.switchSidebarTab("custom");
    setMovingPcb(state.tool.mode === "movingPcb" && state.tool.pcbId === pcbId ? null : pcbId);
    return;
  }

  // 3. Double-click on an empty enclosure face -> activate 3D edit mode & show face dimensions
  if (hit && onEmptyFace) {
    onEmptyFace(hit);
  }
}

/**
 * Wires all 3D canvas pointer interactions (PCB dragging, rib/screw repositioning,
 * cutout/text placement, double-click editing) and placement keyboard shortcuts (R / Esc).
 */
export function initViewportInteractions(viewport: ThreeViewport, deps: ViewportInteractionsDeps): void {
  const { camera, controls, renderer } = viewport;
  const { placement, sceneManager } = deps;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const faceDims = createFaceDimensionController({
    badges: [dimBadge1, dimBadge2],
    getModel: () => state.model,
    isFreeBox: () => state.doc.freeBox,
    getLidVisualOffset: () => sceneManager.getLidVisualOffset(),
    getLidTopWorldZ: () => placement.getLidTopWorldZ(),
    setDimGuideLines: (pts) => placement.setDimGuideLines(pts),
    positionBadge: (el, pos, text, centered) => placement.positionBadge(el, pos, text, centered),
    hideGuides: () => placement.hidePlacementGuides(),
    onCommitDimension: (key, value) => {
      actions.dispatchProject(patchBoxConfig("Resize enclosure", { [key]: value }));
      deps.recomputeProposals(true);
    },
  });
  controls?.addEventListener?.("change", () => faceDims.refresh());
  onToolChange(({ next }) => {
    if (next.mode !== "idle") faceDims.clear();
  });

  const raycastHorizontalPlane: HorizontalRaycaster = (e, zPlane) => {
    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -zPlane);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, out) ? { x: out.x, y: out.y } : null;
  };

  const raycastWallPlane: WallRaycaster = (e, yPlane) => {
    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -yPlane);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, out) ? { x: out.x, z: out.z } : null;
  };

  const raycastSideWallPlane: SideWallRaycaster = (e, xPlane) => {
    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -xPlane);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, out) ? { y: out.y, z: out.z } : null;
  };

  const raycastEnclosure: EnclosureRaycaster = (e) => {
    const targets: THREE.Object3D[] = [];
    const boxMesh = deps.sceneManager.getBoxMesh();
    const lidMesh = deps.sceneManager.getLidMesh();
    if (boxMesh) targets.push(boxMesh);
    if (lidMesh && state.showLid) targets.push(lidMesh);
    if (targets.length === 0) return null;

    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit?.face) return null;
    const onLid = hit.object === lidMesh;
    const worldNormal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
    return { point: hit.point, normal: worldNormal, onLid };
  };

  const findPcbAtPointer = (e: MouseEvent): string | null => {
    if (!state.showPcb || isVerticalPcbMount(state.doc)) return null;
    const pcbVisualGroups = deps.sceneManager.getPcbVisualGroups();
    if (pcbVisualGroups.length === 0) return null;
    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(
      pcbVisualGroups.map(({ group }) => group),
      true,
    );
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur) {
        const match = pcbVisualGroups.find(({ group }) => group === cur);
        if (match) return match.pcbId;
        cur = cur.parent;
      }
    }
    return null;
  };

  placeRotateBtn.addEventListener("click", () => {
    if (state.tool.mode === "movingPcb") rotateMovingPcb();
    else if (state.tool.mode === "placing") placement.rotateCurrentPlacement();
  });
  placeCancelBtn.addEventListener("click", () => {
    cancelActiveTool();
  });

  const setEditMode3d = (active: boolean) => {
    state.editMode3d = active;
    toggleDimsBtn.classList.toggle("active", active);
    editModeBadgeEl.textContent = t("view.editModeHint");
    editModeBadgeEl.style.display = active ? "block" : "none";
    if (!active) {
      faceDims.clear();
      deps.placement.setHoverHighlight?.(null);
      state.selectedCustomId = null;
      state.selectedBoxElemId = null;
      updateSelectionBadge(null, null);
      renderer.domElement.style.cursor = "";
      renderCustomHoles();
      renderBoxElements();
    }
  };
  actions.setEditMode3d = setEditMode3d;

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.tool.mode !== "idle") {
        faceDims.clear();
        cancelActiveTool();
      } else if (state.editMode3d) {
        setEditMode3d(false);
      } else if (state.selectedBoxElemId || state.selectedCustomId) {
        state.selectedBoxElemId = null;
        state.selectedCustomId = null;
        faceDims.clear();
        placement.refreshCustomHighlight();
        renderBoxElements();
      } else {
        faceDims.clear();
      }
      return;
    }
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
    if ((e.key === "Delete" || e.key === "Backspace") && state.tool.mode === "idle") {
      if (state.selectedCustomId) {
        e.preventDefault();
        const id = state.selectedCustomId;
        state.selectedCustomId = null;
        actions.dispatchProject(deleteCustomFeature(id));
        deps.recomputeProposals(true);
        renderCustomHoles();
        return;
      }
      if (state.selectedBoxElemId) {
        e.preventDefault();
        const id = state.selectedBoxElemId;
        state.selectedBoxElemId = null;
        updateSelectionBadge(null, null);
        if (id === "__tabs__")
          actions.dispatchProject(patchBoxConfig("Disable mounting tabs", { mountingTabs: false }));
        else if (id === "__din__")
          actions.dispatchProject(patchBoxConfig("Disable DIN rail clip", { dinRailClip: false }));
        else if (id === "__keyhole__")
          actions.dispatchProject(patchBoxConfig("Disable keyhole mounts", { keyholeMounts: false }));
        else if (id === "__feet__") actions.dispatchProject(patchBoxConfig("Disable feet", { feet: false }));
        else if (id === "__handles__") actions.dispatchProject(patchBoxConfig("Disable handles", { handles: false }));
        else if (id === "__latches__")
          actions.dispatchProject(patchBoxConfig("Disable snap latches", { snapLatches: false }));
        else if (id === "__hinges__")
          actions.dispatchProject(patchBoxConfig("Disable lid hinge", { lidStyle: "open" }));
        else actions.dispatchProject(suppressAutoElement(id, "Delete element"));
        deps.recomputeProposals(true);
        renderBoxElements();
        return;
      }
    }
    if (state.tool.mode !== "placing" && state.tool.mode !== "movingPcb") return;
    if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      if (state.tool.mode === "movingPcb") rotateMovingPcb();
      else placement.rotateCurrentPlacement();
    }
  });

  toggleDimsBtn.addEventListener("click", () => {
    setEditMode3d(!state.editMode3d);
  });

  let touchEditMode = false;
  toggleTouchEditBtn.addEventListener("click", () => {
    touchEditMode = !touchEditMode;
    toggleTouchEditBtn.classList.toggle("active", touchEditMode);
    viewport.setTouchOrbitEnabled?.(!touchEditMode);
  });

  renderer.domElement.addEventListener("pointermove", (e) => {
    if (state.tool.mode === "movingRib") {
      return handleRibDragMove(e, raycastHorizontalPlane, raycastWallPlane, raycastSideWallPlane, deps);
    }
    if (state.tool.mode === "movingPcb" && state.tool.drag) return handlePcbDragMove(e, raycastHorizontalPlane, deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handlePointerMove(e);
    if (state.tool.mode === "placing") return handlePlacementMove(e, raycastEnclosure, deps);
    if (state.tool.mode === "idle" && !state.pointerDownXY)
      handleIdleHover(e, raycastEnclosure, renderer.domElement, deps);
  });
  renderer.domElement.addEventListener("pointerleave", () => {
    renderer.domElement.style.cursor = "";
    placement.setHoverHighlight?.(null);
  });

  renderer.domElement.addEventListener("pointerdown", (e) => {
    if (handlePcbDragStart(e, raycastHorizontalPlane, viewport, placement)) return;
    if (
      (state.tool.mode === "idle" ||
        state.tool.mode === "placing" ||
        state.tool.mode === "measuring" ||
        state.tool.mode === "movingRib") &&
      e.button === 0
    ) {
      state.pointerDownXY = [e.clientX, e.clientY];
      if (touchEditMode) {
        if (state.tool.mode === "movingRib") {
          handleRibDragMove(e, raycastHorizontalPlane, raycastWallPlane, raycastSideWallPlane, deps);
        } else if (state.tool.mode === "placing") {
          handlePlacementMove(e, raycastEnclosure, deps);
        }
      }
    }
  });

  renderer.domElement.addEventListener("dblclick", (e) =>
    handleDoubleClick(e, raycastEnclosure, findPcbAtPointer, deps, (hit) => {
      if (!state.editMode3d) setEditMode3d(true);
      faceDims.showForHit(hit);
    }),
  );

  renderer.domElement.addEventListener("pointerup", (e) => {
    if (state.tool.mode === "movingPcb" && state.tool.drag && e.button === 0) return handlePcbDragEnd(viewport, deps);
    if (!state.pointerDownXY || e.button !== 0) return;
    const dist = Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]);
    state.pointerDownXY = null;
    if (dist > 5 && !(touchEditMode && (state.tool.mode === "movingRib" || state.tool.mode === "placing"))) {
      return; // User orbited the camera
    }

    if (state.tool.mode === "idle") return handleIdleClick(e, raycastEnclosure, deps, faceDims);
    if (state.tool.mode === "movingRib") return handleRibDragCommit(deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handleClick(e);
    if (state.tool.mode === "placing") handlePlacementCommit(e, raycastEnclosure, deps);
  });
}
