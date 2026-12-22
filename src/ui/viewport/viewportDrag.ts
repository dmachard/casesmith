import * as THREE from "three";
import {
  getMountingTabMetrics,
  getWallElementMoveBounds,
  isFootElementId,
  isTabElementId,
} from "../../cad/enclosure/enclosure";
import { clampPcbPosition } from "../../cad/pcb/pcbLayout";
import { CRADLE_WALL_EXTRA, usesCornerCradle } from "../../cad/pcb/pcbMountHelpers";
import { moveAutoElement, movePcb } from "../../cad/project/projectStore";
import { actions } from "../actions";
import { dimBadge1, dimBadge2, dimBadge3, dimBadge4, placeBarLabelEl } from "../dom";
import { localizeAutoElement, t } from "../i18n";
import {
  cancelActiveTool,
  endPcbDrag,
  getLockedAutoDims,
  startPcbDrag,
  state,
  updateMovingRibPos,
  updatePcbDragOffset,
} from "../state";
import type { PlacementTool } from "./placementTool";
import type { ThreeViewport } from "./threeViewport";
import type {
  HorizontalRaycaster,
  SideWallRaycaster,
  ViewportInteractionsDeps,
  WallRaycaster,
} from "./viewportInteractions";
import { snapToCenter } from "./viewportPlacement";

type MovingRibState = Extract<typeof state.tool, { mode: "movingRib" }>;

function handleWallRibDrag(
  e: PointerEvent,
  movingRib: MovingRibState,
  raycastWallPlane: WallRaycaster,
  raycastSideWallPlane: SideWallRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  const { placement } = deps;
  const { cx, cy, z0, h } = movingRib.el.box;
  const isXz = movingRib.axis === "xz";
  const hit = isXz ? raycastWallPlane(e, cy) : raycastSideWallPlane(e, cx);
  if (!hit) return;
  const rawH = isXz ? (hit as { x: number; z: number }).x : (hit as { y: number; z: number }).y;
  const rawZ = hit.z;
  const {
    span: wallSpan,
    wallH,
    minCenterH: minH,
    maxCenterH: maxH,
    minCenterZ: minZ,
    maxCenterZ: maxZ,
  } = getWallElementMoveBounds(state.model, movingRib.el, movingRib.axis as "xz" | "yz");
  const rawClampedH = Math.round(Math.max(minH, Math.min(maxH, rawH)) * 10) / 10;
  const rawClampedZ = Math.round(Math.max(minZ, Math.min(maxZ, rawZ)) * 10) / 10;
  const locked = new Set(getLockedAutoDims(movingRib.id) ?? []);
  const lockH = isXz ? locked.has("minX") || locked.has("maxX") : locked.has("minY") || locked.has("maxY");
  const lockZ = locked.has("minZ") || locked.has("maxZ");
  const clampedH = lockH ? (isXz ? cx : cy) : snapToCenter(rawClampedH, wallSpan / 2, e.altKey);
  const clampedZ = lockZ ? z0 + h / 2 : snapToCenter(rawClampedZ, (state.model.floorThickness + wallH) / 2, e.altKey);
  updateMovingRibPos(isXz ? clampedH : cx, isXz ? cy : clampedH, clampedZ);
  placement.refreshCustomHighlight();
  const d1 = Math.max(0, clampedH);
  const d2 = Math.max(0, wallSpan - clampedH);
  const dz1 = Math.max(0, clampedZ);
  const dz2 = Math.max(0, wallH - clampedZ);
  const cH = Math.abs(d1 - d2) < 0.2;
  const cZ = Math.abs(dz1 - dz2) < 0.2;
  const pt = (hVal: number, zVal: number) =>
    isXz ? new THREE.Vector3(hVal, cy, zVal) : new THREE.Vector3(cx, hVal, zVal);
  const pA = pt(clampedH, clampedZ);
  const p1 = pt(0, clampedZ);
  const p2 = pt(wallSpan, clampedZ);
  const pB = pt(clampedH, 0);
  const pT = pt(clampedH, wallH);
  placement.setDimGuideLines([pA, p1, pA, p2, pA, pB, pA, pT]);
  placement.positionBadge(dimBadge1, pA.clone().lerp(p1, 0.5), `${d1.toFixed(1)} mm`, cH);
  placement.positionBadge(dimBadge2, pA.clone().lerp(p2, 0.5), `${d2.toFixed(1)} mm`, cH);
  placement.positionBadge(dimBadge3, pA.clone().lerp(pB, 0.5), `${dz1.toFixed(1)} mm`, cZ);
  placement.positionBadge(dimBadge4, pA.clone().lerp(pT, 0.5), `${dz2.toFixed(1)} mm`, cZ);
  placeBarLabelEl.textContent = `${localizeAutoElement(movingRib.el).label} : ${isXz ? "X" : "Y"}=${clampedH.toFixed(1)}, Z=${clampedZ.toFixed(1)} mm`;
}

function computeHorizontalRibBounds(movingRib: MovingRibState) {
  const wall = state.model.wallThickness;
  let minX = wall + 4;
  let maxX = Math.max(minX, state.model.width - wall - 4);
  let minY = wall + 4;
  let maxY = Math.max(minY, state.model.depth - wall - 4);
  if (isTabElementId(movingRib.id)) {
    const tabMetrics = getMountingTabMetrics(state.model);
    const minT = movingRib.id === "__tabs__" ? tabMetrics.minCenter : tabMetrics.minSingleCenter;
    const maxT = movingRib.id === "__tabs__" ? tabMetrics.maxCenter : tabMetrics.maxSingleCenter;
    if (tabMetrics.isFrontBack) return { minX: minT, maxX: maxT, minY, maxY };
    return { minX, maxX, minY: minT, maxY: maxT };
  }
  if (isFootElementId(movingRib.id)) {
    const halfW = movingRib.el.box.w / 2;
    const halfD = movingRib.el.box.d / 2;
    minX = wall + halfW + 1;
    maxX = Math.max(minX, state.model.width - wall - halfW - 1);
    minY = wall + halfD + 1;
    maxY = Math.max(minY, state.model.depth - wall - halfD - 1);
  }
  return { minX, maxX, minY, maxY };
}

function renderXyRibGuides(
  placement: PlacementTool,
  label: string,
  clampedX: number,
  clampedY: number,
  zPlane: number,
  isLid: boolean,
  lidOffset: { x: number; y: number },
): void {
  const offX = isLid ? lidOffset.x : 0;
  const offY = isLid ? lidOffset.y : 0;
  const wx = clampedX + offX;
  const wy = clampedY + offY;
  const dx1 = Math.max(0, clampedX);
  const dx2 = Math.max(0, state.model.width - clampedX);
  const dy1 = Math.max(0, clampedY);
  const dy2 = Math.max(0, state.model.depth - clampedY);
  const cX = Math.abs(dx1 - dx2) < 0.2;
  const cY = Math.abs(dy1 - dy2) < 0.2;
  const zGuide = zPlane + 0.5;
  const pA = new THREE.Vector3(wx, wy, zGuide);
  const pL = new THREE.Vector3(offX, wy, zGuide);
  const pR = new THREE.Vector3(state.model.width + offX, wy, zGuide);
  const pF = new THREE.Vector3(wx, offY, zGuide);
  const pB = new THREE.Vector3(wx, state.model.depth + offY, zGuide);
  placement.setDimGuideLines([pA, pL, pA, pR, pA, pF, pA, pB]);
  placement.positionBadge(dimBadge1, pA.clone().lerp(pL, 0.5), `${dx1.toFixed(1)} mm`, cX);
  placement.positionBadge(dimBadge2, pA.clone().lerp(pR, 0.5), `${dx2.toFixed(1)} mm`, cX);
  placement.positionBadge(dimBadge3, pA.clone().lerp(pF, 0.5), `${dy1.toFixed(1)} mm`, cY);
  placement.positionBadge(dimBadge4, pA.clone().lerp(pB, 0.5), `${dy2.toFixed(1)} mm`, cY);
  placeBarLabelEl.textContent = `${label} : X=${clampedX.toFixed(1)}, Y=${clampedY.toFixed(1)} mm`;
}

function render1DRibGuides(
  placement: PlacementTool,
  movingRib: MovingRibState,
  label: string,
  pos: number,
  zPlane: number,
  isLid: boolean,
  lidOffset: { x: number; y: number },
): void {
  const { cx, cy, z0, h } = movingRib.el.box;
  const isX = movingRib.axis === "x";
  const span = isX ? state.model.width : state.model.depth;
  const d1 = Math.max(0, pos);
  const d2 = Math.max(0, span - pos);
  const c12 = Math.abs(d1 - d2) < 0.2;
  const offX = isLid ? lidOffset.x : 0;
  const offY = isLid ? lidOffset.y : 0;
  const zGuide = isLid ? zPlane + 0.5 : z0 + h + 0.5;
  const pA = new THREE.Vector3((isX ? pos : cx) + offX, (isX ? cy : pos) + offY, zGuide);
  const p1 = new THREE.Vector3((isX ? 0 : cx) + offX, (isX ? cy : 0) + offY, zGuide);
  const p2 = new THREE.Vector3((isX ? span : cx) + offX, (isX ? cy : span) + offY, zGuide);
  placement.setDimGuideLines([pA, p1, pA, p2]);
  placement.positionBadge(dimBadge1, pA.clone().lerp(p1, 0.5), `${d1.toFixed(1)} mm`, c12);
  placement.positionBadge(dimBadge2, pA.clone().lerp(p2, 0.5), `${d2.toFixed(1)} mm`, c12);
  dimBadge3.style.display = "none";
  dimBadge4.style.display = "none";
  placeBarLabelEl.textContent = `${label} : ${movingRib.axis.toUpperCase()} = ${pos.toFixed(1)} mm`;
}

function clampHorizontalRibPos(
  movingRib: MovingRibState,
  hit: { x: number; y: number },
  isLid: boolean,
  lidOffset: { x: number; y: number },
  bypassSnap: boolean,
): [number, number] {
  const { cx, cy } = movingRib.el.box;
  const { minX, maxX, minY, maxY } = computeHorizontalRibBounds(movingRib);
  const rawX = Math.round(Math.max(minX, Math.min(maxX, isLid ? hit.x - lidOffset.x : hit.x)) * 10) / 10;
  const rawY = Math.round(Math.max(minY, Math.min(maxY, isLid ? hit.y - lidOffset.y : hit.y)) * 10) / 10;
  const locked = new Set(getLockedAutoDims(movingRib.id) ?? []);
  const clampedX =
    locked.has("minX") || locked.has("maxX") ? cx : snapToCenter(rawX, state.model.width / 2, bypassSnap);
  const clampedY =
    locked.has("minY") || locked.has("maxY") ? cy : snapToCenter(rawY, state.model.depth / 2, bypassSnap);
  return [clampedX, clampedY];
}

export function handleRibDragMove(
  e: PointerEvent,
  raycastHorizontalPlane: HorizontalRaycaster,
  raycastWallPlane: WallRaycaster,
  raycastSideWallPlane: SideWallRaycaster,
  deps: ViewportInteractionsDeps,
): void {
  if (state.tool.mode !== "movingRib") return;
  const movingRib = state.tool;
  if (movingRib.axis === "xz" || movingRib.axis === "yz") {
    return handleWallRibDrag(e, movingRib, raycastWallPlane, raycastSideWallPlane, deps);
  }
  const { placement } = deps;
  const { z0, h } = movingRib.el.box;
  const movingRibLabel = localizeAutoElement(movingRib.el).label;
  const isLid = Boolean(movingRib.el.onLid);
  const lidOffset = deps.sceneManager.getLidVisualOffset();
  const zPlane = isLid ? placement.getLidTopWorldZ() : z0 + h / 2;
  const hit = raycastHorizontalPlane(e, zPlane);
  if (!hit) return;

  const [clampedX, clampedY] = clampHorizontalRibPos(movingRib, hit, isLid, lidOffset, e.altKey);
  if (movingRib.axis === "xy") {
    updateMovingRibPos(clampedX, clampedY);
    placement.refreshCustomHighlight();
    renderXyRibGuides(placement, movingRibLabel, clampedX, clampedY, zPlane, isLid, lidOffset);
    return;
  }
  const isX = movingRib.axis === "x";
  const pos = isX ? clampedX : clampedY;
  updateMovingRibPos(isX ? pos : movingRib.curX, isX ? movingRib.curY : pos);
  placement.refreshCustomHighlight();
  render1DRibGuides(placement, movingRib, movingRibLabel, pos, zPlane, isLid, lidOffset);
}

export function handleRibDragCommit(deps: ViewportInteractionsDeps): void {
  if (state.tool.mode !== "movingRib") return;
  const movingRib = state.tool;
  const id = movingRib.id;
  const positions =
    movingRib.axis === "xy"
      ? { [`${id}_x`]: movingRib.curX, [`${id}_y`]: movingRib.curY }
      : movingRib.axis === "xz"
        ? { [id]: movingRib.curX, [`${id}_z`]: movingRib.curZ }
        : movingRib.axis === "yz"
          ? { [id]: movingRib.curY, [`${id}_z`]: movingRib.curZ }
          : { [id]: movingRib.axis === "x" ? movingRib.curX : movingRib.curY };
  actions.dispatchProject(moveAutoElement(positions));
  cancelActiveTool();
  state.selectedBoxElemId = id;
  deps.recomputeProposals(true);
}

export function handlePcbDragStart(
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
  const grabPad = e.pointerType === "touch" ? 14 : 6;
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

export function handlePcbDragMove(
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
  const spec = state.doc.pcbs.find((p) => p.id === pl.pcbId);
  const effectiveWall =
    !pl.vertical && usesCornerCradle(spec) ? state.model.wallThickness + CRADLE_WALL_EXTRA : state.model.wallThickness;
  const clamped = clampPcbPosition(
    rawX,
    rawY,
    pl.width,
    pl.depth,
    state.model.width,
    state.model.depth,
    effectiveWall,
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

export function handlePcbDragEnd(viewport: ThreeViewport, deps: ViewportInteractionsDeps): void {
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
