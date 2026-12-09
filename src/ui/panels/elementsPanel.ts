import {
  type BoxAutoElement,
  getSlideEntryWall,
  type EnclosureFeature,
  computeVentElements,
  computeReinforcementElements,
  computeLidElements,
  type ScrewSize,
  hasLid,
} from "../../cad/enclosure/enclosure";
import type { AutoElementEdits, ProjectSnapshot } from "../../cad/project/project";
import { state, hasActiveEnclosure } from "../state";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import { actions } from "../actions";
import { localizeAutoElement, t } from "../i18n";
import {
  createInspectorDeleteBtn,
  createInspectorMoveBtn,
  createRectDimRow,
  createScalarMmRow,
} from "./inspectorControls";
import {
  tabCountBox,
  tabCountLid,
  boxElementsSection,
  boxElementsListEl,
  boxElemInspectorSection,
  boxElemInspectorEl,
  resetAutoPortsBtn,
  lidElementsSection,
  lidElementsListEl,
  lidElemInspectorSection,
  lidElemInspectorEl,
  resetLidElementsBtn,
} from "../dom";

function updateAutoElementEdits(
  label: string,
  update: (edits: ProjectSnapshot["autoElementEdits"]) => AutoElementEdits,
): void {
  actions.dispatchProject({
    label,
    reduce: (doc) => ({ ...doc, autoElementEdits: update(doc.autoElementEdits) }),
  });
}

/**
 * Enclosure & Lid Auto-Elements panel: lists auto-generated ports, ribs, gussets,
 * vents, and lid screws with per-item deletion, 3D repositioning, and inspectors.
 */
function isMovableRib(el: BoxAutoElement): boolean {
  if (el.kind === "rib") return !el.id.startsWith("gusset_");
  if (el.kind === "screw") return true;
  if (el.id === "vent_lid") return true;
  return false;
}

/** Returns the allowed drag axis(es) for an auto element ("x", "y", or "xy"). */
export function getRibMoveAxis(id: string): "x" | "y" | "xy" {
  if (id.startsWith("lid_screw_") || id === "vent_lid") return "xy";
  if (id === "lid_slide_lock") {
    const entry = getSlideEntryWall(state.model);
    return entry === "left" || entry === "right" ? "y" : "x";
  }
  if (id.startsWith("rib_floor_x_") || id.startsWith("rib_left_") || id.startsWith("rib_right_")) return "y";
  return "x";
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
  if (state.editingBackup || state.editingAutoPortBackup) actions.setPlacingHole(null, true);
  state.editingAutoPortBackup = f;
  state.model.features = state.model.features.filter((mf) => mf.id !== f.id);
  renderBoxElements();
  actions.rebuild3D();
  const label = f.shape === "slot" ? t("elem.autoUsb") : f.shape === "round" ? t("elem.autoRound") : t("elem.autoPort");
  actions.setPlacingHole({ kind: "hole", label, width: f.width, height: f.height, shape: f.shape });
}

function isLidElementId(id: string): boolean {
  return (
    id === "vent_lid" || id.startsWith("vent_lid_") || id.startsWith("lid_screw_") || id.startsWith("lid_slide_lock")
  );
}

type AutoPortFeature = Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>;
type BoxOptionId = "__tabs__" | "__din__" | "__keyhole__" | "__gasket__";
type ElementListItem =
  | { id: string; kind: "port"; title: string; meta: string; tag: string; feature: AutoPortFeature }
  | { id: string; kind: "autoEl"; title: string; meta: string; tag: string; el: BoxAutoElement }
  | { id: BoxOptionId; kind: "opt"; title: string; meta: string; tag: string };

function selectElementForEdit(id: string, inspectorSection: HTMLElement): void {
  state.selectedCustomId = null;
  state.selectedBoxElemId = id;
  renderBoxElements();
  inspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function deleteAutoPort(id: string): void {
  updateAutoElementEdits("Delete automatic port", (edits) => {
    const featureOverrides = { ...edits.featureOverrides };
    delete featureOverrides[id];
    return {
      ...edits,
      suppressedIds: [...new Set([...edits.suppressedIds, id])],
      featureOverrides,
    };
  });
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  actions.recomputeProposals(true);
}

function deleteAutoElement(id: string, label: string): void {
  if (state.movingRib?.id === id) actions.setMovingRib(null);
  updateAutoElementEdits(label, (edits) => ({
    ...edits,
    suppressedIds: [...new Set([...edits.suppressedIds, id])],
  }));
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  actions.recomputeProposals(true);
}

function disableBoxOption(id: BoxOptionId): void {
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  if (id === "__tabs__") {
    actions.dispatchProject({ label: "Disable mounting tabs", reduce: (doc) => ({ ...doc, mountingTabs: false }) });
  } else if (id === "__keyhole__") {
    actions.dispatchProject({ label: "Disable keyhole mounts", reduce: (doc) => ({ ...doc, keyholeMounts: false }) });
  } else if (id === "__gasket__") {
    actions.dispatchProject({ label: "Disable gasket groove", reduce: (doc) => ({ ...doc, gasketGroove: false }) });
  } else if (id === "__din__") {
    actions.dispatchProject({ label: "Change enclosure form", reduce: (doc) => ({ ...doc, boxForm: "box" }) });
  }
  actions.recomputeProposals(true);
}

function createElementRow(
  it: ElementListItem,
  opts: { inspectorSection: HTMLElement; deleteAutoElLabel: string; includeAutoElEdit: boolean },
): HTMLDivElement {
  const isSel = it.id === state.selectedBoxElemId;
  const row = document.createElement("div");
  row.className = isSel ? "pcb-row selected" : "pcb-row";
  row.addEventListener("click", () => {
    state.selectedCustomId = null;
    state.selectedBoxElemId = isSel ? null : it.id;
    renderBoxElements();
  });

  const nameEl = document.createElement("div");
  nameEl.className = "pcb-name";
  nameEl.textContent = it.title;
  row.appendChild(nameEl);

  const metaEl = document.createElement("div");
  metaEl.className = "pcb-meta";
  metaEl.textContent = it.meta;
  const tagEl = document.createElement("span");
  tagEl.className = "pcb-tag";
  tagEl.textContent = it.tag;
  metaEl.appendChild(tagEl);
  row.appendChild(metaEl);

  if (it.kind === "port") {
    attachRowHoverActions(row, [
      { icon: "✥", title: t("circuits.move3d"), onClick: () => startEditingAutoPort(it.feature) },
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
              onClick: () => actions.setMovingRib(state.movingRib?.id === it.id ? null : it.el),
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
  const boxPorts = autoPorts.filter((f) => f.kind !== "lid-cutout");
  const lidPorts = autoPorts.filter((f) => f.kind === "lid-cutout");
  const faceNames: Record<string, string> = {
    front: t("elem.wall.front"),
    back: t("elem.wall.back"),
    left: t("elem.wall.left"),
    right: t("elem.wall.right"),
    lid: t("elem.wall.lid"),
  };
  const items: ElementListItem[] = [];
  for (const f of boxPorts) {
    const face = faceNames[f.wall] ?? f.wall;
    const dim = f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`;
    const title = f.shape === "slot" ? t("elem.autoUsb") : t("elem.autoPort");
    items.push({ id: f.id, kind: "port", title, meta: dim, tag: face, feature: f });
  }
  for (const v of computeVentElements(state.model)) {
    if (v.onLid) continue;
    const loc = localizeAutoElement(v);
    items.push({ id: v.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el: v });
  }
  for (const r of computeReinforcementElements(state.model)) {
    const loc = localizeAutoElement(r);
    items.push({ id: r.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el: r });
  }
  if (state.model.mountingTabs) {
    items.push({ id: "__tabs__", kind: "opt", title: t("elem.tabs"), meta: t("elem.tabsMeta"), tag: "M4" });
  }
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

  tabCountBox.textContent = String(items.length);
  const hasBoxOverrides =
    Array.from(state.suppressedAutoIds).some((id) => !isLidElementId(id)) ||
    Array.from(state.autoFeatureOverrides.keys()).some((id) => !isLidElementId(id)) ||
    Array.from(state.autoRibPosOverrides.keys()).some((id) => !isLidElementId(id));
  resetAutoPortsBtn.style.display = hasBoxOverrides ? "inline-flex" : "none";

  const lidAutoEls = computeLidElements(state.model);
  const allValidIds = new Set([
    ...items.map((it) => it.id),
    ...lidPorts.map((f) => f.id),
    ...lidAutoEls.map((e) => e.id),
  ]);
  if (state.selectedBoxElemId && !allValidIds.has(state.selectedBoxElemId)) {
    state.selectedBoxElemId = null;
  }

  boxElementsListEl.innerHTML = "";
  if (items.length === 0) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = t("elem.noneBox");
    boxElementsListEl.appendChild(hint);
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
    if (!sel) {
      boxElemInspectorSection.style.display = "none";
    } else {
      boxElemInspectorSection.style.display = "flex";
      boxElemInspectorEl.innerHTML = "";
      if (sel.kind === "port") {
        renderAutoPortInspector(boxElemInspectorEl, sel.feature);
      } else if (sel.kind === "autoEl") {
        renderAutoElInspector(boxElemInspectorEl, sel.el, sel.title);
      } else {
        const label =
          sel.id === "__din__" ? t("elem.backToRect") : t("elem.disableOpt", { name: sel.title.toLowerCase() });
        boxElemInspectorEl.appendChild(createInspectorDeleteBtn(label, () => disableBoxOption(sel.id)));
      }
    }
  }

  renderLidElements(lidPorts);
  actions.refreshCustomHighlight();
}

function renderAutoPortInspector(
  container: HTMLElement,
  f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>,
) {
  const updatePort = (next: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>) => {
    updateAutoElementEdits("Edit automatic port", (edits) => ({
      ...edits,
      suppressedIds: [...edits.suppressedIds],
      featureOverrides: { ...edits.featureOverrides, [f.id]: structuredClone(next) },
      ribPositionOverrides: { ...edits.ribPositionOverrides },
    }));
    actions.recomputeProposals(true);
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
  container.appendChild(createInspectorMoveBtn(t("elem.moveBtn"), () => startEditingAutoPort(f)));
  container.appendChild(createInspectorDeleteBtn(t("elem.deleteBtn"), () => deleteAutoPort(f.id)));
}

function renderAutoElInspector(container: HTMLElement, el: BoxAutoElement, title: string) {
  if (el.kind === "screw") {
    const sizeRow = document.createElement("div");
    sizeRow.style.display = "flex";
    sizeRow.style.alignItems = "center";
    sizeRow.style.justifyContent = "space-between";
    sizeRow.style.gap = "8px";
    const diamLabel = document.createElement("span");
    diamLabel.className = "hint";
    diamLabel.textContent = t("lid.diameter");
    sizeRow.appendChild(diamLabel);
    const seg = document.createElement("div");
    seg.className = "seg-bar";
    seg.style.width = "140px";
    for (const sz of ["M2", "M3", "M4"] as ScrewSize[]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = state.doc.screwSize === sz ? "seg-btn selected" : "seg-btn";
      b.textContent = sz;
      b.addEventListener("click", () => {
        if (state.doc.screwSize === sz) return;
        actions.dispatchProject({
          label: "Change screw size",
          reduce: (doc) => ({ ...doc, screwSize: sz }),
        });
        actions.recomputeProposals(true);
      });
      seg.appendChild(b);
    }
    sizeRow.appendChild(seg);
    container.appendChild(sizeRow);
  }

  if (isMovableRib(el)) {
    const axis = getRibMoveAxis(el.id);
    const makeCoordInput = (ax: "x" | "y", key: string, curVal: number) => {
      const maxCoord = (ax === "x" ? state.model.width : state.model.depth) - state.model.wallThickness - 4;
      const minCoord = state.model.wallThickness + 4;
      return createScalarMmRow({
        label: t("elem.positionAxis", { axis: ax.toUpperCase() }),
        value: Math.round(curVal * 10) / 10,
        min: minCoord,
        max: maxCoord,
        inputMin: Math.ceil(minCoord),
        inputMax: Math.floor(maxCoord),
        step: 1,
        widthPx: 64,
        onChange: (nextPos) => {
          updateAutoElementEdits("Move automatic element", (edits) => ({
            ...edits,
            suppressedIds: [...edits.suppressedIds],
            featureOverrides: { ...edits.featureOverrides },
            ribPositionOverrides: { ...edits.ribPositionOverrides, [key]: Math.round(nextPos * 10) / 10 },
          }));
          actions.recomputeProposals(true);
        },
      });
    };

    if (axis === "xy") {
      const xyRow = document.createElement("div");
      xyRow.style.display = "flex";
      xyRow.style.gap = "8px";
      xyRow.style.flexWrap = "wrap";
      xyRow.append(makeCoordInput("x", `${el.id}_x`, el.box.cx), makeCoordInput("y", `${el.id}_y`, el.box.cy));
      container.appendChild(xyRow);
    } else {
      container.appendChild(makeCoordInput(axis, el.id, axis === "x" ? el.box.cx : el.box.cy));
    }

    const isMoving = state.movingRib?.id === el.id;
    container.appendChild(
      createInspectorMoveBtn(
        isMoving ? t("elem.moveDone") : t("elem.moveBtn"),
        () => actions.setMovingRib(isMoving ? null : el),
        isMoving,
      ),
    );
  }

  container.appendChild(
    createInspectorDeleteBtn(t("elem.deleteNamed", { name: title }), () =>
      deleteAutoElement(el.id, "Delete automatic element"),
    ),
  );
}

function renderLidElements(lidPorts: AutoPortFeature[]) {
  const active = hasActiveEnclosure() && hasLid(state.model);
  lidElementsSection.style.display = active ? "flex" : "none";
  if (!active) {
    tabCountLid.textContent = "0";
    lidElemInspectorSection.style.display = "none";
    return;
  }

  const items: Extract<ElementListItem, { kind: "port" | "autoEl" }>[] = [];
  for (const f of lidPorts) {
    const dim = f.shape === "round" ? `Ø${f.width} mm` : `${f.width}×${f.height} mm`;
    items.push({
      id: f.id,
      kind: "port",
      title: t("elem.autoLidCutout"),
      meta: dim,
      tag: t("elem.wall.lid"),
      feature: f,
    });
  }
  for (const el of computeLidElements(state.model)) {
    const loc = localizeAutoElement(el);
    items.push({ id: el.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el });
  }

  tabCountLid.textContent = String(items.length);
  const hasLidOverrides =
    Array.from(state.suppressedAutoIds).some(isLidElementId) ||
    Array.from(state.autoRibPosOverrides.keys()).some(isLidElementId);
  resetLidElementsBtn.style.display = hasLidOverrides ? "inline-flex" : "none";

  lidElementsListEl.innerHTML = "";
  if (items.length === 0) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = t("elem.noneLid");
    lidElementsListEl.appendChild(hint);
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
  lidElemInspectorSection.style.display = "flex";
  lidElemInspectorEl.innerHTML = "";
  if (sel.kind === "port") {
    renderAutoPortInspector(lidElemInspectorEl, sel.feature);
  } else {
    renderAutoElInspector(lidElemInspectorEl, sel.el, sel.title);
  }
}

/** Wires reset buttons for enclosure and lid automatic element overrides. */
export function initElementsPanel(): void {
  resetLidElementsBtn.addEventListener("click", () => {
    if (state.movingRib && isLidElementId(state.movingRib.id)) actions.setMovingRib(null);
    updateAutoElementEdits("Reset lid elements", (edits) => ({
      ...edits,
      suppressedIds: edits.suppressedIds.filter((id) => !isLidElementId(id)),
      ribPositionOverrides: Object.fromEntries(
        Object.entries(edits.ribPositionOverrides).filter(([id]) => !isLidElementId(id)),
      ),
    }));
    if (state.selectedBoxElemId && isLidElementId(state.selectedBoxElemId)) state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
  resetAutoPortsBtn.addEventListener("click", () => {
    if (state.movingRib) actions.setMovingRib(null);
    updateAutoElementEdits("Reset automatic elements", () => ({
      suppressedIds: [],
      featureOverrides: {},
      ribPositionOverrides: {},
    }));
    state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
}
