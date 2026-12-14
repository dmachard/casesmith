import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  featureFromSurfaceHit,
  textFeatureFromSurfaceHit,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../../cad/enclosure/enclosure";
import { clampPcbPosition } from "../../cad/pcb/pcbLayout";
import { isVerticalPcbMount, type SavedCustomItem } from "../../cad/project/project";
import {
  deleteCustomFeature,
  isLidAutoElementId,
  moveAutoElement,
  movePcb,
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
  dimBadge3,
  dimBadge4,
  placeBarLabelEl,
  placeCancelBtn,
  placeRotateBtn,
} from "../dom";
import { renderCustomHoles } from "../panels/customPanel";
import { getAutoPortFeatures, isMovableRib, renderBoxElements, startEditingAutoPort } from "../panels/elementsPanel";
import type { MeasureTool } from "./measureTool";
import { rotateMovingPcb, setMovingPcb } from "../panels/pcbPanel";
import type { PlacementTool } from "./placementTool";
import type { SceneManager } from "./sceneManager";
import { cancelActiveTool, endPcbDrag, startPcbDrag, state, updateMovingRibPos, updatePcbDragOffset } from "../state";
import type { ThreeViewport } from "./threeViewport";
import { localizeAutoElement, t } from "../i18n";
import { actions } from "../actions";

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

type HorizontalRaycaster = (e: PointerEvent, zPlane: number) => { x: number; y: number } | null;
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

type WallRaycaster = (e: MouseEvent, yPlane: number) => { x: number; z: number } | null;

function handleRibDragMove(
  e: PointerEvent,
  raycastHorizontalPlane: HorizontalRaycaster,
  raycastWallPlane: WallRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  if (state.tool.mode !== "movingRib") return;
  const movingRib = state.tool;
  const { placement } = deps;
  const { cx, cy, z0, h } = movingRib.el.box;
  const movingRibLabel = localizeAutoElement(movingRib.el).label;
  const wall = state.model.wallThickness;

  if (movingRib.axis === "xz") {
    const hit = raycastWallPlane(e, cy);
    if (!hit) return;
    const minX = wall + 4;
    const maxX = Math.max(minX, state.model.width - wall - 4);
    const minZ = state.model.floorThickness + h / 2 + 2;
    const maxZ = Math.max(minZ, state.model.height - h / 2 - 2);
    const rawClampedX = Math.round(Math.max(minX, Math.min(maxX, hit.x)) * 10) / 10;
    const rawClampedZ = Math.round(Math.max(minZ, Math.min(maxZ, hit.z)) * 10) / 10;
    const clampedX = snapToCenter(rawClampedX, state.model.width / 2, e.altKey);
    const clampedZ = snapToCenter(rawClampedZ, (state.model.floorThickness + state.model.height) / 2, e.altKey);
    updateMovingRibPos(clampedX, cy, clampedZ);
    placement.refreshCustomHighlight();
    const dx1 = Math.max(0, clampedX - wall);
    const dx2 = Math.max(0, state.model.width - wall - clampedX);
    const dz1 = Math.max(0, clampedZ - state.model.floorThickness);
    const dz2 = Math.max(0, state.model.height - clampedZ);
    const cX = Math.abs(dx1 - dx2) < 0.2;
    const cZ = Math.abs(dz1 - dz2) < 0.2;
    const pA = new THREE.Vector3(clampedX, cy, clampedZ);
    const pL = new THREE.Vector3(wall, cy, clampedZ);
    const pR = new THREE.Vector3(state.model.width - wall, cy, clampedZ);
    const pB = new THREE.Vector3(clampedX, cy, state.model.floorThickness);
    const pT = new THREE.Vector3(clampedX, cy, state.model.height);
    placement.setDimGuideLines([pA, pL, pA, pR, pA, pB, pA, pT]);
    placement.positionBadge(dimBadge1, pA.clone().lerp(pL, 0.5), `${dx1.toFixed(1)} mm`, cX);
    placement.positionBadge(dimBadge2, pA.clone().lerp(pR, 0.5), `${dx2.toFixed(1)} mm`, cX);
    placement.positionBadge(dimBadge3, pA.clone().lerp(pB, 0.5), `${dz1.toFixed(1)} mm`, cZ);
    placement.positionBadge(dimBadge4, pA.clone().lerp(pT, 0.5), `${dz2.toFixed(1)} mm`, cZ);
    placeBarLabelEl.textContent = `${movingRibLabel} : X=${clampedX.toFixed(1)}, Z=${clampedZ.toFixed(1)} mm`;
    return;
  }

  const isLid = Boolean(movingRib.el.onLid);
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const zPlane = isLid ? placement.getLidTopWorldZ() : z0 + h / 2;
  const hit = raycastHorizontalPlane(e, zPlane);
  if (!hit) return;

  const rawX = isLid ? hit.x - lidOffset.x : hit.x;
  const rawY = isLid ? hit.y - lidOffset.y : hit.y;
  const minX = wall + 4;
  const maxX = Math.max(minX, state.model.width - wall - 4);
  const minY = wall + 4;
  const maxY = Math.max(minY, state.model.depth - wall - 4);
  const rawClampedX = Math.round(Math.max(minX, Math.min(maxX, rawX)) * 10) / 10;
  const rawClampedY = Math.round(Math.max(minY, Math.min(maxY, rawY)) * 10) / 10;
  const clampedX = snapToCenter(rawClampedX, state.model.width / 2, e.altKey);
  const clampedY = snapToCenter(rawClampedY, state.model.depth / 2, e.altKey);

  if (movingRib.axis === "xy") {
    updateMovingRibPos(clampedX, clampedY);
    placement.refreshCustomHighlight();
    const wx = isLid ? clampedX + lidOffset.x : clampedX;
    const wy = isLid ? clampedY + lidOffset.y : clampedY;
    const dx1 = Math.max(0, clampedX - wall);
    const dx2 = Math.max(0, state.model.width - wall - clampedX);
    const dy1 = Math.max(0, clampedY - wall);
    const dy2 = Math.max(0, state.model.depth - wall - clampedY);
    const cX = Math.abs(dx1 - dx2) < 0.2;
    const cY = Math.abs(dy1 - dy2) < 0.2;
    const offX = isLid ? lidOffset.x : 0;
    const offY = isLid ? lidOffset.y : 0;
    const zGuide = zPlane + 0.5;
    const pA = new THREE.Vector3(wx, wy, zGuide);
    const pL = new THREE.Vector3(wall + offX, wy, zGuide);
    const pR = new THREE.Vector3(state.model.width - wall + offX, wy, zGuide);
    const pF = new THREE.Vector3(wx, wall + offY, zGuide);
    const pB = new THREE.Vector3(wx, state.model.depth - wall + offY, zGuide);
    placement.setDimGuideLines([pA, pL, pA, pR, pA, pF, pA, pB]);
    placement.positionBadge(dimBadge1, pA.clone().lerp(pL, 0.5), `${dx1.toFixed(1)} mm`, cX);
    placement.positionBadge(dimBadge2, pA.clone().lerp(pR, 0.5), `${dx2.toFixed(1)} mm`, cX);
    placement.positionBadge(dimBadge3, pA.clone().lerp(pF, 0.5), `${dy1.toFixed(1)} mm`, cY);
    placement.positionBadge(dimBadge4, pA.clone().lerp(pB, 0.5), `${dy2.toFixed(1)} mm`, cY);
    placeBarLabelEl.textContent = `${movingRibLabel} : X=${clampedX.toFixed(1)}, Y=${clampedY.toFixed(1)} mm`;
    return;
  }

  const isX = movingRib.axis === "x";
  const pos = isX ? clampedX : clampedY;
  updateMovingRibPos(isX ? pos : movingRib.curX, isX ? movingRib.curY : pos);
  placement.refreshCustomHighlight();
  const d1 = Math.max(0, pos - wall);
  const d2 = Math.max(0, (isX ? state.model.width : state.model.depth) - wall - pos);
  const c12 = Math.abs(d1 - d2) < 0.2;
  const offX = isLid ? lidOffset.x : 0;
  const offY = isLid ? lidOffset.y : 0;
  const zGuide = isLid ? zPlane + 0.5 : z0 + h + 0.5;
  const pA = new THREE.Vector3((isX ? pos : cx) + offX, (isX ? cy : pos) + offY, zGuide);
  const p1 = new THREE.Vector3((isX ? wall : cx) + offX, (isX ? cy : wall) + offY, zGuide);
  const farCoord = (isX ? state.model.width : state.model.depth) - wall;
  const p2 = new THREE.Vector3((isX ? farCoord : cx) + offX, (isX ? cy : farCoord) + offY, zGuide);
  placement.setDimGuideLines([pA, p1, pA, p2]);
  placement.positionBadge(dimBadge1, pA.clone().lerp(p1, 0.5), `${d1.toFixed(1)} mm`, c12);
  placement.positionBadge(dimBadge2, pA.clone().lerp(p2, 0.5), `${d2.toFixed(1)} mm`, c12);
  dimBadge3.style.display = "none";
  dimBadge4.style.display = "none";
  placeBarLabelEl.textContent = `${movingRibLabel} : ${movingRib.axis.toUpperCase()} = ${pos.toFixed(1)} mm`;
}

function handleRibDragCommit(deps: ViewportInteractionsDeps): void {
  if (state.tool.mode !== "movingRib") return;
  const movingRib = state.tool;
  const id = movingRib.id;
  const positions =
    movingRib.axis === "xy"
      ? { [`${id}_x`]: movingRib.curX, [`${id}_y`]: movingRib.curY }
      : movingRib.axis === "xz"
        ? { [id]: movingRib.curX, [`${id}_z`]: movingRib.curZ }
        : { [id]: movingRib.axis === "x" ? movingRib.curX : movingRib.curY };
  actions.dispatchProject(moveAutoElement(positions));
  cancelActiveTool();
  state.selectedBoxElemId = id;
  deps.recomputeProposals(true);
}

function handlePcbDragStart(
  e: PointerEvent,
  raycastHorizontalPlane: HorizontalRaycaster,
  viewport: ThreeViewport,
  placement: PlacementTool,
): boolean {
  if (state.tool.mode !== "movingPcb" || e.button !== 0) return false;
  const movingPcbId = state.tool.pcbId;
  const pl = state.activePlacements.find((p) => p.pcbId === movingPcbId);
  if (!pl || pl.vertical) return false;
  const zPlane = pl.z ?? state.model.floorThickness + 5;
  const hit = raycastHorizontalPlane(e, zPlane);
  const grabPad = 6;
  if (
    !hit ||
    hit.x < pl.x - grabPad ||
    hit.x > pl.x + pl.width + grabPad ||
    hit.y < pl.y - grabPad ||
    hit.y > pl.y + pl.depth + grabPad
  ) {
    return false;
  }
  startPcbDrag({
    startHitX: hit.x,
    startHitY: hit.y,
    startPlX: pl.x,
    startPlY: pl.y,
    zPlane,
    curDx: 0,
    curDy: 0,
  });
  viewport.controls.enabled = false;
  viewport.renderer.domElement.style.cursor = "grabbing";
  placement.updatePcbDragDimensions(pl.x, pl.y, pl.width, pl.depth, zPlane + 1.8);
  return true;
}

function handlePcbDragMove(
  e: PointerEvent,
  raycastHorizontalPlane: HorizontalRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  if (state.tool.mode !== "movingPcb" || !state.tool.drag) return;
  const { pcbId, drag } = state.tool;
  const pl = state.activePlacements.find((p) => p.pcbId === pcbId);
  const hit = raycastHorizontalPlane(e, drag.zPlane);
  if (!pl || !hit) return;

  const rawX = drag.startPlX + (hit.x - drag.startHitX);
  const rawY = drag.startPlY + (hit.y - drag.startHitY);
  const otherPcbs = state.activePlacements.filter((o) => o.pcbId !== pl.pcbId);
  const clamped = clampPcbPosition(
    rawX,
    rawY,
    pl.width,
    pl.depth,
    state.model.width,
    state.model.depth,
    state.model.wallThickness,
    state.model.profileShape === "cylinder" ? "cylinder" : "rounded",
    otherPcbs,
    { x: drag.startPlX + drag.curDx, y: drag.startPlY + drag.curDy },
  );
  const curDx = clamped.x - drag.startPlX;
  const curDy = clamped.y - drag.startPlY;
  updatePcbDragOffset(curDx, curDy);
  deps.sceneManager.setPcbVisualOffset(pcbId, curDx, curDy);
  deps.placement.updatePcbDragDimensions(clamped.x, clamped.y, pl.width, pl.depth, drag.zPlane + 1.8);
  placeBarLabelEl.textContent = t("status.positionXY", { x: clamped.x.toFixed(1), y: clamped.y.toFixed(1) });
}

function handlePcbDragEnd(viewport: ThreeViewport, deps: ViewportInteractionsDeps): void {
  const finished = endPcbDrag();
  if (!finished) return;
  const { pcbId, drag } = finished;
  const { startPlX, startPlY, curDx, curDy } = drag;
  viewport.controls.enabled = true;
  viewport.renderer.domElement.style.cursor = state.tool.mode === "movingPcb" ? "grab" : "";
  deps.placement.hidePlacementGuides();
  if (Math.hypot(curDx, curDy) >= 0.2) {
    actions.dispatchProject(movePcb(pcbId, { x: startPlX + curDx, y: startPlY + curDy }));
    deps.recomputeProposals(true);
  } else {
    deps.sceneManager.resetPcbVisualOffset(pcbId);
  }
}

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

function snapToCenter(val: number, center: number, bypass = false): number {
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
    );
    const sizeText =
      placingHole.shape === "rect" || placingHole.shape === "slot"
        ? `${placingHole.width}×${placingHole.height} mm`
        : `Ø${placingHole.width} mm`;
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

function handleIdleClick(e: MouseEvent, raycastEnclosure: EnclosureRaycaster, deps: ViewportInteractionsDeps): void {
  const hit = raycastEnclosure(e);
  if (hit) {
    const bestItem = findNearestFeatureHit(state.doc.customHoles, (item) => item.feature, hit, deps.placement);
    if (bestItem) {
      state.selectedBoxElemId = null;
      state.selectedCustomId = bestItem.id;
      deps.switchSidebarTab("custom");
      renderBoxElements();
      renderCustomHoles();
      return;
    }
    const bestAuto = findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement);
    if (bestAuto) {
      state.selectedCustomId = null;
      state.selectedBoxElemId = bestAuto.id;
      deps.switchSidebarTab(isLidAutoElementId(bestAuto.id) ? "lid" : "box");
      renderCustomHoles();
      renderBoxElements();
      return;
    }
    const bestElem = findNearestAutoElementHit(hit, deps);
    if (bestElem) {
      state.selectedCustomId = null;
      state.selectedBoxElemId = bestElem.id;
      deps.switchSidebarTab(isLidAutoElementId(bestElem.id) ? "lid" : "box");
      renderCustomHoles();
      renderBoxElements();
      return;
    }
  }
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
): void {
  if (state.tool.mode === "placing" || state.tool.mode === "measuring") return;

  // 1. Double-click on a cutout, engraved text, or auto enclosure port -> select and start 3D move
  const hit = raycastEnclosure(e);
  if (hit) {
    const bestItem = findNearestFeatureHit(state.doc.customHoles, (item) => item.feature, hit, deps.placement);
    if (bestItem) {
      deps.switchSidebarTab("custom");
      state.selectedBoxElemId = null;
      state.selectedCustomId = bestItem.id;
      deps.placement.startEditingItem(bestItem);
      return;
    }

    const bestAuto = findNearestFeatureHit(getAutoPortFeatures(), (f) => f, hit, deps.placement);
    if (bestAuto) {
      deps.switchSidebarTab(isLidAutoElementId(bestAuto.id) ? "lid" : "box");
      state.selectedCustomId = null;
      state.selectedBoxElemId = bestAuto.id;
      startEditingAutoPort(bestAuto);
      return;
    }

    const bestElem = findNearestAutoElementHit(hit, deps);
    if (bestElem && isMovableRib(bestElem)) {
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
    deps.switchSidebarTab("custom");
    setMovingPcb(state.tool.mode === "movingPcb" && state.tool.pcbId === pcbId ? null : pcbId);
  }
}

/**
 * Wires all 3D canvas pointer interactions (PCB dragging, rib/screw repositioning,
 * cutout/text placement, double-click editing) and placement keyboard shortcuts (R / Esc).
 */
export function initViewportInteractions(viewport: ThreeViewport, deps: ViewportInteractionsDeps): void {
  const { camera, renderer } = viewport;
  const { placement } = deps;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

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

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      cancelActiveTool();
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
        actions.dispatchProject(suppressAutoElement(id, "Delete element"));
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

  renderer.domElement.addEventListener("pointermove", (e) => {
    if (state.tool.mode === "movingRib") return handleRibDragMove(e, raycastHorizontalPlane, raycastWallPlane, deps);
    if (state.tool.mode === "movingPcb" && state.tool.drag) return handlePcbDragMove(e, raycastHorizontalPlane, deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handlePointerMove(e);
    if (state.tool.mode === "placing") handlePlacementMove(e, raycastEnclosure, deps);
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
    }
  });

  renderer.domElement.addEventListener("dblclick", (e) =>
    handleDoubleClick(e, raycastEnclosure, findPcbAtPointer, deps),
  );

  renderer.domElement.addEventListener("pointerup", (e) => {
    if (state.tool.mode === "movingPcb" && state.tool.drag && e.button === 0) return handlePcbDragEnd(viewport, deps);
    if (!state.pointerDownXY || e.button !== 0) return;
    const dist = Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]);
    state.pointerDownXY = null;
    if (dist > 5) return; // User orbited the camera

    if (state.tool.mode === "idle") return handleIdleClick(e, raycastEnclosure, deps);
    if (state.tool.mode === "movingRib") return handleRibDragCommit(deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handleClick(e);
    if (state.tool.mode === "placing") handlePlacementCommit(e, raycastEnclosure, deps);
  });
}
