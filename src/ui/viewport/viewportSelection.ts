import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  isFootElementId,
  isHandleElementId,
  isTabElementId,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../../cad/enclosure/enclosure";
import type { SavedCustomItem } from "../../cad/project/project";
import { isLidAutoElementId } from "../../cad/project/projectStore";
import { actions } from "../actions";
import { selectionBadgeEl } from "../dom";
import { localizeAutoElement, t } from "../i18n";
import { renderCustomHoles } from "../panels/customPanel";
import { getAutoPortFeatures, isMovableRib, renderBoxElements, startEditingAutoPort } from "../panels/elementsPanel";
import { renderPcbList, setMovingPcb } from "../panels/pcbPanel";
import { state } from "../state";
import type { FaceDimensionController } from "./faceDimensions";
import type { PlacementTool } from "./placementTool";
import type { EnclosureRaycaster, ViewportSurfaceHit, ViewportInteractionsDeps } from "./viewportInteractions";

function findNearestFeatureHit<T>(
  items: readonly T[],
  getFeature: (item: T) => EnclosureFeature,
  hit: ViewportSurfaceHit,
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

function findNearestAutoElementHit(hit: ViewportSurfaceHit, deps: ViewportInteractionsDeps): BoxAutoElement | null {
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

function pickIdleHitTarget(hit: ViewportSurfaceHit, deps: ViewportInteractionsDeps): IdleHitTarget | null {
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
  if (isTabElementId(el.id)) return `${t("elem.tabs")} • ${el.sizeText}`;
  if (isFootElementId(el.id)) return `${t("elem.feet")} • ${el.sizeText}`;
  if (isHandleElementId(el.id)) return `${t("elem.handles")} • ${el.sizeText}`;
  const mountBadgeKeys = {
    __din__: "elem.dinClip",
    __keyhole__: "elem.keyholes",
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

export function updateSelectionBadge(text: string | null, mode: "hover" | "selected" | "moving" | null): void {
  if (!text || !mode) {
    selectionBadgeEl.style.display = "none";
    selectionBadgeEl.classList.toggle("hover", false);
    selectionBadgeEl.classList.toggle("selected", false);
    selectionBadgeEl.classList.toggle("moving", false);
    return;
  }
  selectionBadgeEl.textContent = text;
  selectionBadgeEl.classList.toggle("hover", mode === "hover");
  selectionBadgeEl.classList.toggle("selected", mode === "selected");
  selectionBadgeEl.classList.toggle("moving", mode === "moving");
  selectionBadgeEl.style.display = "block";
}

function buildPointerRay(e: MouseEvent, deps: ViewportInteractionsDeps): THREE.Raycaster | null {
  const camera = deps.getCamera?.();
  const domEl = deps.getDomElement?.();
  if (!camera || !domEl) return null;
  const rect = domEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, camera);
  return rc;
}

function isDeltaInFeatureBox(
  delta: THREE.Vector3,
  box: { normal: THREE.Vector3; w: number; h: number },
  pad: number,
): boolean {
  const hw = box.w / 2 + pad;
  const hh = box.h / 2 + pad;
  if (Math.abs(box.normal.z) > 0.7) return Math.abs(delta.x) <= hw && Math.abs(delta.y) <= hh;
  if (Math.abs(box.normal.y) > 0.7) return Math.abs(delta.x) <= hw && Math.abs(delta.z) <= hh;
  return Math.abs(delta.y) <= hw && Math.abs(delta.z) <= hh;
}

function findCustomByRay(e: MouseEvent, deps: ViewportInteractionsDeps): SavedCustomItem | null {
  const rc = buildPointerRay(e, deps);
  if (!rc) return null;
  let best: SavedCustomItem | null = null;
  let bestCamDist = Infinity;
  const plane = new THREE.Plane();
  const pt = new THREE.Vector3();
  for (const item of state.doc.customHoles) {
    const box = deps.placement.getCustomFeatureBox3D(item.feature);
    if (!box || (box.onLid && !state.showLid)) continue;
    plane.setFromNormalAndCoplanarPoint(box.normal, box.center);
    if (!rc.ray.intersectPlane(plane, pt)) continue;
    if (!isDeltaInFeatureBox(pt.clone().sub(box.center), box, 1.5)) continue;
    const camDist = rc.ray.origin.distanceTo(pt);
    if (camDist < bestCamDist) {
      bestCamDist = camDist;
      best = item;
    }
  }
  return best;
}

function findCloserAutoElementByRay(
  e: MouseEvent,
  hit: ViewportSurfaceHit | null,
  deps: ViewportInteractionsDeps,
): BoxAutoElement | null {
  const rc = buildPointerRay(e, deps);
  const model = state.model;
  if (!rc || !model) return null;
  const lidOff = deps.sceneManager.getLidVisualOffset();
  const candidates = [...computeMountAutoElements(model), ...computeVentElements(model)];
  const b3 = new THREE.Box3();
  const pt = new THREE.Vector3();
  let best: BoxAutoElement | null = null;
  let bestDist = hit ? rc.ray.origin.distanceTo(hit.point) - 0.5 : Infinity;
  for (const el of candidates) {
    const onLid = isLidAutoElementId(el.id);
    if (onLid && !state.showLid) continue;
    const { cx, cy, z0, w, d, h } = el.box;
    const ox = onLid ? lidOff.x : 0;
    const oy = onLid ? lidOff.y : 0;
    b3.min.set(cx + ox - w / 2, cy + oy - d / 2, z0);
    b3.max.set(cx + ox + w / 2, cy + oy + d / 2, z0 + h);
    if (!rc.ray.intersectBox(b3, pt)) continue;
    const camDist = rc.ray.origin.distanceTo(pt);
    if (camDist < bestDist) {
      bestDist = camDist;
      best = el;
    }
  }
  return best;
}

function resolveIdleHitTarget(
  e: MouseEvent,
  hit: ViewportSurfaceHit | null,
  deps: ViewportInteractionsDeps,
): IdleHitTarget | null {
  let target = hit ? pickIdleHitTarget(hit, deps) : null;
  if (!target || target.kind === "autoElem") {
    const closerEl = findCloserAutoElementByRay(e, hit, deps);
    if (closerEl) target = { kind: "autoElem", element: closerEl };
  }
  if (!target) {
    const rayItem = findCustomByRay(e, deps);
    if (rayItem) target = { kind: "custom", item: rayItem };
  }
  return target;
}

export function handleIdleHover(
  e: PointerEvent,
  raycastEnclosure: EnclosureRaycaster,
  rendererDom: HTMLElement,
  deps: ViewportInteractionsDeps,
): void {
  if (!state.editMode3d) {
    rendererDom.style.cursor = "";
    return;
  }
  const target = resolveIdleHitTarget(e, raycastEnclosure(e), deps);
  rendererDom.style.cursor = target ? "pointer" : "";
  if (!target) {
    deps.placement.setHoverHighlight?.(null);
    if (!state.selectedCustomId && !state.selectedBoxElemId && !state.selectedPcbId) updateSelectionBadge(null, null);
    return;
  }
  const hover =
    target.kind === "custom"
      ? { kind: "feature" as const, id: target.item.id, feature: target.item.feature }
      : target.kind === "autoPort"
        ? { kind: "feature" as const, id: target.feature.id, feature: target.feature }
        : { kind: "auto" as const, element: target.element };
  deps.placement.setHoverHighlight?.(hover);
  updateSelectionBadge(formatTargetBadge(target), "hover");
}

function clearPcbSelection(deps: ViewportInteractionsDeps): void {
  if (!state.selectedPcbId) return;
  state.selectedPcbId = null;
  renderPcbList();
  deps.sceneManager.refreshPcbPreviewGroup?.();
}

function selectIdleHitTarget(
  target: IdleHitTarget,
  deps: ViewportInteractionsDeps,
  faceDims: FaceDimensionController,
): void {
  faceDims.clear();
  clearPcbSelection(deps);
  if (target.kind === "custom") {
    state.selectedBoxElemId = null;
    state.selectedCustomId = target.item.id;
    deps.switchSidebarTab("custom");
  } else {
    const id = target.kind === "autoElem" ? target.element.id : target.feature.id;
    state.selectedCustomId = null;
    state.selectedBoxElemId = id;
    deps.switchSidebarTab(isLidAutoElementId(id) ? "lid" : "box");
  }
  updateSelectionBadge(formatTargetBadge(target), "selected");
  renderCustomHoles();
  renderBoxElements();
}

function clearCustomAndAutoSelection(): void {
  if (!state.selectedCustomId && !state.selectedBoxElemId) return;
  state.selectedCustomId = null;
  state.selectedBoxElemId = null;
  renderCustomHoles();
  renderBoxElements();
}

export function handleIdleClick(
  e: MouseEvent,
  raycastEnclosure: EnclosureRaycaster,
  deps: ViewportInteractionsDeps,
  faceDims: FaceDimensionController,
): void {
  if (!state.editMode3d) return;
  const hit = raycastEnclosure(e);
  const target = resolveIdleHitTarget(e, hit, deps);
  if (target && (target.kind !== "autoPort" || hit)) {
    selectIdleHitTarget(target, deps, faceDims);
    return;
  }
  clearPcbSelection(deps);
  if (hit) {
    if (state.selectedCustomId || state.selectedBoxElemId) updateSelectionBadge(null, null);
    clearCustomAndAutoSelection();
    faceDims.showForHit(hit);
    return;
  }
  faceDims.clear();
  updateSelectionBadge(null, null);
  clearCustomAndAutoSelection();
}

function isFullyPositionLocked(item: SavedCustomItem): boolean {
  const locked = new Set(item.lockedDims ?? []);
  const lockX = locked.has("minX") || locked.has("maxX");
  const lockY = locked.has("minY") || locked.has("maxY");
  const lockZ = locked.has("minZ") || locked.has("maxZ");
  const f = item.feature;
  const onWall =
    f.kind === "wall-cutout" ||
    (f.kind === "standoff" && (f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right"));
  if (onWall) return (lockX || lockY) && lockZ;
  return lockX && lockY;
}

function handleDoubleClickOutsideEdit(
  e: MouseEvent,
  hit: ViewportSurfaceHit | null,
  deps: ViewportInteractionsDeps,
  onEmptyFace?: (hit: ViewportSurfaceHit) => void,
): void {
  const bestItem = findCustomHitOrRay(e, hit, deps);
  if (bestItem) {
    if (bestItem.id === state.selectedCustomId && !isFullyPositionLocked(bestItem)) {
      deps.placement.startEditingItem(bestItem);
    }
    return;
  }
  const autoHit = findAutoHitOrRay(e, hit, deps);
  if (autoHit && isMovableRib(autoHit) && autoHit.id === state.selectedBoxElemId) {
    actions.setMovingRib(autoHit);
    return;
  }
  if (!hit || !onEmptyFace) return;
  if (findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement)) return;
  if (autoHit && isMovableRib(autoHit)) return;
  onEmptyFace(hit);
}

function findCustomHitOrRay(
  e: MouseEvent,
  hit: ViewportSurfaceHit | null,
  deps: ViewportInteractionsDeps,
): SavedCustomItem | null {
  return (
    (hit ? findNearestFeatureHit(state.doc.customHoles, (item) => item.feature, hit, deps.placement) : null) ??
    findCustomByRay(e, deps)
  );
}

function findAutoHitOrRay(
  e: MouseEvent,
  hit: ViewportSurfaceHit | null,
  deps: ViewportInteractionsDeps,
): BoxAutoElement | null {
  return findCloserAutoElementByRay(e, hit, deps) ?? (hit ? findNearestAutoElementHit(hit, deps) : null);
}

function tryDoubleClickMove(e: MouseEvent, hit: ViewportSurfaceHit | null, deps: ViewportInteractionsDeps): boolean {
  const bestItem = findCustomHitOrRay(e, hit, deps);
  if (bestItem) {
    deps.switchSidebarTab("custom");
    state.selectedBoxElemId = null;
    state.selectedCustomId = bestItem.id;
    if (isFullyPositionLocked(bestItem)) renderCustomHoles();
    else deps.placement.startEditingItem(bestItem);
    return true;
  }
  const bestAuto = hit ? findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement) : null;
  if (bestAuto) {
    deps.switchSidebarTab(isLidAutoElementId(bestAuto.id) ? "lid" : "box");
    state.selectedCustomId = null;
    state.selectedBoxElemId = bestAuto.id;
    startEditingAutoPort(bestAuto);
    return true;
  }
  const bestElem = findAutoHitOrRay(e, hit, deps);
  if (bestElem && isMovableRib(bestElem)) {
    deps.switchSidebarTab(isLidAutoElementId(bestElem.id) ? "lid" : "box");
    state.selectedCustomId = null;
    state.selectedBoxElemId = bestElem.id;
    actions.setMovingRib(bestElem);
    return true;
  }
  return false;
}

export function handleDoubleClick(
  e: MouseEvent,
  raycastEnclosure: EnclosureRaycaster,
  findPcbAtPointer: (e: MouseEvent) => string | null,
  deps: ViewportInteractionsDeps,
  onEmptyFace?: (hit: ViewportSurfaceHit) => void,
): void {
  if (state.tool.mode === "placing" || state.tool.mode === "measuring") return;
  const hit = raycastEnclosure(e);
  if (!state.editMode3d) return handleDoubleClickOutsideEdit(e, hit, deps, onEmptyFace);
  const pcbId = findPcbAtPointer(e);
  if (pcbId) {
    deps.switchSidebarTab("custom");
    setMovingPcb(state.tool.mode === "movingPcb" && state.tool.pcbId === pcbId ? null : pcbId);
    return;
  }
  if (tryDoubleClickMove(e, hit, deps)) return;
  if (hit && onEmptyFace) onEmptyFace(hit);
}
