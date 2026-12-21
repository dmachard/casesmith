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
  customPcbPresetBtn,
  pcbPresetPanel,
  pcbPresetList,
  pcbPresetAppendInput,
  customPresetBtn,
  customTextInput,
  customTextSize,
  customPresetGrid,
  customHoleBtn,
  placeCustomDiamBtn,
  customDiamInput,
  customDiamDepth,
  customDiamDepthWrap,
  customDiamModeBtns,
  customRectBtn,
  placeCustomRectBtn,
  customRectW,
  customRectH,
  customRectDepth,
  customRectDepthWrap,
  customRectModeBtns,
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
  customStandoffBtn,
  customStandoffRow,
  customStandoffOuter,
  customStandoffHole,
  customStandoffHeight,
  customStandoffSideBtns,
  placeCustomStandoffBtn,
} from "../dom";
import { parseSvgPaths, SVG_ICON_LIBRARY } from "../../cad/importers/svg";
import { state, updatePlacingItem } from "../state";
import { attachRowHoverActions, CUTOUT_PRESETS } from "../viewport/sceneHelpers";
import { type EnclosureFeature, type TextMode } from "../../cad/enclosure/enclosure";
import { type SavedCustomItem } from "../../cad/project/project";
import { deleteCustomFeature, upsertCustomFeature } from "../../cad/project/projectStore";
import { measureStrokeText, TEXT_FONT_OPTIONS, type TextAlign, type TextFont } from "../../cad/enclosure/strokeFont";
import { ensureTtfFontLoaded, measureTtfText } from "../../cad/enclosure/ttfFont";
import { PCB_PRESETS, createPcbFromPreset } from "../../cad/pcb/pcbPresets";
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
        if (state.selectedCustomId) actions.setEditMode3d?.(true);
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
          actions.setEditMode3d?.(true);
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

  const appendModeBar = (curMode: TextMode, onSelect: (m: TextMode) => void) => {
    const modeBar = document.createElement("div");
    modeBar.className = "seg-bar";
    for (const [m, key] of [
      ["engrave", "custom.modeEngrave"],
      ["emboss", "custom.modeEmboss"],
      ["cutout", "custom.modeCutout"],
    ] as const) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `seg-btn${curMode === m ? " selected" : ""}`;
      btn.textContent = t(key);
      btn.addEventListener("click", () => onSelect(m));
      modeBar.appendChild(btn);
    }
    customInspectorEl.appendChild(modeBar);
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

    appendModeBar(f.mode ?? "engrave", (m) => applyFeatureUpdate({ ...f, mode: m }, selected.label, selected.sizeText));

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
  } else if (f.kind === "standoff") {
    const sizeText = (od: number, hd: number, h: number) => `Ø${od} / Ø${hd} × ${h} mm`;
    customInspectorEl.append(
      createScalarMmRow({
        label: t("custom.stOuter"),
        value: f.outerDiameter,
        min: 3,
        max: 20,
        step: 0.5,
        onChange: (outerDiameter) =>
          applyFeatureUpdate(
            { ...f, outerDiameter },
            selected.label,
            sizeText(outerDiameter, f.holeDiameter, f.height),
          ),
      }),
      createScalarMmRow({
        label: t("custom.stHole"),
        value: f.holeDiameter,
        min: 0,
        max: 12,
        step: 0.1,
        onChange: (holeDiameter) =>
          applyFeatureUpdate({ ...f, holeDiameter }, selected.label, sizeText(f.outerDiameter, holeDiameter, f.height)),
      }),
      createScalarMmRow({
        label: t("custom.stHeight"),
        value: f.height,
        min: 1,
        max: 40,
        step: 0.5,
        onChange: (height) =>
          applyFeatureUpdate({ ...f, height }, selected.label, sizeText(f.outerDiameter, f.holeDiameter, height)),
      }),
    );
    const sideBar = document.createElement("div");
    sideBar.className = "seg-bar";
    for (const s of ["inner", "outer"] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = (f.side ?? "inner") === s ? "seg-btn selected" : "seg-btn";
      b.textContent = t(s === "inner" ? "custom.stInner" : "custom.stOuterSide");
      b.addEventListener("click", () => applyFeatureUpdate({ ...f, side: s }, selected.label, selected.sizeText));
      sideBar.appendChild(b);
    }
    customInspectorEl.appendChild(sideBar);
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
    appendModeBar(f.mode ?? "engrave", (m) => applyFeatureUpdate({ ...f, mode: m }, selected.label, selected.sizeText));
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
  customStandoffRow.style.display = "none";
  pcbImportPanel.style.display = "none";
  pcbPresetPanel.style.display = "none";
  customPresetBtn.classList.remove("selected");
  customHoleBtn.classList.remove("selected");
  customRectBtn.classList.remove("selected");
  customTextBtn.classList.remove("selected");
  customSvgBtn.classList.remove("selected");
  customStandoffBtn.classList.remove("selected");
  customPcbBtn.classList.remove("selected");
  customPcbPresetBtn.classList.remove("selected");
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
    | "custom.editorStandoff"
    | "custom.editorPcb"
    | "custom.editorPcbPresets",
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

function buildTextPlacingItem(txt: string, fontSize: number, rot: number) {
  const dims =
    measureTtfText(txt, fontSize, state.currentTextFont) ?? measureStrokeText(txt, fontSize, state.currentTextFont);
  const swapped = Math.abs(rot) % 180 === 90;
  return {
    kind: "text" as const,
    text: txt,
    fontSize,
    width: Math.max(4, swapped ? dims.height : dims.width),
    height: Math.max(4, swapped ? dims.width : dims.height),
    rotation: rot,
    align: state.currentTextAlign,
    mode: state.currentTextMode,
    font: state.currentTextFont,
  };
}

function syncActiveTextPlacement() {
  if (state.tool.mode !== "placing" || state.tool.item.kind !== "text") return;
  const txt = customTextInput.value.trim();
  if (!txt) return;
  const fontSize = Math.max(2, Math.min(30, Number(customTextSize.value) || 6));
  updatePlacingItem(buildTextPlacingItem(txt, fontSize, state.tool.item.rotation));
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
  let diamMode: "cutout" | "pocket" | "emboss" = "cutout";
  for (const btn of customDiamModeBtns) {
    btn.addEventListener("click", () => {
      diamMode = (btn.dataset.mode as "cutout" | "pocket" | "emboss") || "cutout";
      for (const b of customDiamModeBtns) b.classList.toggle("selected", b === btn);
      customDiamDepthWrap.style.display = diamMode === "cutout" ? "none" : "inline-flex";
    });
  }
  placeCustomDiamBtn.addEventListener("click", () => {
    const diam = Math.max(2, Math.min(40, Number(customDiamInput.value) || 6.5));
    const rawDepth = Number(customDiamDepth.value);
    const depth =
      diamMode !== "cutout" && Number.isFinite(rawDepth) && rawDepth > 0
        ? Math.min(20, Math.round(rawDepth * 10) / 10)
        : undefined;
    actions.setPlacingHole({
      kind: "hole",
      label: t("custom.roundLabel"),
      width: diam,
      height: diam,
      shape: "round",
      mode: diamMode,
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
  let rectMode: "cutout" | "pocket" | "emboss" = "cutout";
  for (const btn of customRectModeBtns) {
    btn.addEventListener("click", () => {
      rectMode = (btn.dataset.mode as "cutout" | "pocket" | "emboss") || "cutout";
      for (const b of customRectModeBtns) b.classList.toggle("selected", b === btn);
      customRectDepthWrap.style.display = rectMode === "cutout" ? "none" : "inline-flex";
    });
  }
  placeCustomRectBtn.addEventListener("click", () => {
    const w = Math.max(4, Math.min(120, Number(customRectW.value) || 25));
    const h = Math.max(4, Math.min(120, Number(customRectH.value) || 14));
    const rawDepth = Number(customRectDepth.value);
    const depth =
      rectMode !== "cutout" && Number.isFinite(rawDepth) && rawDepth > 0
        ? Math.min(20, Math.round(rawDepth * 10) / 10)
        : undefined;
    actions.setPlacingHole({
      kind: "hole",
      label: t("custom.rectLabel"),
      width: w,
      height: h,
      shape: "rect",
      mode: rectMode,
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
  customPcbPresetBtn.addEventListener("click", () => {
    const opening = pcbPresetPanel.style.display !== "flex";
    if (opening) pcbPresetAppendInput.checked = state.doc.pcbs.length > 0;
    openCustomEditor(customPcbPresetBtn, pcbPresetPanel, "custom.editorPcbPresets", opening);
  });
  const makePresetIcon = (presetId: string): SVGSVGElement => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "btn-ico");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const addPath = (d: string) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    };
    if (presetId.startsWith("18650")) {
      addPath("M2 5.5h10.5v5H2zM12.5 7h1.5v2h-1.5M4.5 8h2M9.5 7v2M8.5 8h2");
    } else if (presetId.startsWith("rpi")) {
      addPath(
        "M5.5 4.2L8 2.2l2.5 2M4 6.5C4 4.8 5.8 4 8 4s4 .8 4 2.5c0 3.2-1.8 6.5-4 6.5S4 9.7 4 6.5zM6 7.5h.01M10 7.5h.01M8 9.8h.01",
      );
    } else if (presetId.startsWith("esp32")) {
      addPath("M4 6h8v7H4zM6 8.5h4v2.5H6zM3.5 4.5a6.5 6.5 0 0 1 9 0M5.5 6a3.5 3.5 0 0 1 5 0");
    } else {
      addPath(
        "M3 8c0-1.7 1.3-3 2.8-3 1.4 0 2.2 1.2 2.2 3s.8 3 2.2 3C11.7 11 13 9.7 13 8s-1.3-3-2.8-3C8.8 5 8 6.2 8 8s-.8 3-2.2 3C4.3 11 3 9.7 3 8z",
      );
    }
    return svg;
  };

  for (const preset of PCB_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pcb-row tool-card";
    btn.dataset.presetId = preset.id;
    btn.title = preset.summary;
    btn.style.textAlign = "left";
    const textWrap = document.createElement("div");
    const nameEl = document.createElement("div");
    nameEl.className = "pcb-name";
    nameEl.textContent = preset.name;
    const metaEl = document.createElement("div");
    metaEl.className = "pcb-meta";
    metaEl.textContent = `${preset.width} × ${preset.depth} mm`;
    textWrap.append(nameEl, metaEl);
    btn.append(makePresetIcon(preset.id), textWrap);
    btn.addEventListener("click", () => {
      const used = new Set(state.doc.pcbs.map((p) => p.id));
      let idx = 1;
      while (used.has(`preset_${idx}`)) idx++;
      const spec = createPcbFromPreset(preset.id, `preset_${idx}`);
      if (!spec) return;
      actions.importPcbSpec(
        spec,
        pcbPresetAppendInput.checked,
        t("import.statusPreset", { name: spec.name, w: spec.width, d: spec.depth, h: spec.height }),
      );
      closeAllCustomEditors();
    });
    pcbPresetList.appendChild(btn);
  }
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
    const rot = state.tool.mode === "placing" && state.tool.item.kind === "text" ? state.tool.item.rotation : 0;
    (document.activeElement as HTMLElement | null)?.blur();
    actions.setPlacingHole(buildTextPlacingItem(txt, fontSize, rot));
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
  let currentStandoffSide: "inner" | "outer" = "inner";
  const startPlacingStandoff = () => {
    const outerDiameter = Math.max(3, Math.min(20, Number(customStandoffOuter.value) || 6));
    const holeDiameter = Math.max(0, Math.min(12, Number(customStandoffHole.value) || 2.2));
    const standoffHeight = Math.max(1, Math.min(40, Number(customStandoffHeight.value) || 3.5));
    actions.setPlacingHole({
      kind: "standoff",
      outerDiameter,
      holeDiameter,
      standoffHeight,
      side: currentStandoffSide,
      width: outerDiameter,
      height: outerDiameter,
    });
  };
  for (const btn of customStandoffSideBtns) {
    btn.addEventListener("click", () => {
      currentStandoffSide = btn.dataset.side === "outer" ? "outer" : "inner";
      for (const b of customStandoffSideBtns) b.classList.toggle("selected", b === btn);
      if (state.tool.mode === "placing" && state.tool.item.kind === "standoff") startPlacingStandoff();
    });
  }
  customStandoffBtn.addEventListener("click", () => {
    const opening = customStandoffRow.style.display !== "flex";
    openCustomEditor(customStandoffBtn, customStandoffRow, "custom.editorStandoff", opening);
    if (!opening && state.tool.mode === "placing" && state.tool.item.kind === "standoff") {
      actions.setPlacingHole(null);
    }
  });
  placeCustomStandoffBtn.addEventListener("click", startPlacingStandoff);
}
