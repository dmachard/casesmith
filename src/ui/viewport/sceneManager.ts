import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHingeMetrics,
  getLidScrewPositions,
  getPrintWarnings,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideStyle,
  getSwivelMetrics,
  hasLid,
  isSplitSnapLid,
} from "../../cad/enclosure/enclosure";
import { isStackableActive, STACKABLE } from "../../cad/enclosure/enclosureTypes";
import { clonePcbSpec } from "../../cad/project/project";
import { patchBoxConfig } from "../../cad/project/projectStore";
import { hasActiveEnclosure, state } from "../state";
import {
  animateLidBtn,
  boxSection,
  export3mfBtn,
  exportStlSelect,
  exportSection,
  fitCameraBtn,
  metricsEl,
  printWarningEl,
  quickLidBtn,
  quickPcbBtn,
  sectionAxisBtns,
  sectionBarEl,
  sectionCloseBtn,
  sectionSlider,
  sectionValEl,
  sidebarEl,
  status3d,
  toggleSectionBtn,
  toggleExplodedBtn,
  viewBarEl,
} from "../dom";
import {
  collectAssemblyInserts,
  collectAssemblyScrews,
  demoOpenFactorAt,
  disposeSceneObject,
  downloadBlob,
  getAssemblyAnimationFactors,
  getHingeLidTransform,
  getSwivelLidTransform,
  makeBrassInsertMesh,
  makePcbGroup,
  resolvePreviewPcbHoles,
  makePhotoPcbGroup,
  makeScrewMesh,
  meshDataToThreeGroup,
  type AssemblyScrewSpec,
} from "./sceneHelpers";
import { createCadWorkerClient } from "./cadWorkerClient";
import { actions } from "../actions";
import type { ThreeViewport } from "./threeViewport";
import { t } from "../i18n";

export interface SceneManagerDeps {
  setSaveEnabled: (enabled: boolean) => void;
  refreshCustomHighlight: () => void;
}

export interface SceneManager {
  refreshPcbPreviewGroup: () => void;
  refreshStackPreview: () => void;
  rebuild3D: () => void;
  warmUp: () => void;
  getSceneGroup: () => THREE.Group | null;
  getBoxMesh: () => THREE.Mesh | null;
  getLidMesh: () => THREE.Mesh | null;
  getLidVisualOffset: () => { x: number; y: number };
  getPcbVisualGroups: () => { pcbId: string; group: THREE.Group }[];
  setPcbVisualOffset: (pcbId: string, x: number, y: number) => void;
  resetPcbVisualOffset: (pcbId: string) => void;
}

/**
 * Manages the Three.js enclosure/lid/DIN/PCB scene graph, the Manifold CSG worker,
 * exploded-view display, color swatches, and binary STL exports.
 */
export function createSceneManager(viewport: ThreeViewport, deps: SceneManagerDeps): SceneManager {
  const { scene, renderer, controls, resize: resize3D } = viewport;
  let sceneGroup: THREE.Group | null = null;
  let boxMeshObj: THREE.Mesh | null = null;
  let lidMeshObj: THREE.Mesh | null = null;
  let lidGroupObj: THREE.Group | null = null;
  let lidLipGroupObj: THREE.Group | null = null;
  let dinGroupObj: THREE.Group | null = null;
  let feetGroupObj: THREE.Group | null = null;
  let buttonsGroupObj: THREE.Group | null = null;
  let lidGuidesGroupObj: THREE.Group | null = null;
  let pcbGroupObj: THREE.Group | null = null;
  let screwsGroupObj: THREE.Group | null = null;
  let stackGhostGroupObj: THREE.Group | null = null;

  function refreshStackPreview() {
    if (stackGhostGroupObj) {
      stackGhostGroupObj.parent?.remove(stackGhostGroupObj);
      stackGhostGroupObj.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) o.material.dispose();
      });
      stackGhostGroupObj = null;
    }
    if (sceneGroup && boxMeshObj && isStackableActive(state.model) && state.stackPreviewCount > 0) {
      const grp = new THREE.Group();
      const ghostMat = new THREE.MeshStandardMaterial({
        color: state.doc.boxColor,
        transparent: true,
        opacity: 0.3,
        roughness: 0.55,
        metalness: 0.05,
        depthWrite: false,
      });
      for (let k = 1; k <= state.stackPreviewCount; k++) {
        const boxClone = new THREE.Mesh(boxMeshObj.geometry, ghostMat);
        boxClone.userData.stackIndex = k;
        grp.add(boxClone);
      }
      sceneGroup.add(grp);
      stackGhostGroupObj = grp;
    }
    syncLidDisplay();
  }
  let assemblyScrews: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] = [];
  let lidVisualOffset = { x: 0, y: 0 };
  let lidAnimRaf: number | null = null;

  function cancelLidAnimation(restorePose = true) {
    if (lidAnimRaf !== null) {
      cancelAnimationFrame(lidAnimRaf);
      lidAnimRaf = null;
    }
    viewport.controls.autoRotate = false;
    animateLidBtn.classList.remove("active");
    if (pcbGroupObj) pcbGroupObj.position.z = 0;
    if (buttonsGroupObj) buttonsGroupObj.position.z = 0;
    if (lidLipGroupObj) lidLipGroupObj.position.z = (state.model.lidThickness ?? state.doc.lidThickness) + 2;
    if (restorePose && lidGroupObj) syncLidDisplay();
  }
  const pcbVisualGroups = new Map<string, THREE.Group>();

  const cadWorker = createCadWorkerClient({
    onBuilt: ({ box, lid, lidLip, din, buttons, feet, hingePin, totalVol, elapsedMs }) => {
      applyBuiltScene(box, lid, lidLip, din, buttons, feet, hingePin, totalVol, elapsedMs);
    },
    onError: (msg) => {
      status3d.textContent = t("status.error3d", { msg });
    },
  });

  function refreshPcbPreviewGroup() {
    if (!sceneGroup) return;
    if (pcbGroupObj) {
      sceneGroup.remove(pcbGroupObj);
      disposeSceneObject(pcbGroupObj);
      pcbGroupObj = null;
    }
    pcbVisualGroups.clear();
    if (state.activePlacements.length === 0) return;

    const pcbRoot = new THREE.Group();
    pcbRoot.visible = state.showPcb;
    pcbGroupObj = pcbRoot;
    const firstStandoff = state.model.features.find((f) => f.kind === "standoff");
    const standoffH = firstStandoff && firstStandoff.kind === "standoff" ? firstStandoff.height : 4;
    const pcbZ = (state.model.hollow ? state.model.floorThickness : state.model.height) + standoffH;
    const pcbThick = 1.6;
    const pcbMat = new THREE.MeshStandardMaterial({ color: 0x24724b, roughness: 0.45, metalness: 0.1 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x0d3d2a });

    for (const pl of state.activePlacements) {
      const perPcbGroup = new THREE.Group();
      pcbVisualGroups.set(pl.pcbId, perPcbGroup);
      pcbRoot.add(perPcbGroup);

      const zBase = pl.z ?? pcbZ;
      const spec = state.doc.pcbs.find((p) => p.id === pl.pcbId);
      const rotDeg = (((spec?.rotationDeg ?? 0) % 360) + 360) % 360;
      const mesh3d = state.loadedPcb3dMap.get(pl.pcbId);
      const origW = rotDeg === 90 || rotDeg === 270 ? pl.depth : pl.width;
      const origD = rotDeg === 90 || rotDeg === 270 ? pl.width : pl.depth;
      const innerClone = mesh3d
        ? mesh3d.group.clone(true)
        : spec?.photoDataUrl
          ? makePhotoPcbGroup(clonePcbSpec(spec), origW, origD, rotDeg, pcbMat, edgeMat)
          : makePcbGroup(
              spec?.name ?? pl.name,
              resolvePreviewPcbHoles(spec, pl.width, pl.depth),
              origW,
              origD,
              rotDeg,
              pcbMat,
              edgeMat,
              spec?.ports ?? [],
            );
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

      if (pl.vertical) {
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

      if (state.selectedPcbId && pl.pcbId === state.selectedPcbId) {
        const pad = 0.8;
        const hMm = Math.max(pcbThick, spec?.height ?? 4);
        let bx: number, by: number, bz: number, cx: number, cy: number, cz: number;
        if (pl.vertical) {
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
        const isMoveTarget = state.tool.mode === "movingPcb" && state.tool.pcbId === pl.pcbId;
        const hlFillColor = isMoveTarget ? 0x22c55e : 0xf97316;
        const hlEdgeColor = isMoveTarget ? 0x4ade80 : 0xfacc15;
        const hlGeom = new THREE.BoxGeometry(bx + pad, by + pad, bz + pad);
        const hlMesh = new THREE.Mesh(
          hlGeom,
          new THREE.MeshBasicMaterial({ color: hlFillColor, transparent: true, opacity: 0.28, depthWrite: false }),
        );
        hlMesh.position.set(cx, cy, cz);
        hlMesh.renderOrder = 9;
        perPcbGroup.add(hlMesh);

        const hlWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(hlGeom),
          new THREE.LineBasicMaterial({ color: hlEdgeColor, depthTest: false }),
        );
        hlWire.position.set(cx, cy, cz);
        hlWire.renderOrder = 10;
        perPcbGroup.add(hlWire);
      }
    }
    sceneGroup.add(pcbRoot);
    renderer.shadowMap.needsUpdate = true;
    viewport.invalidate();
  }

  function syncLidDisplay(openFactor = state.lidExploded ? 1 : 0, liftPcb = false) {
    const f = Math.max(0, Math.min(1, openFactor));
    const stackActive = isStackableActive(state.model) && state.stackPreviewCount > 0;
    const stackPitchZ = state.model.height - STACKABLE.stepHeightMm + 12 * f;
    const stackTopOffset = stackActive ? state.stackPreviewCount * stackPitchZ : 0;
    if (stackGhostGroupObj) {
      for (const child of stackGhostGroupObj.children) {
        const k = Number(child.userData.stackIndex ?? 0);
        if (k > 0) child.position.z = k * stackPitchZ;
      }
    }
    const hasVisiblePcb = liftPcb && state.showPcb && Boolean(pcbGroupObj);
    const hasLidScrews = assemblyScrews.some((s) => s.spec.group === "lid");
    const { lidF, pcbF, screwF } = getAssemblyAnimationFactors(f, state.model.lidClosure, hasVisiblePcb, hasLidScrews);
    const pcbLift = hasVisiblePcb ? state.model.height + 6 : 0;
    const lidLift = hasVisiblePcb ? state.model.height + 24 : 15;
    if (pcbGroupObj) pcbGroupObj.position.z = pcbLift * pcbF;
    if (buttonsGroupObj) buttonsGroupObj.position.z = liftPcb ? 10 * f : 0;
    if (lidLipGroupObj) {
      const lidT = state.model.lidThickness ?? state.doc.lidThickness;
      // lidLipGroupObj is a child of lidGroupObj, which already receives stackTopOffset
      lidLipGroupObj.position.z = lidT + 2 + (liftPcb ? 10 * f : 0);
    }
    const explodeF = liftPcb ? f : 0;
    if (dinGroupObj) dinGroupObj.position.z = -12 * explodeF;
    if (feetGroupObj) {
      feetGroupObj.position.z = -6 * explodeF;
      viewport.setGroundZ(
        -getFeetMetrics(state.model).footH - 6 * explodeF,
        state.model.width / 2,
        state.model.depth / 2,
      );
    } else {
      viewport.setGroundZ(0, state.model.width / 2, state.model.depth / 2);
    }
    if (screwsGroupObj) {
      const showScrews = liftPcb || f > 0.001;
      screwsGroupObj.visible = showScrews;
      if (showScrews) {
        const isSlide = state.model.lidClosure === "slide";
        const lidScrewLift = (isSlide ? 12 : liftPcb ? lidLift + 10 : lidLift + 8) * screwF;
        for (const { mesh, spec } of assemblyScrews) {
          if (spec.group === "pcb") {
            mesh.visible = state.showPcb && Boolean(pcbGroupObj);
            // Only lift PCB screws when the PCB itself actually lifts out (not on sliding-lid open)
            mesh.position.z = spec.z + pcbLift * pcbF + (hasVisiblePcb ? 10 * screwF : 0);
            mesh.rotation.z = screwF * Math.PI * 4;
          } else {
            mesh.visible = state.showLid;
            mesh.position.z = spec.z + spec.dir * lidScrewLift + stackTopOffset;
            mesh.rotation.z = spec.dir * screwF * Math.PI * 4;
          }
        }
      }
    }
    if (!lidGroupObj) return;
    const lidT = state.model.lidThickness ?? state.doc.lidThickness;
    lidGroupObj.visible = state.showLid;
    lidGroupObj.position.set(0, 0, 0);
    lidGroupObj.rotation.set(0, 0, 0);
    lidVisualOffset = { x: 0, y: 0 };

    const slope = getConsoleSlopeMetrics(state.model);
    if (slope.angleDeg > 0.1) {
      const rad = (slope.angleDeg * Math.PI) / 180;
      lidGroupObj.rotation.x = Math.PI + rad;
      lidGroupObj.position.y = state.model.depth - lidT * Math.sin(rad);
      lidGroupObj.position.z = slope.backH + lidT * Math.cos(rad) + lidLift * lidF;
    } else if (state.model.lidClosure === "slide") {
      const entry = getSlideEntryWall(state.model);
      const slideSpan = entry === "left" || entry === "right" ? state.model.width : state.model.depth;
      const slideOut = (hasVisiblePcb ? Math.max(24, slideSpan + 8) : 24) * lidF;
      const slideStyle = getSlideStyle(state.model);
      const isTopSlide = slideStyle !== "inner";
      if (isTopSlide) {
        lidGroupObj.rotation.x = Math.PI;
        lidGroupObj.position.y = state.model.depth;
        lidGroupObj.position.z = state.model.height + lidT;
      } else {
        lidGroupObj.position.z = getSlideGrooveMetrics(state.model).grooveZ + 0.15;
      }
      if (entry === "right") lidGroupObj.position.x = slideOut;
      else if (entry === "left") lidGroupObj.position.x = -slideOut;
      else if (entry === "back") lidGroupObj.position.y += slideOut;
      else lidGroupObj.position.y -= slideOut;
      lidVisualOffset = {
        x: lidGroupObj.position.x,
        y: isTopSlide ? lidGroupObj.position.y - state.model.depth : lidGroupObj.position.y,
      };
    } else if (state.model.lidClosure === "swivel") {
      const { socketX, socketY, px, py } = getSwivelMetrics(state.model);
      const theta = (hasVisiblePcb ? -Math.PI * 0.65 : -Math.PI / 4) * lidF;
      const { position, rotation } = getSwivelLidTransform(socketX, px, py, state.model.height + lidT, theta, socketY);
      lidGroupObj.rotation.set(rotation[0], rotation[1], rotation[2]);
      lidGroupObj.position.set(position[0], position[1], position[2]);
    } else if (state.model.lidClosure === "hinge") {
      const { yOffset, pivotZ } = getHingeMetrics(state.model);
      const angle = (hasVisiblePcb ? Math.PI * 0.6 : Math.PI / 4) * lidF;
      const { position, rotation } = getHingeLidTransform(
        state.model.depth,
        state.model.height,
        lidT,
        yOffset,
        pivotZ,
        angle,
      );
      lidGroupObj.rotation.set(rotation[0], rotation[1], rotation[2]);
      lidGroupObj.position.set(position[0], position[1], position[2]);
    } else if (state.model.lidClosure === "clamshell") {
      lidGroupObj.rotation.set(Math.PI, 0, 0);
      lidGroupObj.position.set(0, state.model.depth, state.model.height + lidLift * lidF);
    } else if (state.model.lidClosure === "thread") {
      const spin = lidF * Math.PI * 2;
      const cx = state.model.width / 2;
      const cy = state.model.depth / 2;
      const posX = cx - (cx * Math.cos(spin) - cy * Math.sin(spin));
      const posY = cy + (cx * Math.sin(spin) + cy * Math.cos(spin));
      lidGroupObj.rotation.set(Math.PI, 0, spin);
      lidGroupObj.position.set(posX, posY, state.model.height + lidT + lidLift * lidF);
    } else {
      lidGroupObj.rotation.set(Math.PI, 0, 0);
      lidGroupObj.position.set(0, state.model.depth, state.model.height + lidT + lidLift * lidF);
    }
    if (stackTopOffset > 0) {
      lidGroupObj.position.z += stackTopOffset;
    }
    if (lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
      lidMeshObj.material.transparent = lidF > 0.01;
      lidMeshObj.material.opacity = lidF > 0.01 ? 1 - 0.28 * lidF : 1;
      lidMeshObj.material.needsUpdate = true;
    }
    const lidLipMesh = lidLipGroupObj?.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh | undefined;
    if (lidLipMesh?.material instanceof THREE.MeshStandardMaterial) {
      lidLipMesh.material.transparent = lidF > 0.01;
      lidLipMesh.material.opacity = lidF > 0.01 ? 1 - 0.28 * lidF : 1;
      lidLipMesh.material.needsUpdate = true;
    }
    if (lidGuidesGroupObj) lidGuidesGroupObj.visible = state.showLid && lidF > 0.5;
    deps.refreshCustomHighlight();
    renderer.shadowMap.needsUpdate = true;
    viewport.invalidate();
  }

  function toggleLidAnimation() {
    if (lidAnimRaf !== null) {
      cancelLidAnimation(true);
      return;
    }
    state.showLid = true;
    quickLidBtn.classList.add("active");
    viewport.controls.autoRotate = true;
    viewport.controls.autoRotateSpeed = 1.2;
    animateLidBtn.classList.add("active");

    const startMs = performance.now();
    syncLidDisplay(0, true);
    const step = (now: number) => {
      syncLidDisplay(demoOpenFactorAt(now - startMs), true);
      lidAnimRaf = requestAnimationFrame(step);
    };
    lidAnimRaf = requestAnimationFrame(step);
  }

  function applyBuiltScene(
    boxMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array },
    lidMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    lidLipMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    dinMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    buttonsMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    feetMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    hingePinMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array } | null,
    totalVol: number,
    elapsedMs: number,
  ) {
    if (sceneGroup) {
      scene.remove(sceneGroup);
      disposeSceneObject(sceneGroup);
    }

    const root = new THREE.Group();
    const boxGroup = meshDataToThreeGroup(boxMeshData, state.doc.boxColor, 1);
    boxMeshObj = (boxGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
    lidMeshObj = null;
    lidGroupObj = null;
    lidLipGroupObj = null;
    dinGroupObj = null;
    feetGroupObj = null;
    buttonsGroupObj = null;
    lidGuidesGroupObj = null;
    pcbGroupObj = null;
    screwsGroupObj = null;
    assemblyScrews = [];
    lidVisualOffset = { x: 0, y: 0 };
    root.add(boxGroup);

    const lidAvailable = Boolean(lidMeshData);
    animateLidBtn.style.display = lidAvailable ? "" : "none";
    if (!lidAvailable) cancelLidAnimation(false);
    if (lidMeshData) {
      const lidGroup = meshDataToThreeGroup(lidMeshData, state.doc.lidColor, state.lidExploded ? 0.72 : 1);
      lidGroupObj = lidGroup;
      lidMeshObj = (lidGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
      if (buttonsMeshData) {
        const buttonsGroup = meshDataToThreeGroup(buttonsMeshData, 0x1e293b, 1);
        buttonsGroupObj = buttonsGroup;
        lidGroup.add(buttonsGroup);
      }
      if (lidLipMeshData) {
        const lidLipGroup = meshDataToThreeGroup(lidLipMeshData, state.doc.lidColor, state.lidExploded ? 0.72 : 1);
        const slope = getConsoleSlopeMetrics(state.model);
        const lidPlateD = slope.angleDeg > 0.1 ? slope.slopeLen : state.model.depth;
        lidLipGroup.rotation.x = Math.PI;
        lidLipGroup.position.set(0, lidPlateD, (state.model.lidThickness ?? state.doc.lidThickness) + 2);
        lidLipGroupObj = lidLipGroup;
        lidGroup.add(lidLipGroup);
      }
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
        lidGuidesGroupObj = guidesGroup;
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
      dinGroupObj = dinPivot;
      root.add(dinPivot);
    }

    if (feetMeshData) {
      const feetGroup = meshDataToThreeGroup(feetMeshData, 0x334155, 1);
      if (state.lidExploded) feetGroup.position.z = -6;
      feetGroupObj = feetGroup;
      root.add(feetGroup);
      viewport.setGroundZ(
        -getFeetMetrics(state.model).footH - (state.lidExploded ? 6 : 0),
        state.model.width / 2,
        state.model.depth / 2,
      );
    } else {
      viewport.setGroundZ(0, state.model.width / 2, state.model.depth / 2);
    }

    const lidT = state.model.lidThickness ?? state.doc.lidThickness;
    const screwSpecs = collectAssemblyScrews(state.model, lidT, state.activePlacements.length > 0);
    if (screwSpecs.length > 0) {
      const sGroup = new THREE.Group();
      const screwMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 });
      const screwEdgeMat = new THREE.LineBasicMaterial({ color: 0x334155 });
      for (const sp of screwSpecs) {
        const mesh = makeScrewMesh(sp.spec, sp.length, sp.dir, screwMat, screwEdgeMat);
        mesh.position.set(sp.x, sp.y, sp.z);
        sGroup.add(mesh);
        assemblyScrews.push({ mesh, spec: sp });
      }
      sGroup.visible = false;
      screwsGroupObj = sGroup;
      root.add(sGroup);
    }

    const insertSpecs = collectAssemblyInserts(state.model);
    if (insertSpecs.length > 0) {
      const iGroup = new THREE.Group();
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.78, roughness: 0.26 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
      for (const ins of insertSpecs) {
        const mesh = makeBrassInsertMesh(ins.boreR, ins.height, brassMat, darkMat);
        mesh.position.set(ins.x, ins.y, ins.zTop);
        iGroup.add(mesh);
      }
      root.add(iGroup);
    }

    scene.add(root);
    sceneGroup = root;
    refreshPcbPreviewGroup();
    refreshStackPreview();
    syncSectionBounds(false);
    applySectionClipping();
    renderer.shadowMap.needsUpdate = true;
    if (state.needsCameraFit) {
      state.needsCameraFit = false;
      viewport.fitToBox?.(state.model.width, state.model.depth, state.model.height);
    } else {
      controls.target.set(state.model.width / 2, state.model.depth / 2, state.model.height / 2);
    }

    const gramsPLA = (totalVol * 0.00124).toFixed(1);
    metricsEl.textContent = `${(totalVol / 1000).toFixed(1)} cm³ (~${gramsPLA} g PLA)`;
    delete status3d.dataset.i18n;
    status3d.textContent = `${state.model.width}×${state.model.depth}×${state.model.height} mm (${elapsedMs.toFixed(0)} ms)`;
    const warnings = getPrintWarnings(state.model);
    if (warnings.length > 0) {
      printWarningEl.replaceChildren();
      for (let i = 0; i < warnings.length; i++) {
        const k = warnings[i]!;
        if (i > 0) printWarningEl.appendChild(document.createElement("br"));
        printWarningEl.appendChild(document.createTextNode(`⚠ ${t(`warn.${k}`)}`));
        if (k === "lidEmbossOverhang" && state.model.lidClosure === "snap") {
          const splitBtn = document.createElement("button");
          splitBtn.type = "button";
          splitBtn.className = "small";
          splitBtn.style.marginLeft = "8px";
          splitBtn.textContent = t("warn.splitLidAction");
          splitBtn.addEventListener("click", () => {
            actions.dispatchProject(patchBoxConfig("Split lid into 2 STLs", { splitLid: true }));
            actions.recomputeProposals(true);
          });
          printWarningEl.appendChild(splitBtn);
        }
      }
      printWarningEl.style.display = "block";
    } else {
      printWarningEl.style.display = "none";
    }
    export3mfBtn.disabled = false;
    exportStlSelect.disabled = false;
    const setOpt = (val: string, visible: boolean) => {
      const opt = exportStlSelect.querySelector<HTMLOptionElement>(`option[value="${val}"]`);
      if (!opt) return;
      opt.hidden = !visible;
      opt.disabled = !visible;
    };
    setOpt("lid", lidAvailable);
    setOpt("lidLip", lidAvailable && isSplitSnapLid(state.model));
    setOpt("din", Boolean(dinMeshData));
    setOpt("buttons", Boolean(buttonsMeshData));
    setOpt("feet", Boolean(feetMeshData));
    setOpt("hingePin", Boolean(hingePinMeshData));
    viewport.invalidate();
  }

  function rebuild3D() {
    const hasBox = hasActiveEnclosure();
    const sidebarChanged = (sidebarEl.style.display === "none") === hasBox;
    sidebarEl.style.display = hasBox ? "flex" : "none";
    viewBarEl.style.display = hasBox ? "flex" : "none";
    quickPcbBtn.style.display = state.doc.pcbs.length > 0 ? "inline-flex" : "none";
    boxSection.style.display = hasBox ? "flex" : "none";
    exportSection.style.display = hasBox ? "flex" : "none";
    deps.setSaveEnabled(hasBox);
    if (sidebarChanged) resize3D();
    if (!hasBox) {
      if (sceneGroup) {
        scene.remove(sceneGroup);
        disposeSceneObject(sceneGroup);
        sceneGroup = null;
      }
      boxMeshObj = null;
      lidMeshObj = null;
      lidGroupObj = null;
      lidLipGroupObj = null;
      dinGroupObj = null;
      feetGroupObj = null;
      buttonsGroupObj = null;
      lidGuidesGroupObj = null;
      pcbGroupObj = null;
      screwsGroupObj = null;
      assemblyScrews = [];
      pcbVisualGroups.clear();
      lidVisualOffset = { x: 0, y: 0 };
      viewport.setGroundZ(0);
      cadWorker.clear();
      metricsEl.textContent = t("status.noCircuit");
      status3d.textContent = t("status.importStart");
      export3mfBtn.disabled = true;
      exportStlSelect.disabled = true;
      viewport.invalidate();
      return;
    }

    status3d.textContent = t("status.computing3d");
    cadWorker.requestBuild(state.model, state.doc.lidThickness);
  }

  // Quick view toggles
  quickLidBtn.addEventListener("click", () => {
    state.showLid = !state.showLid;
    quickLidBtn.classList.toggle("active", state.showLid);
    if (lidGroupObj) syncLidDisplay();
    else rebuild3D();
  });
  quickPcbBtn.addEventListener("click", () => {
    state.showPcb = !state.showPcb;
    quickPcbBtn.classList.toggle("active", state.showPcb);
    if (pcbGroupObj) {
      pcbGroupObj.visible = state.showPcb;
      renderer.shadowMap.needsUpdate = true;
    } else {
      rebuild3D();
    }
  });
  toggleExplodedBtn.addEventListener("click", () => {
    cancelLidAnimation(false);
    state.lidExploded = !state.lidExploded;
    toggleExplodedBtn.classList.toggle("active", state.lidExploded);
    toggleExplodedBtn.textContent = state.lidExploded ? t("view.exploded") : t("view.closed");
    if (dinGroupObj) dinGroupObj.position.z = state.lidExploded ? -12 : 0;
    if (lidGroupObj) syncLidDisplay();
    else renderer.shadowMap.needsUpdate = true;
  });
  animateLidBtn.addEventListener("click", () => {
    toggleLidAnimation();
  });
  fitCameraBtn.addEventListener("click", () => {
    if (!hasActiveEnclosure()) return;
    viewport.fitToBox?.(state.model.width, state.model.depth, state.model.height);
  });

  // Binary STL exports
  exportStlSelect.addEventListener("change", async () => {
    const part = exportStlSelect.value as "box" | "lid" | "lidLip" | "din" | "buttons" | "feet" | "hingePin" | "";
    exportStlSelect.value = "";
    if (!part || !hasActiveEnclosure()) return;
    if ((part === "lid" || part === "lidLip" || part === "buttons" || part === "hingePin") && !hasLid(state.model))
      return;
    if (part === "lidLip" && !isSplitSnapLid(state.model)) return;
    if (part === "feet" && !state.doc.feet) return;
    if (part === "hingePin" && !(state.model.lidClosure === "hinge" && state.model.hingeStyle === "pin")) return;
    const buf = await cadWorker.exportStl(part);
    if (!buf) return;
    const filename =
      part === "box"
        ? t("export.boxFile", { w: state.model.width, d: state.model.depth, h: state.model.height })
        : part === "lid"
          ? t("export.lidFile", { w: state.model.width, d: state.model.depth })
          : part === "lidLip"
            ? t("export.lidLipFile")
            : part === "din"
              ? t("export.dinFile")
              : part === "buttons"
                ? t("export.buttonsFile", { w: state.model.width, d: state.model.depth })
                : part === "hingePin"
                  ? t("export.hingePinFile", { w: state.model.width, d: state.model.depth })
                  : t("export.feetFile", { w: state.model.width, d: state.model.depth });
    downloadBlob(new Blob([buf], { type: "application/octet-stream" }), filename);
  });
  export3mfBtn.addEventListener("click", async () => {
    if (!hasActiveEnclosure()) return;
    const buf = await cadWorker.export3mf(state.doc.boxColor, state.doc.lidColor);
    if (!buf) return;
    downloadBlob(
      new Blob([buf], { type: "model/3mf" }),
      t("export.threemfFile", { w: state.model.width, d: state.model.depth, h: state.model.height }),
    );
  });

  let sectionEnabled = false;
  let sectionAxis: "z" | "y" | "x" = "z";
  const sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 20);

  const getAxisSpan = () => {
    if (sectionAxis === "x") return Math.max(10, state.model.width);
    if (sectionAxis === "y") return Math.max(10, state.model.depth);
    return Math.max(10, state.model.height + (state.doc.lidThickness || 2.4) + (state.lidExploded ? 18 : 2));
  };

  const syncSectionBounds = (resetHalf: boolean) => {
    const maxVal = Math.round(getAxisSpan() * 2) / 2;
    sectionSlider.min = "0";
    sectionSlider.max = String(maxVal);
    if (resetHalf) {
      sectionSlider.value = String(Math.round(maxVal) / 2);
    } else {
      const clamped = Math.max(0, Math.min(maxVal, Number(sectionSlider.value) || maxVal / 2));
      sectionSlider.value = String(clamped);
    }
    sectionValEl.textContent = `${Number(sectionSlider.value).toFixed(1)} mm`;
  };

  const applySectionClipping = () => {
    const pos = Number(sectionSlider.value) || 0;
    sectionValEl.textContent = `${pos.toFixed(1)} mm`;
    if (sectionAxis === "x") sectionPlane.set(new THREE.Vector3(-1, 0, 0), pos);
    else if (sectionAxis === "y") sectionPlane.set(new THREE.Vector3(0, -1, 0), pos);
    else sectionPlane.set(new THREE.Vector3(0, 0, -1), pos);
    sceneGroup?.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.Material) {
          const hadClip = Boolean(mat.clippingPlanes?.length);
          if (hadClip !== sectionEnabled) {
            mat.clippingPlanes = sectionEnabled ? [sectionPlane] : null;
            mat.clipShadows = true;
            mat.side = sectionEnabled ? THREE.DoubleSide : THREE.FrontSide;
            mat.needsUpdate = true;
          }
        }
      }
    });
    viewport.invalidate?.();
  };

  const closeSection = () => {
    sectionEnabled = false;
    toggleSectionBtn.classList.remove("active");
    sectionBarEl.style.display = "none";
    applySectionClipping();
  };

  toggleSectionBtn.addEventListener("click", () => {
    if (sectionEnabled) {
      closeSection();
      return;
    }
    sectionEnabled = true;
    toggleSectionBtn.classList.add("active");
    sectionBarEl.style.display = "flex";
    syncSectionBounds(true);
    applySectionClipping();
  });

  sectionCloseBtn.addEventListener("click", closeSection);

  for (const btn of sectionAxisBtns) {
    btn.addEventListener("click", () => {
      sectionAxis = (btn.dataset.axis as "z" | "y" | "x") || "z";
      for (const b of sectionAxisBtns) b.classList.toggle("selected", b === btn);
      syncSectionBounds(true);
      applySectionClipping();
    });
  }

  sectionSlider.addEventListener("input", () => {
    applySectionClipping();
  });

  sectionBarEl.addEventListener(
    "wheel",
    (e) => {
      if (!sectionEnabled) return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 2 : 0.5;
      const delta = e.deltaY < 0 ? step : -step;
      const min = Number(sectionSlider.min) || 0;
      const max = Number(sectionSlider.max) || 100;
      const next = Math.max(min, Math.min(max, Math.round(((Number(sectionSlider.value) || 0) + delta) * 10) / 10));
      sectionSlider.value = String(next);
      applySectionClipping();
    },
    { passive: false },
  );

  // 3D material color swatches & custom color pickers
  const applyColorPickers = (kind: "box" | "lid", cssHex: string) => {
    const parsed = Number.parseInt(cssHex.replace("#", ""), 16);
    if (!Number.isFinite(parsed)) return;
    const patch = kind === "box" ? { boxColor: parsed } : { lidColor: parsed };
    actions.dispatchProject(patchBoxConfig(`Change ${kind} color`, patch));
    syncColorControls(state.doc.boxColor, state.doc.lidColor);
    const mesh = kind === "box" ? boxMeshObj : lidMeshObj;
    if (mesh?.material instanceof THREE.MeshStandardMaterial) {
      mesh.material.color.setHex(parsed);
    }
    if (!boxMeshObj) rebuild3D();
  };

  for (const id of ["box-color-input", "settings-box-color"]) {
    document.getElementById(id)?.addEventListener("input", (e) => {
      applyColorPickers("box", (e.currentTarget as HTMLInputElement).value);
    });
  }
  for (const id of ["lid-color-input", "settings-lid-color"]) {
    document.getElementById(id)?.addEventListener("input", (e) => {
      applyColorPickers("lid", (e.currentTarget as HTMLInputElement).value);
    });
  }

  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      const boxColor = Number(btn.dataset.box);
      const lidColor = Number(btn.dataset.lid);
      actions.dispatchProject(patchBoxConfig("Change enclosure color", { boxColor, lidColor }));
      syncColorControls(state.doc.boxColor, state.doc.lidColor);
      if (boxMeshObj?.material instanceof THREE.MeshStandardMaterial) {
        boxMeshObj.material.color.setHex(state.doc.boxColor);
      }
      if (lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
        lidMeshObj.material.color.setHex(state.doc.lidColor);
      }
      if (!boxMeshObj) rebuild3D();
    });
  });

  return {
    refreshPcbPreviewGroup,
    refreshStackPreview,
    rebuild3D,
    warmUp: () => cadWorker.warmUp(),
    getSceneGroup: () => sceneGroup,
    getBoxMesh: () => boxMeshObj,
    getLidMesh: () => lidMeshObj,
    getLidVisualOffset: () => ({ ...lidVisualOffset }),
    getPcbVisualGroups: () => [...pcbVisualGroups].map(([pcbId, group]) => ({ pcbId, group })),
    setPcbVisualOffset: (pcbId, x, y) => pcbVisualGroups.get(pcbId)?.position.set(x, y, 0),
    resetPcbVisualOffset: (pcbId) => pcbVisualGroups.get(pcbId)?.position.set(0, 0, 0),
  };
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** Synchronizes the Settings color swatches and Box/Lid `<input type="color">` pickers with project colors. */
export function syncColorControls(boxColor: number, lidColor: number): void {
  const boxCss = hexToCss(boxColor);
  const lidCss = hexToCss(lidColor);
  for (const id of ["box-color-input", "settings-box-color"]) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && el.value.toLowerCase() !== boxCss) el.value = boxCss;
  }
  for (const id of ["lid-color-input", "settings-lid-color"]) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && el.value.toLowerCase() !== lidCss) el.value = lidCss;
  }
  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((swatch) => {
    swatch.classList.toggle(
      "active",
      Number(swatch.dataset.box) === boxColor && Number(swatch.dataset.lid) === lidColor,
    );
  });
}
