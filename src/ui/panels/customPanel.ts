import {
  tabCountCustom,
  customHolesListEl,
  customInspectorSection,
  customInspectorEl,
  customPresetRow,
  customDiamRow,
  customRectRow,
  customTextRow,
  customPresetBtn,
  customTextInput,
  customTextSize,
  customPresetGrid,
  customHoleBtn,
  placeCustomDiamBtn,
  customDiamInput,
  customRectBtn,
  placeCustomRectBtn,
  customRectW,
  customRectH,
  customTextBtn,
  customTextAlignBtns,
  placeCustomTextBtn,
} from "../dom";
import { state } from "../state";
import { attachRowHoverActions, CUTOUT_PRESETS } from "../viewport/sceneHelpers";
import { type EnclosureFeature } from "../../cad/enclosure/enclosure";
import { type SavedCustomItem } from "../../cad/project/project";
import { measureStrokeText, type TextAlign } from "../../cad/enclosure/strokeFont";
import { actions } from "../actions";
import {
  createInspectorDeleteBtn,
  createInspectorMoveBtn,
  createRectDimRow,
  createScalarMmRow,
} from "./inspectorControls";
import { localizeFeatureFace, t } from "../i18n";

/**
 * Custom Cutouts & Text Engraving panel: renders user-placed cutouts/texts,
 * inline dimension/position inspectors, and placement tool toggles.
 */
export function renderCustomHoles() {
  tabCountCustom.textContent = String(state.doc.customHoles.length);
  if (state.selectedCustomId && !state.doc.customHoles.some((h) => h.id === state.selectedCustomId)) {
    state.selectedCustomId = null;
  }
  customHolesListEl.innerHTML = "";
  if (state.doc.customHoles.length === 0) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = t("custom.none");
    customHolesListEl.appendChild(hint);
    customInspectorSection.style.display = "none";
    actions.refreshCustomHighlight();
    return;
  }
  for (const item of state.doc.customHoles) {
    const isSelected = item.id === state.selectedCustomId;
    const row = document.createElement("div");
    row.className = isSelected ? "pcb-row selected" : "pcb-row";
    row.addEventListener("click", () => {
      state.selectedBoxElemId = null;
      state.selectedCustomId = isSelected ? null : item.id;
      renderCustomHoles();
    });
    const title = document.createElement("div");
    title.className = "pcb-name";
    title.textContent = item.label;
    title.title = item.label;
    row.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "pcb-meta";
    meta.textContent = item.sizeText;
    const faceTag = document.createElement("span");
    faceTag.className = "pcb-tag";
    faceTag.textContent = localizeFeatureFace(item.feature, item.faceLabel);
    meta.appendChild(faceTag);
    row.appendChild(meta);
    attachRowHoverActions(row, [
      { icon: "✥", title: t("circuits.move3d"), onClick: () => actions.startEditingItem(item) },
      {
        icon: "✎",
        title: t("elem.edit"),
        onClick: () => {
          state.selectedBoxElemId = null;
          state.selectedCustomId = item.id;
          renderCustomHoles();
          customInspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
        },
      },
      {
        icon: "✕",
        title: t("elem.deleteBtn"),
        del: true,
        onClick: () => {
          if (state.selectedCustomId === item.id) state.selectedCustomId = null;
          actions.dispatchProject({
            label: "Delete custom feature",
            reduce: (doc) => ({ ...doc, customHoles: doc.customHoles.filter((h) => h.id !== item.id) }),
          });
          actions.recomputeProposals(true);
          renderCustomHoles();
        },
      },
    ]);
    customHolesListEl.appendChild(row);
  }

  actions.refreshCustomHighlight();

  const selected = state.doc.customHoles.find((h) => h.id === state.selectedCustomId);
  if (!selected) {
    customInspectorSection.style.display = "none";
    return;
  }
  customInspectorSection.style.display = "flex";
  customInspectorEl.innerHTML = "";

  const f = selected.feature;
  const applyFeatureUpdate = (nextFeature: EnclosureFeature, nextLabel: string, nextSizeText: string) => {
    const updated: SavedCustomItem = {
      ...selected,
      label: nextLabel,
      sizeText: nextSizeText,
      feature: structuredClone(nextFeature),
    };
    actions.dispatchProject({
      label: "Edit custom feature",
      reduce: (doc) => ({ ...doc, customHoles: doc.customHoles.map((h) => (h.id === selected.id ? updated : h)) }),
    });
    actions.recomputeProposals(true);
    renderCustomHoles();
  };

  if (f.kind === "text") {
    const ta = document.createElement("textarea");
    ta.rows = 2;
    ta.maxLength = 64;
    ta.className = "pcb-name-input";
    ta.style.resize = "vertical";
    ta.value = f.text;
    ta.addEventListener("change", () => {
      const txt = ta.value.trim();
      if (!txt) {
        ta.value = f.text;
        return;
      }
      applyFeatureUpdate({ ...f, text: txt }, `"${txt.replace(/\s+/g, " ").toUpperCase()}"`, `${f.fontSize} mm`);
    });
    customInspectorEl.appendChild(ta);

    customInspectorEl.appendChild(
      createScalarMmRow({
        label: t("custom.size"),
        value: f.fontSize,
        min: 2,
        max: 30,
        step: 0.5,
        onChange: (sz) => applyFeatureUpdate({ ...f, fontSize: sz }, selected.label, `${sz} mm`),
        onRotate: () => {
          const nextRot = ((f.rotation ?? 0) + 90) % 360;
          applyFeatureUpdate({ ...f, rotation: nextRot }, selected.label, selected.sizeText);
        },
      }),
    );
  } else if ((f.kind === "wall-cutout" || f.kind === "lid-cutout") && (f.shape === "rect" || f.shape === "slot")) {
    customInspectorEl.appendChild(
      createRectDimRow({
        width: f.width,
        height: f.height,
        min: 4,
        max: 120,
        step: 1,
        onChange: (w, h) => applyFeatureUpdate({ ...f, width: w, height: h }, selected.label, `${w}×${h} mm`),
      }),
    );
  } else if (f.kind === "wall-cutout" || f.kind === "lid-cutout") {
    customInspectorEl.appendChild(
      createScalarMmRow({
        label: t("custom.diameterLabel"),
        value: f.width,
        min: 2,
        max: 40,
        step: 0.5,
        widthPx: 60,
        onChange: (d) => applyFeatureUpdate({ ...f, width: d, height: d }, selected.label, `Ø${d} mm`),
      }),
    );
  }

  customInspectorEl.appendChild(createInspectorMoveBtn(t("elem.moveBtn"), () => actions.startEditingItem(selected)));
  customInspectorEl.appendChild(
    createInspectorDeleteBtn(t("elem.deleteBtn"), () => {
      state.selectedCustomId = null;
      actions.dispatchProject({
        label: "Delete custom feature",
        reduce: (doc) => ({ ...doc, customHoles: doc.customHoles.filter((h) => h.id !== selected.id) }),
      });
      actions.recomputeProposals(true);
      renderCustomHoles();
    }),
  );
}

function closeAllCustomEditors() {
  customPresetRow.style.display = "none";
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customPresetBtn.classList.remove("selected");
}

function syncActiveTextPlacement() {
  if (state.placingHole?.kind !== "text") return;
  const txt = customTextInput.value.trim();
  if (!txt) return;
  const fontSize = Math.max(2, Math.min(30, Number(customTextSize.value) || 6));
  const dims = measureStrokeText(txt, fontSize);
  const rot = state.placingHole.rotation;
  const swapped = Math.abs(rot) % 180 === 90;
  actions.setPlacingHole({
    kind: "text",
    text: txt,
    fontSize,
    width: Math.max(4, swapped ? dims.height : dims.width),
    height: Math.max(4, swapped ? dims.width : dims.height),
    rotation: rot,
    align: state.currentTextAlign,
  });
}

/** Populates cutout preset buttons and wires custom hole, rectangle, and engraved text placement editors. */
export function initCustomPanel(): void {
  for (const preset of CUTOUT_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    const dimText = preset.shape === "round" ? `Ø${preset.width} mm` : `${preset.width}×${preset.height} mm`;
    btn.innerHTML = `<span class="pr-name" data-i18n="${preset.labelKey}">${t(preset.labelKey)}</span><span class="pr-dim">${dimText}</span>`;
    btn.addEventListener("click", () => {
      actions.setPlacingHole({
        kind: "hole",
        label: t(preset.labelKey),
        width: preset.width,
        height: preset.height,
        shape: preset.shape,
      });
    });
    customPresetGrid.appendChild(btn);
  }
  customPresetBtn.addEventListener("click", () => {
    const opening = customPresetRow.style.display === "none";
    closeAllCustomEditors();
    customPresetRow.style.display = opening ? "flex" : "none";
    customPresetBtn.classList.toggle("selected", opening);
    if (!opening && state.placingHole?.kind === "hole") actions.setPlacingHole(null);
  });
  customHoleBtn.addEventListener("click", () => {
    const opening = customDiamRow.style.display === "none";
    closeAllCustomEditors();
    customDiamRow.style.display = opening ? "flex" : "none";
    if (!opening && state.placingHole?.kind === "hole" && state.placingHole.shape === "round")
      actions.setPlacingHole(null);
  });
  placeCustomDiamBtn.addEventListener("click", () => {
    const diam = Math.max(2, Math.min(40, Number(customDiamInput.value) || 6.5));
    actions.setPlacingHole({ kind: "hole", label: t("custom.roundLabel"), width: diam, height: diam, shape: "round" });
  });
  customRectBtn.addEventListener("click", () => {
    const opening = customRectRow.style.display === "none";
    closeAllCustomEditors();
    customRectRow.style.display = opening ? "flex" : "none";
    if (!opening && state.placingHole?.kind === "hole" && state.placingHole.shape === "rect")
      actions.setPlacingHole(null);
  });
  placeCustomRectBtn.addEventListener("click", () => {
    const w = Math.max(4, Math.min(120, Number(customRectW.value) || 25));
    const h = Math.max(4, Math.min(120, Number(customRectH.value) || 14));
    actions.setPlacingHole({ kind: "hole", label: t("custom.rectLabel"), width: w, height: h, shape: "rect" });
  });
  customTextBtn.addEventListener("click", () => {
    const opening = customTextRow.style.display === "none";
    closeAllCustomEditors();
    customTextRow.style.display = opening ? "flex" : "none";
    if (!opening && state.placingHole?.kind === "text") actions.setPlacingHole(null);
  });
  for (const btn of customTextAlignBtns) {
    btn.addEventListener("click", () => {
      state.currentTextAlign = (btn.dataset.align as TextAlign) || "center";
      for (const b of customTextAlignBtns) b.classList.toggle("selected", b === btn);
      syncActiveTextPlacement();
    });
  }
  customTextInput.addEventListener("input", syncActiveTextPlacement);
  customTextSize.addEventListener("input", syncActiveTextPlacement);
  placeCustomTextBtn.addEventListener("click", () => {
    const txt = customTextInput.value.trim();
    if (!txt) return;
    const fontSize = Math.max(2, Math.min(30, Number(customTextSize.value) || 6));
    const dims = measureStrokeText(txt, fontSize);
    const rot = state.placingHole?.kind === "text" ? state.placingHole.rotation : 0;
    const swapped = Math.abs(rot) % 180 === 90;
    (document.activeElement as HTMLElement | null)?.blur();
    actions.setPlacingHole({
      kind: "text",
      text: txt,
      fontSize,
      width: Math.max(4, swapped ? dims.height : dims.width),
      height: Math.max(4, swapped ? dims.width : dims.height),
      rotation: rot,
      align: state.currentTextAlign,
    });
  });
}
