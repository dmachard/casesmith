import * as THREE from "three";
import { getSwivelMetrics } from "../../cad/enclosure/enclosure";
import { isVerticalPcbMount } from "../../cad/project/project";
import { deleteCustomFeature, patchBoxConfig, removeAutoElement } from "../../cad/project/projectStore";
import {
  dimBadge1,
  dimBadge2,
  editModeBadgeEl,
  placeCancelBtn,
  placeRotateBtn,
  toggleDimsBtn,
  toggleTouchEditBtn,
} from "../dom";
import { syncBoxInputs } from "../panels/boxConfigSync";
import { renderCustomHoles } from "../panels/customPanel";
import { renderBoxElements } from "../panels/elementsPanel";
import type { MeasureTool } from "./measureTool";
import { renderPcbList, rotateMovingPcb } from "../panels/pcbPanel";
import { getLidTopWorldZ } from "./placementOverlays";
import type { PlacementTool } from "./placementTool";
import type { SceneManager } from "./sceneManager";
import { cancelActiveTool, onToolChange, state } from "../state";
import type { ThreeViewport } from "./threeViewport";
import { actions } from "../actions";
import { createFaceDimensionController } from "./faceDimensions";
import { t } from "../i18n";
import {
  handlePcbDragEnd,
  handlePcbDragMove,
  handlePcbDragStart,
  handleRibDragCommit,
  handleRibDragMove,
} from "./viewportDrag";
import { handlePlacementCommit, handlePlacementMove } from "./viewportPlacement";
import { handleDoubleClick, handleIdleClick, handleIdleHover, updateSelectionBadge } from "./viewportSelection";
import type { AssemblyScrewSpec } from "./assemblyHardware";

export interface ViewportInteractionsDeps {
  placement: PlacementTool;
  sceneManager: SceneManager;
  getMeasureTool: () => MeasureTool | null;
  setMeasureMode: (active: boolean) => void;
  switchSidebarTab: (tab: "box" | "lid" | "custom") => void;
  recomputeProposals: (autoApply: boolean) => void;
  rebuild3D: () => void;
  getCamera?: () => THREE.Camera;
  getDomElement?: () => HTMLElement;
}

export interface ViewportSurfaceHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  onLid: boolean;
}

export type HorizontalRaycaster = (e: PointerEvent, zPlane: number) => { x: number; y: number } | null;
export type EnclosureRaycaster = (e: MouseEvent) => ViewportSurfaceHit | null;
export type WallRaycaster = (e: MouseEvent, yPlane: number) => { x: number; z: number } | null;
export type SideWallRaycaster = (e: MouseEvent, xPlane: number) => { y: number; z: number } | null;

function setPointerNdc(e: MouseEvent, domElement: HTMLElement, out: THREE.Vector2): void {
  const rect = domElement.getBoundingClientRect();
  out.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  out.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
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
    getLidSwivelTransform: () => {
      if (state.model.lidClosure !== "swivel") return null;
      const lidGroup = sceneManager.getLidMesh()?.parent;
      if (!lidGroup || Math.abs(lidGroup.rotation.z) < 1e-4) return null;
      const { px, py } = getSwivelMetrics(state.model);
      return { pivotX: px, pivotY: py, angle: lidGroup.rotation.z };
    },
    setDimGuideLines: (pts) => placement.setDimGuideLines(pts),
    positionBadge: (el, pos, text, centered) => placement.positionBadge(el, pos, text, centered),
    hideGuides: () => placement.hidePlacementGuides(),
    onCommitDimension: (key, value) => {
      const patchKey =
        state.doc.pcbs.length > 0 && (key === "customWidth" || key === "customDepth")
          ? key === "customWidth"
            ? "enclosureWidth"
            : "enclosureDepth"
          : key;
      actions.dispatchProject(patchBoxConfig("Resize enclosure", { [patchKey]: value }));
      deps.recomputeProposals(true);
    },
    getLockedKeys: () => state.doc.lockedFaceDims ?? [],
    onToggleLock: (key) => {
      const cur = new Set(state.doc.lockedFaceDims ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      const next = Array.from(cur);
      actions.dispatchProject(
        patchBoxConfig("Toggle face dimension lock", { lockedFaceDims: next.length > 0 ? next : undefined }),
      );
      syncBoxInputs();
    },
  });
  deps.getCamera = () => camera;
  deps.getDomElement = () => renderer.domElement;
  controls?.addEventListener?.("change", () => {
    if (faceDims.isOnLid() && !state.showLid) {
      faceDims.clear();
      return;
    }
    faceDims.refresh();
  });
  const formatPcbBadge = (pcbId: string): string => state.doc.pcbs.find((p) => p.id === pcbId)?.name || "PCB";

  onToolChange(({ prev, next }) => {
    if (next.mode !== "idle") faceDims.clear();
    if (next.mode === "movingPcb") updateSelectionBadge(formatPcbBadge(next.pcbId), "moving");
    else if (prev.mode === "movingPcb" && next.mode === "idle") {
      updateSelectionBadge(
        state.selectedPcbId ? formatPcbBadge(state.selectedPcbId) : null,
        state.selectedPcbId ? "selected" : null,
      );
    }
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

  const raycastLidOpeningFallback = (): ViewportSurfaceHit | null => {
    if ((state.tool.mode !== "placing" && state.tool.mode !== "idle") || !state.showLid) return null;
    const lidOffset = deps.sceneManager.getLidVisualOffset();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -getLidTopWorldZ());
    const pt = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, pt)) return null;
    const inX = pt.x >= lidOffset.x && pt.x <= lidOffset.x + state.model.width;
    const inY = pt.y >= lidOffset.y && pt.y <= lidOffset.y + state.model.depth;
    return inX && inY ? { point: pt, normal: new THREE.Vector3(0, 0, 1), onLid: true } : null;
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
    if (hit?.face) {
      const worldNormal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
      return { point: hit.point, normal: worldNormal, onLid: hit.object === lidMesh };
    }
    return lidMesh ? raycastLidOpeningFallback() : null;
  };

  const findScrewAtPointer = (e: MouseEvent): { group: THREE.Object3D; spec: AssemblyScrewSpec } | null => {
    const screwsGroup = deps.sceneManager.getScrewsGroup?.();
    if (!screwsGroup || !screwsGroup.visible) return null;
    setPointerNdc(e, renderer.domElement, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(screwsGroup.children, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur && cur !== screwsGroup) {
        const spec = cur.userData.screwSpec as AssemblyScrewSpec | undefined;
        if (spec && cur.visible) return { group: cur, spec };
        cur = cur.parent;
      }
    }
    return null;
  };

  let selectedScrewGroup: THREE.Object3D | null = null;
  let savedScrewMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  let activeScrewHlMat: THREE.Material | null = null;
  const clearScrewSelection = () => {
    if (!selectedScrewGroup) return;
    for (const [mesh, mat] of savedScrewMats) mesh.material = mat;
    savedScrewMats.clear();
    activeScrewHlMat?.dispose();
    activeScrewHlMat = null;
    selectedScrewGroup = null;
  };
  const formatScrewBadge = (sp: AssemblyScrewSpec): string => {
    const key = sp.group === "lid" ? "screw.lid" : sp.group === "screen" ? "screw.screen" : "screw.pcb";
    return `${t(key)} • ${sp.size} × ${Math.round(sp.length * 10) / 10} mm`;
  };
  const selectScrew = (hit: { group: THREE.Object3D; spec: AssemblyScrewSpec }) => {
    clearScrewSelection();
    selectedScrewGroup = hit.group;
    savedScrewMats = new Map();
    const hlMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.4, roughness: 0.3 });
    activeScrewHlMat = hlMat;
    hit.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        savedScrewMats.set(o, o.material);
        o.material = hlMat;
      }
    });
    updateSelectionBadge(formatScrewBadge(hit.spec), "selected");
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

  const clearAllSelections = () => {
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.selectedPcbId = null;
    updateSelectionBadge(null, null);
    renderCustomHoles();
    renderBoxElements();
    renderPcbList();
    sceneManager.refreshPcbPreviewGroup?.();
  };

  const setEditMode3d = (active: boolean) => {
    state.editMode3d = active;
    toggleDimsBtn.classList.toggle("active", active);
    editModeBadgeEl.textContent = t("view.editModeHint");
    editModeBadgeEl.style.display = active ? "block" : "none";
    if (!active) {
      faceDims.clear();
      deps.placement.setHoverHighlight?.(null);
      clearAllSelections();
      renderer.domElement.style.cursor = "";
    }
  };
  actions.setEditMode3d = setEditMode3d;

  const handleEscapeKey = () => {
    if (selectedScrewGroup) {
      clearScrewSelection();
      updateSelectionBadge(null, null);
      return;
    }
    if (state.tool.mode !== "idle") {
      faceDims.clear();
      cancelActiveTool();
    } else if (state.editMode3d) {
      setEditMode3d(false);
    } else if (state.selectedBoxElemId || state.selectedCustomId || state.selectedPcbId) {
      faceDims.clear();
      placement.refreshCustomHighlight();
      clearAllSelections();
    } else {
      faceDims.clear();
    }
  };

  const handleDeleteKey = (e: KeyboardEvent): boolean => {
    if (state.tool.mode !== "idle") return false;
    if (state.selectedCustomId) {
      e.preventDefault();
      const id = state.selectedCustomId;
      state.selectedCustomId = null;
      actions.dispatchProject(deleteCustomFeature(id));
      deps.recomputeProposals(true);
      renderCustomHoles();
      return true;
    }
    if (state.selectedBoxElemId) {
      e.preventDefault();
      const id = state.selectedBoxElemId;
      state.selectedBoxElemId = null;
      updateSelectionBadge(null, null);
      actions.dispatchProject(removeAutoElement(id, "Delete element"));
      deps.recomputeProposals(true);
      renderBoxElements();
      return true;
    }
    return false;
  };

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return handleEscapeKey();
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
    if ((e.key === "Delete" || e.key === "Backspace") && handleDeleteKey(e)) return;
    if (e.key !== "r" && e.key !== "R") return;
    if (state.tool.mode === "movingPcb") {
      e.preventDefault();
      rotateMovingPcb();
    } else if (state.tool.mode === "placing") {
      e.preventDefault();
      placement.rotateCurrentPlacement();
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

  let maxPointerDragDist = 0;

  renderer.domElement.addEventListener("pointermove", (e) => {
    if (state.pointerDownXY) {
      const moveDist = Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]);
      if (moveDist > maxPointerDragDist) maxPointerDragDist = moveDist;
    }
    if (state.tool.mode === "movingRib") {
      return handleRibDragMove(e, raycastHorizontalPlane, raycastWallPlane, raycastSideWallPlane, deps);
    }
    if (state.tool.mode === "movingPcb" && state.tool.drag) return handlePcbDragMove(e, raycastHorizontalPlane, deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handlePointerMove(e);
    if (state.tool.mode === "placing") return handlePlacementMove(e, raycastEnclosure, deps);
    if (state.tool.mode === "idle" && !state.pointerDownXY) handleIdleMove(e);
  });
  renderer.domElement.addEventListener("pointerleave", () => {
    renderer.domElement.style.cursor = "";
    setHoveredPcb(null);
    placement.setHoverHighlight?.(null);
  });

  renderer.domElement.addEventListener("pointercancel", () => {
    state.pointerDownXY = null;
    maxPointerDragDist = 0;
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
      maxPointerDragDist = 0;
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
      if (state.tool.mode !== "idle") cancelActiveTool();
      clearAllSelections();
      if (!state.editMode3d) setEditMode3d(true);
      faceDims.showForHit(hit);
    }),
  );

  const selectPcbFromClick = (pcbId: string) => {
    faceDims.clear();
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.selectedPcbId = pcbId;
    deps.switchSidebarTab("custom");
    updateSelectionBadge(formatPcbBadge(pcbId), "selected");
    renderCustomHoles();
    renderBoxElements();
    renderPcbList();
    deps.sceneManager.refreshPcbPreviewGroup?.();
  };

  const setHoveredPcb = (pcbId: string | null) => {
    if (state.hoveredPcbId === pcbId) return;
    state.hoveredPcbId = pcbId;
    deps.sceneManager.refreshPcbPreviewGroup?.();
  };

  const handleIdleMove = (e: PointerEvent) => {
    const screw = findScrewAtPointer(e);
    if (screw) {
      setHoveredPcb(null);
      renderer.domElement.style.cursor = "pointer";
      if (!selectedScrewGroup) updateSelectionBadge(formatScrewBadge(screw.spec), "hover");
      return;
    }
    if (state.editMode3d) {
      const pcbId = findPcbAtPointer(e);
      if (pcbId) {
        setHoveredPcb(pcbId);
        renderer.domElement.style.cursor = "pointer";
        placement.setHoverHighlight?.(null);
        if (!state.selectedCustomId && !state.selectedBoxElemId && !selectedScrewGroup) {
          updateSelectionBadge(formatPcbBadge(pcbId), "hover");
        }
        return;
      }
    }
    setHoveredPcb(null);
    handleIdleHover(e, raycastEnclosure, renderer.domElement, deps);
  };

  const handleIdleOrScrewClick = (e: MouseEvent) => {
    const screw = findScrewAtPointer(e);
    if (screw) {
      clearAllSelections();
      selectScrew(screw);
      return;
    }
    clearScrewSelection();
    if (state.editMode3d) {
      const pcbId = findPcbAtPointer(e);
      if (pcbId) return selectPcbFromClick(pcbId);
    }
    handleIdleClick(e, raycastEnclosure, deps, faceDims);
  };

  renderer.domElement.addEventListener("pointerup", (e) => {
    if (state.tool.mode === "movingPcb" && state.tool.drag && e.button === 0) return handlePcbDragEnd(viewport, deps);
    if (!state.pointerDownXY || e.button !== 0) return;
    const dist = Math.max(
      maxPointerDragDist,
      Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]),
    );
    state.pointerDownXY = null;
    maxPointerDragDist = 0;
    if (dist > 8 && !(touchEditMode && (state.tool.mode === "movingRib" || state.tool.mode === "placing"))) {
      return; // User orbited the camera
    }

    if (state.tool.mode === "idle") return handleIdleOrScrewClick(e);
    if (state.tool.mode === "movingRib") return handleRibDragCommit(deps);
    if (state.tool.mode === "measuring") return void deps.getMeasureTool()?.handleClick(e);
    if (state.tool.mode === "placing") handlePlacementCommit(e, raycastEnclosure, deps);
  });
}
