import type { EnclosureFeature } from "../../cad/enclosure/enclosureTypes";
import type { ScreenClampFeature } from "../../cad/enclosure/screenClamp";
import type { SavedCustomItem } from "../../cad/project/project";
import { actions } from "../actions";
import { byId, queryAll } from "../dom";

const customScreenWinW = byId<HTMLInputElement>("custom-screen-win-w");
const customScreenWinH = byId<HTMLInputElement>("custom-screen-win-h");
const customScreenMarginL = byId<HTMLInputElement>("custom-screen-margin-l");
const customScreenMarginT = byId<HTMLInputElement>("custom-screen-margin-t");
const customScreenPcbW = byId<HTMLInputElement>("custom-screen-pcb-w");
const customScreenPcbH = byId<HTMLInputElement>("custom-screen-pcb-h");
const customScreenPcbT = byId<HTMLInputElement>("custom-screen-pcb-t");
const customScreenPocket = byId<HTMLInputElement>("custom-screen-pocket");
const customScreenLip = byId<HTMLInputElement>("custom-screen-lip");
const customScreenWinRadius = byId<HTMLInputElement>("custom-screen-win-radius");
const customScreenWinChamfer = byId<HTMLInputElement>("custom-screen-win-chamfer");
const customScreenScrewCountBtns = queryAll<HTMLButtonElement>("#custom-screen-screw-count .seg-btn");
const customScreenScrewSize = byId<HTMLSelectElement>("custom-screen-screw-size");
const customScreenFrameStyleBtns = queryAll<HTMLButtonElement>("#custom-screen-frame-style .seg-btn");
const addCustomScreenBtn = byId<HTMLButtonElement>("add-custom-screen");
import { t } from "../i18n";
import { createRectDimRow, createScalarMmRow } from "./inspectorControls";

type FeatureUpdater = (nextFeature: EnclosureFeature, nextLabel: string, nextSizeText: string) => void;

function createSelectRow<T extends string>(
  label: string,
  options: readonly { value: T; label: string }[],
  value: T,
  onChange: (val: T) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  const lbl = document.createElement("span");
  lbl.className = "hint";
  lbl.textContent = label;
  const sel = document.createElement("select");
  sel.className = "text-input";
  for (const o of options) {
    const opt = document.createElement("option");
    opt.value = o.value;
    opt.textContent = o.label;
    opt.selected = o.value === value;
    sel.appendChild(opt);
  }
  sel.addEventListener("change", () => onChange(sel.value as T));
  row.append(lbl, sel);
  return row;
}

function appendScrewControls(
  container: HTMLElement,
  selected: SavedCustomItem,
  f: ScreenClampFeature,
  apply: FeatureUpdater,
): void {
  const countBar = document.createElement("div");
  countBar.className = "seg-bar";
  for (const c of [2, 4] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `seg-btn${(f.screwCount ?? 4) === c ? " selected" : ""}`;
    b.textContent = `${c} ${t("screenClamp.screws")}`;
    b.addEventListener("click", () => apply({ ...f, screwCount: c }, selected.label, selected.sizeText));
    countBar.appendChild(b);
  }
  container.appendChild(countBar);

  container.appendChild(
    createSelectRow(
      t("screenClamp.screwSize"),
      [
        { value: "M1.7", label: "M1.7" },
        { value: "M2", label: "M2" },
        { value: "M2.5", label: "M2.5" },
        { value: "M3", label: "M3" },
      ],
      f.screwSize ?? "M2.5",
      (screwSize) => apply({ ...f, screwSize }, selected.label, selected.sizeText),
    ),
  );
}

/** Appends inline inspector controls for a selected `screen-clamp` feature. */
export function appendScreenClampInspectorControls(
  container: HTMLElement,
  selected: SavedCustomItem,
  f: ScreenClampFeature,
  apply: FeatureUpdater,
): void {
  const sizeLabel = (w: number, h: number) => `${w}×${h} mm`;
  container.append(
    createRectDimRow({
      width: f.windowWidth,
      height: f.windowHeight,
      min: 4,
      max: 160,
      step: 0.5,
      onChange: (w, h) => apply({ ...f, windowWidth: w, windowHeight: h }, selected.label, sizeLabel(w, h)),
    }),
    createRectDimRow({
      width: f.pcbWidth,
      height: f.pcbHeight,
      min: 6,
      max: 180,
      step: 0.5,
      onChange: (w, h) => apply({ ...f, pcbWidth: w, pcbHeight: h }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.marginLeft"),
      value: f.windowMarginLeft ?? Math.max(0, (f.pcbWidth - f.windowWidth) / 2),
      min: 0,
      max: Math.max(0, f.pcbWidth - f.windowWidth),
      step: 0.2,
      onChange: (windowMarginLeft) => apply({ ...f, windowMarginLeft }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.marginTop"),
      value: f.windowMarginTop ?? Math.max(0, (f.pcbHeight - f.windowHeight) / 2),
      min: 0,
      max: Math.max(0, f.pcbHeight - f.windowHeight),
      step: 0.2,
      onChange: (windowMarginTop) => apply({ ...f, windowMarginTop }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.posU"),
      value: f.u,
      min: 0,
      max: 250,
      step: 0.5,
      onChange: (u) => apply({ ...f, u }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.posV"),
      value: f.v,
      min: 0,
      max: 250,
      step: 0.5,
      onChange: (v) => apply({ ...f, v }, selected.label, selected.sizeText),
      onRotate: () => {
        const nextRot = ((f.rotation ?? 0) + 90) % 360;
        apply({ ...f, rotation: nextRot }, selected.label, selected.sizeText);
      },
    }),
    createScalarMmRow({
      label: t("screenClamp.pcbThick"),
      value: f.pcbThickness,
      min: 0.8,
      max: 10,
      step: 0.1,
      onChange: (pcbThickness) => apply({ ...f, pcbThickness }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.pocket"),
      value: f.pocketDepth ?? 0.6,
      min: 0,
      max: 4,
      step: 0.1,
      onChange: (pocketDepth) => apply({ ...f, pocketDepth }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.lip"),
      value: f.lipWidth ?? 2.5,
      min: 1.2,
      max: 8,
      step: 0.1,
      onChange: (lipWidth) => apply({ ...f, lipWidth }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.windowRadius"),
      value: f.windowRadius ?? 0,
      min: 0,
      max: 3,
      step: 0.2,
      onChange: (windowRadius) => apply({ ...f, windowRadius }, selected.label, selected.sizeText),
    }),
    createScalarMmRow({
      label: t("screenClamp.windowChamfer"),
      value: f.windowChamfer ?? 0,
      min: 0,
      max: 2,
      step: 0.2,
      onChange: (windowChamfer) => apply({ ...f, windowChamfer }, selected.label, selected.sizeText),
    }),
  );
  appendScrewControls(container, selected, f, apply);
  const styleRow = document.createElement("div");
  styleRow.className = "row";
  const styleLbl = document.createElement("span");
  styleLbl.className = "hint";
  styleLbl.textContent = t("screenClamp.frameStyle");
  const styleBar = document.createElement("div");
  styleBar.className = "seg-bar";
  for (const [val, key] of [
    ["full", "screenClamp.frameFull"],
    ["sides", "screenClamp.frameSides"],
    ["corners", "screenClamp.frameCorners"],
  ] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `seg-btn${(f.frameStyle ?? "full") === val ? " selected" : ""}`;
    b.textContent = t(key);
    b.addEventListener("click", () => apply({ ...f, frameStyle: val }, selected.label, selected.sizeText));
    styleBar.appendChild(b);
  }
  styleRow.append(styleLbl, styleBar);
  container.appendChild(styleRow);
}

function readOptionalMargin(input: HTMLInputElement): number | undefined {
  const raw = input.value.trim();
  if (raw === "") return undefined;
  return Math.max(0, Number(raw) || 0);
}

/** Wires the native `#custom-screen-row` inline editor in the Custom tab to enter 3D placement mode. */
export function initScreenClampEditor(_onAdded: () => void): void {
  let screwCount: 2 | 4 = 4;
  let frameStyle: "full" | "sides" | "corners" = "full";

  for (const btn of customScreenScrewCountBtns) {
    btn.addEventListener("click", () => {
      screwCount = btn.dataset.count === "2" ? 2 : 4;
      for (const b of customScreenScrewCountBtns) b.classList.toggle("selected", b === btn);
    });
  }
  for (const btn of customScreenFrameStyleBtns) {
    btn.addEventListener("click", () => {
      const s = btn.dataset.style;
      frameStyle = s === "sides" || s === "corners" ? s : "full";
      for (const b of customScreenFrameStyleBtns) b.classList.toggle("selected", b === btn);
    });
  }
  addCustomScreenBtn.addEventListener("click", () => {
    const pcbWidth = Math.max(6, Number(customScreenPcbW.value) || 27.3);
    const pcbHeight = Math.max(6, Number(customScreenPcbH.value) || 27.3);
    const windowMarginLeft = readOptionalMargin(customScreenMarginL);
    const windowMarginTop = readOptionalMargin(customScreenMarginT);
    actions.setPlacingHole({
      kind: "screen-clamp",
      windowWidth: Math.max(4, Number(customScreenWinW.value) || 23),
      windowHeight: Math.max(4, Number(customScreenWinH.value) || 13),
      pcbWidth,
      pcbHeight,
      pcbThickness: Math.max(0.8, Number(customScreenPcbT.value) || 1.6),
      pocketDepth: Math.max(0, Number(customScreenPocket.value) || 0),
      lipWidth: Math.max(1.2, Number(customScreenLip.value) || 2.5),
      screwCount,
      screwSize: (customScreenScrewSize.value as "M1.7" | "M2" | "M2.5" | "M3") || "M2.5",
      windowRadius: Math.max(0, Number(customScreenWinRadius.value) || 0),
      windowChamfer: Math.max(0, Number(customScreenWinChamfer.value) || 0),
      ...(windowMarginLeft !== undefined ? { windowMarginLeft } : {}),
      ...(windowMarginTop !== undefined ? { windowMarginTop } : {}),
      frameStyle,
      rotation: 0,
      width: pcbWidth,
      height: pcbHeight,
    });
  });
}
