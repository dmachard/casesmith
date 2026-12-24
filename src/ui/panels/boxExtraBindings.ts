import {
  type DividerDirection,
  type HandleStyle,
  type MountingTabPlacement,
  type ScrewSize,
  type TextMode,
  type WallPattern,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { suggestCylinderFlatDepth, type CornerStyle } from "../../cad/pcb/pcbLayout";
import { setCornerStyle, setGasketGroove, type BoxConfigPatch } from "../../cad/project/projectStore";
import { actions } from "../actions";
import {
  baseChamferBtn,
  baseChamferSizeInput,
  boxDepthInput,
  boxHeightInput,
  boxWidthInput,
  cornerSizeInput,
  cornerStyleBtns,
  cornerToggleBtn,
  cylFlatDepthInput,
  cylFlatSideBtns,
  dinClipBtn,
  dinSizeBtns,
  dinWidthInput,
  dividerCountInput,
  dividerDirBtns,
  dividerThickInput,
  dividersBtn,
  dividersRoundedBtn,
  dividersScoopBtn,
  feetBtn,
  feetCountInput,
  feetDiameterInput,
  feetHeightInput,
  feetLinkedBtn,
  gasketGrooveBtn,
  handleHInput,
  handleLinkedBtn,
  handlePlacementBtns,
  handleStyleBtns,
  handleWInput,
  handlesBtn,
  keyholeMountsBtn,
  lidPryNotchBtn,
  lidButtonSleevesBtn,
  mountingTabsBtn,
  mountingTabsCountBtns,
  mountingTabsLinkedBtn,
  mountingTabsPlaceBtns,
  mountingTabsSizeBtns,
  reinforcedBtn,
  reinforcedExteriorBtn,
  resetBoxHeightBtn,
  slopedAngleInput,
  slopedFaceBtn,
  stackableBtn,
  stackablePreviewBtns,
  wallFlutesBtn,
  wallPatternBtns,
  wallPatternModeBtns,
} from "../dom";
import { state } from "../state";
import { onClickAll } from "../dom";
import { lastCornerStyle, setLastCornerStyle, syncBoxInputs } from "./boxConfigSync";
import { renderBoxElements } from "./elementsPanel";

export interface BoxBindingHelpers {
  dispatchConfig: (label: string, patch: BoxConfigPatch, recompute?: boolean) => void;
  bindClampedInput: (
    input: HTMLInputElement,
    field: keyof BoxConfigPatch,
    label: string,
    min: number,
    max: number,
    roundFactor?: number,
    onInvalid?: (() => void) | null,
  ) => void;
  bindDimInput: (
    input: HTMLInputElement,
    min: number,
    max: number,
    label: string,
    field: "customWidth" | "customDepth" | "customHeight",
  ) => void;
}

export function initBoxExtraBindings({ dispatchConfig, bindClampedInput, bindDimInput }: BoxBindingHelpers): void {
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
  lidButtonSleevesBtn.addEventListener("click", () => {
    if (lidButtonSleevesBtn.disabled) return;
    dispatchConfig("Toggle lid button sleeves", { lidButtonSleeves: state.doc.lidButtonSleeves === false });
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
