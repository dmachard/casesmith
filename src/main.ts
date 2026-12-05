/**
 * Application composition root: wires the Three.js viewport, CAD scene manager,
 * 3D placement/measurement tools, UI panels, import modal, project I/O, and i18n.
 */
import { buildEnclosureConfig, type EnclosureProposal } from "./cad/pcbLayout";
import { serializeProject, type ProjectFileData, type SavedPcb3dSource } from "./cad/project";
import { nextUniqueId } from "./cad/photoPcb";
import { registerActions } from "./ui/actions";
import { getAllowedLids, initBoxConfigPanel, renderConfigSelectors, syncBoxInputs } from "./ui/boxConfigPanel";
import { initCustomPanel, renderCustomHoles } from "./ui/customPanel";
import { pane3d, quickPcbBtn, sidebarTabBtns, status3d, toggleExplodedBtn } from "./ui/dom";
import { initElementsPanel, renderBoxElements } from "./ui/elementsPanel";
import { applyI18n, onLangChange, t } from "./ui/i18n";
import { initImportModal } from "./ui/importModal";
import { createMeasureTool, type MeasureTool } from "./ui/measureTool";
import { renderPcbList } from "./ui/pcbPanel";
import { createPlacementTool } from "./ui/placementTool";
import { initProjectIo, nextPaint } from "./ui/projectIo";
import { buildPcb3dFromText } from "./ui/sceneHelpers";
import { createSceneManager, type SceneManager } from "./ui/sceneManager";
import { hasActiveEnclosure, state } from "./ui/state";
import { createThreeViewport } from "./ui/threeViewport";
import { initViewportInteractions } from "./ui/viewportInteractions";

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
});
measureTool = createMeasureTool(viewport, placement.positionBadge);
sceneManager = createSceneManager(viewport, {
  setSaveEnabled: (enabled) => projectIo?.setSaveEnabled(enabled),
  refreshCustomHighlight: placement.refreshCustomHighlight,
});

// --- Proposal Recomputation ---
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
  sceneManager?.rebuild3D();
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
    sceneManager?.rebuild3D();
  }
}

// --- Register Cross-Module UI Actions ---
registerActions({
  rebuild3D: () => sceneManager?.rebuild3D(),
  recomputeProposals,
  renderConfigSelectors,
  syncBoxInputs,
  setPlacingHole: placement.setPlacingHole,
  startEditingItem: placement.startEditingItem,
  setMovingRib: placement.setMovingRib,
  refreshCustomHighlight: placement.refreshCustomHighlight,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  hidePlacementGuides: placement.hidePlacementGuides,
  refreshPcbPreviewGroup: () => sceneManager?.refreshPcbPreviewGroup(),
  setOrbitEnabled: (enabled) => { controls.enabled = enabled; },
  setCanvasCursor: (cursor) => { renderer.domElement.style.cursor = cursor; },
});

// --- Initialize UI Panels & Canvas Interactions ---
initBoxConfigPanel();
initElementsPanel();
initCustomPanel();
initViewportInteractions(viewport, {
  placement,
  getMeasureTool: () => measureTool,
  setMeasureMode: (active) => measureTool?.setMeasureMode(active),
  switchSidebarTab,
  recomputeProposals,
  rebuild3D: () => sceneManager?.rebuild3D(),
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
projectIo = initProjectIo({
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
applyI18n();
renderCustomHoles();
switchSidebarTab("box");
sceneManager.warmUp();
recomputeProposals(true);
resize3D();
