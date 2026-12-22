import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getLidScrewPositions,
  getPrintWarnings,
  hasLid,
  isSplitSnapLid,
} from "../../cad/enclosure/enclosure";
import { isStackableActive } from "../../cad/enclosure/enclosureMetrics";
import { patchBoxConfig } from "../../cad/project/projectStore";
import { hasActiveEnclosure, state } from "../state";
import { syncViewMenuVisibility } from "../mobileMenus";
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
  sidebarEl,
  status3d,
  lidViewMenu,
  lidViewBtns,
  viewBarEl,
} from "../dom";
import {
  collectAssemblyInserts,
  collectAssemblyScrews,
  demoOpenFactorAt,
  disposeSceneObject,
  downloadBlob,
  makeBrassInsertMesh,
  makeScrewMesh,
  meshDataToThreeGroup,
  type AssemblyScrewSpec,
} from "./sceneHelpers";
import { createCadWorkerClient } from "./cadWorkerClient";
import { buildPcbPreviewGroup } from "./pcbPreview";
import { applyLidDisplay } from "./lidDisplay";
import { createSectionController } from "./sceneSection";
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
  const { scene, renderer, resize: resize3D } = viewport;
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
    const pcbRoot = buildPcbPreviewGroup(pcbVisualGroups);
    if (!pcbRoot) return;
    pcbGroupObj = pcbRoot;
    sceneGroup.add(pcbRoot);
    renderer.shadowMap.needsUpdate = true;
    viewport.invalidate();
  }

  function syncLidDisplay(openFactor = state.lidExploded ? 1 : 0, liftPcb = false) {
    const nextOffset = applyLidDisplay(
      {
        lidGroupObj,
        lidMeshObj,
        lidLipGroupObj,
        dinGroupObj,
        feetGroupObj,
        buttonsGroupObj,
        lidGuidesGroupObj,
        pcbGroupObj,
        screwsGroupObj,
        stackGhostGroupObj,
        assemblyScrews,
      },
      viewport,
      openFactor,
      liftPcb,
      () => {},
    );
    if (nextOffset) lidVisualOffset = nextOffset;
    deps.refreshCustomHighlight();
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
    section.syncBounds(false);
    section.applyClipping();
    renderer.shadowMap.needsUpdate = true;
    if (state.needsCameraFit) {
      state.needsCameraFit = false;
      const fitW = state.lidViewMode === "flat" ? state.model.width * 2 + 16 : state.model.width;
      viewport.fitToBox?.(fitW, state.model.depth, state.model.height);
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
    syncViewMenuVisibility(hasBox);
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
  const closeLidMenu = () => {
    lidViewMenu.style.display = "none";
    quickLidBtn.setAttribute("aria-expanded", "false");
  };
  quickLidBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = lidViewMenu.style.display === "none";
    lidViewMenu.style.display = opening ? "flex" : "none";
    quickLidBtn.setAttribute("aria-expanded", String(opening));
  });
  document.addEventListener("click", (e) => {
    if (lidViewMenu.style.display !== "none" && !quickLidBtn.parentElement?.contains(e.target as Node)) {
      closeLidMenu();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && lidViewMenu.style.display !== "none") closeLidMenu();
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
  for (const btn of lidViewBtns) {
    btn.addEventListener("click", () => {
      cancelLidAnimation(false);
      closeLidMenu();
      const prevMode = state.lidViewMode;
      const choice = btn.dataset.lidView ?? "exploded";
      for (const b of lidViewBtns) b.classList.toggle("active", b === btn);
      if (choice === "none") {
        state.showLid = false;
        quickLidBtn.classList.remove("active");
        if (lidGroupObj) syncLidDisplay();
        else renderer.shadowMap.needsUpdate = true;
        return;
      }
      const mode = choice as "closed" | "exploded" | "flat";
      state.showLid = true;
      quickLidBtn.classList.add("active");
      state.lidViewMode = mode;
      state.lidExploded = mode === "exploded";
      if (dinGroupObj) dinGroupObj.position.z = state.lidExploded ? -12 : 0;
      if (lidGroupObj) syncLidDisplay();
      else rebuild3D();
      if (hasActiveEnclosure() && (mode === "flat" || prevMode === "flat")) {
        const fitW = mode === "flat" ? state.model.width * 2 + 16 : state.model.width;
        viewport.fitToBox?.(fitW, state.model.depth, state.model.height);
        deps.refreshCustomHighlight();
      }
    });
  }
  animateLidBtn.addEventListener("click", () => {
    toggleLidAnimation();
  });
  fitCameraBtn.addEventListener("click", () => {
    if (!hasActiveEnclosure()) return;
    const fitW = state.lidViewMode === "flat" ? state.model.width * 2 + 16 : state.model.width;
    viewport.fitToBox?.(fitW, state.model.depth, state.model.height);
    deps.refreshCustomHighlight();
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

  const section = createSectionController(viewport, () => sceneGroup);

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
