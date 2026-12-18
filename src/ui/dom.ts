// Static DOM helpers & references (index.html). Evaluated at module load.

/** Looks up a required DOM element by `id`, throwing immediately if missing from `index.html`. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element: #${id}`);
  return el as T;
}

/** Queries all elements matching `selector` into a typed array. */
export function queryAll<T extends Element = HTMLElement>(selector: string): T[] {
  return Array.from(document.querySelectorAll<T>(selector));
}

/** Attaches a `click` listener passing the clicked element and `MouseEvent` to every item in `elements`. */
export function onClickAll<T extends HTMLElement>(
  elements: readonly T[],
  handler: (el: T, e: MouseEvent) => void,
): void {
  for (const el of elements) {
    el.addEventListener("click", (e) => handler(el, e));
  }
}

export const pane3d = byId("pane-3d");
export const appVersionEl = byId("app-version");
export const sidebarEl = byId("sidebar");
export const sidebarTabBtns = queryAll<HTMLButtonElement>(".sidebar-tabs .tab-btn");
export const tabCountBox = byId("tab-count-box");
export const tabCountLid = byId("tab-count-lid");
export const tabCountCustom = byId("tab-count-custom");
export const viewBarEl = byId("view-bar");
export const status3d = byId("status-3d");
export const selectionBadgeEl = byId("selection-badge");
export const undoProjectBtn = byId<HTMLButtonElement>("undo-project");
export const redoProjectBtn = byId<HTMLButtonElement>("redo-project");
export const metricsEl = byId("metrics");
export const pcbListSection = byId("pcb-list-section");
export const pcbListEl = byId("pcb-list");
export const pcbInspectorSection = byId("pcb-inspector-section");
export const pcbInspectorEl = byId("pcb-inspector");
export const proposalsSection = byId("proposals-section");
export const pcbMountSection = byId("pcb-mount-section");
export const mountFlatBtn = byId<HTMLButtonElement>("mount-flat");
export const mountVerticalBtn = byId<HTMLButtonElement>("mount-vertical");
export const layoutSection = byId("layout-section");
export const formPillBtns = queryAll<HTMLButtonElement>("#form-pills [data-form]");
export const lidPillBtns = queryAll<HTMLButtonElement>("#lid-pills [data-lid]");
export const screwOptsEl = byId("screw-opts");
export const screwSizeBtns = queryAll<HTMLButtonElement>(
  "#screw-size-pills .seg-btn, #slide-screw-size-pills .seg-btn",
);
export const screwCountBtns = queryAll<HTMLButtonElement>("#screw-count-pills .seg-btn");
export const screwsInvertedBtn = byId<HTMLButtonElement>("screws-inverted-btn");
export const slideOptsEl = byId("slide-opts");
export const slideStyleBtns = queryAll<HTMLButtonElement>("#slide-style-pills .seg-btn");
export const slideLockBtn = byId<HTMLButtonElement>("slide-lock-btn");
export const slideThumbBtn = byId<HTMLButtonElement>("slide-thumb-btn");
export const slideScrewSizeRow = byId("slide-screw-size-row");
export const clamshellOptsEl = byId("clamshell-opts");
export const clamshellScrewsBtn = byId<HTMLButtonElement>("clamshell-screws-btn");
export const swivelOptsEl = byId("swivel-opts");
export const swivelModeBtns = queryAll<HTMLButtonElement>("#swivel-mode-pills .seg-btn");
export const wallThickInput = byId<HTMLInputElement>("wall-thick-input");
export const floorThickInput = byId<HTMLInputElement>("floor-thick-input");
export const lidThickInput = byId<HTMLInputElement>("lid-thick-input");
export const lidClearanceInput = byId<HTMLInputElement>("lid-clearance-input");
export const domedLidBtn = byId<HTMLButtonElement>("domed-lid-btn");
export const magnetClosureBtn = byId<HTMLButtonElement>("magnet-closure-btn");
export const magnetSizeRow = byId("magnet-size-row");
export const magnetSizeBtns = queryAll<HTMLButtonElement>("#magnet-size-pills .seg-btn");
export const lidChamferBtn = byId<HTMLButtonElement>("lid-chamfer-btn");
export const lidVentBtn = byId<HTMLButtonElement>("lid-vent-btn");
export const lidChamferSizeRow = byId("lid-chamfer-size-row");
export const lidChamferSizeInput = byId<HTMLInputElement>("lid-chamfer-size-input");
export const lidFlutesBtn = byId<HTMLButtonElement>("lid-flutes-btn");
export const lidBorderBtn = byId<HTMLButtonElement>("lid-border-btn");
export const lidRibsBtn = byId<HTMLButtonElement>("lid-ribs-btn");
export const splitLidBtn = byId<HTMLButtonElement>("split-lid-btn");
export const lidSnapLatchesBtn = byId<HTMLButtonElement>("lid-snap-latches-btn");
export const hingeOptsRow = byId("hinge-opts");
export const hingeCountBtns = queryAll<HTMLButtonElement>("#hinge-count-pills .seg-btn");
export const hingeStopBtn = byId<HTMLButtonElement>("hinge-stop-btn");
export const hingeStopAngleRow = byId("hinge-stop-angle-row");
export const hingeStopAngleInput = byId<HTMLInputElement>("hinge-stop-angle-input");
export const lidBorderModeRow = byId("lid-border-mode-row");
export const lidBorderModeBtns = queryAll<HTMLButtonElement>("#lid-border-mode-pills .seg-btn");
export const lidPatternRow = byId("lid-pattern-row");
export const lidPatternBtns = queryAll<HTMLButtonElement>("#lid-pattern-pills .seg-btn");
export const lidPatternModeBtns = queryAll<HTMLButtonElement>("#lid-pattern-mode-pills .seg-btn");
export const lidThickSection = byId("lid-thick-section");
export const boxSection = byId("box-section");
export const boxElementsSection = byId("box-elements-section");
export const boxElementsListEl = byId("box-elements-list");
export const boxElemInspectorSection = byId("box-elem-inspector-section");
export const boxElemInspectorEl = byId("box-elem-inspector");
export const resetAutoPortsBtn = byId<HTMLButtonElement>("reset-auto-ports");
export const lidElementsSection = byId("lid-elements-section");
export const lidElementsListEl = byId("lid-elements-list");
export const lidElemInspectorSection = byId("lid-elem-inspector-section");
export const lidElemInspectorEl = byId("lid-elem-inspector");
export const resetLidElementsBtn = byId<HTMLButtonElement>("reset-lid-elements");
export const exportSection = byId("export-section");
export const printWarningEl = byId("print-warning");
export const export3mfBtn = byId<HTMLButtonElement>("export-3mf");
export const exportStlSelect = byId<HTMLSelectElement>("export-stl-select");
export const layoutColBtn = byId<HTMLButtonElement>("layout-col");
export const layoutRowBtn = byId<HTMLButtonElement>("layout-row");
export const layoutStackBtn = byId<HTMLButtonElement>("layout-stack");
export const ventToggleBtn = byId<HTMLButtonElement>("vent-toggle-btn");
export const wallVentDimsRow = byId("wall-vent-dims-row");
export const wallVentPatternBtns = queryAll<HTMLButtonElement>("#wall-vent-pattern-pills .seg-btn");
export const wallVentCountInput = byId<HTMLInputElement>("wall-vent-count-input");
export const wallVentHeightInput = byId<HTMLInputElement>("wall-vent-height-input");
export const lidVentDimsRow = byId("lid-vent-dims-row");
export const lidVentPatternBtns = queryAll<HTMLButtonElement>("#lid-vent-pattern-pills .seg-btn");
export const lidVentCountInput = byId<HTMLInputElement>("lid-vent-count-input");
export const lidVentLengthInput = byId<HTMLInputElement>("lid-vent-length-input");
export const slopedFaceBtn = byId<HTMLButtonElement>("sloped-face-btn");
export const slopedAngleRow = byId("sloped-angle-row");
export const slopedAngleInput = byId<HTMLInputElement>("sloped-angle-input");
export const reinforcedBtn = byId<HTMLButtonElement>("reinforced-btn");
export const reinforcedExteriorBtn = byId<HTMLButtonElement>("reinforced-exterior-btn");
export const mountingTabsBtn = byId<HTMLButtonElement>("mounting-tabs-btn");
export const mountingTabsSizeRow = byId("mounting-tabs-size-row");
export const mountingTabsSizeBtns = queryAll<HTMLButtonElement>("#mounting-tabs-size-pills .seg-btn");
export const mountingTabsPlaceBtns = queryAll<HTMLButtonElement>("#mounting-tabs-place-pills .seg-btn");
export const mountingTabsCountBtns = queryAll<HTMLButtonElement>("#mounting-tabs-count-pills .seg-btn");
export const keyholeMountsBtn = byId<HTMLButtonElement>("keyhole-mounts-btn");
export const dinClipBtn = byId<HTMLButtonElement>("din-clip-btn");
export const dinOptsRow = byId("din-opts-row");
export const dinSizeBtns = queryAll<HTMLButtonElement>("#din-size-pills .seg-btn");
export const dinWidthInput = byId<HTMLInputElement>("din-width-input");
export const gasketGrooveBtn = byId<HTMLButtonElement>("gasket-groove-btn");
export const wallFlutesBtn = byId<HTMLButtonElement>("wall-flutes-btn");
export const wallPatternRow = byId("wall-pattern-row");
export const wallPatternBtns = queryAll<HTMLButtonElement>("#wall-pattern-pills .seg-btn");
export const wallPatternModeBtns = queryAll<HTMLButtonElement>("#wall-pattern-mode-pills .seg-btn");
export const baseChamferBtn = byId<HTMLButtonElement>("base-chamfer-btn");
export const baseChamferSizeRow = byId("base-chamfer-size-row");
export const baseChamferSizeInput = byId<HTMLInputElement>("base-chamfer-size-input");
export const lidPryNotchBtn = byId<HTMLButtonElement>("lid-pry-notch-btn");
export const dividersBtn = byId<HTMLButtonElement>("dividers-btn");
export const dividersOptsRow = byId("dividers-opts-row");
export const dividersDimsRow = byId("dividers-dims-row");
export const dividerDirBtns = queryAll<HTMLButtonElement>("#divider-dir-pills .seg-btn");
export const dividerCountInput = byId<HTMLInputElement>("divider-count-input");
export const dividerThickInput = byId<HTMLInputElement>("divider-thick-input");
export const dividersRoundedBtn = byId<HTMLButtonElement>("dividers-rounded-btn");
export const dividersScoopBtn = byId<HTMLButtonElement>("dividers-scoop-btn");
export const stackableBtn = byId<HTMLButtonElement>("stackable-btn");
export const feetBtn = byId<HTMLButtonElement>("feet-btn");
export const feetHeightRow = byId("feet-height-row");
export const feetCountInput = byId<HTMLInputElement>("feet-count-input");
export const feetDiameterInput = byId<HTMLInputElement>("feet-diameter-input");
export const feetHeightInput = byId<HTMLInputElement>("feet-height-input");
export const handlesBtn = byId<HTMLButtonElement>("handles-btn");
export const handlesDimsRow = byId("handles-dims-row");
export const handleWInput = byId<HTMLInputElement>("handle-w-input");
export const handleHInput = byId<HTMLInputElement>("handle-h-input");
export const freeWidthRow = byId("free-width-row");
export const freeWidthLabel = byId("free-width-label");
export const boxWidthInput = byId<HTMLInputElement>("box-width-input");
export const freeDepthRow = byId("free-depth-row");
export const boxDepthInput = byId<HTMLInputElement>("box-depth-input");
export const boxHeightInput = byId<HTMLInputElement>("box-height-input");
export const resetBoxHeightBtn = byId<HTMLButtonElement>("reset-box-height");
export const cornerToggleBtn = byId<HTMLButtonElement>("corner-toggle-btn");
export const cornerOptsRow = byId("corner-opts-row");
export const cornerSizeWrap = byId("corner-size-wrap");
export const cornerSizeInput = byId<HTMLInputElement>("corner-size-input");
export const cornerStyleBtns = queryAll<HTMLButtonElement>("#corner-style-pills .seg-btn");
export const customEditorSection = byId("custom-editor-section");
export const customEditorTitle = byId("custom-editor-title");
export const customPcbBtn = byId<HTMLButtonElement>("custom-pcb-btn");
export const pcbImportPanel = byId("pcb-import-panel");
export const customPresetBtn = byId<HTMLButtonElement>("custom-preset-btn");
export const customPresetRow = byId("custom-preset-row");
export const customPresetGrid = byId("custom-preset-grid");
export const customHoleBtn = byId<HTMLButtonElement>("custom-hole-btn");
export const customDiamRow = byId("custom-diam-row");
export const customDiamInput = byId<HTMLInputElement>("custom-diam-input");
export const customDiamDepth = byId<HTMLInputElement>("custom-diam-depth");
export const placeCustomDiamBtn = byId<HTMLButtonElement>("place-custom-diam");
export const customRectBtn = byId<HTMLButtonElement>("custom-rect-btn");
export const customRectRow = byId("custom-rect-row");
export const customRectW = byId<HTMLInputElement>("custom-rect-w");
export const customRectH = byId<HTMLInputElement>("custom-rect-h");
export const customRectDepth = byId<HTMLInputElement>("custom-rect-depth");
export const placeCustomRectBtn = byId<HTMLButtonElement>("place-custom-rect");
export const customTextBtn = byId<HTMLButtonElement>("custom-text-btn");
export const customTextRow = byId("custom-text-row");
export const customTextInput = byId<HTMLTextAreaElement>("custom-text-input");
export const customTextAlignBtns = queryAll<HTMLButtonElement>("#custom-text-align .seg-btn");
export const customTextModeBtns = queryAll<HTMLButtonElement>("#custom-text-mode .seg-btn");
export const customTextFontSelect = byId<HTMLSelectElement>("custom-text-font-select");
export const customTextSize = byId<HTMLInputElement>("custom-text-size");
export const placeCustomTextBtn = byId<HTMLButtonElement>("place-custom-text");
export const placeHintEl = byId("place-hint");
export const placeBarEl = byId("place-bar");
export const placeBarLabelEl = byId("place-bar-label");
export const placeRotateBtn = byId<HTMLButtonElement>("place-rotate-btn");
export const placeCancelBtn = byId<HTMLButtonElement>("place-cancel-btn");
export const dimBadge1 = byId("dim-badge-1");
export const dimBadge2 = byId("dim-badge-2");
export const dimBadge3 = byId("dim-badge-3");
export const dimBadge4 = byId("dim-badge-4");
export const customHolesListEl = byId("custom-holes-list");
export const customInspectorSection = byId("custom-inspector-section");
export const customInspectorEl = byId("custom-inspector");
export const quickLidBtn = byId<HTMLButtonElement>("quick-lid");
export const quickPcbBtn = byId<HTMLButtonElement>("quick-pcb");
export const toggleExplodedBtn = byId<HTMLButtonElement>("toggle-exploded");
export const animateLidBtn = byId<HTMLButtonElement>("animate-lid");
export const fitCameraBtn = byId<HTMLButtonElement>("fit-camera-btn");
export const toggleDimsBtn = byId<HTMLButtonElement>("toggle-dims");
export const toggleMeasureBtn = byId<HTMLButtonElement>("toggle-measure");
export const toggleTouchEditBtn = byId<HTMLButtonElement>("toggle-touch-edit");
