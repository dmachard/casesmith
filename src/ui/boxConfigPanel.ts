import { type BoxForm, type LidStyle, type CornerStyle } from "../cad/pcbLayout";
import { proposalsSection, layoutSection, formPillBtns, lidPillBtns, layoutColBtn, layoutRowBtn, layoutStackBtn, screwOptsEl, screwSizeBtns, screwCountBtns, wallThickBtns, lidThickBtns, cornerOptsRow, cornerStyleBtns, cornerSizeWrap, cornerSizeInput, lidThickSection, slideOptsEl, slideLockBtn, slideScrewSizeRow, ventPillBtns, reinforcedBtn, mountingTabsBtn, keyholeMountsBtn, gasketGrooveBtn, freeWidthRow, freeWidthLabel, freeDepthRow, boxWidthInput, boxDepthInput, boxHeightInput, resetBoxHeightBtn } from "./dom";
import { hasActiveEnclosure, state } from "./state";
import { type ScrewSize, type VentilationMode } from "../cad/enclosure";
import { renderBoxElements } from "./elementsPanel";
import { actions } from "./actions";
import { t } from "./i18n";

/** Returns the lid closure styles geometrically compatible with a given enclosure form. */
export function getAllowedLids(form: BoxForm): LidStyle[] {
  if (form === "round") return ["snap", "screws", "open"];
  if (form === "console") return ["snap", "open"];
  if (form === "tower") return ["snap", "slide", "screws", "open"];
  return ["snap", "slide", "screws", "clamshell", "open"];
}

/** Syncs all form, lid, screw, thickness, corner, and option pills with `state`. */
export function renderConfigSelectors() {
  proposalsSection.style.display = hasActiveEnclosure() ? "flex" : "none";
  layoutSection.style.display = state.pcbs.length > 1 ? "flex" : "none";

  for (const btn of formPillBtns) {
    btn.classList.toggle("selected", btn.dataset.form === state.boxForm);
  }

  const allowed = getAllowedLids(state.boxForm);
  if (!allowed.includes(state.lidStyle)) state.lidStyle = allowed[0];
  for (const btn of lidPillBtns) {
    const lid = btn.dataset.lid as LidStyle;
    const ok = allowed.includes(lid);
    btn.disabled = !ok;
    btn.style.opacity = ok ? "1" : "0.35";
    btn.classList.toggle("selected", lid === state.lidStyle);
  }

  layoutColBtn.classList.toggle("selected", state.multiLayout === "col");
  layoutRowBtn.classList.toggle("selected", state.multiLayout === "row");
  layoutStackBtn.classList.toggle("selected", state.multiLayout === "stack");

  screwOptsEl.style.display = state.lidStyle === "screws" && allowed.includes("screws") ? "flex" : "none";
  for (const btn of screwSizeBtns) {
    btn.classList.toggle("selected", btn.dataset.size === state.screwSize);
  }
  for (const btn of screwCountBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.count) === state.screwCount);
  }
  for (const btn of wallThickBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.wall) === state.wallThickness);
  }
  for (const btn of lidThickBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.lidT) === state.lidThickness);
  }
  cornerOptsRow.style.display = state.boxForm === "round" ? "none" : "flex";
  for (const btn of cornerStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.corner === state.cornerStyle);
  }
  cornerSizeWrap.style.display = state.cornerStyle === "square" ? "none" : "flex";
  const defCorner = state.cornerStyle === "chamfer" ? 6 : 3;
  cornerSizeInput.value = String(state.cornerSize ?? defCorner);
  lidThickSection.style.display = state.lidStyle === "open" ? "none" : "flex";
  slideOptsEl.style.display = state.lidStyle === "slide" ? "block" : "none";
  slideLockBtn.classList.toggle("selected", state.slideLockScrew);
  slideScrewSizeRow.style.display = state.slideLockScrew ? "flex" : "none";
}

export function syncBoxInputs() {
  const curVent = state.model.ventilation ?? "none";
  for (const btn of ventPillBtns) {
    btn.classList.toggle("selected", btn.dataset.vent === curVent);
  }
  reinforcedBtn.classList.toggle("selected", state.reinforced);
  mountingTabsBtn.classList.toggle("selected", Boolean(state.model.mountingTabs));
  keyholeMountsBtn.classList.toggle("selected", state.keyholeMounts);
  gasketGrooveBtn.style.display = state.boxForm === "console" ? "none" : "flex";
  gasketGrooveBtn.classList.toggle("selected", state.gasketGroove);
  const isFree = state.pcbs.length === 0 && state.freeBoxActive;
  freeWidthRow.style.display = isFree ? "flex" : "none";
  freeWidthLabel.textContent = state.boxForm === "round" ? t("box.diameter") : t("box.width");
  freeDepthRow.style.display = isFree && state.boxForm !== "round" ? "flex" : "none";
  boxWidthInput.value = String(Math.round(state.model.width * 10) / 10);
  boxDepthInput.value = String(Math.round(state.model.depth * 10) / 10);
  boxHeightInput.value = String(Math.round(state.model.height * 10) / 10);
  resetBoxHeightBtn.style.display = !isFree && state.customHeight !== undefined ? "inline-flex" : "none";
}

export function initBoxConfigPanel(): void {
  // --- Enclosure controls & view bar ---
  for (const btn of formPillBtns) {
    btn.addEventListener("click", () => {
      state.boxForm = (btn.dataset.form as BoxForm) ?? "box";
      actions.recomputeProposals(true);
    });
  }
  for (const btn of lidPillBtns) {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      state.lidStyle = (btn.dataset.lid as LidStyle) ?? "snap";
      actions.recomputeProposals(true);
    });
  }
  for (const btn of screwSizeBtns) {
    btn.addEventListener("click", () => {
      state.screwSize = (btn.dataset.size as ScrewSize) ?? "M3";
      actions.recomputeProposals(true);
    });
  }
  for (const btn of screwCountBtns) {
    btn.addEventListener("click", () => {
      state.screwCount = (Number(btn.dataset.count) as 2 | 4 | 6) || 4;
      actions.recomputeProposals(true);
    });
  }
  slideLockBtn.addEventListener("click", () => {
    state.slideLockScrew = !state.slideLockScrew;
    actions.recomputeProposals(true);
  });
  for (const btn of wallThickBtns) {
    btn.addEventListener("click", () => {
      state.wallThickness = Number(btn.dataset.wall) || 2;
      actions.recomputeProposals(true);
    });
  }
  for (const btn of lidThickBtns) {
    btn.addEventListener("click", () => {
      state.lidThickness = Number(btn.dataset.lidT) || 2.4;
      actions.recomputeProposals(true);
    });
  }
  layoutColBtn.addEventListener("click", () => {
    state.multiLayout = "col";
    actions.recomputeProposals(true);
  });
  layoutRowBtn.addEventListener("click", () => {
    state.multiLayout = "row";
    actions.recomputeProposals(true);
  });
  layoutStackBtn.addEventListener("click", () => {
    state.multiLayout = "stack";
    actions.recomputeProposals(true);
  });
  for (const btn of ventPillBtns) {
    btn.addEventListener("click", () => {
      state.model.ventilation = (btn.dataset.vent as VentilationMode) ?? "none";
      syncBoxInputs();
      renderBoxElements();
      actions.rebuild3D();
    });
  }
  reinforcedBtn.addEventListener("click", () => {
    state.reinforced = !state.reinforced;
    actions.recomputeProposals(true);
  });
  mountingTabsBtn.addEventListener("click", () => {
    state.model.mountingTabs = !state.model.mountingTabs;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  keyholeMountsBtn.addEventListener("click", () => {
    state.keyholeMounts = !state.keyholeMounts;
    state.model.keyholeMounts = state.keyholeMounts || undefined;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  gasketGrooveBtn.addEventListener("click", () => {
    state.gasketGroove = !state.gasketGroove;
    if (state.gasketGroove && state.wallThickness < 3) state.wallThickness = 3;
    actions.recomputeProposals(true);
  });
  boxWidthInput.addEventListener("change", () => {
    const v = Number(boxWidthInput.value);
    if (Number.isFinite(v) && v >= 20) {
      state.customWidth = Math.min(300, Math.max(20, Math.round(v * 10) / 10));
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
  boxDepthInput.addEventListener("change", () => {
    const v = Number(boxDepthInput.value);
    if (Number.isFinite(v) && v >= 20) {
      state.customDepth = Math.min(300, Math.max(20, Math.round(v * 10) / 10));
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
  boxHeightInput.addEventListener("change", () => {
    const v = Number(boxHeightInput.value);
    if (Number.isFinite(v) && v >= 12) {
      state.customHeight = Math.min(250, Math.max(12, Math.round(v * 10) / 10));
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
  resetBoxHeightBtn.addEventListener("click", () => {
    state.customHeight = undefined;
    actions.recomputeProposals(true);
  });
  for (const btn of cornerStyleBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.corner as CornerStyle;
      if (!next || next === state.cornerStyle) return;
      state.cornerStyle = next;
      state.cornerSize = undefined;
      actions.recomputeProposals(true);
    });
  }
  cornerSizeInput.addEventListener("change", () => {
    const v = Number(cornerSizeInput.value);
    if (Number.isFinite(v) && v >= 1) {
      state.cornerSize = Math.min(20, Math.max(1, Math.round(v * 10) / 10));
      actions.recomputeProposals(true);
    }
  });
}
