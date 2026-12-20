import {
  type BoxAutoElement,
  getHandleMetrics,
  getSlideEntryWall,
  type EnclosureFeature,
  computeDividerElements,
  computeMountAutoElements,
  computeVentElements,
  computeReinforcementElements,
  computeLidElements,
  type ScrewSize,
  hasLid,
} from "../../cad/enclosure/enclosure";
import {
  isLidAutoElementId,
  moveAutoElement,
  patchBoxConfig,
  resetAllAutoElements,
  resetLidAutoElements,
  setAutoPortOverride,
  setGasketGroove,
  suppressAutoElement,
} from "../../cad/project/projectStore";
import { enterPlacingTool, state, hasActiveEnclosure } from "../state";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import { actions } from "../actions";
import { localizeAutoElement, t } from "../i18n";
import { createListHint, createListRow, createRectDimRow, createScalarMmRow } from "./inspectorControls";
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

/**
 * Enclosure & Lid Auto-Elements panel: lists auto-generated ports, ribs, gussets,
 * vents, and lid screws with per-item deletion, 3D repositioning, and inspectors.
 */
export function isMovableRib(el: BoxAutoElement): boolean {
  if (el.kind === "rib") return !el.id.startsWith("gusset_");
  if (el.kind === "screw") return true;
  if (
    el.id === "__handles__" ||
    el.id.startsWith("__handle_") ||
    el.id === "__tabs__" ||
    el.id.startsWith("__tab_") ||
    el.id === "__feet__" ||
    el.id.startsWith("__foot_")
  )
    return true;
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

/** Returns the allowed drag axis(es) for an auto element ("x", "y", "xy", "xz", or "yz"). */
export function getRibMoveAxis(id: string): "x" | "y" | "xy" | "xz" | "yz" {
  if (id === "__handles__") {
    if (state.model.handleStyle === "frontNotch") return "x";
    return state.model.handlePlacement === "frontBack" ? "xz" : "yz";
  }
  if (id === "__handle_front__" || id === "__handle_back__") return "xz";
  if (id === "__handle_left__" || id === "__handle_right__") return "yz";
  if (id === "__tabs__" || id.startsWith("__tab_"))
    return (state.model.mountingTabPlacement ?? "sides") === "frontBack" ? "x" : "y";
  if (id === "__feet__" || id.startsWith("__foot_")) return "xy";
  if (id.startsWith("lid_screw_") || id === "vent_lid") return "xy";
  if (id === "vent_front" || id === "vent_back") return "xz";
  if (id === "vent_left" || id === "vent_right") return "yz";
  if (id === "lid_slide_lock") {
    const entry = getSlideEntryWall(state.model);
    return entry === "left" || entry === "right" ? "y" : "x";
  }
  if (
    id.startsWith("rib_floor_x_") ||
    id.startsWith("rib_left_") ||
    id.startsWith("rib_right_") ||
    id.startsWith("div_y_")
  )
    return "y";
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
  const label = f.shape === "slot" ? t("elem.autoUsb") : f.shape === "round" ? t("elem.autoRound") : t("elem.autoPort");
  enterPlacingTool(
    { kind: "hole", label, width: f.width, height: f.height, shape: f.shape },
    { kind: "autoPort", backup: f },
  );
  renderBoxElements();
  actions.rebuild3D();
}

function appendMoveTogetherSwitch(container: HTMLElement, isLinked: boolean, onToggle: (next: boolean) => void): void {
  const linkBtn = document.createElement("button");
  linkBtn.type = "button";
  linkBtn.className = isLinked ? "opt-row clickable selected" : "opt-row clickable";
  const titleSpan = document.createElement("span");
  titleSpan.className = "o-title";
  titleSpan.textContent = t("elem.handleLinked");
  const sw = document.createElement("span");
  sw.className = "switch";
  linkBtn.append(titleSpan, sw);
  linkBtn.addEventListener("click", () => onToggle(!isLinked));
  container.appendChild(linkBtn);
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
  state.selectedCustomId = null;
  state.selectedBoxElemId = id;
  actions.setEditMode3d?.(true);
  renderBoxElements();
  inspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function deleteAutoPort(id: string): void {
  actions.dispatchProject(suppressAutoElement(id, "Delete automatic port"));
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  actions.recomputeProposals(true);
}

function deleteAutoElement(id: string, label: string): void {
  if (state.tool.mode === "movingRib" && state.tool.id === id) actions.setMovingRib(null);
  if (id === "__handles__") {
    actions.dispatchProject(patchBoxConfig("Disable handles", { handles: false }));
  } else if (id === "__tabs__") {
    actions.dispatchProject(patchBoxConfig("Disable mounting tabs", { mountingTabs: false }));
  } else if (id === "__feet__") {
    actions.dispatchProject(patchBoxConfig("Disable snap-in feet", { feet: false }));
  } else if (id === "__hinges__") {
    actions.dispatchProject(patchBoxConfig("Disable lid hinge", { lidStyle: "open" }));
  } else {
    actions.dispatchProject(suppressAutoElement(id, label));
  }
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  actions.recomputeProposals(true);
}

function disableBoxOption(id: BoxOptionId): void {
  if (state.selectedBoxElemId === id) state.selectedBoxElemId = null;
  if (id === "__keyhole__") {
    actions.dispatchProject(patchBoxConfig("Disable keyhole mounts", { keyholeMounts: false }));
  } else if (id === "__gasket__") {
    actions.dispatchProject(setGasketGroove(false, "Disable gasket groove"));
  } else if (id === "__din__") {
    actions.dispatchProject(patchBoxConfig("Disable DIN rail clip", { dinRailClip: false }));
  }
  actions.recomputeProposals(true);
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
      state.selectedCustomId = null;
      state.selectedBoxElemId = isSel ? null : it.id;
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
  const lidButtons = state.model.features.filter((f): f is LidButtonFeature => f.kind === "lid-button");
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
  for (const d of computeDividerElements(state.model)) {
    const loc = localizeAutoElement(d);
    items.push({ id: d.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el: d });
  }
  const mountEls = computeMountAutoElements(state.model);
  const seenMountIds = new Set<string>();
  for (const mountEl of mountEls) {
    // Only surface handles, mounting tabs, snap-in feet, and hinges here (din/keyhole/gasket keep opt rows below)
    if (
      mountEl.id !== "__handles__" &&
      !mountEl.id.startsWith("__handle_") &&
      mountEl.id !== "__tabs__" &&
      !mountEl.id.startsWith("__tab_") &&
      mountEl.id !== "__feet__" &&
      !mountEl.id.startsWith("__foot_") &&
      mountEl.id !== "__hinges__"
    ) {
      continue;
    }
    // Deduplicate grouped/mirrored mount elements so clicking never selects two identical rows
    if (seenMountIds.has(mountEl.id)) continue;
    seenMountIds.add(mountEl.id);
    const loc = localizeAutoElement(mountEl);
    const tag =
      mountEl.id === "__handles__" && state.model.handleStyle !== "frontNotch"
        ? state.model.handlePlacement === "frontBack"
          ? t("elem.handleWallsFrontBack")
          : t("elem.handleWallsSides")
        : loc.faceLabel;
    items.push({
      id: mountEl.id,
      kind: "autoEl",
      title: loc.label,
      meta: loc.sizeText,
      tag,
      el: mountEl,
    });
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
    state.selectedBoxElemId = null;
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
        renderAutoElInspector(boxElemInspectorEl, sel.el);
      }
      boxElemInspectorSection.style.display = boxElemInspectorEl.children.length > 0 ? "flex" : "none";
    }
  }

  renderLidElements(lidPorts, lidButtons);
  actions.refreshCustomHighlight();
}

function renderLidButtonInspector(container: HTMLElement, f: LidButtonFeature) {
  const updateButton = (next: LidButtonFeature) => {
    actions.dispatchProject(setAutoPortOverride(f.id, next, "Edit lid push button"));
    actions.recomputeProposals(true);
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
    actions.dispatchProject(setAutoPortOverride(f.id, next, "Edit automatic port"));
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
}

function renderAutoElInspector(container: HTMLElement, el: BoxAutoElement) {
  if (el.id === "__handles__" || el.id.startsWith("__handle_")) {
    const hm = getHandleMetrics(state.model);
    const styleRow = document.createElement("div");
    styleRow.className = "seg-bar";
    styleRow.style.width = "100%";
    for (const [styleVal, key] of [
      ["side", "box.opt.handleSide"],
      ["frontNotch", "box.opt.handleNotch"],
    ] as const) {
      const b = document.createElement("button");
      b.type = "button";
      const active = state.model.handleStyle === styleVal || (styleVal === "side" && !state.model.handleStyle);
      b.className = active ? "seg-btn selected" : "seg-btn";
      b.textContent = t(key);
      b.addEventListener("click", () => {
        if (active) return;
        actions.dispatchProject(patchBoxConfig("Change handle style", { handleStyle: styleVal }));
        actions.recomputeProposals(true);
      });
      styleRow.appendChild(b);
    }
    container.appendChild(styleRow);
    // Wall placement switcher (Left/Right vs Front/Back for slots; Front vs Back for U-notch)
    const wallRow = document.createElement("div");
    wallRow.className = "seg-bar";
    wallRow.style.width = "100%";
    const isNotch = state.model.handleStyle === "frontNotch";
    const wallOpts = isNotch
      ? ([
          ["front", "elem.wall.front"],
          ["back", "elem.wall.back"],
        ] as const)
      : ([
          ["sides", "elem.handleWallsSides"],
          ["frontBack", "elem.handleWallsFrontBack"],
        ] as const);
    const activePlacement = state.model.handlePlacement ?? (isNotch ? "front" : "sides");
    for (const [val, labelKey] of wallOpts) {
      const b = document.createElement("button");
      b.type = "button";
      const isAct = activePlacement === val;
      b.className = isAct ? "seg-btn selected" : "seg-btn";
      b.textContent = t(labelKey);
      b.addEventListener("click", () => {
        if (isAct) return;
        actions.dispatchProject(patchBoxConfig("Change handle wall placement", { handlePlacement: val }));
        actions.recomputeProposals(true);
      });
      wallRow.appendChild(b);
    }
    container.appendChild(wallRow);
    if (!isNotch) {
      appendMoveTogetherSwitch(container, state.doc.handleLinked !== false, (next) => {
        actions.dispatchProject(patchBoxConfig("Toggle handle mirror link", { handleLinked: next }));
        actions.recomputeProposals(true);
      });
    }
    container.appendChild(
      createRectDimRow({
        width: hm.handleW,
        height: hm.handleH,
        min: 5,
        max: 120,
        step: 1,
        onChange: (handleWidth, handleHeight) => {
          actions.dispatchProject(patchBoxConfig("Change handle size", { handleWidth, handleHeight }));
          actions.recomputeProposals(true);
        },
      }),
    );
    return;
  }

  if (el.id === "__tabs__" || el.id.startsWith("__tab_")) {
    appendMoveTogetherSwitch(container, state.doc.mountingTabLinked !== false, (next) => {
      actions.dispatchProject(patchBoxConfig("Toggle mounting tab link", { mountingTabLinked: next }));
      actions.recomputeProposals(true);
    });
    return;
  }

  if (el.id === "__feet__" || el.id.startsWith("__foot_")) {
    appendMoveTogetherSwitch(container, state.doc.feetLinked !== false, (next) => {
      actions.dispatchProject(patchBoxConfig("Toggle feet link", { feetLinked: next }));
      actions.recomputeProposals(true);
    });
    return;
  }

  if (el.kind === "screw") {
    const sizeRow = document.createElement("div");
    sizeRow.style.display = "flex";
    sizeRow.style.alignItems = "center";
    sizeRow.style.justifyContent = "space-between";
    sizeRow.style.gap = "8px";
    sizeRow.appendChild(createListHint(t("lid.diameter")));
    const seg = document.createElement("div");
    seg.className = "seg-bar";
    seg.style.width = "auto";
    for (const sz of ["M2", "M2.5", "M3", "M4", "M5"] as ScrewSize[]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = state.doc.screwSize === sz ? "seg-btn selected" : "seg-btn";
      b.textContent = sz;
      b.addEventListener("click", () => {
        if (state.doc.screwSize === sz) return;
        actions.dispatchProject(patchBoxConfig("Change screw size", { screwSize: sz }));
        actions.recomputeProposals(true);
      });
      seg.appendChild(b);
    }
    sizeRow.appendChild(seg);
    container.appendChild(sizeRow);
  }

  if (isMovableRib(el)) {
    const axis = getRibMoveAxis(el.id);
    const makeCoordInput = (ax: "x" | "y" | "z", key: string, curVal: number) => {
      const maxCoord =
        ax === "z"
          ? state.model.height - el.box.h / 2 - 2
          : (ax === "x" ? state.model.width : state.model.depth) - state.model.wallThickness - 4;
      const minCoord = ax === "z" ? state.model.floorThickness + el.box.h / 2 + 2 : state.model.wallThickness + 4;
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
          actions.dispatchProject(moveAutoElement({ [key]: nextPos }));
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
      if (el.id === "vent_lid") {
        container.appendChild(
          createScalarMmRow({
            label: t("lid.ventLength"),
            value: state.doc.lidVentLength,
            min: 6,
            max: 120,
            step: 1,
            widthPx: 64,
            onChange: (v) => {
              actions.dispatchProject(patchBoxConfig("Change lid vent length", { lidVentLength: v }));
              actions.recomputeProposals(true);
            },
          }),
        );
      }
    } else if (axis === "xz" || axis === "yz") {
      if (el.id.startsWith("vent_")) {
        container.append(
          createScalarMmRow({
            label: t("box.ventCount"),
            value: state.doc.wallVentCount,
            min: 1,
            max: 30,
            step: 1,
            widthPx: 64,
            unit: "",
            onChange: (v) => {
              actions.dispatchProject(patchBoxConfig("Change wall vent count", { wallVentCount: Math.round(v) }));
              actions.recomputeProposals(true);
            },
          }),
          createScalarMmRow({
            label: t("box.ventHeight"),
            value: state.doc.wallVentHeight,
            min: 4,
            max: 80,
            step: 0.5,
            widthPx: 64,
            onChange: (v) => {
              actions.dispatchProject(patchBoxConfig("Change wall vent height", { wallVentHeight: v }));
              actions.recomputeProposals(true);
            },
          }),
        );
      } else {
        const wallRow = document.createElement("div");
        wallRow.style.display = "flex";
        wallRow.style.gap = "8px";
        wallRow.style.flexWrap = "wrap";
        const hAxis = axis === "xz" ? "x" : "y";
        const hVal = axis === "xz" ? el.box.cx : el.box.cy;
        wallRow.append(makeCoordInput(hAxis, el.id, hVal), makeCoordInput("z", `${el.id}_z`, el.box.z0 + el.box.h / 2));
        container.appendChild(wallRow);
      }
    } else {
      container.appendChild(makeCoordInput(axis, el.id, axis === "x" ? el.box.cx : el.box.cy));
    }
  }
}

function renderLidElements(lidPorts: AutoPortFeature[], lidButtons: LidButtonFeature[] = []) {
  const active = hasActiveEnclosure() && hasLid(state.model);
  lidElementsSection.style.display = active ? "flex" : "none";
  if (!active) {
    tabCountLid.textContent = "0";
    lidElemInspectorSection.style.display = "none";
    return;
  }

  const items: Extract<ElementListItem, { kind: "port" | "button" | "autoEl" }>[] = [];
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
  for (const b of lidButtons) {
    const dim = b.shape === "round" ? `Ø${b.width} mm` : `${b.width}×${b.height} mm`;
    items.push({
      id: b.id,
      kind: "button",
      title: t("elem.lidButton"),
      meta: dim,
      tag: t("elem.wall.lid"),
      feature: b,
    });
  }
  for (const el of computeLidElements(state.model)) {
    const loc = localizeAutoElement(el);
    items.push({ id: el.id, kind: "autoEl", title: loc.label, meta: loc.sizeText, tag: loc.faceLabel, el });
  }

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
    renderAutoElInspector(lidElemInspectorEl, sel.el);
  }
  lidElemInspectorSection.style.display = lidElemInspectorEl.children.length > 0 ? "flex" : "none";
}

/** Wires reset buttons for enclosure and lid automatic element overrides. */
export function initElementsPanel(): void {
  resetLidElementsBtn.addEventListener("click", () => {
    if (state.tool.mode === "movingRib" && isLidAutoElementId(state.tool.id)) actions.setMovingRib(null);
    actions.dispatchProject(resetLidAutoElements());
    if (state.selectedBoxElemId && isLidAutoElementId(state.selectedBoxElemId)) state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
  resetAutoPortsBtn.addEventListener("click", () => {
    if (state.tool.mode === "movingRib") actions.setMovingRib(null);
    actions.dispatchProject(resetAllAutoElements());
    state.selectedBoxElemId = null;
    actions.recomputeProposals(true);
  });
}
