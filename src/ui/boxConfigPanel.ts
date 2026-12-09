import { type BoxForm, type LidStyle, type CornerStyle } from "../cad/pcbLayout";
import { isSlopedBox, isVerticalPcbMount } from "../cad/project";
import {
  proposalsSection,
  pcbMountSection,
  mountFlatBtn,
  mountVerticalBtn,
  layoutSection,
  formPillBtns,
  lidPillBtns,
  layoutColBtn,
  layoutRowBtn,
  layoutStackBtn,
  screwOptsEl,
  screwSizeBtns,
  screwCountBtns,
  wallThickBtns,
  lidThickBtns,
  cornerOptsRow,
  cornerStyleBtns,
  cornerSizeWrap,
  cornerSizeInput,
  lidThickSection,
  slideOptsEl,
  slideLockBtn,
  slideScrewSizeRow,
  ventPillBtns,
  slopedFaceBtn,
  reinforcedBtn,
  mountingTabsBtn,
  keyholeMountsBtn,
  gasketGrooveBtn,
  freeWidthRow,
  freeWidthLabel,
  freeDepthRow,
  boxWidthInput,
  boxDepthInput,
  boxHeightInput,
  resetBoxHeightBtn,
  onClickAll,
} from "./dom";
import { hasActiveEnclosure, state } from "./state";
import { type ScrewSize, type VentilationMode } from "../cad/enclosure";
import { renderBoxElements } from "./elementsPanel";
import { actions } from "./actions";
import { t } from "./i18n";

/** Returns the lid closure styles geometrically compatible with a given enclosure form. */
export function getAllowedLids(form: BoxForm, verticalMount = false, slopedFace = false): LidStyle[] {
  if (form === "round") return ["snap", "screws", "open"];
  if (form === "box" && slopedFace) return ["snap", "open"];
  if (form === "box" && verticalMount) return ["snap", "slide", "screws", "open"];
  return ["snap", "slide", "screws", "clamshell", "open"];
}

function dispatchConfig(label: string, reduce: Parameters<typeof actions.dispatchProject>[0]["reduce"]): void {
  actions.dispatchProject({ label, reduce });
}

/** Syncs all form, lid, screw, thickness, corner, and option pills with `state.doc`. */
export function renderConfigSelectors() {
  const { doc } = state;
  const sloped = isSlopedBox(doc);
  proposalsSection.style.display = hasActiveEnclosure() ? "flex" : "none";
  pcbMountSection.style.display = doc.boxForm === "box" && !sloped && doc.pcbs.length > 0 ? "flex" : "none";
  mountFlatBtn.classList.toggle("selected", !doc.verticalMount);
  mountVerticalBtn.classList.toggle("selected", doc.verticalMount);
  layoutSection.style.display = doc.pcbs.length > 1 ? "flex" : "none";

  for (const btn of formPillBtns) {
    btn.classList.toggle("selected", btn.dataset.form === doc.boxForm);
  }

  const allowed = getAllowedLids(doc.boxForm, isVerticalPcbMount(doc), sloped);
  for (const btn of lidPillBtns) {
    const lid = btn.dataset.lid as LidStyle;
    const ok = allowed.includes(lid);
    btn.disabled = !ok;
    btn.style.opacity = ok ? "1" : "0.35";
    btn.classList.toggle("selected", lid === doc.lidStyle);
  }

  layoutColBtn.classList.toggle("selected", doc.multiLayout === "col");
  layoutRowBtn.classList.toggle("selected", doc.multiLayout === "row");
  layoutStackBtn.classList.toggle("selected", doc.multiLayout === "stack");

  screwOptsEl.style.display = doc.lidStyle === "screws" && allowed.includes("screws") ? "flex" : "none";
  for (const btn of screwSizeBtns) {
    btn.classList.toggle("selected", btn.dataset.size === doc.screwSize);
  }
  for (const btn of screwCountBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.count) === doc.screwCount);
  }
  for (const btn of wallThickBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.wall) === doc.wallThickness);
  }
  for (const btn of lidThickBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.lidT) === doc.lidThickness);
  }
  cornerOptsRow.style.display = doc.boxForm === "round" ? "none" : "flex";
  for (const btn of cornerStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.corner === doc.cornerStyle);
  }
  cornerSizeWrap.style.display = doc.cornerStyle === "square" ? "none" : "flex";
  const defCorner = doc.cornerStyle === "chamfer" ? 6 : 3;
  cornerSizeInput.value = String(doc.cornerSize ?? defCorner);
  lidThickSection.style.display = doc.lidStyle === "open" ? "none" : "flex";
  slideOptsEl.style.display = doc.lidStyle === "slide" ? "block" : "none";
  slideLockBtn.classList.toggle("selected", doc.slideLockScrew);
  slideScrewSizeRow.style.display = doc.slideLockScrew ? "flex" : "none";
}

/** Synchronizes sidebar enclosure dimension inputs, pill toggles, and corner controls from `state.doc` and `state.model`. */
export function syncBoxInputs() {
  const { doc } = state;
  for (const btn of ventPillBtns) {
    btn.classList.toggle("selected", btn.dataset.vent === doc.ventilation);
  }
  const sloped = isSlopedBox(doc);
  slopedFaceBtn.style.display = doc.boxForm === "box" ? "flex" : "none";
  slopedFaceBtn.classList.toggle("selected", sloped);
  reinforcedBtn.classList.toggle("selected", doc.reinforced);
  mountingTabsBtn.classList.toggle("selected", doc.mountingTabs);
  keyholeMountsBtn.classList.toggle("selected", doc.keyholeMounts);
  gasketGrooveBtn.style.display = sloped ? "none" : "flex";
  gasketGrooveBtn.classList.toggle("selected", doc.gasketGroove);
  const isFree = doc.pcbs.length === 0 && doc.freeBox;
  freeWidthRow.style.display = isFree ? "flex" : "none";
  freeWidthLabel.textContent = doc.boxForm === "round" ? t("box.diameter") : t("box.width");
  freeDepthRow.style.display = isFree && doc.boxForm !== "round" ? "flex" : "none";
  boxWidthInput.value = String(Math.round(state.model.width * 10) / 10);
  boxDepthInput.value = String(Math.round(state.model.depth * 10) / 10);
  boxHeightInput.value = String(Math.round(state.model.height * 10) / 10);
  resetBoxHeightBtn.style.display = !isFree && doc.customHeight !== undefined ? "inline-flex" : "none";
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
      dispatchConfig(label, (doc) => ({ ...doc, [field]: clamped }));
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
}

/** Wires click and change listeners for all enclosure form, lid, thickness, option, and dimension controls. */
export function initBoxConfigPanel(): void {
  // --- Enclosure controls & view bar ---
  onClickAll(formPillBtns, (btn) => {
    dispatchConfig("Change enclosure form", (doc) => ({ ...doc, boxForm: (btn.dataset.form as BoxForm) ?? "box" }));
    actions.recomputeProposals(true);
  });
  onClickAll(lidPillBtns, (btn) => {
    if (btn.disabled) return;
    dispatchConfig("Change lid style", (doc) => ({ ...doc, lidStyle: (btn.dataset.lid as LidStyle) ?? "snap" }));
    actions.recomputeProposals(true);
  });
  onClickAll(screwSizeBtns, (btn) => {
    dispatchConfig("Change screw size", (doc) => ({ ...doc, screwSize: (btn.dataset.size as ScrewSize) ?? "M3" }));
    actions.recomputeProposals(true);
  });
  onClickAll(screwCountBtns, (btn) => {
    dispatchConfig("Change screw count", (doc) => ({
      ...doc,
      screwCount: (Number(btn.dataset.count) as 2 | 4 | 6) || 4,
    }));
    actions.recomputeProposals(true);
  });
  slideLockBtn.addEventListener("click", () => {
    dispatchConfig("Toggle slide lock screw", (doc) => ({ ...doc, slideLockScrew: !doc.slideLockScrew }));
    actions.recomputeProposals(true);
  });
  onClickAll(wallThickBtns, (btn) => {
    dispatchConfig("Change wall thickness", (doc) => ({ ...doc, wallThickness: Number(btn.dataset.wall) || 2 }));
    actions.recomputeProposals(true);
  });
  onClickAll(lidThickBtns, (btn) => {
    dispatchConfig("Change lid thickness", (doc) => ({ ...doc, lidThickness: Number(btn.dataset.lidT) || 2.4 }));
    actions.recomputeProposals(true);
  });
  mountFlatBtn.addEventListener("click", () => {
    dispatchConfig("Set flat PCB mounting", (doc) => ({ ...doc, verticalMount: false }));
    actions.recomputeProposals(true);
  });
  mountVerticalBtn.addEventListener("click", () => {
    dispatchConfig("Set vertical PCB mounting", (doc) => ({ ...doc, verticalMount: true }));
    actions.recomputeProposals(true);
  });
  layoutColBtn.addEventListener("click", () => {
    dispatchConfig("Set column layout", (doc) => ({ ...doc, multiLayout: "col" }));
    actions.recomputeProposals(true);
  });
  layoutRowBtn.addEventListener("click", () => {
    dispatchConfig("Set row layout", (doc) => ({ ...doc, multiLayout: "row" }));
    actions.recomputeProposals(true);
  });
  layoutStackBtn.addEventListener("click", () => {
    dispatchConfig("Set stacked layout", (doc) => ({ ...doc, multiLayout: "stack" }));
    actions.recomputeProposals(true);
  });
  onClickAll(ventPillBtns, (btn) => {
    const next = (btn.dataset.vent as VentilationMode) ?? "none";
    dispatchConfig("Change ventilation", (doc) => ({ ...doc, ventilation: next }));
    state.model.ventilation = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  slopedFaceBtn.addEventListener("click", () => {
    dispatchConfig("Toggle sloped face", (doc) => ({ ...doc, slopedFace: !doc.slopedFace }));
    actions.recomputeProposals(true);
  });
  reinforcedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle reinforcement", (doc) => ({ ...doc, reinforced: !doc.reinforced }));
    actions.recomputeProposals(true);
  });
  mountingTabsBtn.addEventListener("click", () => {
    const next = !state.doc.mountingTabs;
    dispatchConfig("Toggle mounting tabs", (doc) => ({ ...doc, mountingTabs: next }));
    state.model.mountingTabs = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  keyholeMountsBtn.addEventListener("click", () => {
    const next = !state.doc.keyholeMounts;
    dispatchConfig("Toggle keyhole mounts", (doc) => ({ ...doc, keyholeMounts: next }));
    state.model.keyholeMounts = next || undefined;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  gasketGrooveBtn.addEventListener("click", () => {
    dispatchConfig("Toggle gasket groove", (doc) => {
      const gasketGroove = !doc.gasketGroove;
      return { ...doc, gasketGroove, wallThickness: gasketGroove && doc.wallThickness < 3 ? 3 : doc.wallThickness };
    });
    actions.recomputeProposals(true);
  });
  bindDimInput(boxWidthInput, 20, 300, "Change enclosure width", "customWidth");
  bindDimInput(boxDepthInput, 20, 300, "Change enclosure depth", "customDepth");
  bindDimInput(boxHeightInput, 12, 250, "Change enclosure height", "customHeight");
  resetBoxHeightBtn.addEventListener("click", () => {
    dispatchConfig("Reset enclosure height", (doc) => ({ ...doc, customHeight: undefined }));
    actions.recomputeProposals(true);
  });
  onClickAll(cornerStyleBtns, (btn) => {
    const next = btn.dataset.corner as CornerStyle;
    if (!next || next === state.doc.cornerStyle) return;
    dispatchConfig("Change corner style", (doc) => ({ ...doc, cornerStyle: next, cornerSize: undefined }));
    actions.recomputeProposals(true);
  });
  cornerSizeInput.addEventListener("change", () => {
    const v = Number(cornerSizeInput.value);
    if (Number.isFinite(v) && v >= 1) {
      const cornerSize = Math.min(20, Math.max(1, Math.round(v * 10) / 10));
      dispatchConfig("Change corner size", (doc) => ({ ...doc, cornerSize }));
      actions.recomputeProposals(true);
    }
  });
}
