import {
  tabCountCustom,
  customHolesListEl,
  customInspectorSection,
  customInspectorEl,
  customPresetRow,
  customDiamRow,
  customRectRow,
  customEditorSection,
  customEditorTitle,
  customTextRow,
  customPcbBtn,
  pcbImportPanel,
  customPresetBtn,
  customTextInput,
  customTextSize,
  customPresetGrid,
  customHoleBtn,
  placeCustomDiamBtn,
  customDiamInput,
  customDiamDepth,
  customRectBtn,
  placeCustomRectBtn,
  customRectW,
  customRectH,
  customRectDepth,
  customTextBtn,
  customTextAlignBtns,
  customTextModeBtns,
  customTextFontSelect,
  placeCustomTextBtn,
  customSvgBtn,
  customSvgRow,
  customSvgGrid,
  customSvgUploadBtn,
  customSvgFileInput,
  customSvgSize,
  customSvgDepth,
  customSvgModeBtns,
} from "../dom";
import { parseSvgPaths, SVG_ICON_LIBRARY } from "../../cad/importers/svg";
import { state, updatePlacingItem } from "../state";
import { attachRowHoverActions, CUTOUT_PRESETS } from "../viewport/sceneHelpers";
import { type EnclosureFeature, type TextMode } from "../../cad/enclosure/enclosure";
import { type SavedCustomItem } from "../../cad/project/project";
import { deleteCustomFeature, upsertCustomFeature } from "../../cad/project/projectStore";
import { measureStrokeText, TEXT_FONT_OPTIONS, type TextAlign, type TextFont } from "../../cad/enclosure/strokeFont";
import { ensureTtfFontLoaded, measureTtfText } from "../../cad/enclosure/ttfFont";
import { actions } from "../actions";
import { createListHint, createListRow, createRectDimRow, createScalarMmRow } from "./inspectorControls";
import { localizeFeatureFace, t } from "../i18n";

/**
 * Custom Cutouts & Text Engraving panel: renders user-placed cutouts/texts,
 * inline dimension/position inspectors, and placement tool toggles.
 */
export function renderCustomHoles() {
  tabCountCustom.textContent = String(state.doc.pcbs.length + state.doc.customHoles.length);
  if (state.selectedCustomId && !state.doc.customHoles.some((h) => h.id === state.selectedCustomId)) {
    state.selectedCustomId = null;
  }
  customHolesListEl.replaceChildren();
  if (state.doc.customHoles.length === 0) {
    customHolesListEl.appendChild(createListHint(t("custom.none")));
    customInspectorSection.style.display = "none";
    actions.refreshCustomHighlight();
    return;
  }
  for (const item of state.doc.customHoles) {
    const isSelected = item.id === state.selectedCustomId;
    const row = createListRow({
      title: item.label,
      meta: item.sizeText,
      tags: [localizeFeatureFace(item.feature, item.faceLabel)],
      selected: isSelected,
      onClick: () => {
        state.selectedBoxElemId = null;
        state.selectedCustomId = isSelected ? null : item.id;
        renderCustomHoles();
      },
    });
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
          actions.dispatchProject(deleteCustomFeature(item.id));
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
  customInspectorEl.replaceChildren();

  const f = selected.feature;
  const applyFeatureUpdate = (nextFeature: EnclosureFeature, nextLabel: string, nextSizeText: string) => {
    const updated: SavedCustomItem = {
      ...selected,
      label: nextLabel,
      sizeText: nextSizeText,
      feature: structuredClone(nextFeature),
    };
    actions.dispatchProject(upsertCustomFeature(updated, "Edit custom feature"));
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

    const modeBar = document.createElement("div");
    modeBar.className = "seg-bar";
    for (const [m, key] of [
      ["engrave", "custom.modeEngrave"],
      ["emboss", "custom.modeEmboss"],
      ["cutout", "custom.modeCutout"],
    ] as const) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `seg-btn${(f.mode ?? "engrave") === m ? " selected" : ""}`;
      btn.textContent = t(key);
      btn.addEventListener("click", () => {
        applyFeatureUpdate({ ...f, mode: m }, selected.label, selected.sizeText);
      });
      modeBar.appendChild(btn);
    }
    customInspectorEl.appendChild(modeBar);

    const fontSelect = document.createElement("select");
    fontSelect.className = "text-input";
    const resolvedFont =
      f.font === "stencil" ? "allerta-stencil" : f.font === "sans" || f.font === "bold" || !f.font ? "inter" : f.font;
    for (const opt of TEXT_FONT_OPTIONS) {
      const el = document.createElement("option");
      el.value = opt.id;
      el.textContent = opt.label;
      el.selected = resolvedFont === opt.id;
      fontSelect.appendChild(el);
    }
    fontSelect.addEventListener("change", () => {
      const fn = (fontSelect.value as TextFont) || "inter";
      void ensureTtfFontLoaded(fn);
      applyFeatureUpdate({ ...f, font: fn }, selected.label, selected.sizeText);
    });
    customInspectorEl.appendChild(fontSelect);
  } else if (f.kind === "svg") {
    customInspectorEl.appendChild(
      createScalarMmRow({
        label: t("custom.size"),
        value: f.size,
        min: 4,
        max: 80,
        step: 1,
        onChange: (sz) => applyFeatureUpdate({ ...f, size: sz }, selected.label, `${sz} mm`),
        onRotate: () => {
          const nextRot = ((f.rotation ?? 0) + 90) % 360;
          applyFeatureUpdate({ ...f, rotation: nextRot }, selected.label, selected.sizeText);
        },
      }),
    );
    const modeBar = document.createElement("div");
    modeBar.className = "seg-bar";
    for (const [m, key] of [
      ["engrave", "custom.modeEngrave"],
      ["emboss", "custom.modeEmboss"],
      ["cutout", "custom.modeCutout"],
    ] as const) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `seg-btn${(f.mode ?? "engrave") === m ? " selected" : ""}`;
      btn.textContent = t(key);
      btn.addEventListener("click", () => applyFeatureUpdate({ ...f, mode: m }, selected.label, selected.sizeText));
      modeBar.appendChild(btn);
    }
    customInspectorEl.appendChild(modeBar);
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
}

function closeAllCustomEditors() {
  customEditorSection.style.display = "none";
  customPresetRow.style.display = "none";
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customSvgRow.style.display = "none";
  pcbImportPanel.style.display = "none";
  customPresetBtn.classList.remove("selected");
  customHoleBtn.classList.remove("selected");
  customRectBtn.classList.remove("selected");
  customTextBtn.classList.remove("selected");
  customSvgBtn.classList.remove("selected");
  customPcbBtn.classList.remove("selected");
}

function openCustomEditor(
  btn: HTMLButtonElement,
  panel: HTMLElement,
  titleKey:
    | "custom.editorPresets"
    | "custom.editorHole"
    | "custom.editorRect"
    | "custom.editorText"
    | "custom.editorSvg"
    | "custom.editorPcb",
  opening: boolean,
) {
  closeAllCustomEditors();
  if (!opening) return;
  customEditorTitle.dataset.i18n = titleKey;
  customEditorTitle.textContent = t(titleKey);
  customEditorSection.style.display = "flex";
  panel.style.display = "flex";
  btn.classList.add("selected");
}

function syncActiveTextPlacement() {
  if (state.tool.mode !== "placing" || state.tool.item.kind !== "text") return;
  const txt = customTextInput.value.trim();
  if (!txt) return;
  const fontSize = Math.max(2, Math.min(30, Number(customTextSize.value) || 6));
  const dims =
    measureTtfText(txt, fontSize, state.currentTextFont) ?? measureStrokeText(txt, fontSize, state.currentTextFont);
  const rot = state.tool.item.rotation;
  const swapped = Math.abs(rot) % 180 === 90;
  updatePlacingItem({
    kind: "text",
    text: txt,
    fontSize,
    width: Math.max(4, swapped ? dims.height : dims.width),
    height: Math.max(4, swapped ? dims.width : dims.height),
    rotation: rot,
    align: state.currentTextAlign,
    mode: state.currentTextMode,
    font: state.currentTextFont,
  });
}

/** Populates cutout preset buttons and wires custom hole, rectangle, and engraved text placement editors. */
export function initCustomPanel(): void {
  for (const preset of CUTOUT_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    const dimText = preset.shape === "round" ? `Ø${preset.width} mm` : `${preset.width}×${preset.height} mm`;
    const nameSpan = document.createElement("span");
    nameSpan.className = "pr-name";
    nameSpan.dataset.i18n = preset.labelKey;
    nameSpan.textContent = t(preset.labelKey);
    const dimSpan = document.createElement("span");
    dimSpan.className = "pr-dim";
    dimSpan.textContent = dimText;
    btn.append(nameSpan, dimSpan);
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
    const opening = customPresetRow.style.display !== "flex";
    openCustomEditor(customPresetBtn, customPresetRow, "custom.editorPresets", opening);
    if (!opening && state.tool.mode === "placing" && state.tool.item.kind === "hole") actions.setPlacingHole(null);
  });
  customHoleBtn.addEventListener("click", () => {
    const opening = customDiamRow.style.display !== "flex";
    openCustomEditor(customHoleBtn, customDiamRow, "custom.editorHole", opening);
    if (
      !opening &&
      state.tool.mode === "placing" &&
      state.tool.item.kind === "hole" &&
      state.tool.item.shape === "round"
    )
      actions.setPlacingHole(null);
  });
  placeCustomDiamBtn.addEventListener("click", () => {
    const diam = Math.max(2, Math.min(40, Number(customDiamInput.value) || 6.5));
    const rawDepth = Number(customDiamDepth.value);
    const depth = Number.isFinite(rawDepth) && rawDepth > 0 ? Math.min(20, Math.round(rawDepth * 10) / 10) : undefined;
    actions.setPlacingHole({
      kind: "hole",
      label: t("custom.roundLabel"),
      width: diam,
      height: diam,
      shape: "round",
      ...(depth ? { depth } : {}),
    });
  });
  customRectBtn.addEventListener("click", () => {
    const opening = customRectRow.style.display !== "flex";
    openCustomEditor(customRectBtn, customRectRow, "custom.editorRect", opening);
    if (
      !opening &&
      state.tool.mode === "placing" &&
      state.tool.item.kind === "hole" &&
      state.tool.item.shape === "rect"
    )
      actions.setPlacingHole(null);
  });
  placeCustomRectBtn.addEventListener("click", () => {
    const w = Math.max(4, Math.min(120, Number(customRectW.value) || 25));
    const h = Math.max(4, Math.min(120, Number(customRectH.value) || 14));
    const rawDepth = Number(customRectDepth.value);
    const depth = Number.isFinite(rawDepth) && rawDepth > 0 ? Math.min(20, Math.round(rawDepth * 10) / 10) : undefined;
    actions.setPlacingHole({
      kind: "hole",
      label: t("custom.rectLabel"),
      width: w,
      height: h,
      shape: "rect",
      ...(depth ? { depth } : {}),
    });
  });
  customTextBtn.addEventListener("click", () => {
    const opening = customTextRow.style.display !== "flex";
    openCustomEditor(customTextBtn, customTextRow, "custom.editorText", opening);
    if (!opening && state.tool.mode === "placing" && state.tool.item.kind === "text") actions.setPlacingHole(null);
  });
  customPcbBtn.addEventListener("click", () => {
    const opening = pcbImportPanel.style.display !== "flex";
    openCustomEditor(customPcbBtn, pcbImportPanel, "custom.editorPcb", opening);
  });
  for (const btn of customTextAlignBtns) {
    btn.addEventListener("click", () => {
      state.currentTextAlign = (btn.dataset.align as TextAlign) || "center";
      for (const b of customTextAlignBtns) b.classList.toggle("selected", b === btn);
      syncActiveTextPlacement();
    });
  }
  for (const btn of customTextModeBtns) {
    btn.addEventListener("click", () => {
      state.currentTextMode = (btn.dataset.mode as TextMode) || "engrave";
      for (const b of customTextModeBtns) b.classList.toggle("selected", b === btn);
      syncActiveTextPlacement();
    });
  }
  for (const opt of TEXT_FONT_OPTIONS) {
    const el = document.createElement("option");
    el.value = opt.id;
    el.textContent = opt.label;
    el.selected = state.currentTextFont === opt.id;
    customTextFontSelect.appendChild(el);
  }
  void ensureTtfFontLoaded(state.currentTextFont);
  customTextFontSelect.addEventListener("change", () => {
    state.currentTextFont = (customTextFontSelect.value as TextFont) || "inter";
    void ensureTtfFontLoaded(state.currentTextFont);
    syncActiveTextPlacement();
  });
  customTextInput.addEventListener("input", syncActiveTextPlacement);
  customTextSize.addEventListener("input", syncActiveTextPlacement);
  placeCustomTextBtn.addEventListener("click", () => {
    const txt = customTextInput.value.trim();
    if (!txt) return;
    const fontSize = Math.max(2, Math.min(30, Number(customTextSize.value) || 6));
    const dims =
      measureTtfText(txt, fontSize, state.currentTextFont) ?? measureStrokeText(txt, fontSize, state.currentTextFont);
    const rot = state.tool.mode === "placing" && state.tool.item.kind === "text" ? state.tool.item.rotation : 0;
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
      mode: state.currentTextMode,
      font: state.currentTextFont,
    });
  });

  let activeSvgShape: {
    name: string;
    polygons: readonly (readonly (readonly number[])[])[];
    aspect: number;
    fillRule: "EvenOdd" | "NonZero";
  } | null = null;
  let currentSvgMode: TextMode = "engrave";

  const placeSvgShape = (shape: NonNullable<typeof activeSvgShape>) => {
    activeSvgShape = shape;
    const size = Math.max(4, Math.min(80, Number(customSvgSize.value) || 14));
    const depth = Math.max(0.4, Math.min(2, Number(customSvgDepth.value) || 0.6));
    const rawW = shape.aspect >= 1 ? size : size * shape.aspect;
    const rawH = shape.aspect >= 1 ? size / shape.aspect : size;
    const rot = state.tool.mode === "placing" && state.tool.item.kind === "svg" ? state.tool.item.rotation : 0;
    const swapped = Math.abs(rot) % 180 === 90;
    actions.setPlacingHole({
      kind: "svg",
      name: shape.name,
      polygons: shape.polygons,
      aspect: shape.aspect,
      fillRule: shape.fillRule,
      size,
      depth,
      width: Math.max(4, swapped ? rawH : rawW),
      height: Math.max(4, swapped ? rawW : rawH),
      rotation: rot,
      mode: currentSvgMode,
    });
  };

  for (const icon of SVG_ICON_LIBRARY) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "svg-icon-btn";
    btn.title = t(icon.labelKey as Parameters<typeof t>[0]);
    btn.innerHTML = icon.svg;
    btn.addEventListener("click", () => {
      for (const b of customSvgGrid.querySelectorAll(".svg-icon-btn")) b.classList.toggle("selected", b === btn);
      const parsed = parseSvgPaths(icon.svg);
      placeSvgShape({ name: t(icon.labelKey as Parameters<typeof t>[0]), ...parsed });
    });
    customSvgGrid.appendChild(btn);
  }

  customSvgBtn.addEventListener("click", () => {
    const opening = customSvgRow.style.display !== "flex";
    openCustomEditor(customSvgBtn, customSvgRow, "custom.editorSvg", opening);
    if (!opening && state.tool.mode === "placing" && state.tool.item.kind === "svg") actions.setPlacingHole(null);
  });

  customSvgUploadBtn.addEventListener("click", () => customSvgFileInput.click());
  customSvgFileInput.addEventListener("change", async () => {
    const file = customSvgFileInput.files?.[0];
    customSvgFileInput.value = "";
    if (!file) return;
    try {
      const parsed = parseSvgPaths(await file.text());
      for (const b of customSvgGrid.querySelectorAll(".svg-icon-btn")) b.classList.remove("selected");
      placeSvgShape({ name: file.name.replace(/\.svg$/i, ""), ...parsed });
    } catch {
      customEditorTitle.textContent = t("custom.svgImportError");
    }
  });

  const syncActiveSvg = () => {
    if (state.tool.mode === "placing" && state.tool.item.kind === "svg" && activeSvgShape) {
      placeSvgShape(activeSvgShape);
    }
  };
  customSvgSize.addEventListener("input", syncActiveSvg);
  customSvgDepth.addEventListener("input", syncActiveSvg);
  for (const btn of customSvgModeBtns) {
    btn.addEventListener("click", () => {
      currentSvgMode = (btn.dataset.mode as TextMode) || "engrave";
      for (const b of customSvgModeBtns) b.classList.toggle("selected", b === btn);
      syncActiveSvg();
    });
  }
}
