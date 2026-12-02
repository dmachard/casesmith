import * as THREE from "three";
import {
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
  featureFromSurfaceHit,
  getConsoleSlopeMetrics,
  getLidScrewPositions,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  hasLid,
  textFeatureFromSurfaceHit,
  type BoxAutoElement,
  type EnclosureFeature,
} from "./cad/enclosure";
import { layoutStrokeText, measureStrokeText } from "./cad/strokeFont";
import {
  buildEnclosureConfig,
  clampPcbPosition,
  
  
  type EnclosureProposal,
  
} from "./cad/pcbLayout";
import { serializeProject, type ProjectFileData, type SavedCustomItem, type SavedPcb3dSource } from "./cad/project";
import { computeEdgeDistances } from "./cad/measure";
import { nextUniqueId } from "./cad/photoPcb";
import {
  buildPcb3dFromText,
  disposeSceneObject,
  downloadBlob,
  makePhotoPcbGroup,
  meshDataToThreeGroup,
} from "./ui/sceneHelpers";
import { createThreeViewport } from "./ui/threeViewport";
import { initImportModal } from "./ui/importModal";
import { initProjectIo, nextPaint } from "./ui/projectIo";
import { applyI18n, onLangChange, t } from "./ui/i18n";
import { hasActiveEnclosure, state, type PlacingItem } from "./ui/state";
import {
  pane3d,
  sidebarEl,
  sidebarTabBtns,
  viewBarEl,
  status3d,
  metricsEl,
  boxSection,
  exportSection,
  exportBoxBtn,
  exportLidBtn,
  exportDinBtn,
  customHoleBtn,
  customDiamRow,
  customDiamInput,
  customRectBtn,
  customRectRow,
  customRectW,
  customRectH,
  customTextBtn,
  customTextRow,
  customTextInput,
  customTextAlignBtns,
  customTextSize,
  placeHintEl,
  placeBarEl,
  placeBarLabelEl,
  placeRotateBtn,
  placeCancelBtn,
  dimBadge1,
  dimBadge2,
  quickLidBtn,
  quickPcbBtn,
  toggleExplodedBtn,
} from "./ui/dom";
import { renderBoxElements, getRibMoveAxis, getAutoPortFeatures, startEditingAutoPort, initElementsPanel } from "./ui/elementsPanel";
import { renderCustomHoles, initCustomPanel } from "./ui/customPanel";
import { registerActions } from "./ui/actions";
import { renderConfigSelectors, syncBoxInputs, getAllowedLids, initBoxConfigPanel } from "./ui/boxConfigPanel";
import { createMeasureTool, type MeasureTool } from "./ui/measureTool";
import { createCadWorkerClient } from "./ui/cadWorkerClient";
import { renderPcbList, setMovingPcb, rotateMovingPcb } from "./ui/pcbPanel";

registerActions({
  rebuild3D,
  recomputeProposals,
  renderConfigSelectors,
  syncBoxInputs,
  setPlacingHole,
  startEditingItem,
  setMovingRib,
  refreshCustomHighlight,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  hidePlacementGuides,
  refreshPcbPreviewGroup,
  setOrbitEnabled: (enabled) => { controls.enabled = enabled; },
  setCanvasCursor: (cursor) => { renderer.domElement.style.cursor = cursor; },
});
function switchSidebarTab(tab: "circuits" | "box" | "lid" | "custom") {
  for (const btn of sidebarTabBtns) {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  }
  for (const name of ["circuits", "box", "lid", "custom"] as const) {
    document.getElementById(`tab-pane-${name}`)?.classList.toggle("active", name === tab);
  }
}
for (const btn of sidebarTabBtns) {
  btn.addEventListener("click", () => {
    const t = btn.dataset.tab;
    if (t === "circuits" || t === "box" || t === "lid" || t === "custom") switchSidebarTab(t);
  });
}

// Three.js scene (viewport, lights, grid, theme, animation loop)
let measureTool: MeasureTool | null = null;
const viewport = createThreeViewport(pane3d, () => {
  measureTool?.onBeforeRender();
});
const { scene, camera, renderer, controls, resize: resize3D } = viewport;
measureTool = createMeasureTool(viewport, positionBadge);
const setMeasureMode = (active: boolean) => measureTool?.setMeasureMode(active);

function applyProposal(prop: EnclosureProposal) {
  const prevVent = state.model.ventilation;
  const prevTabs = state.model.mountingTabs;
  state.activePlacements = prop.placements;
  state.model = structuredClone(prop.model);
  state.model.ventilation = prevVent;
  state.model.mountingTabs = prevTabs;
  // Apply manual deletions and moves made on auto ports, ribs, and vents
  state.model.excludedElementIds = state.suppressedAutoIds.size > 0 ? Array.from(state.suppressedAutoIds) : undefined;
  state.model.elementPositionOverrides =
    state.autoRibPosOverrides.size > 0 ? Object.fromEntries(state.autoRibPosOverrides.entries()) : undefined;
  state.model.features = state.model.features
    .filter((f) => !state.suppressedAutoIds.has(f.id))
    .map((f) => state.autoFeatureOverrides.get(f.id) ?? f);
  if (state.customHoles.length > 0) {
    state.model.features = [...state.model.features, ...state.customHoles.map((h) => h.feature)];
  }
  syncBoxInputs();
  renderConfigSelectors();
  renderBoxElements();
  rebuild3D();
}

function recomputeProposals(autoApply: boolean) {
  renderPcbList();
  renderConfigSelectors();
  if (state.pcbs.length === 0) {
    state.activePlacements = [];
    state.loadedPcb3dMap.clear();
    state.loadedPcb3dSources.clear();
    state.hasImportedEasyEda = false;
  }
  if (hasActiveEnclosure() && autoApply) {
    const allowed = getAllowedLids(state.boxForm);
    if (!allowed.includes(state.lidStyle)) state.lidStyle = allowed[0];
    applyProposal(
      buildEnclosureConfig(
        state.pcbs,
        state.boxForm,
        state.multiLayout,
        state.lidStyle,
        { size: state.screwSize, count: state.screwCount },
        {
          wall: state.wallThickness,
          lid: state.lidThickness,
          reinforced: state.reinforced,
          slideLockScrew: state.slideLockScrew,
          cornerStyle: state.cornerStyle,
          cornerSize: state.cornerSize,
          customWidth: state.pcbs.length === 0 ? state.customWidth : undefined,
          customDepth: state.pcbs.length === 0 ? state.customDepth : undefined,
          customHeight: state.customHeight,
          keyholeMounts: state.keyholeMounts,
          gasketGroove: state.gasketGroove,
        }
      )
    );
  } else if (!hasActiveEnclosure()) {
    rebuild3D();
  }
}

// --- 3D Rendering (CSG computation offloaded to a Web Worker) ---
const cadWorker = createCadWorkerClient({
  onBuilt: ({ box, lid, din, totalVol, elapsedMs }) => {
    applyBuiltScene(box, lid, din, totalVol, elapsedMs);
  },
  onError: (msg) => {
    status3d.textContent = t("status.error3d", { msg });
  },
});

function refreshPcbPreviewGroup() {
  if (!state.sceneGroup) return;
  if (state.pcbGroupObj) {
    state.sceneGroup.remove(state.pcbGroupObj);
    disposeSceneObject(state.pcbGroupObj);
    state.pcbGroupObj = null;
  }
  state.pcbVisualGroups.clear();
  if (state.activePlacements.length === 0) return;

  const pcbRoot = new THREE.Group();
  pcbRoot.visible = state.showPcb;
  state.pcbGroupObj = pcbRoot;
  const firstStandoff = state.model.features.find((f) => f.kind === "standoff");
  const standoffH = firstStandoff && firstStandoff.kind === "standoff" ? firstStandoff.height : 4;
  const pcbZ = (state.model.hollow ? state.model.floorThickness : state.model.height) + standoffH;
  const pcbThick = 1.6;
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x164273, roughness: 0.45, metalness: 0.1 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b223d });

  for (const pl of state.activePlacements) {
    const perPcbGroup = new THREE.Group();
    state.pcbVisualGroups.set(pl.pcbId, perPcbGroup);
    pcbRoot.add(perPcbGroup);

    const zBase = pl.z ?? pcbZ;
    const spec = state.pcbs.find((p) => p.id === pl.pcbId);
    const rotDeg = ((spec?.rotationDeg ?? 0) % 360 + 360) % 360;
    const mesh3d = state.loadedPcb3dMap.get(pl.pcbId);
    if (mesh3d || spec?.photoDataUrl) {
      const origW = rotDeg === 90 || rotDeg === 270 ? pl.depth : pl.width;
      const origD = rotDeg === 90 || rotDeg === 270 ? pl.width : pl.depth;
      const innerClone = mesh3d
        ? mesh3d.group.clone(true)
        : makePhotoPcbGroup(spec!, origW, origD, rotDeg, pcbMat, edgeMat);
      const rotWrapper = new THREE.Group();
      if (mesh3d && !mesh3d.alignedToJson) {
        innerClone.position.set((origW - mesh3d.info.widthMm) / 2, (origD - mesh3d.info.depthMm) / 2, 0);
      }
      if (mesh3d && spec?.flippedFace) {
        innerClone.scale.x = -1;
        innerClone.position.x = origW - innerClone.position.x;
      }
      if (rotDeg === 90) {
        innerClone.rotation.z = Math.PI / 2;
        innerClone.position.x += origD;
      } else if (rotDeg === 180) {
        innerClone.rotation.z = Math.PI;
        innerClone.position.x += origW;
        innerClone.position.y += origD;
      } else if (rotDeg === 270) {
        innerClone.rotation.z = -Math.PI / 2;
        innerClone.position.y += origW;
      }
      rotWrapper.add(innerClone);

      if (pl.cylinderVertical) {
        if (pl.flipped) {
          rotWrapper.rotation.y = Math.PI / 2;
          rotWrapper.position.set(pl.x, pl.y, zBase + pl.width);
        } else {
          rotWrapper.rotation.y = -Math.PI / 2;
          rotWrapper.position.set(pl.x, pl.y, zBase);
        }
      } else if (pl.vertical) {
        if (pl.flipped) {
          rotWrapper.rotation.x = -Math.PI / 2;
          rotWrapper.position.set(pl.x, pl.y, zBase + pl.depth);
        } else {
          rotWrapper.rotation.x = Math.PI / 2;
          rotWrapper.position.set(pl.x, pl.y, zBase);
        }
      } else {
        rotWrapper.position.set(pl.x, pl.y, zBase);
      }
      perPcbGroup.add(rotWrapper);
    } else if (pl.cylinderVertical) {
      const pcbGeom = new THREE.BoxGeometry(pcbThick, pl.depth, pl.width);
      const pcbMesh = new THREE.Mesh(pcbGeom, pcbMat);
      const cx = pl.flipped ? pl.x + pcbThick / 2 : pl.x - pcbThick / 2;
      pcbMesh.position.set(cx, pl.y + pl.depth / 2, zBase + pl.width / 2);
      perPcbGroup.add(pcbMesh);
      const pcbEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pcbGeom), edgeMat);
      pcbEdges.position.copy(pcbMesh.position);
      perPcbGroup.add(pcbEdges);
    } else if (pl.vertical) {
      const pcbGeom = new THREE.BoxGeometry(pl.width, pcbThick, pl.depth);
      const pcbMesh = new THREE.Mesh(pcbGeom, pcbMat);
      const cy = pl.flipped ? pl.y + pcbThick / 2 : pl.y - pcbThick / 2;
      pcbMesh.position.set(pl.x + pl.width / 2, cy, zBase + pl.depth / 2);
      perPcbGroup.add(pcbMesh);
      const pcbEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pcbGeom), edgeMat);
      pcbEdges.position.copy(pcbMesh.position);
      perPcbGroup.add(pcbEdges);
    } else {
      const pcbGeom = new THREE.BoxGeometry(pl.width, pl.depth, pcbThick);
      const pcbMesh = new THREE.Mesh(pcbGeom, pcbMat);
      pcbMesh.position.set(pl.x + pl.width / 2, pl.y + pl.depth / 2, zBase + pcbThick / 2);
      perPcbGroup.add(pcbMesh);
      const pcbEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pcbGeom), edgeMat);
      pcbEdges.position.copy(pcbMesh.position);
      perPcbGroup.add(pcbEdges);
    }

    if (state.selectedPcbId && pl.pcbId === state.selectedPcbId) {
      const pad = 0.8;
      const hMm = Math.max(pcbThick, spec?.height ?? 4);
      let bx: number, by: number, bz: number, cx: number, cy: number, cz: number;
      if (pl.cylinderVertical) {
        bx = hMm;
        by = pl.depth;
        bz = pl.width;
        cx = pl.flipped ? pl.x + bx / 2 : pl.x - bx / 2;
        cy = pl.y + pl.depth / 2;
        cz = zBase + pl.width / 2;
      } else if (pl.vertical) {
        bx = pl.width;
        by = hMm;
        bz = pl.depth;
        cx = pl.x + pl.width / 2;
        cy = pl.flipped ? pl.y + by / 2 : pl.y - by / 2;
        cz = zBase + pl.depth / 2;
      } else {
        bx = pl.width;
        by = pl.depth;
        bz = hMm;
        cx = pl.x + pl.width / 2;
        cy = pl.y + pl.depth / 2;
        cz = zBase + bz / 2;
      }
      const isMoveTarget = state.movingPcbId === pl.pcbId;
      const hlFillColor = isMoveTarget ? 0x22c55e : 0xf97316;
      const hlEdgeColor = isMoveTarget ? 0x4ade80 : 0xfacc15;
      const hlGeom = new THREE.BoxGeometry(bx + pad, by + pad, bz + pad);
      const hlMesh = new THREE.Mesh(
        hlGeom,
        new THREE.MeshBasicMaterial({ color: hlFillColor, transparent: true, opacity: 0.28, depthWrite: false })
      );
      hlMesh.position.set(cx, cy, cz);
      hlMesh.renderOrder = 9;
      perPcbGroup.add(hlMesh);

      const hlWire = new THREE.LineSegments(
        new THREE.EdgesGeometry(hlGeom),
        new THREE.LineBasicMaterial({ color: hlEdgeColor, depthTest: false })
      );
      hlWire.position.set(cx, cy, cz);
      hlWire.renderOrder = 10;
      perPcbGroup.add(hlWire);
    }
  }
  state.sceneGroup.add(pcbRoot);
  renderer.shadowMap.needsUpdate = true;
}

function applyBuiltScene(
  boxMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array },
  lidMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
  dinMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
  totalVol: number,
  elapsedMs: number
) {
  if (state.sceneGroup) {
    scene.remove(state.sceneGroup);
    disposeSceneObject(state.sceneGroup);
  }

  const root = new THREE.Group();
  const boxGroup = meshDataToThreeGroup(boxMeshData, state.boxColor, 1);
  state.boxMeshObj = (boxGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
  state.lidMeshObj = null;
  state.lidGroupObj = null;
  state.dinGroupObj = null;
  state.lidGuidesGroupObj = null;
  state.pcbGroupObj = null;
  state.lidVisualOffset = { x: 0, y: 0 };
  root.add(boxGroup);

  const lidAvailable = Boolean(lidMeshData);
  if (lidMeshData) {
    const lidGroup = meshDataToThreeGroup(lidMeshData, state.lidColor, state.lidExploded ? 0.72 : 1);
    state.lidGroupObj = lidGroup;
    state.lidMeshObj = (lidGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
    root.add(lidGroup);

    if (state.model.lidClosure === "screws") {
      const lift = 15;
      const guidesGroup = new THREE.Group();
      const dashMat = new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 2, gapSize: 1.5 });
      for (const [sx, sy] of getLidScrewPositions(state.model)) {
        const lineGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx, sy, state.model.height),
          new THREE.Vector3(sx, sy, state.model.height + lift),
        ]);
        const line = new THREE.Line(lineGeom, dashMat);
        line.computeLineDistances();
        guidesGroup.add(line);
      }
      state.lidGuidesGroupObj = guidesGroup;
      root.add(guidesGroup);
    }
    syncLidDisplay();
  }

  if (dinMeshData) {
    const dinGroup = meshDataToThreeGroup(dinMeshData, 0x334155, 1);
    const dinPivot = new THREE.Group();
    // Align the clip (exported flat on its side in STL) underneath the enclosure in the 3D preview
    dinGroup.rotation.x = -Math.PI / 2;
    dinPivot.add(dinGroup);
    dinPivot.rotation.z = Math.PI / 2;
    dinPivot.position.set(state.model.width / 2 + 10, state.model.depth / 2, state.lidExploded ? -12 : 0);
    state.dinGroupObj = dinPivot;
    root.add(dinPivot);
  }

  scene.add(root);
  state.sceneGroup = root;
  refreshPcbPreviewGroup();
  renderer.shadowMap.needsUpdate = true;
  controls.target.set(state.model.width / 2, state.model.depth / 2, state.model.height / 2);

  const gramsPLA = (totalVol * 0.00124).toFixed(1);
  metricsEl.textContent = `${(totalVol / 1000).toFixed(1)} cm³ (~${gramsPLA} g PLA)`;
  status3d.textContent = `${state.model.width}×${state.model.depth}×${state.model.height} mm (${elapsedMs.toFixed(0)} ms)`;
  exportBoxBtn.disabled = false;
  exportLidBtn.disabled = !lidAvailable;
  exportDinBtn.style.display = dinMeshData ? "block" : "none";
}

function rebuild3D() {
  const hasBox = hasActiveEnclosure();
  const sidebarChanged = (sidebarEl.style.display === "none") === hasBox;
  sidebarEl.style.display = hasBox ? "flex" : "none";
  viewBarEl.style.display = hasBox ? "flex" : "none";
  quickPcbBtn.style.display = state.pcbs.length > 0 ? "inline-flex" : "none";
  boxSection.style.display = hasBox ? "flex" : "none";
  exportSection.style.display = hasBox ? "flex" : "none";
  projectIo?.setSaveEnabled(hasBox);
  if (sidebarChanged) resize3D();
  if (!hasBox) {
    if (state.sceneGroup) {
      scene.remove(state.sceneGroup);
      disposeSceneObject(state.sceneGroup);
      state.sceneGroup = null;
    }
    cadWorker.clear();
    metricsEl.textContent = t("status.noCircuit");
    status3d.textContent = t("status.importStart");
    exportBoxBtn.disabled = true;
    exportLidBtn.disabled = true;
    exportDinBtn.style.display = "none";
    return;
  }

  status3d.textContent = t("status.computing3d");
  cadWorker.requestBuild(state.model, state.lidThickness);
}
initBoxConfigPanel();

// --- Interactive 3D placement of cutouts / antennas ---
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const ghostGroup = new THREE.Group();
ghostGroup.visible = false;
scene.add(ghostGroup);

const dimLinesMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
const dimLinesGeom = new THREE.BufferGeometry();
const dimLines = new THREE.LineSegments(dimLinesGeom, dimLinesMat);
dimLines.visible = false;
dimLines.renderOrder = 13;
scene.add(dimLines);

function hidePlacementGuides() {
  ghostGroup.visible = false;
  dimLines.visible = false;
  dimBadge1.style.display = "none";
  dimBadge2.style.display = "none";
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
  const localPt = onLid
    ? { x: point.x - state.lidVisualOffset.x, y: point.y - state.lidVisualOffset.y, z: point.z }
    : { x: point.x, y: point.y, z: point.z };
  const dims = computeEdgeDistances(localPt, normal, onLid, state.model);

  let e1: THREE.Vector3;
  let e2: THREE.Vector3;
  if (dims.plane === "lid") {
    e1 = new THREE.Vector3(dims.axis1.edgeCoord + state.lidVisualOffset.x, p.y, p.z);
    e2 = new THREE.Vector3(p.x, dims.axis2.edgeCoord + state.lidVisualOffset.y, p.z);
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

// 3D Ruler / Measurement tool: delegated to src/ui/measureTool.ts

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
      })
    );
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(planeGeom),
      new THREE.LineBasicMaterial({ color: isText ? 0xfbbf24 : 0x2563eb, depthTest: false })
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
          strokeMat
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
      new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthTest: false })
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(rad, rad + 0.65, 32),
      new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, depthTest: false })
    );
    fill.renderOrder = 10;
    ring.renderOrder = 11;
    ghostGroup.add(fill, ring);
  }
}

function rotateCurrentPlacement() {
  if (!state.placingHole) return;
  if (state.placingHole.kind === "hole" && (state.placingHole.shape === "rect" || state.placingHole.shape === "slot")) {
    setPlacingHole({ ...state.placingHole, width: state.placingHole.height, height: state.placingHole.width });
  } else if (state.placingHole.kind === "text") {
    const nextRot = (state.placingHole.rotation + 90) % 360;
    setPlacingHole({ ...state.placingHole, width: state.placingHole.height, height: state.placingHole.width, rotation: nextRot });
  }
}

function setPlacingHole(next: PlacingItem | null, restoreBackupOnCancel = true) {
  if (next && state.measureActive) setMeasureMode(false);
  if (!next && restoreBackupOnCancel && state.editingAutoPortBackup) {
    state.model.features.push(state.editingAutoPortBackup);
    state.editingAutoPortBackup = null;
    renderBoxElements();
    rebuild3D();
  }
  if (!next && restoreBackupOnCancel && state.editingBackup) {
    // Cancelling an edit -> restore original item in place
    state.customHoles.push(state.editingBackup);
    state.model.features.push(state.editingBackup.feature);
    state.editingBackup = null;
    renderCustomHoles();
    rebuild3D();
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
  state.customHoles = state.customHoles.filter((h) => h.id !== item.id);
  state.model.features = state.model.features.filter((f) => f.id !== item.id);
  renderCustomHoles();
  rebuild3D();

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

const customHighlightGroup = new THREE.Group();
scene.add(customHighlightGroup);

function getLidTopWorldZ(): number {
  const lidT = state.model.lidThickness ?? state.lidThickness;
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
  if (f.kind === "lid-cutout") {
    return {
      center: new THREE.Vector3(f.x + state.lidVisualOffset.x, f.y + state.lidVisualOffset.y, getLidTopWorldZ()),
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
        center: new THREE.Vector3(f.u + state.lidVisualOffset.x, f.v + state.lidVisualOffset.y, getLidTopWorldZ()),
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
    if (state.measureActive) setMeasureMode(false);
    if (state.placingHole) setPlacingHole(null);
    if (state.movingPcbId) setMovingPcb(null);
    const axis = getRibMoveAxis(el.id);
    state.movingRib = { id: el.id, axis, el, curX: el.box.cx, curY: el.box.cy };
    state.selectedCustomId = null;
    state.selectedBoxElemId = el.id;
    placeBarEl.style.display = "flex";
    placeRotateBtn.style.display = "none";
    placeBarLabelEl.textContent = t("status.placeElement", { name: el.label });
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
    const pad = 0.8;
    const boxGeom = new THREE.BoxGeometry(w + pad, d + pad, h + pad);
    const fill = new THREE.Mesh(
      boxGeom,
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.36, depthWrite: false, depthTest: false })
    );
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(boxGeom),
      new THREE.LineBasicMaterial({ color: 0x4ade80, depthTest: false })
    );
    const basePx = state.movingRib.axis === "y" ? cx : state.movingRib.curX;
    const basePy = state.movingRib.axis === "x" ? cy : state.movingRib.curY;
    const px = state.movingRib.el.onLid ? basePx + state.lidVisualOffset.x : basePx;
    const py = state.movingRib.el.onLid ? basePy + state.lidVisualOffset.y : basePy;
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
      const pad = 0.8;
      const boxGeom = new THREE.BoxGeometry(w + pad, d + pad, h + pad);
      const fill = new THREE.Mesh(
        boxGeom,
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.34, depthWrite: false, depthTest: false })
      );
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeom),
        new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false })
      );
      const posX = autoEl.onLid ? cx + state.lidVisualOffset.x : cx;
      const posY = autoEl.onLid ? cy + state.lidVisualOffset.y : cy;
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
    targetFeature = state.customHoles.find((h) => h.id === state.selectedCustomId)?.feature;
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
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, depthTest: false })
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 1.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, depthTest: false })
    );
    fill.renderOrder = 11;
    ring.renderOrder = 12;
    holder.add(fill, ring);
  } else {
    const geom = new THREE.PlaneGeometry(box.w + pad, box.h + pad);
    const fill = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, depthTest: false })
    );
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false })
    );
    const outerBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(box.w + pad + 1.2, box.h + pad + 1.2)),
      new THREE.LineBasicMaterial({ color: 0xf97316, depthTest: false })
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
initElementsPanel();
initCustomPanel();

placeRotateBtn.addEventListener("click", () => {
  if (state.movingPcbId) rotateMovingPcb();
  else rotateCurrentPlacement();
});
placeCancelBtn.addEventListener("click", () => {
  if (state.movingRib) setMovingRib(null);
  else if (state.movingPcbId) setMovingPcb(null);
  else if (state.measureActive) setMeasureMode(false);
  else setPlacingHole(null);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (state.movingRib) setMovingRib(null);
    if (state.movingPcbId) setMovingPcb(null);
    if (state.measureActive) setMeasureMode(false);
    if (state.placingHole) setPlacingHole(null);
    return;
  }
  if (!state.placingHole && !state.movingPcbId) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  if (e.key === "r" || e.key === "R") {
    e.preventDefault();
    if (state.movingPcbId) rotateMovingPcb();
    else rotateCurrentPlacement();
  }
});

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
  if (state.boxMeshObj) targets.push(state.boxMeshObj);
  if (state.lidMeshObj && state.showLid) targets.push(state.lidMeshObj);
  if (targets.length === 0) return null;

  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(targets, false);
  const hit = hits[0];
  if (!hit?.face) return null;
  const onLid = hit.object === state.lidMeshObj;
  const worldNormal = hit.face.normal
    .clone()
    .transformDirection(hit.object.matrixWorld)
    .normalize();
  return { point: hit.point, normal: worldNormal, onLid };
}
renderer.domElement.addEventListener("pointermove", (e) => {
  if (state.movingRib) {
    const { cx, cy, z0, h } = state.movingRib.el.box;
    const isLid = Boolean(state.movingRib.el.onLid);
    const zPlane = isLid ? getLidTopWorldZ() : z0 + h / 2;
    const hit = raycastHorizontalPlane(e, zPlane);
    if (hit) {
      const wall = state.model.wallThickness;
      const rawX = isLid ? hit.x - state.lidVisualOffset.x : hit.x;
      const rawY = isLid ? hit.y - state.lidVisualOffset.y : hit.y;
      const minX = wall + 4;
      const maxX = Math.max(minX, state.model.width - wall - 4);
      const minY = wall + 4;
      const maxY = Math.max(minY, state.model.depth - wall - 4);
      const clampedX = Math.round(Math.max(minX, Math.min(maxX, rawX)) * 10) / 10;
      const clampedY = Math.round(Math.max(minY, Math.min(maxY, rawY)) * 10) / 10;
      if (state.movingRib.axis === "xy") {
        state.movingRib.curX = clampedX;
        state.movingRib.curY = clampedY;
        refreshCustomHighlight();
        const wx = isLid ? clampedX + state.lidVisualOffset.x : clampedX;
        const wy = isLid ? clampedY + state.lidVisualOffset.y : clampedY;
        const dx1 = clampedX - wall;
        const dx2 = state.model.width - wall - clampedX;
        const nearX = (dx1 <= dx2 ? wall : state.model.width - wall) + (isLid ? state.lidVisualOffset.x : 0);
        const dy1 = clampedY - wall;
        const dy2 = state.model.depth - wall - clampedY;
        const nearY = (dy1 <= dy2 ? wall : state.model.depth - wall) + (isLid ? state.lidVisualOffset.y : 0);
        const zGuide = zPlane + 0.5;
        const pA = new THREE.Vector3(wx, wy, zGuide);
        const pBX = new THREE.Vector3(nearX, wy, zGuide);
        const pBY = new THREE.Vector3(wx, nearY, zGuide);
        dimLinesGeom.setFromPoints([pA, pBX, pA, pBY]);
        dimLines.visible = true;
        positionBadge(dimBadge1, pA.clone().lerp(pBX, 0.5), `${Math.min(dx1, dx2).toFixed(1)} mm`, false);
        positionBadge(dimBadge2, pA.clone().lerp(pBY, 0.5), `${Math.min(dy1, dy2).toFixed(1)} mm`, false);
        placeBarLabelEl.textContent = `${state.movingRib.el.label} : X=${clampedX.toFixed(1)}, Y=${clampedY.toFixed(1)} mm • Clic pour poser`;
      } else {
        const isX = state.movingRib.axis === "x";
        const pos = isX ? clampedX : clampedY;
        if (isX) state.movingRib.curX = pos;
        else state.movingRib.curY = pos;
        refreshCustomHighlight();
        const d1 = pos - wall;
        const d2 = (isX ? state.model.width : state.model.depth) - wall - pos;
        const nearWallCoord = d1 <= d2 ? wall : (isX ? state.model.width : state.model.depth) - wall;
        const offX = isLid ? state.lidVisualOffset.x : 0;
        const offY = isLid ? state.lidVisualOffset.y : 0;
        const zGuide = isLid ? zPlane + 0.5 : z0 + h + 0.5;
        const pA = new THREE.Vector3((isX ? pos : cx) + offX, (isX ? cy : pos) + offY, zGuide);
        const pB = new THREE.Vector3((isX ? nearWallCoord : cx) + offX, (isX ? cy : nearWallCoord) + offY, zGuide);
        dimLinesGeom.setFromPoints([pA, pB]);
        dimLines.visible = true;
        positionBadge(dimBadge1, pA.clone().lerp(pB, 0.5), `${Math.min(d1, d2).toFixed(1)} mm`, false);
        dimBadge2.style.display = "none";
        placeBarLabelEl.textContent = `${state.movingRib.el.label} : ${state.movingRib.axis.toUpperCase()} = ${pos.toFixed(1)} mm • Clic pour poser`;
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
        { x: state.pcbDrag.startPlX + state.pcbDrag.curDx, y: state.pcbDrag.startPlY + state.pcbDrag.curDy }
      );
      state.pcbDrag.curDx = clamped.x - state.pcbDrag.startPlX;
      state.pcbDrag.curDy = clamped.y - state.pcbDrag.startPlY;
      state.pcbVisualGroups.get(state.pcbDrag.pcbId)?.position.set(state.pcbDrag.curDx, state.pcbDrag.curDy, 0);
      updatePcbDragDimensions(clamped.x, clamped.y, pl.width, pl.depth, state.pcbDrag.zPlane + 1.8);
      placeBarLabelEl.textContent = `Position : X ${clamped.x.toFixed(1)} • Y ${clamped.y.toFixed(1)} mm`;
    }
    return;
  }
  if (state.measureActive) {
    measureTool?.handlePointerMove(e);
    return;
  }
  if (!state.placingHole) return;
  const res = raycastEnclosure(e);
  if (!res) {
    hidePlacementGuides();
    return;
  }
  ghostGroup.visible = true;
  ghostGroup.position.copy(res.point).addScaledVector(res.normal, 0.25);
  // Align ghost top with +Z on the 4 vertical walls (and +Y on the lid) to match the 3D engraving exactly
  if (Math.abs(res.normal.z) > 0.9) ghostGroup.up.set(0, 1, 0);
  else ghostGroup.up.set(0, 0, 1);
  ghostGroup.lookAt(res.point.clone().add(res.normal));
  updatePlacementDimensions(res.point, res.normal, res.onLid);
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
        updatePcbDragDimensions(pl.x, pl.y, pl.width, pl.depth, zPlane + 1.8);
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
  if (state.customHoles.length > 0) {
    const hit = raycastEnclosure(e);
    if (hit) {
      let bestItem: SavedCustomItem | null = null;
      let bestDist = Infinity;
      for (const item of state.customHoles) {
        const box = getCustomFeatureBox3D(item.feature);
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
        switchSidebarTab("custom");
        state.selectedBoxElemId = null;
        state.selectedCustomId = bestItem.id;
        startEditingItem(bestItem);
        return;
      }

      // 1b. Double-click on an auto enclosure port -> select and start 3D move
      let bestAuto: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }> | null = null;
      let bestAutoDist = Infinity;
      for (const f of getAutoPortFeatures()) {
        const box = getCustomFeatureBox3D(f);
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
        switchSidebarTab("box");
        state.selectedCustomId = null;
        state.selectedBoxElemId = bestAuto.id;
        startEditingAutoPort(bestAuto);
        return;
      }
    }
  }

  // 2. Double-click on a PCB -> select and start 3D move
  if (!state.showPcb || state.boxForm === "tower") return;
  if (state.pcbVisualGroups.size === 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const groups = Array.from(state.pcbVisualGroups.values());
  const hits = raycaster.intersectObjects(groups, true);
  for (const hit of hits) {
    let cur: THREE.Object3D | null = hit.object;
    while (cur) {
      for (const [id, grp] of state.pcbVisualGroups.entries()) {
        if (cur === grp) {
          switchSidebarTab("circuits");
          setMovingPcb(state.movingPcbId === id ? null : id);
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
    hidePlacementGuides();
    if (Math.hypot(curDx, curDy) >= 0.2) {
      const r1 = (v: number) => Math.round(v * 10) / 10;
      const nextPos = { x: r1(startPlX + curDx), y: r1(startPlY + curDy) };
      state.pcbs = state.pcbs.map((p) => (p.id === pcbId ? { ...p, manualPos: nextPos } : p));
      recomputeProposals(true);
    } else {
      state.pcbVisualGroups.get(pcbId)?.position.set(0, 0, 0);
    }
    return;
  }
  if (!state.pointerDownXY || e.button !== 0) return;
  const dist = Math.hypot(e.clientX - state.pointerDownXY[0], e.clientY - state.pointerDownXY[1]);
  state.pointerDownXY = null;
  if (dist > 5) return; // User orbited the camera

  if (state.movingRib) {
    const id = state.movingRib.id;
    if (state.movingRib.axis === "xy") {
      state.autoRibPosOverrides.set(`${id}_x`, state.movingRib.curX);
      state.autoRibPosOverrides.set(`${id}_y`, state.movingRib.curY);
    } else {
      state.autoRibPosOverrides.set(id, state.movingRib.axis === "x" ? state.movingRib.curX : state.movingRib.curY);
    }
    state.model.elementPositionOverrides = Object.fromEntries(state.autoRibPosOverrides.entries());
    setMovingRib(null);
    state.selectedBoxElemId = id;
    renderBoxElements();
    rebuild3D();
    return;
  }

  if (state.measureActive) {
    measureTool?.handleClick(e);
    return;
  }

  if (!state.placingHole) return;

  const res = raycastEnclosure(e);
  if (!res) return;

  const id = `user_hole_${++state.customHoleSeq}`;
  const hitX = res.onLid ? res.point.x - state.lidVisualOffset.x : res.point.x;
  const hitY = res.onLid ? res.point.y - state.lidVisualOffset.y : res.point.y;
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
      state.placingHole.align
    );
    const rotSuffix = state.placingHole.rotation ? ` • ${state.placingHole.rotation}°` : "";
    const shortLabel = state.placingHole.text.replace(/\s+/g, " ").toUpperCase();
    state.customHoles.push({
      id,
      label: `"${shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel}"`,
      sizeText: `${state.placingHole.fontSize} mm${rotSuffix}`,
      faceLabel: created.faceLabel,
      feature: created.feature,
    });
    state.model.features.push(created.feature);
  } else if (state.editingAutoPortBackup) {
    const autoId = state.editingAutoPortBackup.id;
    const created = featureFromSurfaceHit(autoId, state.placingHole.width, hitData, state.model, state.placingHole.height, state.placingHole.shape);
    state.autoFeatureOverrides.set(autoId, created.feature);
    state.model.features.push(created.feature);
    state.editingAutoPortBackup = null;
    state.selectedBoxElemId = autoId;
    renderBoxElements();
    setPlacingHole(null, false);
    rebuild3D();
    return;
  } else {
    const created = featureFromSurfaceHit(id, state.placingHole.width, hitData, state.model, state.placingHole.height, state.placingHole.shape);
    const sizeText =
      state.placingHole.shape === "rect" || state.placingHole.shape === "slot"
        ? `${state.placingHole.width}×${state.placingHole.height} mm`
        : `Ø${state.placingHole.width} mm`;
    state.customHoles.push({
      id,
      label: state.placingHole.label,
      sizeText,
      faceLabel: created.faceLabel,
      feature: created.feature,
    });
    state.model.features.push(created.feature);
  }
  state.editingBackup = null;
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  setPlacingHole(null, false);
  renderCustomHoles();
  rebuild3D();
});
function syncLidDisplay() {
  if (!state.lidGroupObj) return;
  const lidT = state.model.lidThickness ?? state.lidThickness;
  state.lidGroupObj.visible = state.showLid;
  state.lidGroupObj.position.set(0, 0, 0);
  state.lidGroupObj.rotation.set(0, 0, 0);
  state.lidVisualOffset = { x: 0, y: 0 };

  const slope = getConsoleSlopeMetrics(state.model);
  if (slope.angleDeg > 0.1) {
    const rad = (slope.angleDeg * Math.PI) / 180;
    state.lidGroupObj.rotation.x = Math.PI + rad;
    state.lidGroupObj.position.y = state.model.depth - lidT * Math.sin(rad);
    state.lidGroupObj.position.z = slope.backH + lidT * Math.cos(rad) + (state.lidExploded ? 15 : 0);
  } else if (state.model.lidClosure === "slide") {
    const entry = getSlideEntryWall(state.model);
    const { grooveZ } = getSlideGrooveMetrics(state.model);
    const slideOut = state.lidExploded ? 24 : 0;
    state.lidGroupObj.position.z = grooveZ + 0.15;
    if (entry === "right") state.lidGroupObj.position.x = slideOut;
    else if (entry === "left") state.lidGroupObj.position.x = -slideOut;
    else if (entry === "back") state.lidGroupObj.position.y = slideOut;
    else state.lidGroupObj.position.y = -slideOut;
    state.lidVisualOffset = { x: state.lidGroupObj.position.x, y: state.lidGroupObj.position.y };
  } else if (state.model.lidClosure === "clamshell") {
    state.lidGroupObj.rotation.x = Math.PI;
    state.lidGroupObj.position.y = state.model.depth;
    state.lidGroupObj.position.z = state.model.height + (state.lidExploded ? 15 : 0);
  } else {
    state.lidGroupObj.rotation.x = Math.PI;
    state.lidGroupObj.position.y = state.model.depth;
    state.lidGroupObj.position.z = state.model.height + lidT + (state.lidExploded ? 15 : 0);
  }
  if (state.lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
    state.lidMeshObj.material.transparent = state.lidExploded;
    state.lidMeshObj.material.opacity = state.lidExploded ? 0.72 : 1;
    state.lidMeshObj.material.needsUpdate = true;
  }
  if (state.lidGuidesGroupObj) state.lidGuidesGroupObj.visible = state.showLid && state.lidExploded;
  refreshCustomHighlight();
  renderer.shadowMap.needsUpdate = true;
}

quickLidBtn.addEventListener("click", () => {
  state.showLid = !state.showLid;
  quickLidBtn.classList.toggle("active", state.showLid);
  if (state.lidGroupObj) syncLidDisplay();
  else rebuild3D();
});
quickPcbBtn.addEventListener("click", () => {
  state.showPcb = !state.showPcb;
  quickPcbBtn.classList.toggle("active", state.showPcb);
  if (state.pcbGroupObj) {
    state.pcbGroupObj.visible = state.showPcb;
    renderer.shadowMap.needsUpdate = true;
  } else {
    rebuild3D();
  }
});
toggleExplodedBtn.addEventListener("click", () => {
  state.lidExploded = !state.lidExploded;
  toggleExplodedBtn.classList.toggle("active", state.lidExploded);
  toggleExplodedBtn.textContent = state.lidExploded ? t("view.exploded") : t("view.closed");
  if (state.dinGroupObj) state.dinGroupObj.position.z = state.lidExploded ? -12 : 0;
  if (state.lidGroupObj) syncLidDisplay();
  else renderer.shadowMap.needsUpdate = true;
});

// --- STL Export ---
exportBoxBtn.addEventListener("click", async () => {
  if (!hasActiveEnclosure()) return;
  const buf = await cadWorker.exportStl("box");
  if (!buf) return;
  downloadBlob(new Blob([buf], { type: "application/octet-stream" }), `boitier-${state.model.width}x${state.model.depth}x${state.model.height}.stl`);
});
exportLidBtn.addEventListener("click", async () => {
  if (!hasActiveEnclosure() || !hasLid(state.model)) return;
  const buf = await cadWorker.exportStl("lid");
  if (!buf) return;
  downloadBlob(new Blob([buf], { type: "application/octet-stream" }), `couvercle-${state.model.width}x${state.model.depth}.stl`);
});
exportDinBtn.addEventListener("click", async () => {
  const buf = await cadWorker.exportStl("din");
  if (!buf) return;
  downloadBlob(new Blob([buf], { type: "application/octet-stream" }), `clip-rail-din-35mm.stl`);
});

// --- 3D Color (swatches) ---
document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.boxColor = Number(btn.dataset.box);
    state.lidColor = Number(btn.dataset.lid);
    document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
    btn.classList.add("active");
    if (state.boxMeshObj?.material instanceof THREE.MeshStandardMaterial) {
      state.boxMeshObj.material.color.setHex(state.boxColor);
    }
    if (state.lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
      state.lidMeshObj.material.color.setHex(state.lidColor);
    }
    if (!state.boxMeshObj) rebuild3D();
  });
});

// --- EasyEDA / Photo Import Modal ---
function nextUniquePcbId(prefix: string): string {
  const res = nextUniqueId(prefix, state.pcbs.map((p) => p.id), state.pcbSeq);
  state.pcbSeq = res.nextSeq;
  return res.id;
}

initImportModal({
  hasExistingPcbs: () => state.hasImportedEasyEda,
  nextPcbId: nextUniquePcbId,
  onImportComplete: ({ appendMode, pcb, pcb3d, statusText }) => {
    if (!appendMode) {
      state.pcbs = [];
      state.loadedPcb3dMap.clear();
      state.loadedPcb3dSources.clear();
    }
    if (pcb3d) {
      state.loadedPcb3dMap.set(pcb.id, { group: pcb3d.group, info: pcb3d.info, alignedToJson: pcb3d.alignedToJson });
      state.loadedPcb3dSources.set(pcb.id, pcb3d.source);
    }
    state.pcbs.push(pcb);
    state.hasImportedEasyEda = true;
    state.showPcb = true;
    quickPcbBtn.classList.add("active");
    recomputeProposals(true);
    status3d.textContent = `${state.pcbs.length} PCB • ${statusText}`;
  },
});

// --- Project Save / Open ---
const projectIo = initProjectIo({
  hasActiveEnclosure,
  getDefaultName: () => state.pcbs[0]?.name || "boitier",
  setStatus: (text) => { status3d.textContent = text; },
  buildProjectJson: () => {
    const pcb3dSources: Record<string, SavedPcb3dSource> = {};
    for (const [k, v] of state.loadedPcb3dSources.entries()) pcb3dSources[k] = v;
    return serializeProject({
      freeBox: state.freeBoxActive && state.pcbs.length === 0 ? true : undefined,
      pcbs: state.pcbs,
      boxForm: state.boxForm,
      lidStyle: state.lidStyle,
      screwSize: state.screwSize,
      screwCount: state.screwCount,
      slideLockScrew: state.slideLockScrew,
      wallThickness: state.wallThickness,
      lidThickness: state.lidThickness,
      cornerStyle: state.cornerStyle,
      cornerSize: state.cornerSize,
      customWidth: state.pcbs.length === 0 ? state.customWidth : undefined,
      customDepth: state.pcbs.length === 0 ? state.customDepth : undefined,
      customHeight: state.customHeight,
      multiLayout: state.multiLayout,
      ventilation: state.model.ventilation ?? "none",
      mountingTabs: Boolean(state.model.mountingTabs),
      keyholeMounts: state.keyholeMounts,
      gasketGroove: state.gasketGroove,
      reinforced: state.reinforced,
      boxColor: state.boxColor,
      lidColor: state.lidColor,
      customHoles: state.customHoles,
      pcb3dSources,
    });
  },
  applyLoadedProject: async (data: ProjectFileData) => {
    state.pcbs = data.pcbs;
    state.freeBoxActive = Boolean(data.freeBox) || state.pcbs.length === 0;
    const maxPcbNum = state.pcbs.reduce((m, p) => Math.max(m, Number(p.id.match(/_(\d+)$/)?.[1] ?? 0)), 0);
    state.pcbSeq = Math.max(state.pcbSeq, state.pcbs.length, maxPcbNum);
    state.boxForm = data.boxForm;
    state.lidStyle = data.lidStyle;
    state.screwSize = data.screwSize ?? "M3";
    state.screwCount = data.screwCount ?? 4;
    state.slideLockScrew = Boolean(data.slideLockScrew);
    state.wallThickness = data.wallThickness ?? 2;
    state.lidThickness = data.lidThickness ?? 2.4;
    state.cornerStyle = data.cornerStyle ?? "rounded";
    state.cornerSize = data.cornerSize;
    state.customWidth = data.customWidth ?? 80;
    state.customDepth = data.customDepth ?? 60;
    state.customHeight = data.customHeight;
    state.keyholeMounts = Boolean(data.keyholeMounts);
    state.gasketGroove = Boolean(data.gasketGroove);
    state.reinforced = Boolean(data.reinforced);
    state.multiLayout = data.multiLayout;
    state.boxColor = data.boxColor;
    state.lidColor = data.lidColor;
    state.model.ventilation = data.ventilation;
    state.model.mountingTabs = data.mountingTabs;
    state.customHoles = data.customHoles;
    state.customHoleSeq = Math.max(state.customHoleSeq, state.customHoles.length);
    state.hasImportedEasyEda = state.pcbs.length > 0;

    state.loadedPcb3dMap.clear();
    state.loadedPcb3dSources.clear();
    document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((s) => {
      s.classList.toggle("active", Number(s.dataset.box) === state.boxColor);
    });
    setPlacingHole(null);
    renderCustomHoles();

    projectIo.setLoadingProgress(t("status.generatingBox"));
    await nextPaint();
    recomputeProposals(true);
    projectIo.setLoadingProgress(null);

    const entries = Object.entries(data.pcb3dSources);
    for (let i = 0; i < entries.length; i++) {
      const [id, src] = entries[i];
      status3d.textContent = t("status.loading3dModel", { i: i + 1, total: entries.length });
      await nextPaint();
      const built = buildPcb3dFromText(src.objText, src.mtlText, src.name, src.jsonOrigin);
      state.loadedPcb3dMap.set(id, { group: built.group, info: built.info, alignedToJson: built.alignedToJson });
      state.loadedPcb3dSources.set(id, built.source);
      refreshPcbPreviewGroup();
    }
    if (entries.length > 0) {
      status3d.textContent = `${state.model.width}×${state.model.depth}×${state.model.height} mm`;
    }
  },
});

// Live UI refresh on EN/FR switch
onLangChange(() => {
  applyI18n();
  renderPcbList();
  renderConfigSelectors();
  syncBoxInputs();
  renderBoxElements();
  renderCustomHoles();
  toggleExplodedBtn.textContent = state.lidExploded ? t("view.exploded") : t("view.closed");
});

// Boot
applyI18n();
renderCustomHoles();
switchSidebarTab("box");
cadWorker.warmUp();
recomputeProposals(true);
resize3D();
