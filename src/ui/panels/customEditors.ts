import {
  customDiamRow,
  customRectRow,
  customEditorSection,
  customTextRow,
  pcbImportPanel,
  customTextInput,
  customTextSize,
  customPresetGrid,
  customHoleBtn,
  customDiamInput,
  customDiamDepth,
  customRectBtn,
  customRectW,
  customRectH,
  customRectDepth,
  customTextBtn,
  customTextAlignBtns,
  customTextModeBtns,
  customTextFontSelect,
  customSvgBtn,
  customSvgRow,
  customSvgGrid,
  customSvgSize,
  customSvgDepth,
  customSvgModeBtns,
  customScreenRow,
  byId,
  queryAll,
} from "../dom";

const customEditorTitle = byId("custom-editor-title");
const customPcbBtn = byId<HTMLButtonElement>("custom-pcb-btn");
const customPcbPresetBtn = byId<HTMLButtonElement>("custom-pcb-preset-btn");
const pcbPresetPanel = byId("pcb-preset-panel");
const pcbPresetList = byId("pcb-preset-list");
const pcbPresetAppendInput = byId<HTMLInputElement>("pcb-preset-append");
const customPresetBtn = byId<HTMLButtonElement>("custom-preset-btn");
const customPresetRow = byId("custom-preset-row");
const customDiamDepthWrap = byId("custom-diam-depth-wrap");
const customDiamModeBtns = queryAll<HTMLButtonElement>("#custom-diam-mode .seg-btn");
const placeCustomDiamBtn = byId<HTMLButtonElement>("place-custom-diam");
const customRectDepthWrap = byId("custom-rect-depth-wrap");
const customRectModeBtns = queryAll<HTMLButtonElement>("#custom-rect-mode .seg-btn");
const placeCustomRectBtn = byId<HTMLButtonElement>("place-custom-rect");
const placeCustomTextBtn = byId<HTMLButtonElement>("place-custom-text");
const customSvgUploadBtn = byId<HTMLButtonElement>("custom-svg-upload-btn");
const customSvgFileInput = byId<HTMLInputElement>("custom-svg-file");
const customStandoffBtn = byId<HTMLButtonElement>("custom-standoff-btn");
const customStandoffRow = byId("custom-standoff-row");
const customStandoffOuter = byId<HTMLInputElement>("custom-standoff-outer");
const customStandoffHole = byId<HTMLInputElement>("custom-standoff-hole");
const customStandoffHeight = byId<HTMLInputElement>("custom-standoff-height");
const customStandoffSideBtns = queryAll<HTMLButtonElement>("#custom-standoff-side .seg-btn");
const customScreenBtn = byId<HTMLButtonElement>("custom-screen-btn");
const customSmaBtn = byId<HTMLButtonElement>("custom-sma-btn");
const placeCustomStandoffBtn = byId<HTMLButtonElement>("place-custom-standoff");
import { parseSvgPaths, SVG_ICON_LIBRARY } from "../../cad/importers/svg";
import { state, updatePlacingItem } from "../state";
import { CUTOUT_PRESETS } from "../viewport/sceneHelpers";
import type { TextMode } from "../../cad/enclosure/enclosureTypes";
import { measureStrokeText, TEXT_FONT_OPTIONS, type TextAlign, type TextFont } from "../../cad/enclosure/strokeFont";
import { ensureTtfFontLoaded, measureTtfText } from "../../cad/enclosure/ttfFont";
import { PCB_PRESETS, createPcbFromPreset } from "../../cad/pcb/pcbPresets";
import { actions } from "../actions";
import { t } from "../i18n";

function closeAllCustomEditors() {
  customEditorSection.style.display = "none";
  customPresetRow.style.display = "none";
  customDiamRow.style.display = "none";
  customRectRow.style.display = "none";
  customTextRow.style.display = "none";
  customSvgRow.style.display = "none";
  customStandoffRow.style.display = "none";
  customScreenRow.style.display = "none";
  pcbImportPanel.style.display = "none";
  pcbPresetPanel.style.display = "none";
  customPresetBtn.classList.remove("selected");
  customHoleBtn.classList.remove("selected");
  customRectBtn.classList.remove("selected");
  customTextBtn.classList.remove("selected");
  customSvgBtn.classList.remove("selected");
  customStandoffBtn.classList.remove("selected");
  customScreenBtn.classList.remove("selected");
  customSmaBtn.classList.remove("selected");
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
    | "custom.editorScreen"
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

function initPresetAndCutoutEditors(): void {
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
    ) {
      actions.setPlacingHole(null);
    }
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
    ) {
      actions.setPlacingHole(null);
    }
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
}

function makePresetIcon(presetId: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "btn-ico");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  if (presetId.startsWith("18650")) {
    p.setAttribute("d", "M2 5.5h10.5v5H2zM12.5 7h1.5v2h-1.5M4.5 8h2M9.5 7v2M8.5 8h2");
  } else if (presetId.startsWith("rpi")) {
    p.setAttribute(
      "d",
      "M5.5 4.2L8 2.2l2.5 2M4 6.5C4 4.8 5.8 4 8 4s4 .8 4 2.5c0 3.2-1.8 6.5-4 6.5S4 9.7 4 6.5zM6 7.5h.01M10 7.5h.01M8 9.8h.01",
    );
  } else if (presetId.startsWith("esp32")) {
    p.setAttribute("d", "M4 6h8v7H4zM6 8.5h4v2.5H6zM3.5 4.5a6.5 6.5 0 0 1 9 0M5.5 6a3.5 3.5 0 0 1 5 0");
  } else {
    p.setAttribute(
      "d",
      "M3 8c0-1.7 1.3-3 2.8-3 1.4 0 2.2 1.2 2.2 3s.8 3 2.2 3C11.7 11 13 9.7 13 8s-1.3-3-2.8-3C8.8 5 8 6.2 8 8s-.8 3-2.2 3C4.3 11 3 9.7 3 8z",
    );
  }
  svg.appendChild(p);
  return svg;
}

function initPcbPresetEditor(): void {
  customPcbBtn.addEventListener("click", () => {
    const opening = pcbImportPanel.style.display !== "flex";
    openCustomEditor(customPcbBtn, pcbImportPanel, "custom.editorPcb", opening);
  });
  customPcbPresetBtn.addEventListener("click", () => {
    const opening = pcbPresetPanel.style.display !== "flex";
    if (opening) pcbPresetAppendInput.checked = state.doc.pcbs.length > 0;
    openCustomEditor(customPcbPresetBtn, pcbPresetPanel, "custom.editorPcbPresets", opening);
  });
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
}

function initTextEditor(): void {
  customTextBtn.addEventListener("click", () => {
    const opening = customTextRow.style.display !== "flex";
    openCustomEditor(customTextBtn, customTextRow, "custom.editorText", opening);
    if (opening) void ensureTtfFontLoaded(state.currentTextFont);
    if (!opening && state.tool.mode === "placing" && state.tool.item.kind === "text") actions.setPlacingHole(null);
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
}

function initSvgEditor(): void {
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

function initStandoffEditor(): void {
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
  customScreenBtn.addEventListener("click", () => {
    const opening = customScreenRow.style.display !== "flex";
    openCustomEditor(customScreenBtn, customScreenRow, "custom.editorScreen", opening);
  });
  customSmaBtn.addEventListener("click", () => {
    actions.setPlacingHole({
      kind: "sma-bracket",
      width: 13,
      height: 2.8,
      depth: 13,
      thickness: 2.8,
      holeDiameter: 6.5,
      cableHoleDiameter: 4,
    });
  });
  placeCustomStandoffBtn.addEventListener("click", startPlacingStandoff);
}

/** Populates cutout preset buttons and wires custom hole, rectangle, and engraved text placement editors. */
export function initCustomPanel(): void {
  initPresetAndCutoutEditors();
  initPcbPresetEditor();
  initTextEditor();
  initSvgEditor();
  initStandoffEditor();
}
