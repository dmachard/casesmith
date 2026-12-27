import type { BoxAutoElement, ScrewSize } from "../../cad/enclosure/enclosureTypes";
import { getHandleMetrics } from "../../cad/enclosure/enclosureMetrics";
import { getRibHeightBounds, isFootElementId, isTabElementId } from "../../cad/enclosure/enclosureElements";
import { moveAutoElement, patchBoxConfig, setAutoElementSizeOverride } from "../../cad/project/projectStore";
import { t } from "../i18n";
import { dispatchProject, state } from "../state";
import { createListHint, createRectDimRow, createScalarMmRow } from "./inspectorControls";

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

function renderHandleInspector(container: HTMLElement): void {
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
      dispatchProject(patchBoxConfig("Change handle style", { handleStyle: styleVal }));
    });
    styleRow.appendChild(b);
  }
  container.appendChild(styleRow);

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
      dispatchProject(patchBoxConfig("Change handle wall placement", { handlePlacement: val }));
    });
    wallRow.appendChild(b);
  }
  container.appendChild(wallRow);

  if (!isNotch) {
    appendMoveTogetherSwitch(container, state.doc.handleLinked !== false, (next) => {
      dispatchProject(patchBoxConfig("Toggle handle mirror link", { handleLinked: next }));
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
        dispatchProject(patchBoxConfig("Change handle size", { handleWidth, handleHeight }));
      },
    }),
  );
}

function renderScrewSizePicker(container: HTMLElement): void {
  const sizeRow = document.createElement("div");
  sizeRow.style.display = "flex";
  sizeRow.style.alignItems = "center";
  sizeRow.style.justifyContent = "space-between";
  sizeRow.style.gap = "8px";
  sizeRow.appendChild(createListHint(t("lid.diameter")));
  const seg = document.createElement("div");
  seg.className = "seg-bar";
  seg.style.width = "auto";
  for (const sz of ["M1.7", "M2", "M2.5", "M3", "M4", "M5"] as ScrewSize[]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = state.doc.screwSize === sz ? "seg-btn selected" : "seg-btn";
    b.textContent = sz;
    b.addEventListener("click", () => {
      if (state.doc.screwSize === sz) return;
      dispatchProject(patchBoxConfig("Change screw size", { screwSize: sz }));
    });
    seg.appendChild(b);
  }
  sizeRow.appendChild(seg);
  container.appendChild(sizeRow);
}

function makeCoordInput(el: BoxAutoElement, ax: "x" | "y" | "z", key: string, curVal: number): HTMLElement {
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
      dispatchProject(moveAutoElement({ [key]: nextPos }));
    },
  });
}

function renderWallVentControls(container: HTMLElement): void {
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
        dispatchProject(patchBoxConfig("Change wall vent count", { wallVentCount: Math.round(v) }));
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
        dispatchProject(patchBoxConfig("Change wall vent height", { wallVentHeight: v }));
      },
    }),
  );
}

function renderMovableRibInspector(
  container: HTMLElement,
  el: BoxAutoElement,
  axis: "x" | "y" | "xy" | "xz" | "yz",
): void {
  if (axis === "xy") {
    const xyRow = document.createElement("div");
    xyRow.style.display = "flex";
    xyRow.style.gap = "8px";
    xyRow.style.flexWrap = "wrap";
    xyRow.append(makeCoordInput(el, "x", `${el.id}_x`, el.box.cx), makeCoordInput(el, "y", `${el.id}_y`, el.box.cy));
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
            dispatchProject(patchBoxConfig("Change lid vent length", { lidVentLength: v }));
          },
        }),
      );
    }
    return;
  }
  if (axis === "xz" || axis === "yz") {
    if (el.id.startsWith("vent_")) {
      renderWallVentControls(container);
      return;
    }
    const wallRow = document.createElement("div");
    wallRow.style.display = "flex";
    wallRow.style.gap = "8px";
    wallRow.style.flexWrap = "wrap";
    const hAxis = axis === "xz" ? "x" : "y";
    wallRow.append(
      makeCoordInput(el, hAxis, el.id, axis === "xz" ? el.box.cx : el.box.cy),
      makeCoordInput(el, "z", `${el.id}_z`, el.box.z0 + el.box.h / 2),
    );
    container.appendChild(wallRow);
    return;
  }
  container.appendChild(makeCoordInput(el, axis, el.id, axis === "x" ? el.box.cx : el.box.cy));
}

function appendRibHeightControl(container: HTMLElement, el: BoxAutoElement): void {
  const { min, max } = getRibHeightBounds(state.model, el.id);
  container.appendChild(
    createScalarMmRow({
      label: t("elem.height"),
      value: Math.round(el.box.h * 10) / 10,
      min,
      max,
      step: 0.5,
      widthPx: 64,
      onChange: (nextH) => {
        dispatchProject(setAutoElementSizeOverride(`${el.id}_h`, nextH));
      },
    }),
  );
}

export function renderAutoElInspector(
  container: HTMLElement,
  el: BoxAutoElement,
  isMovable: boolean,
  axis: "x" | "y" | "xy" | "xz" | "yz",
): void {
  if (el.id === "__handles__" || el.id.startsWith("__handle_")) {
    renderHandleInspector(container);
    return;
  }
  if (isTabElementId(el.id)) {
    appendMoveTogetherSwitch(container, state.doc.mountingTabLinked !== false, (next) => {
      dispatchProject(patchBoxConfig("Toggle mounting tab link", { mountingTabLinked: next }));
    });
    return;
  }
  if (isFootElementId(el.id)) {
    appendMoveTogetherSwitch(container, state.doc.feetLinked !== false, (next) => {
      dispatchProject(patchBoxConfig("Toggle feet link", { feetLinked: next }));
    });
    return;
  }
  if (el.kind === "screw") renderScrewSizePicker(container);
  if (isMovable) renderMovableRibInspector(container, el, axis);
  if (el.kind === "rib") appendRibHeightControl(container, el);
}
