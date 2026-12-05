import {
  type BoxAutoElement,
  getSlideEntryWall,
  type EnclosureFeature,
  computeVentElements,
  computeReinforcementElements,
  computeLidElements,
  type ScrewSize,
  hasLid,
} from "../cad/enclosure";
import type { AutoElementEdits, ProjectSnapshot } from "../cad/project";
import { state, hasActiveEnclosure } from "./state";
import { attachRowHoverActions } from "./sceneHelpers";
import { actions } from "./actions";
import { localizeAutoElement, t } from "./i18n";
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
} from "./dom";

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
  type BoxElemItem =
    | {
        id: string;
        kind: "port";
        title: string;
        meta: string;
        tag: string;
        feature: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>;
      }
    | { id: string; kind: "autoEl"; title: string; meta: string; tag: string; el: BoxAutoElement }
    | {
        id: "__tabs__" | "__din__" | "__keyhole__" | "__gasket__";
        kind: "opt";
        title: string;
        meta: string;
        tag: string;
      };

  const items: BoxElemItem[] = [];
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
          {
            icon: "✎",
            title: t("elem.edit"),
            onClick: () => {
              state.selectedCustomId = null;
              state.selectedBoxElemId = it.id;
              renderBoxElements();
              boxElemInspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
            },
          },
          {
            icon: "✕",
            title: t("elem.deleteNamed", { name: it.title }),
            del: true,
            onClick: () => {
              updateAutoElementEdits("Delete automatic port", (edits) => {
                const featureOverrides = { ...edits.featureOverrides };
                delete featureOverrides[it.id];
                return {
                  ...edits,
                  suppressedIds: [...new Set([...edits.suppressedIds, it.id])],
                  featureOverrides,
                };
              });
              if (state.selectedBoxElemId === it.id) state.selectedBoxElemId = null;
              actions.recomputeProposals(true);
            },
          },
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
          {
            icon: "✕",
            title: t("elem.deleteNamed", { name: it.title }),
            del: true,
            onClick: () => {
              if (state.movingRib?.id === it.id) actions.setMovingRib(null);
              updateAutoElementEdits("Delete automatic element", (edits) => ({
                ...edits,
                suppressedIds: [...new Set([...edits.suppressedIds, it.id])],
              }));
              if (state.selectedBoxElemId === it.id) state.selectedBoxElemId = null;
              actions.recomputeProposals(true);
            },
          },
        ]);
      } else {
        attachRowHoverActions(row, [
          {
            icon: "✕",
            title: it.id === "__din__" ? t("elem.backToRect") : t("elem.disableOpt", { name: it.title.toLowerCase() }),
            del: true,
            onClick: () => {
              if (state.selectedBoxElemId === it.id) state.selectedBoxElemId = null;
              if (it.id === "__tabs__") {
                actions.dispatchProject({
                  label: "Disable mounting tabs",
                  reduce: (doc) => ({ ...doc, mountingTabs: false }),
                });
                actions.recomputeProposals(true);
              } else if (it.id === "__keyhole__") {
                actions.dispatchProject({
                  label: "Disable keyhole mounts",
                  reduce: (doc) => ({ ...doc, keyholeMounts: false }),
                });
                actions.recomputeProposals(true);
              } else if (it.id === "__gasket__") {
                actions.dispatchProject({
                  label: "Disable gasket groove",
                  reduce: (doc) => ({ ...doc, gasketGroove: false }),
                });
                actions.recomputeProposals(true);
              } else if (it.id === "__din__") {
                actions.dispatchProject({
                  label: "Change enclosure form",
                  reduce: (doc) => ({ ...doc, boxForm: "box" }),
                });
                actions.recomputeProposals(true);
              }
            },
          },
        ]);
      }
      boxElementsListEl.appendChild(row);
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
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "pcb-del-btn";
        delBtn.textContent =
          sel.id === "__din__" ? t("elem.backToRect") : t("elem.disableOpt", { name: sel.title.toLowerCase() });
        delBtn.addEventListener("click", () => {
          state.selectedBoxElemId = null;
          if (sel.id === "__tabs__") {
            actions.dispatchProject({
              label: "Disable mounting tabs",
              reduce: (doc) => ({ ...doc, mountingTabs: false }),
            });
            actions.recomputeProposals(true);
          } else if (sel.id === "__keyhole__") {
            actions.dispatchProject({
              label: "Disable keyhole mounts",
              reduce: (doc) => ({ ...doc, keyholeMounts: false }),
            });
            actions.recomputeProposals(true);
          } else if (sel.id === "__gasket__") {
            actions.dispatchProject({
              label: "Disable gasket groove",
              reduce: (doc) => ({ ...doc, gasketGroove: false }),
            });
            actions.recomputeProposals(true);
          } else if (sel.id === "__din__") {
            actions.dispatchProject({ label: "Change enclosure form", reduce: (doc) => ({ ...doc, boxForm: "box" }) });
            actions.recomputeProposals(true);
          }
        });
        boxElemInspectorEl.appendChild(delBtn);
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
  const dimRow = document.createElement("div");
  dimRow.style.display = "flex";
  dimRow.style.alignItems = "center";
  dimRow.style.gap = "6px";
  if (f.shape === "round") {
    dimRow.innerHTML = `<span class="hint">Ø</span>`;
    const dInp = document.createElement("input");
    dInp.type = "number";
    dInp.min = "2";
    dInp.max = "40";
    dInp.step = "0.5";
    dInp.value = String(f.width);
    dInp.style.width = "58px";
    dInp.style.textAlign = "center";
    dInp.addEventListener("change", () => {
      const d = Math.max(2, Math.min(40, Number(dInp.value) || f.width));
      updatePort({ ...f, width: d, height: d });
    });
    const mmSpan = document.createElement("span");
    mmSpan.className = "hint";
    mmSpan.textContent = "mm";
    dimRow.append(dInp, mmSpan);
  } else {
    const wInp = document.createElement("input");
    wInp.type = "number";
    wInp.min = "3";
    wInp.max = "120";
    wInp.step = "0.5";
    wInp.value = String(f.width);
    wInp.style.width = "54px";
    wInp.style.textAlign = "center";
    const hInp = document.createElement("input");
    hInp.type = "number";
    hInp.min = "3";
    hInp.max = "120";
    hInp.step = "0.5";
    hInp.value = String(f.height);
    hInp.style.width = "54px";
    hInp.style.textAlign = "center";
    const commit = () => {
      const w = Math.max(3, Math.min(120, Number(wInp.value) || f.width));
      const h = Math.max(3, Math.min(120, Number(hInp.value) || f.height));
      updatePort({ ...f, width: w, height: h });
    };
    wInp.addEventListener("change", commit);
    hInp.addEventListener("change", commit);
    const xSpan = document.createElement("span");
    xSpan.className = "hint";
    xSpan.textContent = "×";
    const rotBtn = document.createElement("button");
    rotBtn.type = "button";
    rotBtn.className = "small";
    rotBtn.style.marginLeft = "auto";
    rotBtn.textContent = "↻ 90°";
    rotBtn.addEventListener("click", () => updatePort({ ...f, width: f.height, height: f.width }));
    dimRow.append(wInp, xSpan, hInp, rotBtn);
  }
  container.appendChild(dimRow);

  const moveBtn = document.createElement("button");
  moveBtn.type = "button";
  moveBtn.style.padding = "6px 8px";
  moveBtn.style.fontSize = "11.5px";
  moveBtn.textContent = t("elem.moveBtn");
  moveBtn.addEventListener("click", () => startEditingAutoPort(f));
  container.appendChild(moveBtn);

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "pcb-del-btn";
  delBtn.textContent = t("elem.deleteBtn");
  delBtn.addEventListener("click", () => {
    updateAutoElementEdits("Delete automatic port", (edits) => {
      const featureOverrides = { ...edits.featureOverrides };
      delete featureOverrides[f.id];
      return {
        ...edits,
        suppressedIds: [...new Set([...edits.suppressedIds, f.id])],
        featureOverrides,
      };
    });
    state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
  container.appendChild(delBtn);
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
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.gap = "6px";
      const posLabel = document.createElement("span");
      posLabel.className = "hint";
      posLabel.textContent = t("elem.positionAxis", { axis: ax.toUpperCase() });
      row.appendChild(posLabel);
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = String(Math.ceil(minCoord));
      inp.max = String(Math.floor(maxCoord));
      inp.step = "1";
      inp.value = String(Math.round(curVal * 10) / 10);
      inp.style.width = "64px";
      inp.style.textAlign = "center";
      inp.addEventListener("change", () => {
        const nextPos = Math.max(minCoord, Math.min(maxCoord, Number(inp.value) || curVal));
        updateAutoElementEdits("Move automatic element", (edits) => ({
          ...edits,
          suppressedIds: [...edits.suppressedIds],
          featureOverrides: { ...edits.featureOverrides },
          ribPositionOverrides: { ...edits.ribPositionOverrides, [key]: Math.round(nextPos * 10) / 10 },
        }));
        actions.recomputeProposals(true);
      });
      const mmSpan = document.createElement("span");
      mmSpan.className = "hint";
      mmSpan.textContent = "mm";
      row.append(inp, mmSpan);
      return row;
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

    const moveBtn = document.createElement("button");
    moveBtn.type = "button";
    moveBtn.className = state.movingRib?.id === el.id ? "primary" : "";
    moveBtn.style.padding = "6px 8px";
    moveBtn.style.fontSize = "11.5px";
    moveBtn.textContent = state.movingRib?.id === el.id ? t("elem.moveDone") : t("elem.moveBtn");
    moveBtn.addEventListener("click", () => actions.setMovingRib(state.movingRib?.id === el.id ? null : el));
    container.appendChild(moveBtn);
  }

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "pcb-del-btn";
  delBtn.textContent = t("elem.deleteNamed", { name: title });
  delBtn.addEventListener("click", () => {
    if (state.movingRib?.id === el.id) actions.setMovingRib(null);
    updateAutoElementEdits("Delete automatic element", (edits) => ({
      ...edits,
      suppressedIds: [...new Set([...edits.suppressedIds, el.id])],
    }));
    state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
  container.appendChild(delBtn);
}

function renderLidElements(lidPorts: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>[]) {
  const active = hasActiveEnclosure() && hasLid(state.model);
  lidElementsSection.style.display = active ? "flex" : "none";
  if (!active) {
    tabCountLid.textContent = "0";
    lidElemInspectorSection.style.display = "none";
    return;
  }

  type LidElemItem =
    | {
        id: string;
        kind: "port";
        title: string;
        meta: string;
        tag: string;
        feature: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>;
      }
    | { id: string; kind: "autoEl"; title: string; meta: string; tag: string; el: BoxAutoElement };

  const items: LidElemItem[] = [];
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
        {
          icon: "✎",
          title: t("elem.edit"),
          onClick: () => {
            state.selectedCustomId = null;
            state.selectedBoxElemId = it.id;
            renderBoxElements();
            lidElemInspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
          },
        },
        {
          icon: "✕",
          title: t("elem.deleteNamed", { name: it.title }),
          del: true,
          onClick: () => {
            updateAutoElementEdits("Delete automatic port", (edits) => {
              const featureOverrides = { ...edits.featureOverrides };
              delete featureOverrides[it.id];
              return {
                ...edits,
                suppressedIds: [...new Set([...edits.suppressedIds, it.id])],
                featureOverrides,
              };
            });
            if (state.selectedBoxElemId === it.id) state.selectedBoxElemId = null;
            actions.recomputeProposals(true);
          },
        },
      ]);
    } else {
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
        {
          icon: "✎",
          title: t("elem.edit"),
          onClick: () => {
            state.selectedCustomId = null;
            state.selectedBoxElemId = it.id;
            renderBoxElements();
            lidElemInspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
          },
        },
        {
          icon: "✕",
          title: t("elem.deleteNamed", { name: it.title }),
          del: true,
          onClick: () => {
            if (state.movingRib?.id === it.id) actions.setMovingRib(null);
            updateAutoElementEdits("Delete automatic lid element", (edits) => ({
              ...edits,
              suppressedIds: [...new Set([...edits.suppressedIds, it.id])],
            }));
            if (state.selectedBoxElemId === it.id) state.selectedBoxElemId = null;
            actions.recomputeProposals(true);
          },
        },
      ]);
    }
    lidElementsListEl.appendChild(row);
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
