import {
  computeAutoRoundFlat,
  suggestCylinderFlatDepth,
  type BoxForm,
  type LidStyle,
  type CornerStyle,
} from "../../cad/pcb/pcbLayout";
import {
  type DividerDirection,
  type HandleStyle,
  type SlideStyle,
  type TextMode,
  type WallPattern,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { clonePcbSpec } from "../../cad/project/project";
import { patchBoxConfig, setCornerStyle, setGasketGroove, type BoxConfigPatch } from "../../cad/project/projectStore";
import {
  mountFlatBtn,
  mountVerticalBtn,
  formPillBtns,
  lidPillBtns,
  layoutColBtn,
  layoutRowBtn,
  layoutStackBtn,
  screwSizeBtns,
  screwCountBtns,
  screwsInvertedBtn,
  heatSetInsertsBtn,
  wallThickInput,
  floorThickInput,
  lidThickInput,
  lidClearanceInput,
  domedLidBtn,
  magnetClosureBtn,
  magnetSizeBtns,
  lidChamferBtn,
  lidChamferSizeInput,
  lidFlutesBtn,
  lidBorderBtn,
  lidRibsBtn,
  splitLidBtn,
  lidSnapLatchesBtn,
  lidBorderModeBtns,
  lidPatternBtns,
  lidPatternModeBtns,
  cornerToggleBtn,
  cornerStyleBtns,
  cornerSizeInput,
  cylFlatDepthInput,
  cylFlatSideBtns,
  slideStyleBtns,
  slideLockBtn,
  slideThumbBtn,
  clamshellScrewsBtn,
  ventToggleBtn,
  lidVentBtn,
  wallVentPatternBtns,
  wallVentCountInput,
  wallVentHeightInput,
  lidVentPatternBtns,
  lidVentCountInput,
  lidVentLengthInput,
  slopedFaceBtn,
  swivelModeBtns,
  hingeStyleBtns,
  hingePinDiameterInput,
  hingeLatchBtn,
  hingeLatchStyleBtns,
  hingeLatchEdgeBtns,
  hingeCountBtns,
  hingeStopBtn,
  hingeStopAngleInput,
  slopedAngleInput,
  reinforcedBtn,
  reinforcedExteriorBtn,
  mountingTabsBtn,
  mountingTabsSizeBtns,
  mountingTabsPlaceBtns,
  mountingTabsCountBtns,
  keyholeMountsBtn,
  dinClipBtn,
  dinSizeBtns,
  dinWidthInput,
  gasketGrooveBtn,
  wallFlutesBtn,
  wallPatternBtns,
  wallPatternModeBtns,
  baseChamferBtn,
  baseChamferSizeInput,
  lidPryNotchBtn,
  dividersBtn,
  dividerDirBtns,
  dividerCountInput,
  dividerThickInput,
  dividersRoundedBtn,
  dividersScoopBtn,
  stackableBtn,
  stackablePreviewBtns,
  feetBtn,
  feetCountInput,
  feetDiameterInput,
  feetHeightInput,
  feetLinkedBtn,
  mountingTabsLinkedBtn,
  handlesBtn,
  handleStyleBtns,
  handlePlacementBtns,
  handleLinkedBtn,
  handleWInput,
  handleHInput,
  boxWidthInput,
  boxDepthInput,
  boxHeightInput,
  resetBoxHeightBtn,
  onClickAll,
} from "../dom";
import { state } from "../state";
import {
  type MountingTabPlacement,
  type ScrewSize,
  type VentilationMode,
  type VentPattern,
} from "../../cad/enclosure/enclosure";
import { renderBoxElements } from "./elementsPanel";
import { actions } from "../actions";

import {
  combineVentilation,
  lastCornerStyle,
  renderConfigSelectors,
  setLastCornerStyle,
  syncBoxInputs,
} from "./boxConfigSync";
export { renderConfigSelectors, syncBoxInputs };
function dispatchConfig(label: string, patch: BoxConfigPatch, recompute = true): void {
  actions.dispatchProject(patchBoxConfig(label, patch));
  if (recompute) actions.recomputeProposals(true);
}

function bindClampedInput(
  input: HTMLInputElement,
  field: keyof BoxConfigPatch,
  label: string,
  min: number,
  max: number,
  roundFactor = 10,
  onInvalid: (() => void) | null = renderConfigSelectors,
): void {
  input.addEventListener("change", () => {
    const v = Number(input.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(min, Math.min(max, Math.round(v * roundFactor) / roundFactor));
      dispatchConfig(label, { [field]: clamped } as BoxConfigPatch);
    } else if (onInvalid) {
      onInvalid();
    }
  });
}

function bindDimInput(
  input: HTMLInputElement,
  min: number,
  max: number,
  label: string,
  field: "customWidth" | "customDepth" | "customHeight",
): void {
  input.addEventListener("change", () => {
    const v = Number(input.value);
    if (Number.isFinite(v) && v >= min) {
      const clamped = Math.min(max, Math.max(min, Math.round(v * 10) / 10));
      dispatchConfig(label, { [field]: clamped });
    } else {
      syncBoxInputs();
    }
  });
}

/** Wires click and change listeners for all enclosure form, lid, thickness, option, and dimension controls. */
const PATTERN_SVG_BODY: Record<WallPattern, string> = {
  flutes: '<path d="M4 3v14M8 3v14M12 3v14M16 3v14"/>',
  rings: '<circle cx="10" cy="10" r="2.2"/><circle cx="10" cy="10" r="5.2"/><circle cx="10" cy="10" r="8"/>',
  chevron: '<path d="M2 5l8 4 8-4M2 10l8 4 8-4M2 15l8 4 8-4"/>',
  diamond: '<path d="M10 2l8 8-8 8-8-8zM10 6l4 4-4 4-4-4z"/>',
  geo: '<rect x="2.5" y="3.5" width="15" height="13"/><path d="M2.5 3.5L10 10l7.5-6.5M2.5 16.5L10 10l7.5 6.5"/>',
  dots: '<circle cx="5" cy="5" r="1.2"/><circle cx="10" cy="5" r="1.2"/><circle cx="15" cy="5" r="1.2"/><circle cx="5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/><circle cx="5" cy="15" r="1.2"/><circle cx="10" cy="15" r="1.2"/><circle cx="15" cy="15" r="1.2"/>',
  hex: '<path d="M6 3l3.5 2v4L6 11 2.5 9V5zM14 3l3.5 2v4L14 11l-3.5-2V5zM10 9l3.5 2v4L10 17l-3.5-2v-4z"/>',
  waves: '<path d="M2 5c2.7-2 5.3 2 8 0s5.3-2 8 0M2 10c2.7-2 5.3 2 8 0s5.3-2 8 0M2 15c2.7-2 5.3 2 8 0s5.3-2 8 0"/>',
  triangles: '<path d="M2 9l4-6 4 6zM10 9l4-6 4 6zM6 17l4-6 4 6z"/>',
  grid: '<path d="M2.5 7h15M2.5 13h15M7 2.5v15M13 2.5v15"/>',
  weave: '<path d="M2 5h7M11 9h7M2 13h7M11 17h7M5 9v7M15 2v7"/>',
  scales: '<path d="M2 7a4 4 0 0 0 8 0a4 4 0 0 0 8 0M6 12a4 4 0 0 0 8 0M2 16a4 4 0 0 0 8 0a4 4 0 0 0 8 0"/>',
  voronoi: '<path d="M10 2L6 7l-4 1M10 2l5 4 3 1M6 7l3 5-5 5M15 6l-6 6 5 6M9 12l7 1"/>',
};

const VENT_PATTERN_SVG_BODY: Record<VentPattern, string> = {
  slots: PATTERN_SVG_BODY.flutes,
  hex: PATTERN_SVG_BODY.hex,
  dots: PATTERN_SVG_BODY.dots,
  grid: PATTERN_SVG_BODY.grid,
  diagonal: '<path d="M3 10l7-7M5 16L16 5M10 17l7-7"/>',
};

function attachPatternPreviews(
  buttons: readonly HTMLButtonElement[],
  datasetKey: "pattern" | "ventpat" = "pattern",
  svgMap: Record<string, string> = PATTERN_SVG_BODY,
): void {
  const ns = "http://www.w3.org/2000/svg";
  for (const btn of buttons) {
    if (btn.querySelector(".pat-ico")) continue;
    const pat = btn.dataset[datasetKey];
    if (!pat || !(pat in svgMap)) continue;
    const label = document.createElement("span");
    label.className = "pat-label";
    if (btn.dataset.i18n) {
      label.dataset.i18n = btn.dataset.i18n;
      delete btn.dataset.i18n;
    }
    label.textContent = btn.textContent?.trim() ?? pat;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "pat-ico");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = svgMap[pat]!;
    btn.replaceChildren(svg, label);
  }
}

export function initBoxConfigPanel(): void {
  // --- Enclosure controls & view bar ---
  onClickAll(formPillBtns, (btn) => {
    const boxForm = (btn.dataset.form as BoxForm) ?? "box";
    const patch: BoxConfigPatch = { boxForm };
    if (boxForm === "round" && state.doc.cylinderFlatSides.length === 0) {
      const autoFlat = computeAutoRoundFlat(
        state.doc.pcbs.map(clonePcbSpec),
        state.doc.multiLayout,
        state.doc.lidStyle,
        state.doc.wallThickness,
      );
      if (autoFlat) {
        patch.cylinderFlatSides = autoFlat.sides;
        patch.cylinderFlatDepth = autoFlat.depth;
      }
    }
    dispatchConfig("Change enclosure form", patch);
  });
  onClickAll(lidPillBtns, (btn) => {
    if (btn.disabled) return;
    dispatchConfig("Change lid style", { lidStyle: (btn.dataset.lid as LidStyle) ?? "snap" });
  });
  onClickAll(screwSizeBtns, (btn) => {
    dispatchConfig("Change screw size", { screwSize: (btn.dataset.size as ScrewSize) ?? "M3" });
  });
  onClickAll(screwCountBtns, (btn) => {
    dispatchConfig("Change screw count", { screwCount: (Number(btn.dataset.count) as 2 | 4 | 6) || 4 });
  });
  screwsInvertedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle inverted screws", { screwsInverted: !state.doc.screwsInverted });
  });
  heatSetInsertsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle heat-set inserts", { heatSetInserts: !state.doc.heatSetInserts });
  });
  onClickAll(slideStyleBtns, (btn) => {
    const slideStyle = (btn.dataset.slideStyle as SlideStyle) ?? "inner";
    dispatchConfig("Change slide rail style", { slideStyle, slideOuter: slideStyle === "outer" });
  });
  slideLockBtn.addEventListener("click", () => {
    dispatchConfig("Toggle slide lock screw", { slideLockScrew: !state.doc.slideLockScrew });
  });
  slideThumbBtn.addEventListener("click", () => {
    dispatchConfig("Toggle slide thumb notch", { slideThumbNotch: !state.doc.slideThumbNotch });
  });
  clamshellScrewsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle clamshell screws", { clamshellScrews: !state.doc.clamshellScrews });
  });
  onClickAll(swivelModeBtns, (btn) => {
    const swivelMode = btn.dataset.swivelMode === "snap" ? "snap" : "screw";
    dispatchConfig("Change swivel pivot mode", { swivelMode });
  });
  onClickAll(hingeStyleBtns, (btn) => {
    const hingeStyle = btn.dataset.hingestyle === "pin" ? "pin" : btn.dataset.hingestyle === "clip" ? "clip" : "snap";
    dispatchConfig("Change hinge style", { hingeStyle });
  });
  hingeLatchBtn.addEventListener("click", () => {
    dispatchConfig("Toggle front snap-latch", { hingeLatch: !state.doc.hingeLatch });
  });
  onClickAll(hingeLatchStyleBtns, (btn) => {
    const hingeLatchStyle = btn.dataset.hingelatchstyle === "pocket" ? "pocket" : "tab";
    dispatchConfig("Change front latch style", { hingeLatchStyle });
  });
  onClickAll(hingeLatchEdgeBtns, (btn) => {
    const hingeLatchEdge =
      btn.dataset.hingelatchedge === "square"
        ? "square"
        : btn.dataset.hingelatchedge === "chamfer"
          ? "chamfer"
          : "rounded";
    dispatchConfig("Change front latch edges", { hingeLatchEdge });
  });
  bindClampedInput(hingePinDiameterInput, "hingePinDiameter", "Change hinge pin diameter", 1.0, 4.0, 100);
  onClickAll(hingeCountBtns, (btn) => {
    const raw = Number(btn.dataset.hingecount);
    const hingeCount: 1 | 2 | 3 = raw === 2 ? 2 : raw === 3 ? 3 : 1;
    dispatchConfig("Change hinge count", { hingeCount });
  });
  hingeStopBtn.addEventListener("click", () => {
    if (hingeStopBtn.disabled) return;
    dispatchConfig("Toggle hinge travel stop", { hingeStop: !state.doc.hingeStop });
  });
  bindClampedInput(hingeStopAngleInput, "hingeStopAngle", "Change hinge stop angle", 85, 145, 1);
  bindClampedInput(wallThickInput, "wallThickness", "Change wall thickness", 1.2, 6, 10);
  bindClampedInput(floorThickInput, "floorThickness", "Change bottom thickness", 1.2, 6, 10);
  bindClampedInput(lidThickInput, "lidThickness", "Change lid thickness", 1.2, 6, 10);
  bindClampedInput(lidClearanceInput, "lidClearance", "Change lid fit clearance", 0.05, 1, 100);
  domedLidBtn.addEventListener("click", () => {
    dispatchConfig("Toggle domed chest lid", { domedLid: !state.doc.domedLid });
  });
  magnetClosureBtn.addEventListener("click", () => {
    dispatchConfig("Toggle magnetic closure", { magnetClosure: !state.doc.magnetClosure });
  });
  for (const btn of magnetSizeBtns) {
    btn.addEventListener("click", () => {
      const magnetSize = btn.dataset.magsize === "8x3" ? "8x3" : "6x2";
      dispatchConfig("Change magnet size", { magnetSize });
    });
  }
  lidChamferBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid chamfer", { lidChamfer: !state.doc.lidChamfer });
  });
  bindClampedInput(lidChamferSizeInput, "lidChamferSize", "Change lid chamfer size", 0.2, 2, 10);
  lidFlutesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid pattern", { lidFlutes: !state.doc.lidFlutes });
  });
  lidBorderBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid border", { lidBorder: !state.doc.lidBorder });
  });
  lidRibsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid stiffening ribs", { lidRibs: !state.doc.lidRibs });
  });
  splitLidBtn.addEventListener("click", () => {
    dispatchConfig("Toggle 2-part snap lid", { splitLid: !state.doc.splitLid });
  });
  lidSnapLatchesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle snap latches", { snapLatches: !state.doc.snapLatches });
  });
  onClickAll(lidBorderModeBtns, (btn) => {
    const next = btn.dataset.bordermode === "engrave" ? "engrave" : "emboss";
    dispatchConfig("Change lid border mode", { lidBorderMode: next });
  });
  onClickAll(lidPatternBtns, (btn) => {
    const next = (btn.dataset.pattern as WallPattern) ?? "flutes";
    dispatchConfig("Change lid pattern", { lidPattern: next });
  });
  attachPatternPreviews(wallPatternBtns);
  attachPatternPreviews(lidPatternBtns);
  attachPatternPreviews(wallVentPatternBtns, "ventpat", VENT_PATTERN_SVG_BODY);
  attachPatternPreviews(lidVentPatternBtns, "ventpat", VENT_PATTERN_SVG_BODY);
  onClickAll(lidPatternModeBtns, (btn) => {
    const next = (btn.dataset.mode as TextMode) ?? "engrave";
    dispatchConfig("Change lid pattern mode", { lidPatternMode: next });
  });
  mountFlatBtn.addEventListener("click", () => {
    dispatchConfig("Set flat PCB mounting", { verticalMount: false });
  });
  mountVerticalBtn.addEventListener("click", () => {
    dispatchConfig("Set vertical PCB mounting", { verticalMount: true });
  });
  layoutColBtn.addEventListener("click", () => {
    dispatchConfig("Set column layout", { multiLayout: "col" });
  });
  layoutRowBtn.addEventListener("click", () => {
    dispatchConfig("Set row layout", { multiLayout: "row" });
  });
  layoutStackBtn.addEventListener("click", () => {
    dispatchConfig("Set stacked layout", { multiLayout: "stack" });
  });
  const setVent = (next: VentilationMode) => {
    dispatchConfig("Change ventilation", { ventilation: next }, false);
    state.model.ventilation = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  };
  ventToggleBtn.addEventListener("click", () => {
    const cur = state.doc.ventilation;
    const sidesOn = cur === "sides" || cur === "both";
    const lidOn = cur === "lid" || cur === "both";
    setVent(combineVentilation(!sidesOn, lidOn));
  });
  lidVentBtn.addEventListener("click", () => {
    const cur = state.doc.ventilation;
    const sidesOn = cur === "sides" || cur === "both";
    const lidOn = cur === "lid" || cur === "both";
    setVent(combineVentilation(sidesOn, !lidOn));
  });
  onClickAll(wallVentPatternBtns, (btn) => {
    const pat = (btn.dataset.ventpat as VentPattern) ?? "slots";
    dispatchConfig("Change wall vent pattern", { wallVentPattern: pat });
    actions.recomputeProposals(true);
  });
  onClickAll(lidVentPatternBtns, (btn) => {
    const pat = (btn.dataset.ventpat as VentPattern) ?? "slots";
    dispatchConfig("Change lid vent pattern", { lidVentPattern: pat });
    actions.recomputeProposals(true);
  });
  wallVentCountInput.addEventListener("change", () => {
    const v = Math.max(1, Math.min(30, Math.round(Number(wallVentCountInput.value) || 10)));
    dispatchConfig("Change wall vent count", { wallVentCount: v });
  });
  wallVentHeightInput.addEventListener("change", () => {
    const v = Math.max(4, Math.min(80, Math.round((Number(wallVentHeightInput.value) || 8) * 10) / 10));
    dispatchConfig("Change wall vent height", { wallVentHeight: v });
  });
  lidVentCountInput.addEventListener("change", () => {
    const v = Math.max(1, Math.min(24, Math.round(Number(lidVentCountInput.value) || 8)));
    dispatchConfig("Change lid vent count", { lidVentCount: v });
  });
  lidVentLengthInput.addEventListener("change", () => {
    const v = Math.max(6, Math.min(120, Math.round((Number(lidVentLengthInput.value) || 34) * 10) / 10));
    dispatchConfig("Change lid vent length", { lidVentLength: v });
  });
  slopedFaceBtn.addEventListener("click", () => {
    if (slopedFaceBtn.disabled) return;
    dispatchConfig("Toggle sloped face", { slopedFace: !state.doc.slopedFace });
  });
  bindClampedInput(slopedAngleInput, "slopeAngleDeg", "Change slope angle", 5, 35, 1, syncBoxInputs);
  reinforcedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle reinforcement", { reinforced: !state.doc.reinforced });
  });
  reinforcedExteriorBtn.addEventListener("click", () => {
    dispatchConfig("Toggle exterior reinforcement", { reinforcedExterior: !state.doc.reinforcedExterior });
  });
  wallFlutesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle wall pattern", { wallFlutes: !state.doc.wallFlutes });
  });
  onClickAll(wallPatternBtns, (btn) => {
    const next = (btn.dataset.pattern as WallPattern) ?? "flutes";
    dispatchConfig("Change wall pattern", { wallPattern: next });
  });
  onClickAll(wallPatternModeBtns, (btn) => {
    const next = (btn.dataset.mode as TextMode) ?? "engrave";
    dispatchConfig("Change wall pattern mode", { wallPatternMode: next });
  });
  baseChamferBtn.addEventListener("click", () => {
    dispatchConfig("Toggle base chamfer", { baseChamfer: !state.doc.baseChamfer });
  });
  bindClampedInput(baseChamferSizeInput, "baseChamferSize", "Change base chamfer size", 0.2, 2, 10, syncBoxInputs);
  lidPryNotchBtn.addEventListener("click", () => {
    if (lidPryNotchBtn.disabled) return;
    dispatchConfig("Toggle lid pry notch", { lidPryNotch: !state.doc.lidPryNotch });
  });
  dividersBtn.addEventListener("click", () => {
    if (dividersBtn.disabled) return;
    dispatchConfig("Toggle dividers", { dividers: !state.doc.dividers });
  });
  onClickAll(dividerDirBtns, (btn) => {
    const next = (btn.dataset.divdir as DividerDirection) ?? "vertical";
    dispatchConfig("Change divider direction", { dividerDir: next });
  });
  bindClampedInput(dividerCountInput, "dividerCount", "Change divider count", 2, 10, 1);
  bindClampedInput(dividerThickInput, "dividerThickness", "Change divider thickness", 0.8, 4, 10);
  dividersRoundedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle rounded dividers", { dividerRounded: !state.doc.dividerRounded });
  });
  dividersScoopBtn.addEventListener("click", () => {
    dispatchConfig("Toggle divider finger scoop", { dividerScoop: !state.doc.dividerScoop });
  });
  stackableBtn.addEventListener("click", () => {
    if (stackableBtn.disabled) return;
    const next = !state.doc.stackable;
    dispatchConfig("Toggle stackable", { stackable: next, feet: next ? false : state.doc.feet });
    actions.refreshStackPreview();
  });
  for (const btn of stackablePreviewBtns) {
    btn.addEventListener("click", () => {
      const count = Number(btn.dataset.stackpreview);
      state.stackPreviewCount = count === 1 || count === 2 ? count : 0;
      for (const b of stackablePreviewBtns) {
        b.classList.toggle("selected", Number(b.dataset.stackpreview) === state.stackPreviewCount);
      }
      actions.refreshStackPreview();
    });
  }
  feetBtn.addEventListener("click", () => {
    const next = !state.doc.feet;
    dispatchConfig("Toggle snap-in feet", { feet: next, stackable: next ? false : state.doc.stackable });
  });
  bindClampedInput(feetCountInput, "feetCount", "Change feet count", 2, 8, 1);
  bindClampedInput(feetDiameterInput, "feetDiameter", "Change feet diameter", 6, 25, 10);
  bindClampedInput(feetHeightInput, "feetHeight", "Change feet height", 2, 12, 10);
  handlesBtn.addEventListener("click", () => {
    if (handlesBtn.disabled) return;
    dispatchConfig("Toggle side handles", { handles: !state.doc.handles });
  });
  onClickAll(handleStyleBtns, (btn) => {
    if (btn.disabled) return;
    const handleStyle = (btn.dataset.handlestyle as HandleStyle) || "side";
    dispatchConfig("Change handle style", { handleStyle, handlePlacement: undefined });
  });
  onClickAll(handlePlacementBtns, (btn) => {
    const val = btn.dataset.handleplacement as "sides" | "frontBack" | "front" | "back" | undefined;
    if (!val) return;
    dispatchConfig("Change handle wall placement", { handlePlacement: val });
  });
  handleLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle handle mirror link", { handleLinked: state.doc.handleLinked === false });
  });
  mountingTabsLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle mounting tab link", { mountingTabLinked: state.doc.mountingTabLinked === false });
  });
  feetLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle feet link", { feetLinked: state.doc.feetLinked === false });
  });
  bindClampedInput(handleWInput, "handleWidth", "Change handle width", 10, 80, 10);
  bindClampedInput(handleHInput, "handleHeight", "Change handle height", 5, 25, 10);
  mountingTabsBtn.addEventListener("click", () => {
    const next = !state.doc.mountingTabs;
    dispatchConfig("Toggle mounting tabs", { mountingTabs: next }, false);
    state.model.mountingTabs = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsSizeBtns, (btn) => {
    const sz = (btn.dataset.size as ScrewSize) ?? "M4";
    dispatchConfig("Change mounting tab screw size", { mountingTabScrewSize: sz }, false);
    state.model.mountingTabScrewSize = sz;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsPlaceBtns, (btn) => {
    const pl: MountingTabPlacement = btn.dataset.tabplace === "frontBack" ? "frontBack" : "sides";
    dispatchConfig("Change mounting tab placement", { mountingTabPlacement: pl }, false);
    state.model.mountingTabPlacement = pl;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsCountBtns, (btn) => {
    const cnt: 2 | 4 = Number(btn.dataset.tabcount) === 4 ? 4 : 2;
    dispatchConfig("Change mounting tab count", { mountingTabCount: cnt }, false);
    state.model.mountingTabCount = cnt;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  keyholeMountsBtn.addEventListener("click", () => {
    const next = !state.doc.keyholeMounts;
    dispatchConfig("Toggle keyhole mounts", { keyholeMounts: next }, false);
    state.model.keyholeMounts = next || undefined;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  dinClipBtn.addEventListener("click", () => {
    if (dinClipBtn.disabled) return;
    dispatchConfig("Toggle DIN rail clip", { dinRailClip: !state.doc.dinRailClip });
  });
  onClickAll(dinSizeBtns, (btn) => {
    const size = Number(btn.dataset.dinsize) === 15 ? 15 : 35;
    dispatchConfig("Change DIN rail size", { dinRailSize: size });
  });
  bindClampedInput(dinWidthInput, "dinClipWidth", "Change DIN clip width", 10, 40, 1);
  gasketGrooveBtn.addEventListener("click", () => {
    if (gasketGrooveBtn.disabled) return;
    actions.dispatchProject(setGasketGroove(!state.doc.gasketGroove));
    actions.recomputeProposals(true);
  });
  bindDimInput(boxWidthInput, 20, 300, "Change enclosure width", "customWidth");
  bindDimInput(boxDepthInput, 20, 300, "Change enclosure depth", "customDepth");
  bindDimInput(boxHeightInput, 12, 250, "Change enclosure height", "customHeight");
  resetBoxHeightBtn.addEventListener("click", () => {
    dispatchConfig("Reset enclosure height", { customHeight: undefined });
  });
  cornerToggleBtn.addEventListener("click", () => {
    if (cornerToggleBtn.disabled) return;
    const next: CornerStyle = state.doc.cornerStyle === "square" ? lastCornerStyle : "square";
    actions.dispatchProject(setCornerStyle(next));
    actions.recomputeProposals(true);
  });
  onClickAll(cornerStyleBtns, (btn) => {
    const next = btn.dataset.corner as CornerStyle;
    if (!next || next === state.doc.cornerStyle) return;
    if (next !== "square") setLastCornerStyle(next);
    actions.dispatchProject(setCornerStyle(next));
    actions.recomputeProposals(true);
  });
  bindClampedInput(cornerSizeInput, "cornerSize", "Change corner size", 1, 20, 10, null);
  for (const btn of cylFlatSideBtns) {
    btn.addEventListener("click", () => {
      const side = btn.dataset.flatside as WallSide | undefined;
      if (!side) return;
      const cur = state.doc.cylinderFlatSides;
      const adding = !cur.includes(side);
      const next = adding ? [...cur, side] : cur.filter((s) => s !== side);
      const patch: BoxConfigPatch = { cylinderFlatSides: next };
      if (adding && state.activePlacements.length > 0) {
        const pl = state.activePlacements[0]!;
        const isManual = Boolean(state.doc.pcbs[0]?.manualPos);
        patch.cylinderFlatDepth = suggestCylinderFlatDepth(state.model, pl, side, isManual);
      }
      dispatchConfig("Toggle round flat wall", patch);
    });
  }
  bindClampedInput(cylFlatDepthInput, "cylinderFlatDepth", "Change flat wall depth", 2, 40, 10, null);
}
