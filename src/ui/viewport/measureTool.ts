import * as THREE from "three";
import { findHoveredEdge, measureDistance3D, snapPointToSegments, type Segment3D } from "../../cad/enclosure/measure";
import { enterMeasureTool, onToolChange, recordMeasurePoint, state } from "../state";
import { dimBadge1, pane3d, placeBarEl, placeBarLabelEl, placeRotateBtn, byId } from "../dom";

const toggleMeasureBtn = byId<HTMLButtonElement>("toggle-measure");
import { t } from "../i18n";
import type { ThreeViewport } from "./threeViewport";

export interface MeasureTool {
  setMeasureMode(active: boolean): void;
  onBeforeRender(): void;
  handlePointerMove(e: PointerEvent): void;
  handleClick(e: PointerEvent): void;
}

/**
 * Interactive 3D ruler tool:
 * - Free hover highlights the full collinear edge under the cursor and shows its length.
 * - Two clicks snap to vertices/edges and display the 3D distance + X/Y/Z deltas.
 */
export function createMeasureTool(
  viewport: ThreeViewport,
  positionBadge: (el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) => void,
  getSceneGroup: () => THREE.Group | null,
): MeasureTool {
  const { scene, camera, renderer } = viewport;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const measureGroup = new THREE.Group();
  measureGroup.visible = false;
  scene.add(measureGroup);

  const measureDotGeom = new THREE.SphereGeometry(0.9, 16, 16);
  const measureDotMat = new THREE.MeshBasicMaterial({ color: 0xea580c, depthTest: false });
  const measureDotA = new THREE.Mesh(measureDotGeom, measureDotMat);
  const measureDotB = new THREE.Mesh(measureDotGeom, measureDotMat);
  const measureHoverDotMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, depthTest: false });
  const measureHoverDot = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 16), measureHoverDotMat);
  measureDotA.renderOrder = 14;
  measureDotB.renderOrder = 14;
  measureHoverDot.renderOrder = 15;
  measureHoverDot.visible = false;
  scene.add(measureHoverDot);
  const measureLineGeom = new THREE.BufferGeometry();
  const measureLine = new THREE.Line(
    measureLineGeom,
    new THREE.LineBasicMaterial({ color: 0xea580c, depthTest: false }),
  );
  measureLine.renderOrder = 13;
  measureGroup.add(measureDotA, measureDotB, measureLine);

  let cachedSegmentsGroup: THREE.Group | null = null;
  let cachedSegmentsKey = "";
  let cachedSegments: Segment3D[] = [];

  function getEdgeCacheKey(): string {
    return `${state.lidViewMode}:${+state.showLid}:${+state.showPcb}:${+state.showLidScreenFrames}:${+state.showWallScreenFrames}:${+state.showButtons}:${+state.showScrews}:${+state.showInserts}:${+state.showFeet}:${+state.showDin}`;
  }

  function clearMeasureVisuals() {
    measureGroup.visible = false;
    measureHoverDot.visible = false;
    dimBadge1.style.display = "none";
    cachedSegmentsGroup = null;
    cachedSegmentsKey = "";
    cachedSegments = [];
    viewport.invalidate();
  }

  onToolChange(({ prev, next }) => {
    const active = next.mode === "measuring";
    toggleMeasureBtn.classList.toggle("active", active);
    if (active && prev.mode !== "measuring") {
      clearMeasureVisuals();
      pane3d.style.cursor = "crosshair";
      renderer.domElement.style.cursor = "";
      placeBarEl.style.display = "flex";
      placeRotateBtn.style.display = "none";
      placeBarLabelEl.textContent = t("measure.idle");
    } else if (!active && prev.mode === "measuring") {
      clearMeasureVisuals();
    }
  });

  function setMeasureMode(active: boolean) {
    enterMeasureTool(active);
  }

  function updateMeasureVisuals(a: THREE.Vector3, b: THREE.Vector3) {
    measureGroup.visible = true;
    measureDotA.visible = true;
    measureDotB.visible = true;
    measureDotA.position.copy(a);
    measureDotB.position.copy(b);
    measureLineGeom.setFromPoints([a, b]);
    const res = measureDistance3D(a, b);
    const mid = a.clone().lerp(b, 0.5);
    positionBadge(dimBadge1, mid, `${res.distance.toFixed(1)} mm`, false);
    placeBarLabelEl.textContent = t("measure.result", { dist: res.distance.toFixed(1) });
  }

  function isObjectVisible(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  function collectSceneEdgeSegments(): Segment3D[] {
    const sceneGroup = getSceneGroup();
    if (!sceneGroup) return [];
    const cacheKey = getEdgeCacheKey();
    if (cachedSegmentsGroup === sceneGroup && cachedSegmentsKey === cacheKey) {
      return cachedSegments;
    }
    sceneGroup.updateMatrixWorld(true);
    const segments: Segment3D[] = [];
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    sceneGroup.traverse((obj) => {
      if (!(obj instanceof THREE.LineSegments) || !isObjectVisible(obj)) return;
      const pos = obj.geometry.getAttribute("position");
      if (!pos) return;
      for (let i = 0; i + 1 < pos.count; i += 2) {
        va.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        vb.fromBufferAttribute(pos, i + 1).applyMatrix4(obj.matrixWorld);
        segments.push({
          a: { x: va.x, y: va.y, z: va.z },
          b: { x: vb.x, y: vb.y, z: vb.z },
        });
      }
    });
    cachedSegmentsGroup = sceneGroup;
    cachedSegmentsKey = cacheKey;
    cachedSegments = segments;
    return segments;
  }

  function raycastMeasurePoint(e: PointerEvent): {
    point: THREE.Vector3;
    rawPoint: THREE.Vector3;
    snapped: "vertex" | "edge" | "none";
    segments: Segment3D[];
  } | null {
    const sceneGroup = getSceneGroup();
    if (!sceneGroup) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster
      .intersectObjects(sceneGroup.children, true)
      .filter((h) => h.object instanceof THREE.Mesh && isObjectVisible(h.object));
    if (hits.length === 0) return null;
    const raw = hits[0].point;
    const segments = collectSceneEdgeSegments();
    const snapped = snapPointToSegments({ x: raw.x, y: raw.y, z: raw.z }, segments, 2.5);
    return {
      point: new THREE.Vector3(snapped.point.x, snapped.point.y, snapped.point.z),
      rawPoint: raw,
      snapped: snapped.snapped,
      segments,
    };
  }

  toggleMeasureBtn.addEventListener("click", () => setMeasureMode(state.tool.mode !== "measuring"));

  function onBeforeRender() {
    if (state.tool.mode === "measuring" && state.tool.ptA && state.tool.ptB) {
      const res = measureDistance3D(state.tool.ptA, state.tool.ptB);
      positionBadge(
        dimBadge1,
        state.tool.ptA.clone().lerp(state.tool.ptB, 0.5),
        `${res.distance.toFixed(1)} mm`,
        false,
      );
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (state.tool.mode !== "measuring") return;
    const { ptA, ptB } = state.tool;
    const hit = raycastMeasurePoint(e);
    if (!hit) {
      measureHoverDot.visible = false;
      if (!ptA) {
        measureGroup.visible = false;
        dimBadge1.style.display = "none";
        placeBarLabelEl.textContent = t("measure.idle");
      }
      viewport.invalidate();
      return;
    }
    // Free hover: automatically highlights the full edge under the cursor and displays its length
    if (!ptA) {
      const hovered = findHoveredEdge(hit.rawPoint, hit.segments, 2.5);
      if (hovered) {
        measureHoverDot.visible = false;
        const va = new THREE.Vector3(hovered.a.x, hovered.a.y, hovered.a.z);
        const vb = new THREE.Vector3(hovered.b.x, hovered.b.y, hovered.b.z);
        updateMeasureVisuals(va, vb);
        placeBarLabelEl.textContent = t("measure.edge", { len: hovered.length.toFixed(1) });
      } else {
        measureGroup.visible = false;
        dimBadge1.style.display = "none";
        measureHoverDot.visible = true;
        measureHoverDot.position.copy(hit.point);
        measureHoverDotMat.color.setHex(0x2563eb);
        placeBarLabelEl.textContent = t("measure.idle");
      }
      viewport.invalidate();
      return;
    }
    measureHoverDot.visible = true;
    measureHoverDot.position.copy(hit.point);
    measureHoverDotMat.color.setHex(hit.snapped === "none" ? 0x2563eb : 0xea580c);
    if (!ptB) {
      updateMeasureVisuals(ptA, hit.point);
    }
    viewport.invalidate();
  }

  function handleClick(e: PointerEvent) {
    if (state.tool.mode !== "measuring") return;
    const hit = raycastMeasurePoint(e);
    if (!hit) return;
    const recorded = recordMeasurePoint(hit.point);
    if (!recorded) return;
    if (!recorded.ptB) {
      measureGroup.visible = true;
      measureDotA.visible = true;
      measureDotB.visible = false;
      measureDotA.position.copy(recorded.ptA);
      measureLineGeom.setFromPoints([recorded.ptA, recorded.ptA]);
      dimBadge1.style.display = "none";
      placeBarLabelEl.textContent = t("measure.secondPoint");
    } else {
      updateMeasureVisuals(recorded.ptA, recorded.ptB);
    }
    viewport.invalidate();
  }

  return { setMeasureMode, onBeforeRender, handlePointerMove, handleClick };
}
