import { tabCountCustom, byId } from "../dom";

const customHolesListEl = byId("custom-holes-list");
const customInspectorSection = byId("custom-inspector-section");
const customInspectorEl = byId("custom-inspector");
import { dispatchProject, selectCustom, state } from "../state";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import type { EnclosureFeature, TextMode } from "../../cad/enclosure/enclosureTypes";
import { type SavedCustomItem } from "../../cad/project/project";
import { deleteCustomFeature, upsertCustomFeature } from "../../cad/project/projectStore";
import { TEXT_FONT_OPTIONS, type TextFont } from "../../cad/enclosure/strokeFont";
import { ensureTtfFontLoaded } from "../../cad/enclosure/ttfFont";
import { actions } from "../actions";
import { createListHint, createListRow, createRectDimRow, createScalarMmRow } from "./inspectorControls";
import { localizeFeatureFace, t } from "../i18n";
import { initCustomPanel as initBaseCustomPanel } from "./customEditors";
import { appendScreenClampInspectorControls, initScreenClampEditor } from "./screenClampPanel";

export function initCustomPanel(): void {
  initBaseCustomPanel();
  initScreenClampEditor(renderCustomHoles);
}

/**
 * Custom Cutouts & Text Engraving panel: renders user-placed cutouts/texts,
 * inline dimension/position inspectors, and placement tool toggles.
 */
function createCustomHoleRow(item: SavedCustomItem, isSelected: boolean): HTMLElement {
  const row = createListRow({
    title: item.label,
    meta: item.sizeText,
    tags: [localizeFeatureFace(item.feature, item.faceLabel)],
    selected: isSelected,
    onClick: () => {
      selectCustom(isSelected ? null : item.id);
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
        selectCustom(item.id);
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
        if (state.selectedCustomId === item.id) selectCustom(null);
        dispatchProject(deleteCustomFeature(item.id));
      },
    },
  ]);
  return row;
}

export function renderCustomHoles() {
  tabCountCustom.textContent = String(state.doc.pcbs.length + state.doc.customHoles.length);
  if (state.selectedCustomId && !state.doc.customHoles.some((h) => h.id === state.selectedCustomId)) {
    selectCustom(null);
  }
  customHolesListEl.replaceChildren();
  if (state.doc.customHoles.length === 0) {
    customHolesListEl.appendChild(createListHint(t("custom.none")));
    customInspectorSection.style.display = "none";
    actions.refreshCustomHighlight();
    return;
  }
  for (const item of state.doc.customHoles) {
    customHolesListEl.appendChild(createCustomHoleRow(item, item.id === state.selectedCustomId));
  }

  actions.refreshCustomHighlight();

  const selected = state.doc.customHoles.find((h) => h.id === state.selectedCustomId);
  if (!selected) {
    customInspectorSection.style.display = "none";
    return;
  }
  customInspectorSection.style.display = "flex";
  customInspectorEl.replaceChildren();
  renderSelectedCustomInspector(selected);
}

function appendModeBar(curMode: TextMode, onSelect: (m: TextMode) => void): void {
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
}

type FeatureUpdater = (nextFeature: EnclosureFeature, nextLabel: string, nextSizeText: string) => void;

function appendTextInspectorControls(
  selected: SavedCustomItem,
  f: Extract<EnclosureFeature, { kind: "text" }>,
  applyFeatureUpdate: FeatureUpdater,
): void {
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
}

function appendStandoffInspectorControls(
  selected: SavedCustomItem,
  f: Extract<EnclosureFeature, { kind: "standoff" }>,
  applyFeatureUpdate: FeatureUpdater,
): void {
  const sizeText = (od: number, hd: number, h: number) => `Ø${od} / Ø${hd} × ${h} mm`;
  customInspectorEl.append(
    createScalarMmRow({
      label: t("custom.stOuter"),
      value: f.outerDiameter,
      min: 3,
      max: 20,
      step: 0.5,
      onChange: (outerDiameter) =>
        applyFeatureUpdate({ ...f, outerDiameter }, selected.label, sizeText(outerDiameter, f.holeDiameter, f.height)),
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
}

function appendSmaBracketInspectorControls(
  selected: SavedCustomItem,
  f: Extract<EnclosureFeature, { kind: "sma-bracket" }>,
  apply: FeatureUpdater,
): void {
  const rows: [string, number, number, number, number, (val: number) => typeof f][] = [
    [t("sma.width"), f.width ?? 13, 10, 40, 0.5, (width) => ({ ...f, width })],
    [t("sma.depth"), f.depth ?? 13, 8, 40, 0.5, (depth) => ({ ...f, depth })],
    [t("sma.thickness"), f.thickness ?? 2.8, 2, 10, 0.2, (thickness) => ({ ...f, thickness })],
    [t("sma.hole"), f.holeDiameter ?? 6.5, 2, 20, 0.1, (holeDiameter) => ({ ...f, holeDiameter })],
    [t("sma.cable"), f.cableHoleDiameter ?? 4, 0, 12, 0.2, (cableHoleDiameter) => ({ ...f, cableHoleDiameter })],
    [t("sma.heightZ"), f.v, 6, 200, 0.5, (v) => ({ ...f, v })],
  ];
  for (const [label, value, min, max, step, patch] of rows) {
    customInspectorEl.appendChild(
      createScalarMmRow({
        label,
        value,
        min,
        max,
        step,
        onChange: (nextVal) => {
          const next = patch(nextVal);
          apply(next, selected.label, `Ø${next.holeDiameter ?? 6.5} mm`);
        },
      }),
    );
  }
}

type CustomInspectorRenderer<K extends EnclosureFeature["kind"]> = (
  selected: SavedCustomItem,
  f: Extract<EnclosureFeature, { kind: K }>,
  apply: FeatureUpdater,
) => void;

function appendCutoutInspector(
  selected: SavedCustomItem,
  f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>,
  apply: FeatureUpdater,
): void {
  if (f.shape === "rect" || f.shape === "slot") {
    customInspectorEl.appendChild(
      createRectDimRow({
        width: f.width,
        height: f.height,
        min: 4,
        max: 120,
        step: 1,
        onChange: (w, h) => apply({ ...f, width: w, height: h }, selected.label, `${w}×${h} mm`),
      }),
    );
    return;
  }
  customInspectorEl.appendChild(
    createScalarMmRow({
      label: t("custom.diameterLabel"),
      value: f.width,
      min: 2,
      max: 40,
      step: 0.5,
      widthPx: 60,
      onChange: (d) => apply({ ...f, width: d, height: d }, selected.label, `Ø${d} mm`),
    }),
  );
}

const CUSTOM_INSPECTOR_RENDERERS: { [K in EnclosureFeature["kind"]]: CustomInspectorRenderer<K> } = {
  text: (selected, f, apply) => appendTextInspectorControls(selected, f, apply),
  standoff: (selected, f, apply) => appendStandoffInspectorControls(selected, f, apply),
  "screen-clamp": (selected, f, apply) => appendScreenClampInspectorControls(customInspectorEl, selected, f, apply),
  "sma-bracket": (selected, f, apply) => appendSmaBracketInspectorControls(selected, f, apply),
  svg: (selected, f, apply) => {
    customInspectorEl.appendChild(
      createScalarMmRow({
        label: t("custom.size"),
        value: f.size,
        min: 4,
        max: 80,
        step: 1,
        onChange: (sz) => apply({ ...f, size: sz }, selected.label, `${sz} mm`),
        onRotate: () => {
          const nextRot = ((f.rotation ?? 0) + 90) % 360;
          apply({ ...f, rotation: nextRot }, selected.label, selected.sizeText);
        },
      }),
    );
    appendModeBar(f.mode ?? "engrave", (m) => apply({ ...f, mode: m }, selected.label, selected.sizeText));
  },
  "wall-cutout": appendCutoutInspector,
  "lid-cutout": appendCutoutInspector,
  hole: () => {},
  cutout: () => {},
  "lid-button": () => {},
};

function renderSelectedCustomInspector(selected: SavedCustomItem): void {
  const applyFeatureUpdate: FeatureUpdater = (nextFeature, nextLabel, nextSizeText) => {
    const updated: SavedCustomItem = {
      ...selected,
      label: nextLabel,
      sizeText: nextSizeText,
      feature: structuredClone(nextFeature),
    };
    dispatchProject(upsertCustomFeature(updated, "Edit custom feature"));
  };
  const render = CUSTOM_INSPECTOR_RENDERERS[selected.feature.kind] as CustomInspectorRenderer<EnclosureFeature["kind"]>;
  render(selected, selected.feature, applyFeatureUpdate);
}
