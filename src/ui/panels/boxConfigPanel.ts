import { computeAutoRoundFlat, type BoxForm, type LidStyle } from "../../cad/pcb/pcbLayout";
import { OPTION_BOUNDS, type BoundedOptionKey } from "../../cad/enclosure/enclosureOptionDefaults";
import { type SlideStyle, type TextMode, type WallPattern } from "../../cad/enclosure/enclosure";
import { clonePcbSpec } from "../../cad/project/project";
import { patchBoxConfig, type BoxConfigPatch } from "../../cad/project/projectStore";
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
  wallThickInput,
  floorThickInput,
  lidThickInput,
  lidClearanceInput,
  magnetSizeBtns,
  lidBorderModeBtns,
  lidPatternBtns,
  lidPatternModeBtns,
  slideStyleBtns,
  ventToggleBtn,
  lidVentBtn,
  wallVentPatternBtns,
  wallVentCountInput,
  wallVentHeightInput,
  lidVentPatternBtns,
  lidVentCountInput,
  lidVentLengthInput,
  swivelModeBtns,
  hingeStyleBtns,
  hingeLatchStyleBtns,
  hingeLatchEdgeBtns,
  hingeCountBtns,
  wallPatternBtns,
  onClickAll,
  byId,
} from "../dom";

const lidChamferSizeInput = byId<HTMLInputElement>("lid-chamfer-size-input");
const hingePinDiameterInput = byId<HTMLInputElement>("hinge-pin-diameter-input");
const hingeStopAngleInput = byId<HTMLInputElement>("hinge-stop-angle-input");
import { dispatchProject, state } from "../state";
import { type ScrewSize, type VentilationMode, type VentPattern } from "../../cad/enclosure/enclosure";
import { attachPatternPreviews, VENT_PATTERN_SVG_BODY } from "./boxPatternPreviews";
import { initBoxExtraBindings } from "./boxExtraBindings";
import { combineVentilation, renderConfigSelectors, syncBoxInputs } from "./boxConfigSync";
export { renderConfigSelectors, syncBoxInputs };
function dispatchConfig(label: string, patch: BoxConfigPatch): void {
  dispatchProject(patchBoxConfig(label, patch));
}

function bindClampedInput(
  input: HTMLInputElement,
  field: BoundedOptionKey & keyof BoxConfigPatch,
  label: string,
  roundFactor = 10,
  onInvalid: (() => void) | null = renderConfigSelectors,
): void {
  const { min, max } = OPTION_BOUNDS[field];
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
  onClickAll(slideStyleBtns, (btn) => {
    const slideStyle = (btn.dataset.slideStyle as SlideStyle) ?? "inner";
    dispatchConfig("Change slide rail style", { slideStyle, slideOuter: slideStyle === "outer" });
  });
  onClickAll(swivelModeBtns, (btn) => {
    const swivelMode = btn.dataset.swivelMode === "snap" ? "snap" : "screw";
    dispatchConfig("Change swivel pivot mode", { swivelMode });
  });
  onClickAll(hingeStyleBtns, (btn) => {
    const hingeStyle = btn.dataset.hingestyle === "pin" ? "pin" : btn.dataset.hingestyle === "clip" ? "clip" : "snap";
    dispatchConfig("Change hinge style", { hingeStyle });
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
  bindClampedInput(hingePinDiameterInput, "hingePinDiameter", "Change hinge pin diameter", 100);
  onClickAll(hingeCountBtns, (btn) => {
    const raw = Number(btn.dataset.hingecount);
    const hingeCount: 1 | 2 | 3 = raw === 2 ? 2 : raw === 3 ? 3 : 1;
    dispatchConfig("Change hinge count", { hingeCount });
  });
  bindClampedInput(hingeStopAngleInput, "hingeStopAngle", "Change hinge stop angle", 1);
  bindClampedInput(wallThickInput, "wallThickness", "Change wall thickness", 10);
  bindClampedInput(floorThickInput, "floorThickness", "Change bottom thickness", 10);
  bindClampedInput(lidThickInput, "lidThickness", "Change lid thickness", 10);
  bindClampedInput(lidClearanceInput, "lidClearance", "Change lid fit clearance", 100);
  for (const btn of magnetSizeBtns) {
    btn.addEventListener("click", () => {
      const magnetSize = btn.dataset.magsize === "8x3" ? "8x3" : "6x2";
      dispatchConfig("Change magnet size", { magnetSize });
    });
  }
  bindClampedInput(lidChamferSizeInput, "lidChamferSize", "Change lid chamfer size", 10);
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
    dispatchConfig("Change ventilation", { ventilation: next });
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
  });
  onClickAll(lidVentPatternBtns, (btn) => {
    const pat = (btn.dataset.ventpat as VentPattern) ?? "slots";
    dispatchConfig("Change lid vent pattern", { lidVentPattern: pat });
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
  initBoxExtraBindings({ dispatchConfig, bindClampedInput, bindDimInput });
}
