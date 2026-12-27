import * as THREE from "three";
import { getPrintWarnings, isSplitSnapLid } from "../../cad/enclosure/enclosureElements";
import { patchBoxConfig } from "../../cad/project/projectStore";
import { dispatchProject, hasActiveEnclosure, state } from "../state";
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
  sidebarEl,
  status3d,
  lidViewMenu,
  visibilityMenu,
  visibilityMenuBtn,
  visibilityMenuWrap,
  lidViewBtns,
  viewBarEl,
} from "../dom";
import {
  demoOpenFactorAt,
  disposeSceneObject,
  downloadBlob,
  meshDataToThreeGroup,
  type AssemblyScrewSpec,
} from "./sceneHelpers";
import { createCadWorkerClient, type CadBuildResult } from "./cadWorkerClient";
import { buildPcbPreviewGroup } from "./pcbPreview";
import {
  bindColorPickersAndSwatches,
  bindToolbarMenus,
  buildDinPivotGroup,
  buildLidAssemblyGroup,
  buildScrewGuidesGroup,
  canExportStlPart,
  formatBuildStatus,
  renderPrintWarningsBanner,
  renderVisibilityMenu,
  resolveStlExportFilename,
  syncColorControls,
  updateExportSelectOptions,
  type StlExportPart,
} from "./sceneHardware";
import {
  applySceneColors,
  attachFeetGroup,
  attachHardwareGroups,
  detachPcbPreviewGroup,
  disposeStackPreviewGroup,
  updateStackPreviewGroup,
  type SceneGroupKey,
} from "./sceneMeshGroups";
export { syncColorControls };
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
  applyColors: (boxColor: number, lidColor: number) => void;
  rebuild3D: () => void;
  warmUp: () => void;
  getSceneGroup: () => THREE.Group | null;
  getBoxMesh: () => THREE.Mesh | null;
  getLidMesh: () => THREE.Mesh | null;
  getScrewsGroup?: () => THREE.Group | null;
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
  const groups = new Map<SceneGroupKey, THREE.Group>();
  const getGroup = (k: SceneGroupKey): THREE.Group | null => groups.get(k) ?? null;
  const setGroup = (k: SceneGroupKey, group: THREE.Group | null): void => {
    if (group) groups.set(k, group);
    else groups.delete(k);
  };

  function refreshStackPreview() {
    updateStackPreviewGroup(groups, sceneGroup, boxMeshObj);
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
    if (restorePose) {
      for (const b of lidViewBtns) {
        b.classList.toggle("active", state.showLid && b.dataset.lidView === state.lidViewMode);
      }
    }
    for (const k of ["pcb", "buttons", "lidScreenFrames"] as const) {
      const g = getGroup(k);
      if (g) g.position.z = 0;
    }
    const lidLip = getGroup("lidLip");
    if (lidLip) lidLip.position.z = (state.model.lidThickness ?? state.doc.lidThickness) + 2;
    if (restorePose && groups.has("lid")) syncLidDisplay();
  }
  const pcbVisualGroups = new Map<string, THREE.Group>();

  const cadWorker = createCadWorkerClient({
    onBuilt: (res) => {
      applyBuiltScene(res);
    },
    onError: (msg) => {
      status3d.textContent = t("status.error3d", { msg });
    },
  });

  function refreshPcbPreviewGroup() {
    if (!sceneGroup) return;
    detachPcbPreviewGroup(groups, sceneGroup);
    const pcbRoot = buildPcbPreviewGroup(pcbVisualGroups);
    if (!pcbRoot) {
      syncVisibilityMenu();
      renderer.shadowMap.needsUpdate = true;
      viewport.invalidate();
      return;
    }
    pcbRoot.visible = state.showPcb;
    groups.set("pcb", pcbRoot);
    sceneGroup.add(pcbRoot);
    syncVisibilityMenu();
    renderer.shadowMap.needsUpdate = true;
    viewport.invalidate();
  }

  function syncLidDisplay(openFactor = state.lidExploded ? 1 : 0, liftPcb = false) {
    const nextOffset = applyLidDisplay(
      {
        lidGroupObj: getGroup("lid"),
        lidMeshObj,
        lidLipGroupObj: getGroup("lidLip"),
        dinGroupObj: getGroup("din"),
        feetGroupObj: getGroup("feet"),
        buttonsGroupObj: getGroup("buttons"),
        lidScreenFramesGroupObj: getGroup("lidScreenFrames"),
        lidGuidesGroupObj: getGroup("lidGuides"),
        pcbGroupObj: getGroup("pcb"),
        screwsGroupObj: getGroup("screws"),
        stackGhostGroupObj: getGroup("stackGhost"),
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
    for (const b of lidViewBtns) b.classList.remove("active");
    animateLidBtn.classList.add("active");

    const startMs = performance.now();
    syncLidDisplay(0, true);
    const step = (now: number) => {
      syncLidDisplay(demoOpenFactorAt(now - startMs), true);
      lidAnimRaf = requestAnimationFrame(step);
    };
    lidAnimRaf = requestAnimationFrame(step);
  }

  function attachFeetToRoot(root: THREE.Group, feetMeshData: CadBuildResult["feet"]) {
    attachFeetGroup(groups, root, viewport, feetMeshData);
  }

  function attachHardwareToRoot(root: THREE.Group, screenFrames: CadBuildResult["screenFrames"]) {
    assemblyScrews = attachHardwareGroups(groups, root, screenFrames);
  }

  function resetSceneRefs() {
    lidMeshObj = null;
    groups.clear();
    assemblyScrews = [];
    lidVisualOffset = { x: 0, y: 0 };
  }

  function detachReusableParts(res: CadBuildResult) {
    let box: { group: THREE.Group; mesh: THREE.Mesh } | null = null;
    const prevBox = res.boxUnchanged && !res.box && boxMeshObj ? getGroup("box") : null;
    if (prevBox && boxMeshObj) {
      sceneGroup?.remove(prevBox);
      box = { group: prevBox, mesh: boxMeshObj };
    }
    let lid: {
      group: THREE.Group;
      mesh: THREE.Mesh;
      buttons: THREE.Group | null;
      lidLip: THREE.Group | null;
      lidScreenFrames: THREE.Group | null;
    } | null = null;
    const prevLid = res.lidUnchanged && !res.lid && lidMeshObj ? getGroup("lid") : null;
    if (prevLid && lidMeshObj) {
      sceneGroup?.remove(prevLid);
      lid = {
        group: prevLid,
        mesh: lidMeshObj,
        buttons: getGroup("buttons"),
        lidLip: getGroup("lidLip"),
        lidScreenFrames: getGroup("lidScreenFrames"),
      };
    }
    return { box, lid };
  }

  function attachLidToRoot(
    root: THREE.Group,
    res: CadBuildResult,
    reusedLid: ReturnType<typeof detachReusableParts>["lid"],
  ): boolean {
    if (!res.lid && !reusedLid) {
      animateLidBtn.style.display = "none";
      cancelLidAnimation(false);
      return false;
    }
    animateLidBtn.style.display = "";
    if (reusedLid) {
      groups.set("lid", reusedLid.group);
      lidMeshObj = reusedLid.mesh;
      setGroup("buttons", reusedLid.buttons);
      setGroup("lidLip", reusedLid.lidLip);
      setGroup("lidScreenFrames", reusedLid.lidScreenFrames);
      root.add(reusedLid.group);
    } else {
      const built = buildLidAssemblyGroup(
        res.lid!,
        res.buttons,
        res.lidLip,
        state.model,
        state.doc.lidColor,
        state.model.lidThickness ?? state.doc.lidThickness,
        state.lidExploded,
      );
      groups.set("lid", built.lidGroup);
      lidMeshObj = built.lidMesh;
      setGroup("buttons", built.buttonsGroup);
      setGroup("lidLip", built.lidLipGroup);
      if (res.lidScreenFrames) {
        const lidFrames = meshDataToThreeGroup(res.lidScreenFrames, 0x334155, 1);
        lidFrames.visible = state.showLidScreenFrames;
        groups.set("lidScreenFrames", lidFrames);
        built.lidGroup.add(lidFrames);
      }
      root.add(built.lidGroup);
    }
    const guidesGroup = buildScrewGuidesGroup(state.model);
    if (guidesGroup) {
      groups.set("lidGuides", guidesGroup);
      root.add(guidesGroup);
    }
    syncLidDisplay();
    return true;
  }

  function applyBuiltScene(res: CadBuildResult) {
    const {
      box: boxMeshData,
      din: dinMeshData,
      buttons: buttonsMeshData,
      feet: feetMeshData,
      hasHingePin,
      screenFrames: screenFramesMeshData,
      lidScreenFrames: lidScreenFramesMeshData,
      totalVol,
      elapsedMs,
      failedFonts,
    } = res;
    disposeStackPreviewGroup(groups);
    const reused = detachReusableParts(res);
    if (sceneGroup) {
      scene.remove(sceneGroup);
      disposeSceneObject(sceneGroup);
    }

    const root = new THREE.Group();
    const boxGroup = reused.box?.group ?? meshDataToThreeGroup(boxMeshData!, state.doc.boxColor, 1);
    boxMeshObj = reused.box?.mesh ?? (boxGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
    resetSceneRefs();
    groups.set("box", boxGroup);
    root.add(boxGroup);

    const lidAvailable = attachLidToRoot(root, res, reused.lid);

    if (dinMeshData) {
      const dinPivot = buildDinPivotGroup(dinMeshData, state.model, state.lidExploded);
      dinPivot.visible = state.showDin;
      groups.set("din", dinPivot);
      root.add(dinPivot);
    }

    attachFeetToRoot(root, feetMeshData);
    attachHardwareToRoot(root, screenFramesMeshData);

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
    status3d.textContent = formatBuildStatus(state.model, elapsedMs, failedFonts, t);
    renderPrintWarningsBanner(printWarningEl, getPrintWarnings(state.model), state.model, t, () => {
      dispatchProject(patchBoxConfig("Split lid into 2 STLs", { splitLid: true }));
    });
    export3mfBtn.disabled = false;
    exportStlSelect.disabled = false;
    updateExportSelectOptions(exportStlSelect, {
      lid: lidAvailable,
      lidLip: lidAvailable && isSplitSnapLid(state.model),
      din: Boolean(dinMeshData),
      buttons: Boolean(buttonsMeshData || getGroup("buttons")),
      feet: Boolean(feetMeshData),
      hingePin: hasHingePin,
      screenFrames: Boolean(screenFramesMeshData || lidScreenFramesMeshData || getGroup("lidScreenFrames")),
    });
    viewport.invalidate();
  }

  function rebuild3D() {
    const hasBox = hasActiveEnclosure();
    const sidebarChanged = (sidebarEl.style.display === "none") === hasBox;
    sidebarEl.style.display = hasBox ? "flex" : "none";
    viewBarEl.style.display = hasBox ? "flex" : "none";
    syncViewMenuVisibility(hasBox);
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
      resetSceneRefs();
      pcbVisualGroups.clear();
      lidVisualOffset = { x: 0, y: 0 };
      state.hoveredPcbId = null;
      actions.setEditMode3d?.(false);
      viewport.setGroundZ(0);
      cadWorker.clear();
      metricsEl.textContent = t("status.noCircuit");
      status3d.textContent = t("status.importStart");
      export3mfBtn.disabled = true;
      exportStlSelect.disabled = true;
      renderer.shadowMap.needsUpdate = true;
      viewport.invalidate();
      return;
    }

    status3d.textContent = t("status.computing3d");
    cadWorker.requestBuild(state.model, state.doc.lidThickness);
  }

  // Quick view toggles
  const { closeLidMenu } = bindToolbarMenus(
    quickLidBtn,
    lidViewMenu,
    visibilityMenuWrap,
    visibilityMenuBtn,
    visibilityMenu,
  );
  for (const btn of lidViewBtns) {
    btn.addEventListener("click", () => {
      cancelLidAnimation(false);
      closeLidMenu();
      const prevMode = state.lidViewMode;
      const mode = (btn.dataset.lidView ?? "exploded") as "closed" | "exploded" | "flat";
      for (const b of lidViewBtns) b.classList.toggle("active", b === btn);
      state.lidViewMode = mode;
      const dinGroup = getGroup("din");
      if (dinGroup) dinGroup.position.z = state.lidExploded ? -12 : 0;
      if (groups.has("lid")) syncLidDisplay();
      else rebuild3D();
      if (hasActiveEnclosure() && (mode === "flat" || prevMode === "flat")) {
        const fitW = mode === "flat" ? state.model.width * 2 + 16 : state.model.width;
        viewport.fitToBox?.(fitW, state.model.depth, state.model.height);
        deps.refreshCustomHighlight();
      }
    });
  }
  animateLidBtn.addEventListener("click", () => {
    closeLidMenu();
    toggleLidAnimation();
  });
  fitCameraBtn.addEventListener("click", () => {
    if (!hasActiveEnclosure()) return;
    const fitW = state.lidViewMode === "flat" ? state.model.width * 2 + 16 : state.model.width;
    viewport.fitToBox?.(fitW, state.model.depth, state.model.height);
    deps.refreshCustomHighlight();
  });

  // Binary STL / 3MF exports (serialized against double-clicks)
  let exportInFlight = false;
  const runExport = async (task: () => Promise<void>) => {
    if (exportInFlight || !hasActiveEnclosure()) return;
    exportInFlight = true;
    export3mfBtn.disabled = true;
    exportStlSelect.disabled = true;
    try {
      await task();
    } finally {
      exportInFlight = false;
      const enabled = hasActiveEnclosure();
      export3mfBtn.disabled = !enabled;
      exportStlSelect.disabled = !enabled;
    }
  };
  exportStlSelect.addEventListener("change", () => {
    const part = exportStlSelect.value as StlExportPart | "";
    exportStlSelect.value = "";
    if (!part || !canExportStlPart(state.model, Boolean(state.doc.feet), part)) return;
    void runExport(async () => {
      const buf = await cadWorker.exportStl(part);
      if (buf) {
        downloadBlob(
          new Blob([buf], { type: "application/octet-stream" }),
          resolveStlExportFilename(state.model, part),
        );
      }
    });
  });
  export3mfBtn.addEventListener("click", () => {
    void runExport(async () => {
      const buf = await cadWorker.export3mf(state.doc.boxColor, state.doc.lidColor);
      if (buf) {
        downloadBlob(
          new Blob([buf], { type: "model/3mf" }),
          t("export.threemfFile", { w: state.model.width, d: state.model.depth, h: state.model.height }),
        );
      }
    });
  });

  const section = createSectionController(viewport, () => sceneGroup);

  const applyColors = (boxColor: number, lidColor: number) => {
    applySceneColors(groups, boxMeshObj, lidMeshObj, boxColor, lidColor);
    viewport.invalidate();
  };

  bindColorPickersAndSwatches(() => Boolean(boxMeshObj), applyColors, rebuild3D);

  const syncVisibilityMenu = () => {
    renderVisibilityMenu(
      visibilityMenuWrap,
      visibilityMenu,
      {
        lid: getGroup("lid"),
        pcb: getGroup("pcb"),
        lidFrame: getGroup("lidScreenFrames"),
        wallFrame: getGroup("wallScreenFrames"),
        buttons: getGroup("buttons"),
        screws: getGroup("screws"),
        inserts: getGroup("inserts"),
        feet: getGroup("feet"),
        din: getGroup("din"),
      },
      t,
      quickLidBtn,
      () => syncLidDisplay(),
      () => {
        renderer.shadowMap.needsUpdate = true;
        viewport.invalidate();
      },
    );
  };

  return {
    refreshPcbPreviewGroup,
    refreshStackPreview,
    applyColors,
    rebuild3D,
    warmUp: () => cadWorker.warmUp(),
    getSceneGroup: () => sceneGroup,
    getBoxMesh: () => boxMeshObj,
    getLidMesh: () => lidMeshObj,
    getScrewsGroup: () => getGroup("screws"),
    getLidVisualOffset: () => ({ ...lidVisualOffset }),
    getPcbVisualGroups: () => [...pcbVisualGroups].map(([pcbId, group]) => ({ pcbId, group })),
    setPcbVisualOffset: (pcbId, x, y) => pcbVisualGroups.get(pcbId)?.position.set(x, y, 0),
    resetPcbVisualOffset: (pcbId) => pcbVisualGroups.get(pcbId)?.position.set(0, 0, 0),
  };
}
