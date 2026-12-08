/**
 * Application composition root: wires the Three.js viewport, CAD scene manager,
 * 3D placement/measurement tools, UI panels, import modal, project I/O, and i18n.
 */
import type { EnclosureProposal } from "./cad/pcbLayout";
import {
  buildProposalFromConfig,
  createEmptyAutoElementEdits,
  isSlopedBox,
  isVerticalPcbMount,
  projectDataToConfig,
  serializeProjectConfig,
  type ProjectFileData,
} from "./cad/project";
import { nextUniqueId } from "./cad/photoPcb";
import { actions, registerActions } from "./ui/actions";
import { getAllowedLids, initBoxConfigPanel, renderConfigSelectors, syncBoxInputs } from "./ui/boxConfigPanel";
import { initCustomPanel, renderCustomHoles } from "./ui/customPanel";
import {
  appVersionEl,
  pane3d,
  quickPcbBtn,
  redoProjectBtn,
  sidebarTabBtns,
  status3d,
  toggleExplodedBtn,
  undoProjectBtn,
} from "./ui/dom";
import { initElementsPanel, renderBoxElements } from "./ui/elementsPanel";
import { applyI18n, onLangChange, t } from "./ui/i18n";
import { initImportModal } from "./ui/importModal";
import { createMeasureTool, type MeasureTool } from "./ui/measureTool";
import { renderPcbList, setMovingPcb } from "./ui/pcbPanel";
import { createPlacementTool } from "./ui/placementTool";
import { initProjectIo, nextPaint } from "./ui/projectIo";
import { buildPcb3dFromText, disposePcb3dModel } from "./ui/sceneHelpers";
import { createSceneManager, type SceneManager } from "./ui/sceneManager";
import { hasActiveEnclosure, projectStore, snapshotAutoElementEdits, state } from "./ui/state";
import { createThreeViewport } from "./ui/threeViewport";
import { initViewportInteractions } from "./ui/viewportInteractions";

declare const __APP_VERSION__: string;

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
    const tab = btn.dataset.tab;
    if (tab === "circuits" || tab === "box" || tab === "lid" || tab === "custom") switchSidebarTab(tab);
  });
}

// --- Core 3D Viewport & Tools ---
let measureTool: MeasureTool | null = null;
let sceneManager: SceneManager | null = null;
let projectIo: ReturnType<typeof initProjectIo> | null = null;

const viewport = createThreeViewport(pane3d, () => {
  measureTool?.onBeforeRender();
});
const { renderer, controls, resize: resize3D } = viewport;

const placement = createPlacementTool(viewport, {
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  rebuild3D: () => sceneManager?.rebuild3D(),
  getLidVisualOffset: () => sceneManager?.getLidVisualOffset() ?? { x: 0, y: 0 },
});
measureTool = createMeasureTool(viewport, placement.positionBadge, () => sceneManager?.getSceneGroup() ?? null);
sceneManager = createSceneManager(viewport, {
  setSaveEnabled: (enabled) => projectIo?.setSaveEnabled(enabled),
  refreshCustomHighlight: placement.refreshCustomHighlight,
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
  state.model.excludedElementIds = state.suppressedAutoIds.size > 0 ? Array.from(state.suppressedAutoIds) : undefined;
  state.model.elementPositionOverrides =
    state.autoRibPosOverrides.size > 0 ? Object.fromEntries(state.autoRibPosOverrides.entries()) : undefined;
  state.model.features = state.model.features
    .filter((f) => !state.suppressedAutoIds.has(f.id))
    .map((f) => state.autoFeatureOverrides.get(f.id) ?? f);
  if (state.doc.customHoles.length > 0) {
    state.model.features = [...state.model.features, ...state.doc.customHoles.map((h) => h.feature)];
  }
  syncBoxInputs();
  renderConfigSelectors();
  renderBoxElements();
  sceneManager?.rebuild3D();
}

function recomputeProposals(autoApply: boolean) {
  renderPcbList();
  renderConfigSelectors();
  state.hasImportedPcb = state.doc.pcbs.length > 0;
  if (state.doc.pcbs.length === 0) state.activePlacements = [];
  if (hasActiveEnclosure() && autoApply) {
    applyProposal(buildProposalFromConfig(state.doc));
  } else if (!hasActiveEnclosure()) {
    sceneManager?.rebuild3D();
  }
}

function refreshAfterHistoryTravel() {
  setMovingPcb(null);
  placement.setPlacingHole(null, true);
  placement.setMovingRib(null);
  state.selectedBoxElemId = null;
  state.selectedCustomId = null;
  recomputeProposals(true);
  renderCustomHoles();
  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((swatch) => {
    swatch.classList.toggle("active", Number(swatch.dataset.box) === state.doc.boxColor);
  });
}

// --- Register Cross-Module UI Actions ---
registerActions({
  dispatchProject: (command) => {
    const changed = projectStore.dispatch({
      ...command,
      reduce: (doc) => {
        const next = command.reduce(doc);
        const allowed = getAllowedLids(next.boxForm, isVerticalPcbMount(next), isSlopedBox(next));
        return allowed.includes(next.lidStyle) ? next : { ...next, lidStyle: allowed[0] };
      },
    });
    if (changed) pruneUnreferencedPcb3dCache();
    return changed;
  },
  undoProject: () => {
    const changed = projectStore.undo();
    if (changed) refreshAfterHistoryTravel();
    return changed;
  },
  redoProject: () => {
    const changed = projectStore.redo();
    if (changed) refreshAfterHistoryTravel();
    return changed;
  },
  subscribeProjectHistory: (listener) => projectStore.subscribe((_doc, canUndo, canRedo) => listener(canUndo, canRedo)),
  rebuild3D: () => sceneManager?.rebuild3D(),
  recomputeProposals,
  setPlacingHole: placement.setPlacingHole,
  startEditingItem: placement.startEditingItem,
  setMovingRib: placement.setMovingRib,
  refreshCustomHighlight: placement.refreshCustomHighlight,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  hidePlacementGuides: placement.hidePlacementGuides,
  refreshPcbPreviewGroup: () => sceneManager?.refreshPcbPreviewGroup(),
  evictPcb3dCache: evictLoadedPcb3dCache,
  setOrbitEnabled: (enabled) => {
    controls.enabled = enabled;
  },
  setCanvasCursor: (cursor) => {
    renderer.domElement.style.cursor = cursor;
  },
});

actions.subscribeProjectHistory((canUndo, canRedo) => {
  undoProjectBtn.disabled = !canUndo;
  redoProjectBtn.disabled = !canRedo;
});
undoProjectBtn.addEventListener("click", () => actions.undoProject());
redoProjectBtn.addEventListener("click", () => actions.redoProject());
window.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const target = event.target as HTMLElement | null;
  const tagName = target?.tagName.toLowerCase();
  if (target?.isContentEditable || tagName === "input" || tagName === "textarea" || tagName === "select") return;

  const key = event.key.toLowerCase();
  if (key === "z") {
    event.preventDefault();
    if (event.shiftKey) actions.redoProject();
    else actions.undoProject();
  } else if (key === "y") {
    event.preventDefault();
    actions.redoProject();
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
  recomputeProposals,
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
    actions.dispatchProject({
      label: appendMode ? "Import PCB" : "Replace imported PCBs",
      reduce: (doc) => ({
        ...doc,
        pcbs: appendMode ? [...doc.pcbs, structuredClone(pcb)] : [structuredClone(pcb)],
        autoElementEdits: appendMode ? doc.autoElementEdits : createEmptyAutoElementEdits(),
      }),
    });
    state.hasImportedPcb = true;
    state.showPcb = true;
    quickPcbBtn.classList.add("active");
    recomputeProposals(true);
    status3d.textContent = `${state.doc.pcbs.length} PCB • ${statusText}`;
  },
});

// --- Project Save / Open ---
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
  applyLoadedProject: async (data: ProjectFileData) => {
    const loadedProject = projectDataToConfig(data);
    const allowedLids = getAllowedLids(
      loadedProject.boxForm,
      isVerticalPcbMount(loadedProject),
      isSlopedBox(loadedProject),
    );
    if (!allowedLids.includes(loadedProject.lidStyle)) loadedProject.lidStyle = allowedLids[0];
    projectStore.replace(loadedProject);
    const maxPcbNum = state.doc.pcbs.reduce((m, p) => Math.max(m, Number(p.id.match(/_(\d+)$/)?.[1] ?? 0)), 0);
    state.pcbSeq = Math.max(state.pcbSeq, state.doc.pcbs.length, maxPcbNum);
    state.customHoleSeq = Math.max(state.customHoleSeq, state.doc.customHoles.length);
    state.hasImportedPcb = state.doc.pcbs.length > 0;

    clearLoadedPcb3dCache();
    document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((s) => {
      s.classList.toggle("active", Number(s.dataset.box) === state.doc.boxColor);
    });
    placement.setPlacingHole(null);
    renderCustomHoles();

    projectIo?.setLoadingProgress(t("status.generatingBox"));
    await nextPaint();
    recomputeProposals(true);
    projectIo?.setLoadingProgress(null);

    const entries = Object.entries(data.pcb3dSources);
    for (let i = 0; i < entries.length; i++) {
      const [id, src] = entries[i];
      status3d.textContent = t("status.loading3dModel", { i: i + 1, total: entries.length });
      await nextPaint();
      const built = buildPcb3dFromText(src.objText, src.mtlText, src.name, src.jsonOrigin);
      state.loadedPcb3dMap.set(id, { group: built.group, info: built.info, alignedToJson: built.alignedToJson });
      state.loadedPcb3dSources.set(id, built.source);
      sceneManager?.refreshPcbPreviewGroup();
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
appVersionEl.textContent = `v${__APP_VERSION__}`;
applyI18n();
renderCustomHoles();
switchSidebarTab("circuits");
sceneManager.warmUp();
recomputeProposals(true);
resize3D();
