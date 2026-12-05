import * as THREE from "three";
import { featureFromSurfaceHit, textFeatureFromSurfaceHit, type EnclosureFeature } from "../cad/enclosure";
import { clampPcbPosition } from "../cad/pcbLayout";
import type { SavedCustomItem } from "../cad/project";
import {
  customDiamRow,
  customRectRow,
  customTextRow,
  dimBadge1,
  dimBadge2,
  placeBarLabelEl,
  placeCancelBtn,
  placeRotateBtn,
} from "./dom";
import { renderCustomHoles } from "./customPanel";
import { getAutoPortFeatures, renderBoxElements, startEditingAutoPort } from "./elementsPanel";
import type { MeasureTool } from "./measureTool";
import { rotateMovingPcb, setMovingPcb } from "./pcbPanel";
import type { PlacementTool } from "./placementTool";
import type { SceneManager } from "./sceneManager";
import { state } from "./state";
import type { ThreeViewport } from "./threeViewport";
import { localizeAutoElement, t } from "./i18n";
import { actions } from "./actions";

export interface ViewportInteractionsDeps {
  placement: PlacementTool;
  sceneManager: SceneManager;
  getMeasureTool: () => MeasureTool | null;
  setMeasureMode: (active: boolean) => void;
  switchSidebarTab: (tab: "circuits" | "box" | "lid" | "custom") => void;
  recomputeProposals: (autoApply: boolean) => void;
  rebuild3D: () => void;
}

/**
 * Wires all 3D canvas pointer interactions (PCB dragging, rib/screw repositioning,
 * cutout/text placement, double-click editing) and placement keyboard shortcuts (R / Esc).
 */
export function initViewportInteractions(viewport: ThreeViewport, deps: ViewportInteractionsDeps): void {
  const { camera, renderer, controls } = viewport;
  const { placement } = deps;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function saveCustomItem(item: SavedCustomItem): void {
    const isEditing = state.editingBackup !== null;
    const savedItem = structuredClone(item);
    actions.dispatchProject({
      label: isEditing ? "Move custom feature" : "Add custom feature",
      reduce: (doc) => {
        const exists = doc.customHoles.some((hole) => hole.id === savedItem.id);
        return {
          ...doc,
          customHoles: exists
            ? doc.customHoles.map((hole) => (hole.id === savedItem.id ? savedItem : hole))
            : [...doc.customHoles, savedItem],
        };
      },
    });
    state.editingBackup = null;
  }

  function raycastHorizontalPlane(e: PointerEvent, zPlane: number): { x: number; y: number } | null {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -zPlane);
    const out = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, out)) return null;
    return { x: out.x, y: out.y };
  }

  function raycastEnclosure(e: MouseEvent) {
    const targets: THREE.Object3D[] = [];
    const boxMesh = deps.sceneManager.getBoxMesh();
    const lidMesh = deps.sceneManager.getLidMesh();
    if (boxMesh) targets.push(boxMesh);
    if (lidMesh && state.showLid) targets.push(lidMesh);
    if (targets.length === 0) return null;

    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(targets, false);
    const hit = hits[0];
    if (!hit?.face) return null;
    const onLid = hit.object === lidMesh;
    const worldNormal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
    return { point: hit.point, normal: worldNormal, onLid };
  }

  placeRotateBtn.addEventListener("click", () => {
    if (state.movingPcbId) rotateMovingPcb();
    else placement.rotateCurrentPlacement();
  });
  placeCancelBtn.addEventListener("click", () => {
    if (state.movingRib) placement.setMovingRib(null);
    else if (state.movingPcbId) setMovingPcb(null);
    else if (state.measureActive) deps.setMeasureMode(false);
    else placement.setPlacingHole(null);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.movingRib) placement.setMovingRib(null);
      if (state.movingPcbId) setMovingPcb(null);
      if (state.measureActive) deps.setMeasureMode(false);
      if (state.placingHole) placement.setPlacingHole(null);
      return;
    }
    if (!state.placingHole && !state.movingPcbId) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      if (state.movingPcbId) rotateMovingPcb();
      else placement.rotateCurrentPlacement();
    }
  });

  renderer.domElement.addEventListener("pointermove", (e) => {
    if (state.movingRib) {
      const { cx, cy, z0, h } = state.movingRib.el.box;
      const movingRibLabel = localizeAutoElement(state.movingRib.el).label;
      const isLid = Boolean(state.movingRib.el.onLid);
      const lidOffset = deps.sceneManager.getLidVisualOffset();
      const zPlane = isLid ? placement.getLidTopWorldZ() : z0 + h / 2;
      const hit = raycastHorizontalPlane(e, zPlane);
      if (hit) {
        const wall = state.model.wallThickness;
        const rawX = isLid ? hit.x - lidOffset.x : hit.x;
        const rawY = isLid ? hit.y - lidOffset.y : hit.y;
        const minX = wall + 4;
        const maxX = Math.max(minX, state.model.width - wall - 4);
        const minY = wall + 4;
        const maxY = Math.max(minY, state.model.depth - wall - 4);
        const clampedX = Math.round(Math.max(minX, Math.min(maxX, rawX)) * 10) / 10;
        const clampedY = Math.round(Math.max(minY, Math.min(maxY, rawY)) * 10) / 10;
        if (state.movingRib.axis === "xy") {
          state.movingRib.curX = clampedX;
          state.movingRib.curY = clampedY;
          placement.refreshCustomHighlight();
          const wx = isLid ? clampedX + lidOffset.x : clampedX;
          const wy = isLid ? clampedY + lidOffset.y : clampedY;
          const dx1 = clampedX - wall;
          const dx2 = state.model.width - wall - clampedX;
          const nearX = (dx1 <= dx2 ? wall : state.model.width - wall) + (isLid ? lidOffset.x : 0);
          const dy1 = clampedY - wall;
          const dy2 = state.model.depth - wall - clampedY;
          const nearY = (dy1 <= dy2 ? wall : state.model.depth - wall) + (isLid ? lidOffset.y : 0);
          const zGuide = zPlane + 0.5;
          const pA = new THREE.Vector3(wx, wy, zGuide);
          const pBX = new THREE.Vector3(nearX, wy, zGuide);
          const pBY = new THREE.Vector3(wx, nearY, zGuide);
          placement.setDimGuideLines([pA, pBX, pA, pBY]);
          placement.positionBadge(dimBadge1, pA.clone().lerp(pBX, 0.5), `${Math.min(dx1, dx2).toFixed(1)} mm`, false);
          placement.positionBadge(dimBadge2, pA.clone().lerp(pBY, 0.5), `${Math.min(dy1, dy2).toFixed(1)} mm`, false);
          placeBarLabelEl.textContent = `${movingRibLabel} : X=${clampedX.toFixed(1)}, Y=${clampedY.toFixed(1)} mm`;
        } else {
          const isX = state.movingRib.axis === "x";
          const pos = isX ? clampedX : clampedY;
          if (isX) state.movingRib.curX = pos;
          else state.movingRib.curY = pos;
          placement.refreshCustomHighlight();
          const d1 = pos - wall;
          const d2 = (isX ? state.model.width : state.model.depth) - wall - pos;
          const nearWallCoord = d1 <= d2 ? wall : (isX ? state.model.width : state.model.depth) - wall;
          const offX = isLid ? lidOffset.x : 0;
          const offY = isLid ? lidOffset.y : 0;
          const zGuide = isLid ? zPlane + 0.5 : z0 + h + 0.5;
          const pA = new THREE.Vector3((isX ? pos : cx) + offX, (isX ? cy : pos) + offY, zGuide);
          const pB = new THREE.Vector3((isX ? nearWallCoord : cx) + offX, (isX ? cy : nearWallCoord) + offY, zGuide);
          placement.setDimGuideLines([pA, pB]);
          placement.positionBadge(dimBadge1, pA.clone().lerp(pB, 0.5), `${Math.min(d1, d2).toFixed(1)} mm`, false);
          dimBadge2.style.display = "none";
          placeBarLabelEl.textContent = `${movingRibLabel} : ${state.movingRib.axis.toUpperCase()} = ${pos.toFixed(1)} mm`;
        }
      }
      return;
    }
    if (state.pcbDrag) {
      const pl = state.activePlacements.find((p) => p.pcbId === state.pcbDrag!.pcbId);
      const hit = raycastHorizontalPlane(e, state.pcbDrag.zPlane);
      if (pl && hit) {
        const rawX = state.pcbDrag.startPlX + (hit.x - state.pcbDrag.startHitX);
        const rawY = state.pcbDrag.startPlY + (hit.y - state.pcbDrag.startHitY);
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
          { x: state.pcbDrag.startPlX + state.pcbDrag.curDx, y: state.pcbDrag.startPlY + state.pcbDrag.curDy },
        );
        state.pcbDrag.curDx = clamped.x - state.pcbDrag.startPlX;
        state.pcbDrag.curDy = clamped.y - state.pcbDrag.startPlY;
        deps.sceneManager.setPcbVisualOffset(state.pcbDrag.pcbId, state.pcbDrag.curDx, state.pcbDrag.curDy);
        placement.updatePcbDragDimensions(clamped.x, clamped.y, pl.width, pl.depth, state.pcbDrag.zPlane + 1.8);
        placeBarLabelEl.textContent = t("status.positionXY", { x: clamped.x.toFixed(1), y: clamped.y.toFixed(1) });
      }
      return;
    }
    if (state.measureActive) {
      deps.getMeasureTool()?.handlePointerMove(e);
      return;
    }
    if (!state.placingHole) return;
    const res = raycastEnclosure(e);
    if (!res) {
      placement.hidePlacementGuides();
      return;
    }
    placement.ghostGroup.visible = true;
    placement.ghostGroup.position.copy(res.point).addScaledVector(res.normal, 0.25);
    // Align ghost top with +Z on the 4 vertical walls (and +Y on the lid) to match the 3D engraving exactly
    if (Math.abs(res.normal.z) > 0.9) placement.ghostGroup.up.set(0, 1, 0);
    else placement.ghostGroup.up.set(0, 0, 1);
    placement.ghostGroup.lookAt(res.point.clone().add(res.normal));
    placement.updatePlacementDimensions(res.point, res.normal, res.onLid);
  });

  renderer.domElement.addEventListener("pointerdown", (e) => {
    if (state.movingPcbId && e.button === 0) {
      const pl = state.activePlacements.find((p) => p.pcbId === state.movingPcbId);
      if (pl && !pl.vertical && !pl.cylinderVertical) {
        const zPlane = pl.z ?? state.model.floorThickness + 5;
        const hit = raycastHorizontalPlane(e, zPlane);
        const grabPad = 6;
        if (
          hit &&
          hit.x >= pl.x - grabPad &&
          hit.x <= pl.x + pl.width + grabPad &&
          hit.y >= pl.y - grabPad &&
          hit.y <= pl.y + pl.depth + grabPad
        ) {
          state.pcbDrag = {
            pcbId: pl.pcbId,
            startHitX: hit.x,
            startHitY: hit.y,
            startPlX: pl.x,
            startPlY: pl.y,
            zPlane,
            curDx: 0,
            curDy: 0,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = "grabbing";
          placement.updatePcbDragDimensions(pl.x, pl.y, pl.width, pl.depth, zPlane + 1.8);
          return;
        }
      }
    }
    if ((state.placingHole || state.measureActive || state.movingRib) && e.button === 0) {
      state.pointerDownXY = [e.clientX, e.clientY];
    }
  });

  renderer.domElement.addEventListener("dblclick", (e) => {
    if (state.placingHole || state.measureActive) return;

    // 1. Double-click on a cutout or engraved text -> select and start 3D move
    if (state.doc.customHoles.length > 0) {
      const hit = raycastEnclosure(e);
      if (hit) {
        let bestItem: SavedCustomItem | null = null;
        let bestDist = Infinity;
        for (const item of state.doc.customHoles) {
          const box = placement.getCustomFeatureBox3D(item.feature);
          if (!box) continue;
          if (box.onLid !== hit.onLid) continue;
          if (box.normal.dot(hit.normal) < 0.7) continue;
          const delta = hit.point.clone().sub(box.center);
          const pad = 3;
          let inBounds = false;
          if (box.onLid) {
            inBounds = Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.y) <= box.h / 2 + pad;
          } else if (Math.abs(box.normal.y) > 0.7) {
            inBounds = Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad;
          } else {
            inBounds = Math.abs(delta.y) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad;
          }
          if (inBounds) {
            const d = delta.length();
            if (d < bestDist) {
              bestDist = d;
              bestItem = item;
            }
          }
        }
        if (bestItem) {
          if (state.movingPcbId) setMovingPcb(null);
          deps.switchSidebarTab("custom");
          state.selectedBoxElemId = null;
          state.selectedCustomId = bestItem.id;
          placement.startEditingItem(bestItem);
          return;
        }

        // 1b. Double-click on an auto enclosure port -> select and start 3D move
        let bestAuto: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }> | null = null;
        let bestAutoDist = Infinity;
        for (const f of getAutoPortFeatures()) {
          const box = placement.getCustomFeatureBox3D(f);
          if (!box || box.onLid !== hit.onLid || box.normal.dot(hit.normal) < 0.7) continue;
          const delta = hit.point.clone().sub(box.center);
          const pad = 3;
          const inBounds = box.onLid
            ? Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.y) <= box.h / 2 + pad
            : Math.abs(box.normal.y) > 0.7
              ? Math.abs(delta.x) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad
              : Math.abs(delta.y) <= box.w / 2 + pad && Math.abs(delta.z) <= box.h / 2 + pad;
          if (inBounds) {
            const d = delta.length();
            if (d < bestAutoDist) {
              bestAutoDist = d;
              bestAuto = f;
            }
          }
        }
        if (bestAuto) {
          if (state.movingPcbId) setMovingPcb(null);
          deps.switchSidebarTab("box");
          state.selectedCustomId = null;
          state.selectedBoxElemId = bestAuto.id;
          startEditingAutoPort(bestAuto);
          return;
        }
      }
    }

    // 2. Double-click on a PCB -> select and start 3D move
    if (!state.showPcb || state.doc.boxForm === "tower") return;
    const pcbVisualGroups = deps.sceneManager.getPcbVisualGroups();
    if (pcbVisualGroups.length === 0) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const groups = pcbVisualGroups.map(({ group }) => group);
    const hits = raycaster.intersectObjects(groups, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur) {
        for (const { pcbId, group } of pcbVisualGroups) {
          if (cur === group) {
            deps.switchSidebarTab("circuits");
            setMovingPcb(state.movingPcbId === pcbId ? null : pcbId);
            return;
          }
        }
        cur = cur.parent;
      }
    }
  });

  renderer.domElement.addEventListener("pointerup", (e) => {
    if (state.pcbDrag && e.button === 0) {
      const { pcbId, startPlX, startPlY, curDx, curDy } = state.pcbDrag;
      state.pcbDrag = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = state.movingPcbId ? "grab" : "";
      placement.hidePlacementGuides();
      if (Math.hypot(curDx, curDy) >= 0.2) {
        const r1 = (v: number) => Math.round(v * 10) / 10;
        const nextPos = { x: r1(startPlX + curDx), y: r1(startPlY + curDy) };
        actions.dispatchProject({
          label: "Move PCB",
          reduce: (doc) => ({
            ...doc,
            pcbs: doc.pcbs.map((pcb) => (pcb.id === pcbId ? { ...pcb, manualPos: nextPos } : pcb)),
          }),
        });
        deps.recomputeProposals(true);
      } else {
        deps.sceneManager.resetPcbVisualOffset(pcbId);
      }
      return;
    }
    if (!state.pointerDownXY || e.button !== 0) return;
    const dist = Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]);
    state.pointerDownXY = null;
    if (dist > 5) return; // User orbited the camera

    if (state.movingRib) {
      const id = state.movingRib.id;
      const positions =
        state.movingRib.axis === "xy"
          ? { [`${id}_x`]: state.movingRib.curX, [`${id}_y`]: state.movingRib.curY }
          : { [id]: state.movingRib.axis === "x" ? state.movingRib.curX : state.movingRib.curY };
      actions.dispatchProject({
        label: "Move automatic element",
        reduce: (doc) => ({
          ...doc,
          autoElementEdits: {
            ...doc.autoElementEdits,
            ribPositionOverrides: { ...doc.autoElementEdits.ribPositionOverrides, ...positions },
          },
        }),
      });
      placement.setMovingRib(null);
      state.selectedBoxElemId = id;
      deps.recomputeProposals(true);
      return;
    }

    if (state.measureActive) {
      deps.getMeasureTool()?.handleClick(e);
      return;
    }

    if (!state.placingHole) return;

    const res = raycastEnclosure(e);
    if (!res) return;

    const id = state.editingBackup?.id ?? `user_hole_${++state.customHoleSeq}`;
    const lidOffset = deps.sceneManager.getLidVisualOffset();
    const hitX = res.onLid ? res.point.x - lidOffset.x : res.point.x;
    const hitY = res.onLid ? res.point.y - lidOffset.y : res.point.y;
    const hitData = {
      x: hitX,
      y: hitY,
      z: res.point.z,
      nx: res.normal.x,
      ny: res.normal.y,
      nz: res.normal.z,
      onLid: res.onLid,
    };
    if (state.placingHole.kind === "text") {
      const created = textFeatureFromSurfaceHit(
        id,
        state.placingHole.text,
        state.placingHole.fontSize,
        hitData,
        state.model,
        state.placingHole.rotation,
        state.placingHole.align,
      );
      const rotSuffix = state.placingHole.rotation ? ` • ${state.placingHole.rotation}°` : "";
      const shortLabel = state.placingHole.text.replace(/\s+/g, " ").toUpperCase();
      saveCustomItem({
        id,
        label: `"${shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel}"`,
        sizeText: `${state.placingHole.fontSize} mm${rotSuffix}`,
        faceLabel: created.faceLabel,
        feature: created.feature,
      });
    } else if (state.editingAutoPortBackup) {
      const autoId = state.editingAutoPortBackup.id;
      const created = featureFromSurfaceHit(
        autoId,
        state.placingHole.width,
        hitData,
        state.model,
        state.placingHole.height,
        state.placingHole.shape,
      );
      state.editingAutoPortBackup = null;
      state.selectedBoxElemId = autoId;
      renderBoxElements();
      placement.setPlacingHole(null, false);
      actions.dispatchProject({
        label: "Move automatic port",
        reduce: (doc) => ({
          ...doc,
          autoElementEdits: {
            ...doc.autoElementEdits,
            suppressedIds: doc.autoElementEdits.suppressedIds.filter((suppressedId) => suppressedId !== autoId),
            featureOverrides: {
              ...doc.autoElementEdits.featureOverrides,
              [autoId]: structuredClone(created.feature),
            },
          },
        }),
      });
      deps.recomputeProposals(true);
      return;
    } else {
      const created = featureFromSurfaceHit(
        id,
        state.placingHole.width,
        hitData,
        state.model,
        state.placingHole.height,
        state.placingHole.shape,
      );
      const sizeText =
        state.placingHole.shape === "rect" || state.placingHole.shape === "slot"
          ? `${state.placingHole.width}×${state.placingHole.height} mm`
          : `Ø${state.placingHole.width} mm`;
      saveCustomItem({
        id,
        label: state.placingHole.label,
        sizeText,
        faceLabel: created.faceLabel,
        feature: created.feature,
      });
    }
    customDiamRow.style.display = "none";
    customRectRow.style.display = "none";
    customTextRow.style.display = "none";
    placement.setPlacingHole(null, false);
    renderCustomHoles();
    deps.recomputeProposals(true);
  });
}
