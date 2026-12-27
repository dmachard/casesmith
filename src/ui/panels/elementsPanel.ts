import type { BoxAutoElement, EnclosureFeature } from "../../cad/enclosure/enclosureTypes";
import { getSlideEntryWall, hasLid } from "../../cad/enclosure/enclosureMetrics";
import {
  computeDividerElements,
  computeMountAutoElements,
  computeVentElements,
  computeReinforcementElements,
  computeLidElements,
  isFootElementId,
  isHandleElementId,
  isTabElementId,
} from "../../cad/enclosure/enclosureElements";
import {
  isLidAutoElementId,
  removeAutoElement,
  resetAllAutoElements,
  resetLidAutoElements,
  setAutoPortOverride,
  suppressAutoElement,
} from "../../cad/project/projectStore";
import { dispatchProject, enterPlacingTool, selectBoxElem, state, hasActiveEnclosure } from "../state";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import { actions } from "../actions";
import { localizeAutoElement, t } from "../i18n";
import { renderAutoElInspector } from "./elementsInspector";
import { createListHint, createListRow, createRectDimRow, createScalarMmRow } from "./inspectorControls";
import { resetAutoPortsBtn, byId } from "../dom";

const tabCountBox = byId("tab-count-box");
const tabCountLid = byId("tab-count-lid");
const boxElementsSection = byId("box-elements-section");
const boxElementsListEl = byId("box-elements-list");
const boxElemInspectorSection = byId("box-elem-inspector-section");
const boxElemInspectorEl = byId("box-elem-inspector");
const lidElementsSection = byId("lid-elements-section");
const lidElementsListEl = byId("lid-elements-list");
const lidElemInspectorSection = byId("lid-elem-inspector-section");
const lidElemInspectorEl = byId("lid-elem-inspector");
const resetLidElementsBtn = byId<HTMLButtonElement>("reset-lid-elements");

/**
 * Enclosure & Lid Auto-Elements panel: lists auto-generated ports, ribs, gussets,
 * vents, and lid screws with per-item deletion, 3D repositioning, and inspectors.
 */
export function isMovableRib(el: BoxAutoElement): boolean {
  if (el.kind === "rib") return !el.id.startsWith("gusset_");
  if (el.kind === "screw") return true;
  if (isHandleElementId(el.id) || isTabElementId(el.id) || isFootElementId(el.id)) return true;
  if (
    el.id === "vent_lid" ||
    el.id === "vent_front" ||
    el.id === "vent_back" ||
    el.id === "vent_left" ||
    el.id === "vent_right"
  )
    return true;
  return false;
}

const EXACT_RIB_MOVE_AXIS: Record<string, "x" | "y" | "xy" | "xz" | "yz"> = {
  __handle_front__: "xz",
  __handle_back__: "xz",
  __handle_left__: "yz",
  __handle_right__: "yz",
  vent_lid: "xy",
  vent_front: "xz",
  vent_back: "xz",
  vent_left: "yz",
  vent_right: "yz",
};

const Y_AXIS_PREFIXES = ["rib_floor_x_", "rib_left_", "rib_right_", "div_y_"];

/** Returns the allowed drag axis(es) for an auto element ("x", "y", "xy", "xz", or "yz"). */
export function getRibMoveAxis(id: string): "x" | "y" | "xy" | "xz" | "yz" {
  const exact = EXACT_RIB_MOVE_AXIS[id];
  if (exact) return exact;
  if (id === "__handles__") {
    return state.model.handleStyle === "frontNotch" ? "x" : state.model.handlePlacement === "frontBack" ? "xz" : "yz";
  }
  if (isTabElementId(id)) return (state.model.mountingTabPlacement ?? "sides") === "frontBack" ? "x" : "y";
  if (isFootElementId(id) || id.startsWith("lid_screw_")) return "xy";
  if (id === "lid_slide_lock") {
    const entry = getSlideEntryWall(state.model);
    return entry === "left" || entry === "right" ? "y" : "x";
  }
  return Y_AXIS_PREFIXES.some((p) => id.startsWith(p)) ? "y" : "x";
}

/** Returns auto-generated wall/lid port cutouts (excluding user-placed custom holes). */
export function getAutoPortFeatures(): Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>[] {
  const customIds = new Set(state.doc.customHoles.map((h) => h.id));
  return state.model.features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }> =>
      (f.kind === "wall-cutout" || f.kind === "lid-cutout") && !customIds.has(f.id),
  );
}

/** Detaches an auto port from the model (backing it up) and enters 3D drag placement mode. */
export function startEditingAutoPort(f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>) {
  const label = f.shape === "slot" ? t("elem.autoUsb") : f.shape === "round" ? t("elem.autoRound") : t("elem.autoPort");
  enterPlacingTool(
    { kind: "hole", label, width: f.width, height: f.height, shape: f.shape },
    { kind: "autoPort", backup: f },
  );
}

type AutoPortFeature = Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>;
type LidButtonFeature = Extract<EnclosureFeature, { kind: "lid-button" }>;
type BoxOptionId = "__din__" | "__keyhole__" | "__gasket__";
type ElementListItem =
  | { id: string; kind: "port"; title: string; meta: string; tag: string; feature: AutoPortFeature }
  | { id: string; kind: "button"; title: string; meta: string; tag: string; feature: LidButtonFeature }
  | { id: string; kind: "autoEl"; title: string; meta: string; tag: string; el: BoxAutoElement }
  | { id: BoxOptionId; kind: "opt"; title: string; meta: string; tag: string };

function selectElementForEdit(id: string, inspectorSection: HTMLElement): void {
  selectBoxElem(id);
  actions.setEditMode3d?.(true);
  renderBoxElements();
  inspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function deleteAutoPort(id: string): void {
  if (state.selectedBoxElemId === id) selectBoxElem(null);
  dispatchProject(suppressAutoElement(id, "Delete automatic port"));
}

function deleteAutoElement(id: string, label: string): void {
  if (state.tool.mode === "movingRib" && state.tool.id === id) actions.setMovingRib(null);
  if (state.selectedBoxElemId === id) selectBoxElem(null);
  dispatchProject(removeAutoElement(id, label));
}

function disableBoxOption(id: BoxOptionId): void {
  if (state.selectedBoxElemId === id) selectBoxElem(null);
  dispatchProject(removeAutoElement(id));
}

function createElementRow(
  it: ElementListItem,
  opts: { inspectorSection: HTMLElement; deleteAutoElLabel: string; includeAutoElEdit: boolean },
): HTMLDivElement {
  const isSel = it.id === state.selectedBoxElemId;
  const row = createListRow({
    title: it.title,
    meta: it.meta,
    tags: [it.tag],
    selected: isSel,
    onClick: () => {
      selectBoxElem(isSel ? null : it.id);
      if (state.selectedBoxElemId) actions.setEditMode3d?.(true);
      renderBoxElements();
    },
  });

  if (it.kind === "port") {
    attachRowHoverActions(row, [
      { icon: "✥", title: t("circuits.move3d"), onClick: () => startEditingAutoPort(it.feature) },
      { icon: "✎", title: t("elem.edit"), onClick: () => selectElementForEdit(it.id, opts.inspectorSection) },
      { icon: "✕", title: t("elem.deleteNamed", { name: it.title }), del: true, onClick: () => deleteAutoPort(it.id) },
    ]);
  } else if (it.kind === "button") {
    attachRowHoverActions(row, [
      { icon: "✎", title: t("elem.edit"), onClick: () => selectElementForEdit(it.id, opts.inspectorSection) },
      { icon: "✕", title: t("elem.deleteNamed", { name: it.title }), del: true, onClick: () => deleteAutoPort(it.id) },
    ]);
  } else if (it.kind === "autoEl") {
    attachRowHoverActions(row, [
      ...(isMovableRib(it.el)
        ? [
            {
              icon: "✥",
              title: t("circuits.move3d"),
              onClick: () =>
                actions.setMovingRib(state.tool.mode === "movingRib" && state.tool.id === it.id ? null : it.el),
            },
          ]
        : []),
      ...(opts.includeAutoElEdit
        ? [{ icon: "✎", title: t("elem.edit"), onClick: () => selectElementForEdit(it.id, opts.inspectorSection) }]
        : []),
      {
        icon: "✕",
        title: t("elem.deleteNamed", { name: it.title }),
        del: true,
        onClick: () => deleteAutoElement(it.id, opts.deleteAutoElLabel),
      },
    ]);
  } else {
    attachRowHoverActions(row, [
      {
        icon: "✕",
        title: it.id === "__din__" ? t("elem.backToRect") : t("elem.disableOpt", { name: it.title.toLowerCase() }),
        del: true,
        onClick: () => disableBoxOption(it.id),
      },
    ]);
  }
  return row;
}

function collectMountListItems(): ElementListItem[] {
  const items: ElementListItem[] = [];
  const seenMountIds = new Set<string>();
  for (const mountEl of computeMountAutoElements(state.model)) {
    const isSurfaced =
      isHandleElementId(mountEl.id) ||
      isTabElementId(mountEl.id) ||
      isFootElementId(mountEl.id) ||
      mountEl.id === "__hinges__";
    if (!isSurfaced || seenMountIds.has(mountEl.id)) continue;
    seenMountIds.add(mountEl.id);
    const loc = localizeAutoElement(mountEl);
    const tag =
      mountEl.id === "__handles__" && state.model.handleStyle !== "frontNotch"
        ? state.model.handlePlacement === "frontBack"
          ? t("elem.handleWallsFrontBack")
          : t("elem.handleWallsSides")
        : loc.faceLabel;
    items.push({ id: mountEl.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag, el: mountEl });
  }
  return items;
}

function collectBoxListItems(boxPorts: Extract<EnclosureFeature, { kind: "wall-cutout" }>[]): ElementListItem[] {
  const faceNames: Record<string, string> = {
    front: t("elem.wall.front"),
    back: t("elem.wall.back"),
    left: t("elem.wall.left"),
    right: t("elem.wall.right"),
    lid: t("elem.wall.lid"),
  };
  const items: ElementListItem[] = [];
  for (const f of boxPorts) {
    const dim = f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`;
    items.push({
      id: f.id,
      kind: "port",
      title: f.shape === "slot" ? t("elem.autoUsb") : t("elem.autoPort"),
      meta: dim,
      tag: faceNames[f.wall] ?? f.wall,
      feature: f,
    });
  }
  const autoGroups = [
    ...computeVentElements(state.model).filter((v) => !v.onLid),
    ...computeReinforcementElements(state.model),
    ...computeDividerElements(state.model),
  ];
  for (const el of autoGroups) {
    const loc = localizeAutoElement(el);
    items.push({ id: el.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el });
  }
  items.push(...collectMountListItems());
  if (state.model.keyholeMounts) {
    items.push({
      id: "__keyhole__",
      kind: "opt",
      title: t("elem.keyholes"),
      meta: t("elem.keyholesMeta"),
      tag: t("elem.wall.floor"),
    });
  }
  if (state.model.gasketGroove) {
    items.push({ id: "__gasket__", kind: "opt", title: t("elem.gasket"), meta: t("elem.gasketMeta"), tag: "TPU" });
  }
  if (state.model.dinRailClip) {
    items.push({ id: "__din__", kind: "opt", title: t("elem.dinClip"), meta: t("elem.dinClipMeta"), tag: "2× M3" });
  }
  return items;
}

/** Renders both enclosure and lid auto-element lists, tab counters, reset buttons, and active selection inspectors. */
export function renderBoxElements() {
  const hasBox = hasActiveEnclosure();
  boxElementsSection.style.display = hasBox ? "flex" : "none";
  if (!hasBox) {
    tabCountBox.textContent = "0";
    boxElemInspectorSection.style.display = "none";
    renderLidElements([]);
    return;
  }

  const autoPorts = getAutoPortFeatures();
  const boxPorts = autoPorts.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );
  const lidPorts = autoPorts.filter((f) => f.kind === "lid-cutout");
  const lidButtons = state.model.features.filter((f): f is LidButtonFeature => f.kind === "lid-button");
  const items = collectBoxListItems(boxPorts);

  tabCountBox.textContent = String(items.length);
  const { suppressedIds, featureOverrides, ribPositionOverrides } = state.doc.autoElementEdits;
  const hasBoxOverrides =
    suppressedIds.some((id) => !isLidAutoElementId(id)) ||
    Object.keys(featureOverrides).some((id) => !isLidAutoElementId(id)) ||
    Object.keys(ribPositionOverrides).some((id) => !isLidAutoElementId(id));
  resetAutoPortsBtn.style.display = hasBoxOverrides ? "inline-flex" : "none";

  const lidAutoEls = computeLidElements(state.model);
  const allValidIds = new Set([
    ...items.map((it) => it.id),
    ...lidPorts.map((f) => f.id),
    ...lidButtons.map((b) => b.id),
    ...lidAutoEls.map((e) => e.id),
  ]);
  if (state.selectedBoxElemId && !allValidIds.has(state.selectedBoxElemId)) {
    selectBoxElem(null);
  }

  boxElementsListEl.replaceChildren();
  if (items.length === 0) {
    boxElementsListEl.appendChild(createListHint(t("elem.noneBox")));
    boxElemInspectorSection.style.display = "none";
  } else {
    for (const it of items) {
      boxElementsListEl.appendChild(
        createElementRow(it, {
          inspectorSection: boxElemInspectorSection,
          deleteAutoElLabel: "Delete automatic element",
          includeAutoElEdit: false,
        }),
      );
    }

    const sel = items.find((it) => it.id === state.selectedBoxElemId);
    if (!sel || sel.kind === "opt") {
      boxElemInspectorSection.style.display = "none";
    } else {
      boxElemInspectorEl.replaceChildren();
      if (sel.kind === "port") {
        renderAutoPortInspector(boxElemInspectorEl, sel.feature);
      } else if (sel.kind === "autoEl") {
        renderAutoElInspector(boxElemInspectorEl, sel.el, isMovableRib(sel.el), getRibMoveAxis(sel.el.id));
      }
      boxElemInspectorSection.style.display = boxElemInspectorEl.children.length > 0 ? "flex" : "none";
    }
  }

  renderLidElements(lidPorts, lidButtons);
  actions.refreshCustomHighlight();
}

function renderLidButtonInspector(container: HTMLElement, f: LidButtonFeature) {
  const updateButton = (next: LidButtonFeature) => {
    dispatchProject(setAutoPortOverride(f.id, next, "Edit lid push button"));
  };
  container.appendChild(
    f.shape === "round"
      ? createScalarMmRow({
          label: "Ø",
          value: f.width,
          min: 2,
          max: 25,
          step: 0.5,
          onChange: (d) => updateButton({ ...f, width: d, height: d }),
        })
      : createRectDimRow({
          width: f.width,
          height: f.height,
          min: 2,
          max: 25,
          step: 0.5,
          onChange: (w, h) => updateButton({ ...f, width: w, height: h }),
        }),
  );
}

function renderAutoPortInspector(
  container: HTMLElement,
  f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>,
) {
  const updatePort = (next: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>) => {
    dispatchProject(setAutoPortOverride(f.id, next, "Edit automatic port"));
  };
  container.appendChild(
    f.shape === "round"
      ? createScalarMmRow({
          label: "Ø",
          value: f.width,
          min: 2,
          max: 40,
          step: 0.5,
          onChange: (d) => updatePort({ ...f, width: d, height: d }),
        })
      : createRectDimRow({
          width: f.width,
          height: f.height,
          min: 3,
          max: 120,
          step: 0.5,
          onChange: (w, h) => updatePort({ ...f, width: w, height: h }),
        }),
  );
}

function collectLidListItems(
  lidPorts: AutoPortFeature[],
  lidButtons: LidButtonFeature[],
): Extract<ElementListItem, { kind: "port" | "button" | "autoEl" }>[] {
  const items: Extract<ElementListItem, { kind: "port" | "button" | "autoEl" }>[] = [];
  for (const f of lidPorts) {
    items.push({
      id: f.id,
      kind: "port",
      title: t("elem.autoLidCutout"),
      meta: f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`,
      tag: t("elem.wall.lid"),
      feature: f,
    });
  }
  for (const b of lidButtons) {
    items.push({
      id: b.id,
      kind: "button",
      title: t("elem.lidButton"),
      meta: b.shape === "round" ? `Ø${b.width} mm` : `${b.width}×${b.height} mm`,
      tag: t("elem.wall.lid"),
      feature: b,
    });
  }
  for (const el of computeLidElements(state.model)) {
    const loc = localizeAutoElement(el);
    items.push({ id: el.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el });
  }
  return items;
}

function renderLidElements(lidPorts: AutoPortFeature[], lidButtons: LidButtonFeature[] = []) {
  const active = hasActiveEnclosure() && hasLid(state.model);
  lidElementsSection.style.display = active ? "flex" : "none";
  if (!active) {
    tabCountLid.textContent = "0";
    lidElemInspectorSection.style.display = "none";
    return;
  }

  const items = collectLidListItems(lidPorts, lidButtons);

  tabCountLid.textContent = String(items.length);
  const { suppressedIds, featureOverrides, ribPositionOverrides } = state.doc.autoElementEdits;
  const hasLidOverrides =
    suppressedIds.some(isLidAutoElementId) ||
    Object.keys(featureOverrides).some(isLidAutoElementId) ||
    Object.keys(ribPositionOverrides).some(isLidAutoElementId);
  resetLidElementsBtn.style.display = hasLidOverrides ? "inline-flex" : "none";

  lidElementsListEl.replaceChildren();
  if (items.length === 0) {
    lidElementsListEl.appendChild(createListHint(t("elem.noneLid")));
    lidElemInspectorSection.style.display = "none";
    return;
  }

  for (const it of items) {
    lidElementsListEl.appendChild(
      createElementRow(it, {
        inspectorSection: lidElemInspectorSection,
        deleteAutoElLabel: "Delete automatic lid element",
        includeAutoElEdit: true,
      }),
    );
  }

  const sel = items.find((it) => it.id === state.selectedBoxElemId);
  if (!sel) {
    lidElemInspectorSection.style.display = "none";
    return;
  }
  lidElemInspectorEl.replaceChildren();
  if (sel.kind === "port") {
    renderAutoPortInspector(lidElemInspectorEl, sel.feature);
  } else if (sel.kind === "button") {
    renderLidButtonInspector(lidElemInspectorEl, sel.feature);
  } else {
    renderAutoElInspector(lidElemInspectorEl, sel.el, isMovableRib(sel.el), getRibMoveAxis(sel.el.id));
  }
  lidElemInspectorSection.style.display = lidElemInspectorEl.children.length > 0 ? "flex" : "none";
}

/** Wires reset buttons for enclosure and lid automatic element overrides. */
export function initElementsPanel(): void {
  resetLidElementsBtn.addEventListener("click", () => {
    if (state.tool.mode === "movingRib" && isLidAutoElementId(state.tool.id)) actions.setMovingRib(null);
    if (state.selectedBoxElemId && isLidAutoElementId(state.selectedBoxElemId)) selectBoxElem(null);
    dispatchProject(resetLidAutoElements());
  });
  resetAutoPortsBtn.addEventListener("click", () => {
    if (state.tool.mode === "movingRib") actions.setMovingRib(null);
    selectBoxElem(null);
    dispatchProject(resetAllAutoElements());
  });
}
