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
export const sidebarEl = byId("sidebar");
export const sidebarTabBtns = queryAll<HTMLButtonElement>(".sidebar-tabs .tab-btn");
export const tabCountCustom = byId("tab-count-custom");
export const viewBarEl = byId("view-bar");
export const status3d = byId("status-3d");
export const editModeBadgeEl = byId("edit-mode-badge");
export const selectionBadgeEl = byId("selection-badge");
export const metricsEl = byId("metrics");
export const mountFlatBtn = byId<HTMLButtonElement>("mount-flat");
export const mountVerticalBtn = byId<HTMLButtonElement>("mount-vertical");
export const formPillBtns = queryAll<HTMLButtonElement>("#form-pills [data-form]");
export const lidPillBtns = queryAll<HTMLButtonElement>("#lid-pills [data-lid]");
export const screwSizeBtns = queryAll<HTMLButtonElement>(
  "#screw-size-pills .seg-btn, #slide-screw-size-pills .seg-btn",
);
export const screwCountBtns = queryAll<HTMLButtonElement>("#screw-count-pills .seg-btn");
export const slideStyleBtns = queryAll<HTMLButtonElement>("#slide-style-pills .seg-btn");
export const swivelModeBtns = queryAll<HTMLButtonElement>("#swivel-mode-pills .seg-btn");
export const wallThickInput = byId<HTMLInputElement>("wall-thick-input");
export const floorThickInput = byId<HTMLInputElement>("floor-thick-input");
export const lidThickInput = byId<HTMLInputElement>("lid-thick-input");
export const lidClearanceInput = byId<HTMLInputElement>("lid-clearance-input");
export const domedLidBtn = byId<HTMLButtonElement>("domed-lid-btn");
export const magnetSizeBtns = queryAll<HTMLButtonElement>("#magnet-size-pills .seg-btn");
export const lidVentBtn = byId<HTMLButtonElement>("lid-vent-btn");
export const lidRibsBtn = byId<HTMLButtonElement>("lid-ribs-btn");
export const hingeStyleBtns = queryAll<HTMLButtonElement>("#hinge-style-pills .seg-btn");
export const hingeLatchStyleBtns = queryAll<HTMLButtonElement>("#hinge-latch-style-pills .seg-btn");
export const hingeLatchEdgeBtns = queryAll<HTMLButtonElement>("#hinge-latch-edge-pills .seg-btn");
export const hingeCountBtns = queryAll<HTMLButtonElement>("#hinge-count-pills .seg-btn");
export const lidBorderModeBtns = queryAll<HTMLButtonElement>("#lid-border-mode-pills .seg-btn");
export const lidPatternBtns = queryAll<HTMLButtonElement>("#lid-pattern-pills .seg-btn");
export const lidPatternModeBtns = queryAll<HTMLButtonElement>("#lid-pattern-mode-pills .seg-btn");
export const boxSection = byId("box-section");
export const resetAutoPortsBtn = byId<HTMLButtonElement>("reset-auto-ports");
export const exportSection = byId("export-section");
export const printWarningEl = byId("print-warning");
export const export3mfBtn = byId<HTMLButtonElement>("export-3mf");
export const exportStlSelect = byId<HTMLSelectElement>("export-stl-select");
export const layoutColBtn = byId<HTMLButtonElement>("layout-col");
export const layoutRowBtn = byId<HTMLButtonElement>("layout-row");
export const layoutStackBtn = byId<HTMLButtonElement>("layout-stack");
export const ventToggleBtn = byId<HTMLButtonElement>("vent-toggle-btn");
export const wallVentPatternBtns = queryAll<HTMLButtonElement>("#wall-vent-pattern-pills .seg-btn");
export const wallVentCountInput = byId<HTMLInputElement>("wall-vent-count-input");
export const wallVentHeightInput = byId<HTMLInputElement>("wall-vent-height-input");
export const lidVentPatternBtns = queryAll<HTMLButtonElement>("#lid-vent-pattern-pills .seg-btn");
export const lidVentCountInput = byId<HTMLInputElement>("lid-vent-count-input");
export const lidVentLengthInput = byId<HTMLInputElement>("lid-vent-length-input");
export const slopedFaceBtn = byId<HTMLButtonElement>("sloped-face-btn");
export const reinforcedBtn = byId<HTMLButtonElement>("reinforced-btn");
export const mountingTabsBtn = byId<HTMLButtonElement>("mounting-tabs-btn");
export const mountingTabsSizeBtns = queryAll<HTMLButtonElement>("#mounting-tabs-size-pills .seg-btn");
export const mountingTabsPlaceBtns = queryAll<HTMLButtonElement>("#mounting-tabs-place-pills .seg-btn");
export const mountingTabsCountBtns = queryAll<HTMLButtonElement>("#mounting-tabs-count-pills .seg-btn");
export const keyholeMountsBtn = byId<HTMLButtonElement>("keyhole-mounts-btn");
export const dinClipBtn = byId<HTMLButtonElement>("din-clip-btn");
export const dinSizeBtns = queryAll<HTMLButtonElement>("#din-size-pills .seg-btn");
export const gasketGrooveBtn = byId<HTMLButtonElement>("gasket-groove-btn");
export const wallFlutesBtn = byId<HTMLButtonElement>("wall-flutes-btn");
export const wallPatternBtns = queryAll<HTMLButtonElement>("#wall-pattern-pills .seg-btn");
export const wallPatternModeBtns = queryAll<HTMLButtonElement>("#wall-pattern-mode-pills .seg-btn");
export const lidPryNotchBtn = byId<HTMLButtonElement>("lid-pry-notch-btn");
export const lidButtonSleevesBtn = byId<HTMLButtonElement>("lid-button-sleeves-btn");
export const dividersBtn = byId<HTMLButtonElement>("dividers-btn");
export const dividerDirBtns = queryAll<HTMLButtonElement>("#divider-dir-pills .seg-btn");
export const dividerCountInput = byId<HTMLInputElement>("divider-count-input");
export const dividerThickInput = byId<HTMLInputElement>("divider-thick-input");
export const dividersScoopBtn = byId<HTMLButtonElement>("dividers-scoop-btn");
export const stackableBtn = byId<HTMLButtonElement>("stackable-btn");
export const stackablePreviewBtns = queryAll<HTMLButtonElement>("#stackable-preview-pills [data-stackpreview]");
export const feetBtn = byId<HTMLButtonElement>("feet-btn");
export const feetHeightInput = byId<HTMLInputElement>("feet-height-input");
export const mountingTabsLinkedBtn = byId<HTMLButtonElement>("mounting-tabs-linked-btn");
export const feetLinkedBtn = byId<HTMLButtonElement>("feet-linked-btn");
export const handlesBtn = byId<HTMLButtonElement>("handles-btn");
export const handleStyleBtns = queryAll<HTMLButtonElement>("#handle-style-pills .seg-btn");
export const handlePlacementBtns = queryAll<HTMLButtonElement>("#handle-placement-pills .seg-btn");
export const handleLinkedBtn = byId<HTMLButtonElement>("handle-linked-btn");
export const handleWInput = byId<HTMLInputElement>("handle-w-input");
export const handleHInput = byId<HTMLInputElement>("handle-h-input");
export const boxWidthInput = byId<HTMLInputElement>("box-width-input");
export const boxDepthInput = byId<HTMLInputElement>("box-depth-input");
export const boxHeightInput = byId<HTMLInputElement>("box-height-input");
export const resetBoxHeightBtn = byId<HTMLButtonElement>("reset-box-height");
export const cornerToggleBtn = byId<HTMLButtonElement>("corner-toggle-btn");
export const cornerSizeInput = byId<HTMLInputElement>("corner-size-input");
export const cylFlatSideBtns = queryAll<HTMLButtonElement>("#cyl-flat-pills .seg-btn");
export const cornerStyleBtns = queryAll<HTMLButtonElement>("#corner-style-pills .seg-btn");
export const customEditorSection = byId("custom-editor-section");
export const pcbImportPanel = byId("pcb-import-panel");
export const customPresetGrid = byId("custom-preset-grid");
export const customHoleBtn = byId<HTMLButtonElement>("custom-hole-btn");
export const customDiamRow = byId("custom-diam-row");
export const customDiamInput = byId<HTMLInputElement>("custom-diam-input");
export const customDiamDepth = byId<HTMLInputElement>("custom-diam-depth");
export const customRectBtn = byId<HTMLButtonElement>("custom-rect-btn");
export const customRectRow = byId("custom-rect-row");
export const customRectW = byId<HTMLInputElement>("custom-rect-w");
export const customRectH = byId<HTMLInputElement>("custom-rect-h");
export const customRectDepth = byId<HTMLInputElement>("custom-rect-depth");
export const customTextBtn = byId<HTMLButtonElement>("custom-text-btn");
export const customTextRow = byId("custom-text-row");
export const customTextInput = byId<HTMLTextAreaElement>("custom-text-input");
export const customTextAlignBtns = queryAll<HTMLButtonElement>("#custom-text-align .seg-btn");
export const customTextModeBtns = queryAll<HTMLButtonElement>("#custom-text-mode .seg-btn");
export const customTextFontSelect = byId<HTMLSelectElement>("custom-text-font-select");
export const customTextSize = byId<HTMLInputElement>("custom-text-size");
export const customSvgBtn = byId<HTMLButtonElement>("custom-svg-btn");
export const customSvgRow = byId("custom-svg-row");
export const customSvgGrid = byId("custom-svg-grid");
export const customSvgSize = byId<HTMLInputElement>("custom-svg-size");
export const customSvgDepth = byId<HTMLInputElement>("custom-svg-depth");
export const customSvgModeBtns = queryAll<HTMLButtonElement>("#custom-svg-mode .seg-btn");
export const customScreenRow = byId("custom-screen-row");
export const placeHintEl = byId("place-hint");
export const placeBarEl = byId("place-bar");
export const placeBarLabelEl = byId("place-bar-label");
export const placeRotateBtn = byId<HTMLButtonElement>("place-rotate-btn");
export const placeCancelBtn = byId<HTMLButtonElement>("place-cancel-btn");
export const dimBadge1 = byId("dim-badge-1");
export const dimBadge2 = byId("dim-badge-2");
export const dimBadge3 = byId("dim-badge-3");
export const dimBadge4 = byId("dim-badge-4");
export const quickLidBtn = byId<HTMLButtonElement>("quick-lid");
export const visibilityMenuWrap = byId("visibility-menu-wrap");
export const visibilityMenuBtn = byId<HTMLButtonElement>("visibility-menu-btn");
export const visibilityMenu = byId("visibility-menu");
export const lidViewMenu = byId("lid-view-menu");
export const lidViewBtns = queryAll<HTMLButtonElement>("#lid-view-menu [data-lid-view]");
export const animateLidBtn = byId<HTMLButtonElement>("animate-lid");
export const fitCameraBtn = byId<HTMLButtonElement>("fit-camera-btn");
export const toggleDimsBtn = byId<HTMLButtonElement>("toggle-dims");
export const toggleSectionBtn = byId<HTMLButtonElement>("toggle-section");
export const sectionSlider = byId<HTMLInputElement>("section-slider");
export const toggleTouchEditBtn = byId<HTMLButtonElement>("toggle-touch-edit");
