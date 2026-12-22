import * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  getWallElementMoveBounds,
  hasLid,
  isFootElementId,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../../cad/enclosure/enclosure";
import type { SavedCustomItem } from "../../cad/project/project";
import { ensureTtfFontLoaded, isTtfFontLoaded, measureTextBox } from "../../cad/enclosure/ttfFont";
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
import { applyEdgeDistance, applyFeatureSize, clampFeatureToBox } from "../../cad/enclosure/measure";
import { setAutoPortOverride, upsertCustomFeature } from "../../cad/project/projectStore";
import { actions } from "../actions";
import { localizeAutoElement, t } from "../i18n";

export interface PlacementToolDeps {
  rebuild3D: () => void;
  getLidVisualOffset: () => { x: number; y: number };
}

import {
  addBoxHighlight,
  buildFeatureHighlightGroup,
  computeFeatureBox3D,
  createDimensionGuides,
  createForbiddenFrameMesh,
  getLidTopWorldZ,
  rebuildGhostGroup,
  type FeatureBox3D,
} from "./placementOverlays";
export type { FeatureBox3D };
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

export function createPlacementTool(viewport: ThreeViewport, deps: PlacementToolDeps): PlacementTool {
  const { scene, renderer } = viewport;

  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  scene.add(ghostGroup);

  const guides = createDimensionGuides(viewport, deps.getLidVisualOffset);
  viewport.controls?.addEventListener?.("change", () => {
    if (state.tool.mode !== "idle" || !state.selectedCustomId) return;
    if (typeof document !== "undefined" && document.activeElement?.classList.contains("dim-badge-input")) return;
    refreshCustomHighlight();
  });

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
      const canRotate =
        placing.kind === "text" ||
        placing.kind === "svg" ||
        (placing.kind === "hole" && (placing.shape === "rect" || placing.shape === "slot"));
      placeRotateBtn.style.display = canRotate ? "inline-flex" : "none";
      placeBarLabelEl.textContent =
        placing.kind === "text"
          ? `"${placing.text.replace(/\s+/g, " ").toUpperCase()}" (${placing.fontSize} mm • ${placing.rotation}°)`
          : placing.kind === "svg"
            ? `${placing.name} (${placing.size} mm • ${placing.rotation}°)`
            : placing.kind === "standoff"
              ? `Ø${placing.outerDiameter} / Ø${placing.holeDiameter} × ${placing.standoffHeight} mm`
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
    } else if (f.kind === "standoff") {
      placingItem = {
        kind: "standoff",
        outerDiameter: f.outerDiameter,
        holeDiameter: f.holeDiameter,
        standoffHeight: f.height,
        side: f.side ?? "inner",
        width: f.outerDiameter,
        height: f.outerDiameter,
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
      const mode = f.kind === "lid-cutout" ? f.mode : undefined;
      const side = f.kind === "lid-cutout" ? f.side : undefined;
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.width,
        height: f.height,
        shape: f.shape,
        ...(f.depth ? { depth: f.depth } : {}),
        ...(mode ? { mode } : {}),
        ...(side ? { side } : {}),
      };
    } else if (f.kind === "wall-cutout" || f.kind === "lid-cutout") {
      customDiamInput.value = String(f.width);
      customDiamDepth.value = String(f.depth ?? 0);
      customDiamRow.style.display = "flex";
      const mode = f.kind === "lid-cutout" ? f.mode : undefined;
      const side = f.kind === "lid-cutout" ? f.side : undefined;
      placingItem = {
        kind: "hole",
        label: item.label,
        width: f.width,
        height: f.width,
        shape: "round",
        ...(f.depth ? { depth: f.depth } : {}),
        ...(mode ? { mode } : {}),
        ...(side ? { side } : {}),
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
    const origBox = getCustomFeatureBox3D(f);
    enterPlacingTool(placingItem, { kind: "custom", backup: item });
    if (origBox) {
      ghostGroup.visible = true;
      ghostGroup.position.copy(origBox.center).addScaledVector(origBox.normal, 0.25);
      if (Math.abs(origBox.normal.z) > 0.9) ghostGroup.up.set(0, 1, 0);
      else ghostGroup.up.set(0, 0, 1);
      ghostGroup.lookAt(origBox.center.clone().add(origBox.normal));
      guides.updatePlacementDimensions(origBox.center, origBox.normal, origBox.onLid);
    }
    renderCustomHoles();
    deps.rebuild3D();
  }

  function getCustomFeatureBox3D(f: EnclosureFeature): FeatureBox3D | null {
    return computeFeatureBox3D(state.model ? clampFeatureToBox(f, state.model) : f, deps.getLidVisualOffset());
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
    if (state.tool.mode === "idle") guides.hide();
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
        const frame = createForbiddenFrameMesh(
          span,
          wallH,
          Math.max(0, minCenterH - slotSpan / 2),
          Math.min(span, maxCenterH + slotSpan / 2),
          Math.max(0, minCenterZ - h / 2),
          Math.min(wallH, maxCenterZ + h / 2),
        );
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
      } else if (movingRib.axis === "xy" && isFootElementId(movingRib.id) && !movingRib.el.onLid) {
        const margin = state.model.wallThickness + 1;
        const frame = createForbiddenFrameMesh(
          state.model.width,
          state.model.depth,
          margin,
          state.model.width - margin,
          margin,
          state.model.depth - margin,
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
      const raw = state.doc.customHoles.find((h) => h.id === state.selectedCustomId)?.feature;
      targetFeature = raw ? clampFeatureToBox(raw, state.model) : undefined;
    } else if (state.selectedBoxElemId) {
      const raw = state.model.features.find((f) => f.id === state.selectedBoxElemId);
      targetFeature = raw ? clampFeatureToBox(raw, state.model) : undefined;
    }
    if (!targetFeature) {
      if (state.tool.mode === "idle") guides.hide();
      return;
    }
    if (targetFeature.kind === "text") {
      const font = targetFeature.font ?? "sans";
      if (!isTtfFontLoaded(font)) {
        void ensureTtfFontLoaded(font).then((ok) => {
          if (ok) refreshCustomHighlight();
        });
      }
    }
    const box = getCustomFeatureBox3D(targetFeature);
    if (!box) {
      if (state.tool.mode === "idle") guides.hide();
      return;
    }
    if (box.onLid && (!state.showLid || !hasLid(state.model))) {
      if (state.tool.mode === "idle") guides.hide();
      return;
    }

    customHighlightGroup.add(buildFeatureHighlightGroup(box));
    if (state.tool.mode === "idle" && state.selectedCustomId) {
      const selectedItem = state.doc.customHoles.find((h) => h.id === state.selectedCustomId);
      if (selectedItem) {
        const clampedFeature = clampFeatureToBox(selectedItem.feature, state.model);
        guides.showEditableFeatureDimensions(
          clampedFeature,
          box,
          deps.getLidVisualOffset(),
          (edge, dist) => {
            const nextFeat = applyEdgeDistance(clampedFeature, edge, dist, state.model);
            actions.dispatchProject(upsertCustomFeature({ ...selectedItem, feature: nextFeat }, "Edit dimension"));
            actions.recomputeProposals(true);
          },
          (dim, value) => {
            const nextFeat = applyFeatureSize(clampedFeature, dim, value, state.model);
            const sizeText =
              nextFeat.kind === "hole"
                ? `Ø${nextFeat.diameter} mm`
                : nextFeat.kind === "standoff"
                  ? `Ø${nextFeat.outerDiameter} / Ø${nextFeat.holeDiameter} × ${nextFeat.height} mm`
                  : nextFeat.kind === "cutout"
                    ? `${nextFeat.width}×${nextFeat.height} mm`
                    : nextFeat.kind === "lid-cutout" || nextFeat.kind === "wall-cutout"
                      ? nextFeat.shape === "round"
                        ? `Ø${nextFeat.width} mm`
                        : `${nextFeat.width}×${nextFeat.height} mm`
                      : selectedItem.sizeText;
            actions.dispatchProject(
              upsertCustomFeature({ ...selectedItem, feature: nextFeat, sizeText }, "Resize feature"),
            );
            actions.recomputeProposals(true);
          },
          selectedItem.lockedDims,
          (key) => {
            const cur = new Set(selectedItem.lockedDims ?? []);
            if (cur.has(key)) cur.delete(key);
            else cur.add(key);
            const nextLocked = Array.from(cur);
            actions.dispatchProject(
              upsertCustomFeature(
                { ...selectedItem, lockedDims: nextLocked.length > 0 ? nextLocked : undefined },
                "Toggle dimension lock",
              ),
            );
            refreshCustomHighlight();
          },
        );
      }
    } else if (
      state.tool.mode === "idle" &&
      !state.selectedCustomId &&
      state.selectedBoxElemId &&
      (targetFeature.kind === "wall-cutout" || targetFeature.kind === "lid-cutout")
    ) {
      const portFeat = targetFeature;
      guides.showEditableFeatureDimensions(
        portFeat,
        box,
        deps.getLidVisualOffset(),
        (edge, dist) => {
          const nextFeat = applyEdgeDistance(portFeat, edge, dist, state.model);
          if (nextFeat.kind === "wall-cutout" || nextFeat.kind === "lid-cutout") {
            actions.dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Edit port dimension"));
            actions.recomputeProposals(true);
          }
        },
        (dim, value) => {
          const nextFeat = applyFeatureSize(portFeat, dim, value, state.model);
          if (nextFeat.kind === "wall-cutout" || nextFeat.kind === "lid-cutout") {
            actions.dispatchProject(setAutoPortOverride(portFeat.id, nextFeat, "Resize auto port"));
            actions.recomputeProposals(true);
          }
        },
      );
    }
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
