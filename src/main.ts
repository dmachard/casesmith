/**
 * Application composition root: wires the Three.js viewport, CAD scene manager,
 * 3D placement/measurement tools, UI panels, import modal, project I/O, and i18n.
 */
import type { EnclosureProposal } from "./cad/pcb/pcbLayout";
import {
  buildProposalFromConfig,
  projectDataToConfig,
  serializeProjectConfig,
  type ProjectFileData,
  type ProjectSnapshot,
} from "./cad/project/project";
import { clampFeatureToBox } from "./cad/enclosure/measure";
import { onTtfFontError, setTtfFontLoader } from "./cad/enclosure/ttfFont";
import { createFetchFontLoader } from "./fontLoader";
import { importPcb } from "./cad/project/projectStore";
import { nextUniqueId } from "./cad/importers/photoPcb";
import { actions, registerActions } from "./ui/actions";
import { initMobileMenus } from "./ui/mobileMenus";
import { initSettingsPopover } from "./ui/settingsPopover";
import { initBoxConfigPanel, renderConfigSelectors, syncBoxInputs } from "./ui/panels/boxConfigPanel";
import { initCustomPanel, renderCustomHoles } from "./ui/panels/customPanel";
import { pane3d, sidebarTabBtns, status3d, lidViewBtns, byId } from "./ui/dom";

const appVersionEl = byId("app-version");
const undoProjectBtn = byId<HTMLButtonElement>("undo-project");
const redoProjectBtn = byId<HTMLButtonElement>("redo-project");
import { initElementsPanel, renderBoxElements } from "./ui/panels/elementsPanel";
import { applyI18n, onLangChange, t } from "./ui/i18n";
import { initImportModal } from "./ui/io/importModal";
import { createMeasureTool, type MeasureTool } from "./ui/viewport/measureTool";
import { renderPcbList, rotateMovingPcb, setMovingPcb } from "./ui/panels/pcbPanel";
import { createPlacementTool } from "./ui/viewport/placementTool";
import { initAutoSave } from "./ui/io/autoSave";
import { initProjectIo, nextPaint } from "./ui/io/projectIo";
import { SAMPLES } from "./ui/samples";
import { buildPcb3dFromText, disposePcb3dModel } from "./ui/viewport/pcb3dLoader";
import { createSceneManager, syncColorControls, type SceneManager } from "./ui/viewport/sceneManager";
import {
  cancelActiveTool,
  dispatchProject,
  hasActiveEnclosure,
  onToolChange,
  projectStore,
  redoProject,
  snapshotAutoElementEdits,
  state,
  subscribeProjectHistory,
  undoProject,
} from "./ui/state";
import { createThreeViewport } from "./ui/viewport/threeViewport";
import { initViewportInteractions } from "./ui/viewport/viewportInteractions";

declare const __APP_VERSION__: string;

function switchSidebarTab(tab: "box" | "lid" | "custom") {
  for (const btn of sidebarTabBtns) {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  }
  for (const name of ["box", "lid", "custom"] as const) {
    document.getElementById(`tab-pane-${name}`)?.classList.toggle("active", name === tab);
  }
}
for (const btn of sidebarTabBtns) {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    if (tab === "box" || tab === "lid" || tab === "custom") switchSidebarTab(tab);
  });
}

// --- Core 3D Viewport & Tools ---
setTtfFontLoader(createFetchFontLoader());
onTtfFontError((fontId) => {
  status3d.textContent = t("status.fontFallback", { fonts: fontId });
});
initMobileMenus();
appVersionEl.textContent = `v${__APP_VERSION__}`;
applyI18n();
window.addEventListener("unhandledrejection", (e) => {
  const detail = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "Unknown error");
  console.error("Unhandled promise rejection:", e.reason);
  status3d.textContent = t("status.error", { msg: detail });
});

let measureTool: MeasureTool | null = null;
let sceneManager: SceneManager | null = null;
let projectIo: ReturnType<typeof initProjectIo> | null = null;

const viewport = createThreeViewport(pane3d, () => {
  measureTool?.onBeforeRender();
});
initSettingsPopover({
  setDarkTheme: viewport.setDarkTheme,
  setGridVisible: viewport.setGridVisible,
});
const { renderer, controls, resize: resize3D } = viewport;

const placement = createPlacementTool(viewport, {
  rebuild3D: () => sceneManager?.rebuild3D(),
  getLidVisualOffset: () => sceneManager?.getLidVisualOffset() ?? { x: 0, y: 0 },
});
measureTool = createMeasureTool(viewport, placement.positionBadge, () => sceneManager?.getSceneGroup() ?? null);
sceneManager = createSceneManager(viewport, {
  setSaveEnabled: (enabled) => projectIo?.setSaveEnabled(enabled),
  refreshCustomHighlight: placement.refreshCustomHighlight,
});
onToolChange(({ prev, next }) => {
  if (prev.mode === "movingPcb" && prev.drag && next.mode !== "movingPcb") {
    sceneManager?.resetPcbVisualOffset(prev.pcbId);
  }
  viewport.invalidate();
});

function clearLoadedPcb3dCache(): void {
  removeLoadedPcb3dCache([...new Set([...state.loadedPcb3dMap.keys(), ...state.loadedPcb3dSources.keys()])]);
}

function removeLoadedPcb3dCache(ids: readonly string[]): void {
  const cachedModels = ids.flatMap((id) => {
    const cached = state.loadedPcb3dMap.get(id);
    return cached ? [cached] : [];
  });
  for (const id of ids) {
    state.loadedPcb3dMap.delete(id);
    state.loadedPcb3dSources.delete(id);
  }
  if (ids.length > 0) sceneManager?.refreshPcbPreviewGroup();
  for (const { group } of cachedModels) disposePcb3dModel(group);
}

function pruneUnreferencedPcb3dCache(): void {
  const staleIds = [...new Set([...state.loadedPcb3dMap.keys(), ...state.loadedPcb3dSources.keys()])].filter(
    (id) => !projectStore.referencesPcb(id),
  );
  removeLoadedPcb3dCache(staleIds);
}

function evictLoadedPcb3dCache(id: string): void {
  if (projectStore.referencesPcb(id)) return;
  removeLoadedPcb3dCache([id]);
}

// --- Proposal Recomputation ---
function applyProposal(prop: EnclosureProposal) {
  state.activePlacements = prop.placements;
  state.model = structuredClone(prop.model);
  // Apply manual deletions and moves made on auto ports, ribs, and vents
  const { suppressedIds, featureOverrides, ribPositionOverrides, sizeOverrides } = state.doc.autoElementEdits;
  const suppressedSet = new Set(suppressedIds);
  state.model.excludedElementIds = suppressedIds.length > 0 ? [...suppressedIds] : undefined;
  state.model.elementPositionOverrides =
    Object.keys(ribPositionOverrides).length > 0 ? { ...ribPositionOverrides } : undefined;
  state.model.elementSizeOverrides =
    sizeOverrides && Object.keys(sizeOverrides).length > 0 ? { ...sizeOverrides } : undefined;
  state.model.features = state.model.features
    .filter((f) => !suppressedSet.has(f.id))
    .map((f) => (featureOverrides[f.id] ? clampFeatureToBox(structuredClone(featureOverrides[f.id]), state.model) : f));
  if (state.doc.customHoles.length > 0) {
    state.model.features = [
      ...state.model.features,
      ...state.doc.customHoles.map((h) => clampFeatureToBox(h.feature, state.model)),
    ];
  }
  syncBoxInputs();
  renderConfigSelectors();
  renderBoxElements();
  sceneManager?.rebuild3D();
}

function recomputeProposals() {
  renderPcbList();
  renderConfigSelectors();
  if (state.doc.pcbs.length === 0) state.activePlacements = [];
  if (hasActiveEnclosure()) {
    applyProposal(buildProposalFromConfig(state.doc));
  } else {
    sceneManager?.rebuild3D();
  }
}

const NON_GEOMETRY_KEYS = new Set<keyof ProjectSnapshot>([
  "boxColor",
  "lidColor",
  "lockedFaceDims",
  "customHoles",
  "autoElementEdits",
]);

function sameCustomGeometry(prev: ProjectSnapshot["customHoles"], next: ProjectSnapshot["customHoles"]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  return prev.every((item, i) => item.id === next[i].id && item.feature === next[i].feature);
}

function sameAutoEditsGeometry(
  prev: ProjectSnapshot["autoElementEdits"],
  next: ProjectSnapshot["autoElementEdits"],
): boolean {
  if (prev === next) return true;
  return (
    prev.suppressedIds === next.suppressedIds &&
    prev.featureOverrides === next.featureOverrides &&
    prev.ribPositionOverrides === next.ribPositionOverrides &&
    prev.sizeOverrides === next.sizeOverrides
  );
}

function hasGeometryChange(prev: ProjectSnapshot, next: ProjectSnapshot): boolean {
  if (!sameCustomGeometry(prev.customHoles, next.customHoles)) return true;
  if (!sameAutoEditsGeometry(prev.autoElementEdits, next.autoElementEdits)) return true;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<keyof ProjectSnapshot>;
  for (const key of keys) {
    if (NON_GEOMETRY_KEYS.has(key)) continue;
    if (prev[key] !== next[key]) return true;
  }
  return false;
}

let lastDoc = projectStore.getSnapshot();
projectStore.subscribe((doc) => {
  const prev = lastDoc;
  lastDoc = doc;
  if (prev === doc) return;

  if (prev.pcbs !== doc.pcbs) {
    pruneUnreferencedPcb3dCache();
  }
  if (prev.boxColor !== doc.boxColor || prev.lidColor !== doc.lidColor) {
    syncColorControls(doc.boxColor, doc.lidColor);
    sceneManager?.applyColors(doc.boxColor, doc.lidColor);
  }
  if (hasGeometryChange(prev, doc)) {
    recomputeProposals();
  } else if (prev.lockedFaceDims !== doc.lockedFaceDims) {
    syncBoxInputs();
  }
  if (prev.customHoles !== doc.customHoles) {
    renderCustomHoles();
  }
});

// --- Register Cross-Module UI Actions ---
registerActions({
  importPcbSpec: (pcb, appendMode, statusText) => {
    state.showPcb = true;
    dispatchProject(importPcb(pcb, appendMode));
    status3d.textContent = `${state.doc.pcbs.length} PCB • ${statusText}`;
  },
  setPlacingHole: placement.setPlacingHole,
  startEditingItem: placement.startEditingItem,
  setMovingRib: placement.setMovingRib,
  refreshCustomHighlight: placement.refreshCustomHighlight,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  hidePlacementGuides: placement.hidePlacementGuides,
  refreshPcbPreviewGroup: () => sceneManager?.refreshPcbPreviewGroup(),
  refreshStackPreview: () => sceneManager?.refreshStackPreview(),
  evictPcb3dCache: evictLoadedPcb3dCache,
  setOrbitEnabled: (enabled) => {
    controls.enabled = enabled;
  },
  setCanvasCursor: (cursor) => {
    renderer.domElement.style.cursor = cursor;
  },
  renderCustomHoles,
  renderBoxElements,
  renderPcbList,
  rotateMovingPcb,
  setMovingPcb,
});

subscribeProjectHistory((canUndo, canRedo) => {
  undoProjectBtn.disabled = !canUndo;
  redoProjectBtn.disabled = !canRedo;
});
undoProjectBtn.addEventListener("click", () => undoProject());
redoProjectBtn.addEventListener("click", () => redoProject());
window.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const target = event.target as HTMLElement | null;
  const tagName = target?.tagName.toLowerCase();
  if (target?.isContentEditable || tagName === "input" || tagName === "textarea" || tagName === "select") return;

  const key = event.key.toLowerCase();
  if (key === "z") {
    event.preventDefault();
    if (event.shiftKey) redoProject();
    else undoProject();
  } else if (key === "y") {
    event.preventDefault();
    redoProject();
  }
});

// --- Initialize UI Panels & Canvas Interactions ---
initBoxConfigPanel();
initElementsPanel();
initCustomPanel();
initViewportInteractions(viewport, {
  placement,
  sceneManager,
  getMeasureTool: () => measureTool,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  switchSidebarTab,
  rebuild3D: () => sceneManager?.rebuild3D(),
});

// --- PCB / Photo Import ---
function nextUniquePcbId(prefix: string): string {
  const res = nextUniqueId(
    prefix,
    state.doc.pcbs.map((p) => p.id),
    state.pcbSeq,
  );
  state.pcbSeq = res.nextSeq;
  return res.id;
}

initImportModal({
  hasExistingPcbs: () => state.hasImportedPcb,
  nextPcbId: nextUniquePcbId,
  onImportComplete: ({ appendMode, pcb, pcb3d, statusText }) => {
    if (pcb3d) {
      state.loadedPcb3dMap.set(pcb.id, { group: pcb3d.group, info: pcb3d.info, alignedToJson: pcb3d.alignedToJson });
      state.loadedPcb3dSources.set(pcb.id, pcb3d.source);
    }
    actions.importPcbSpec(pcb, appendMode, statusText);
  },
});

// --- Project Save / Open ---
let projectLoadSeq = 0;
const applyLoadedProject = async (data: ProjectFileData) => {
  const loadSeq = ++projectLoadSeq;
  state.needsCameraFit = true;
  clearLoadedPcb3dCache();
  cancelActiveTool({ restoreBackup: false });
  const prevScene = sceneManager?.getSceneGroup();
  if (prevScene) prevScene.visible = false;

  // Dispatch CSG generation to the CAD Web Worker immediately so it runs in parallel with 3D PCB parsing
  projectIo?.setLoadingProgress(t("status.generatingBox"));
  projectStore.replace(projectDataToConfig(data));
  const maxPcbNum = state.doc.pcbs.reduce((m, p) => Math.max(m, Number(p.id.match(/_(\d+)$/)?.[1] ?? 0)), 0);
  state.pcbSeq = Math.max(state.pcbSeq, state.doc.pcbs.length, maxPcbNum);
  const maxHoleNum = state.doc.customHoles.reduce((m, h) => Math.max(m, Number(h.id.match(/_(\d+)$/)?.[1] ?? 0)), 0);
  state.customHoleSeq = Math.max(state.customHoleSeq, state.doc.customHoles.length, maxHoleNum);

  const entries = Object.entries(data.pcb3dSources);
  for (let i = 0; i < entries.length; i++) {
    const [id, src] = entries[i];
    const progressText = t("status.loading3dModel", { i: i + 1, total: entries.length });
    projectIo?.setLoadingProgress(progressText);
    status3d.textContent = progressText;
    await nextPaint();
    if (loadSeq !== projectLoadSeq) return;
    const built = await buildPcb3dFromText(src.objText, src.mtlText, src.name, src.jsonOrigin);
    if (loadSeq !== projectLoadSeq) {
      disposePcb3dModel(built.group);
      return;
    }
    state.loadedPcb3dMap.set(id, { group: built.group, info: built.info, alignedToJson: built.alignedToJson });
    state.loadedPcb3dSources.set(id, built.source);
  }
  if (loadSeq !== projectLoadSeq) return;
  if (entries.length > 0) {
    if (sceneManager?.getSceneGroup()?.visible) sceneManager.refreshPcbPreviewGroup();
    status3d.textContent = `${state.model.width}×${state.model.depth}×${state.model.height} mm`;
  }
};

let autoSave: ReturnType<typeof initAutoSave> | null = null;
projectIo = initProjectIo({
  hasActiveEnclosure,
  getDefaultName: () => state.doc.pcbs[0]?.name || t("save.defaultName"),
  setStatus: (text) => {
    status3d.textContent = text;
  },
  buildProjectJson: () =>
    serializeProjectConfig(
      state.doc,
      Object.fromEntries(
        [...state.loadedPcb3dSources.entries()].filter(([id]) => state.doc.pcbs.some((pcb) => pcb.id === id)),
      ),
      snapshotAutoElementEdits(),
    ),
  applyLoadedProject,
  onProjectSaved: () => autoSave?.markSaved(),
  onProjectLoaded: () => autoSave?.markSaved(),
});
autoSave = initAutoSave({
  applyLoadedProject: async (data) => {
    try {
      await applyLoadedProject(data);
    } finally {
      projectIo?.setLoadingProgress(null);
    }
  },
});

// --- Built-in Sample Projects ---
const samplesBtn = document.getElementById("samples-btn") as HTMLButtonElement | null;
const samplesPopover = document.getElementById("samples-popover");
if (samplesBtn && samplesPopover) {
  for (const sample of SAMPLES) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "sample-item";
    item.setAttribute("role", "menuitem");
    item.dataset.sampleId = sample.id;

    const titleEl = document.createElement("span");
    titleEl.className = "sample-item-title";
    titleEl.dataset.i18n = sample.titleKey;
    titleEl.textContent = t(sample.titleKey);

    const descEl = document.createElement("span");
    descEl.className = "sample-item-desc";
    descEl.dataset.i18n = sample.descKey;
    descEl.textContent = t(sample.descKey);

    item.append(titleEl, descEl);
    item.addEventListener("click", () => {
      samplesPopover.classList.remove("open");
      samplesBtn.classList.remove("open");
      void sample.load().then((raw) => projectIo?.loadProjectText(raw, sample.fileName));
    });
    samplesPopover.appendChild(item);
  }

  samplesBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const nextOpen = !samplesPopover.classList.contains("open");
    samplesPopover.classList.toggle("open", nextOpen);
    samplesBtn.classList.toggle("open", nextOpen);
  });

  document.addEventListener("click", (e) => {
    if (!samplesPopover.contains(e.target as Node) && e.target !== samplesBtn) {
      samplesPopover.classList.remove("open");
      samplesBtn.classList.remove("open");
    }
  });
}

// Live UI refresh on EN/FR switch
onLangChange(() => {
  applyI18n();
  renderPcbList();
  renderConfigSelectors();
  syncBoxInputs();
  renderBoxElements();
  renderCustomHoles();
  for (const b of lidViewBtns) {
    const active = state.showLid ? b.dataset.lidView === state.lidViewMode : b.dataset.lidView === "none";
    b.classList.toggle("active", active);
  }
  if (!status3d.dataset.i18n && state.model.width > 0) {
    status3d.textContent = `${state.model.width}×${state.model.depth}×${state.model.height} mm`;
  }
});

// Boot
renderCustomHoles();
switchSidebarTab("box");
sceneManager.warmUp();
recomputeProposals();
resize3D();
