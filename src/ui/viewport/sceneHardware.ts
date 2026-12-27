import * as THREE from "three";
import { getConsoleSlopeMetrics, getLidScrewPositions, hasLid } from "../../cad/enclosure/enclosureMetrics";
import { isSplitSnapLid } from "../../cad/enclosure/enclosureElements";
import type { EnclosureModel } from "../../cad/enclosure/enclosureTypes";
import { patchBoxConfig } from "../../cad/project/projectStore";
import { dispatchProject, state } from "../state";
import { t, type I18nKey } from "../i18n";
import {
  collectAssemblyInserts,
  collectAssemblyScrews,
  makeBrassInsertMesh,
  makeScrewMesh,
  meshDataToThreeGroup,
  type AssemblyScrewSpec,
} from "./sceneHelpers";

type RawMeshData = { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array };

export function buildLidAssemblyGroup(
  lidMeshData: RawMeshData,
  buttonsMeshData: RawMeshData | null,
  lidLipMeshData: RawMeshData | null,
  model: EnclosureModel,
  lidColor: number,
  lidThickness: number,
  exploded: boolean,
): {
  lidGroup: THREE.Group;
  lidMesh: THREE.Mesh | null;
  buttonsGroup: THREE.Group | null;
  lidLipGroup: THREE.Group | null;
} {
  const opacity = exploded ? 0.72 : 1;
  const lidGroup = meshDataToThreeGroup(lidMeshData, lidColor, opacity);
  const lidMesh = (lidGroup.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh) ?? null;
  let buttonsGroup: THREE.Group | null = null;
  if (buttonsMeshData) {
    buttonsGroup = meshDataToThreeGroup(buttonsMeshData, 0x1e293b, 1);
    lidGroup.add(buttonsGroup);
  }
  let lidLipGroup: THREE.Group | null = null;
  if (lidLipMeshData) {
    lidLipGroup = meshDataToThreeGroup(lidLipMeshData, lidColor, opacity);
    const slope = getConsoleSlopeMetrics(model);
    const lidPlateD = slope.angleDeg > 0.1 ? slope.slopeLen : model.depth;
    lidLipGroup.rotation.x = Math.PI;
    lidLipGroup.position.set(0, lidPlateD, lidThickness + 2);
    lidGroup.add(lidLipGroup);
  }
  if (buttonsGroup) buttonsGroup.visible = state.showButtons;
  return { lidGroup, lidMesh, buttonsGroup, lidLipGroup };
}

export function buildDinPivotGroup(
  dinMeshData: { vertices: Float32Array; normals: Float32Array; triangles: Uint32Array },
  model: EnclosureModel,
  exploded: boolean,
): THREE.Group {
  const dinGroup = meshDataToThreeGroup(dinMeshData, 0x334155, 1);
  const dinPivot = new THREE.Group();
  // Align the clip (exported flat on its side in STL) underneath the enclosure in the 3D preview
  dinGroup.rotation.x = -Math.PI / 2;
  dinPivot.add(dinGroup);
  dinPivot.rotation.z = Math.PI / 2;
  dinPivot.position.set(model.width / 2 + 10, model.depth / 2, exploded ? -12 : 0);
  return dinPivot;
}

export function buildScrewGuidesGroup(model: EnclosureModel): THREE.Group | null {
  if (model.lidClosure !== "screws") return null;
  const lift = 15;
  const guidesGroup = new THREE.Group();
  const dashMat = new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 2, gapSize: 1.5 });
  for (const [sx, sy] of getLidScrewPositions(model)) {
    const lineGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(sx, sy, model.height),
      new THREE.Vector3(sx, sy, model.height + lift),
    ]);
    const line = new THREE.Line(lineGeom, dashMat);
    line.computeLineDistances();
    guidesGroup.add(line);
  }
  return guidesGroup;
}

export function buildAssemblyScrewsGroup(
  model: EnclosureModel,
  lidT: number,
  hasPlacements: boolean,
): { group: THREE.Group; items: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] } | null {
  const screwSpecs = collectAssemblyScrews(model, lidT, hasPlacements);
  if (screwSpecs.length === 0) return null;
  const sGroup = new THREE.Group();
  const items: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] = [];
  const screwMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 });
  const screwEdgeMat = new THREE.LineBasicMaterial({ color: 0x334155 });
  for (const sp of screwSpecs) {
    const mesh = makeScrewMesh(sp.spec, sp.length, sp.dir, screwMat, screwEdgeMat);
    mesh.position.set(sp.x, sp.y, sp.z);
    if (sp.rot) {
      mesh.rotation.order = "ZYX";
      mesh.rotation.set(sp.rot[0], sp.rot[1], sp.rot[2]);
    }
    mesh.userData.screwSpec = sp;
    sGroup.add(mesh);
    items.push({ mesh, spec: sp });
  }
  sGroup.visible = false;
  return { group: sGroup, items };
}

export function buildAssemblyInsertsGroup(model: EnclosureModel): THREE.Group | null {
  const insertSpecs = collectAssemblyInserts(model);
  if (insertSpecs.length === 0) return null;
  const iGroup = new THREE.Group();
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.78, roughness: 0.26 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  for (const ins of insertSpecs) {
    const mesh = makeBrassInsertMesh(ins.boreR, ins.height, brassMat, darkMat);
    mesh.position.set(ins.x, ins.y, ins.zTop);
    iGroup.add(mesh);
  }
  return iGroup;
}

export function renderPrintWarningsBanner(
  printWarningEl: HTMLElement,
  warnings: string[],
  model: EnclosureModel,
  t: (key: I18nKey) => string,
  onSplitLid: () => void,
): void {
  if (warnings.length === 0) {
    printWarningEl.style.display = "none";
    return;
  }
  printWarningEl.replaceChildren();
  for (let i = 0; i < warnings.length; i++) {
    const k = warnings[i]!;
    if (i > 0) printWarningEl.appendChild(document.createElement("br"));
    printWarningEl.appendChild(document.createTextNode(`⚠ ${t(`warn.${k}` as I18nKey)}`));
    if (k === "lidEmbossOverhang" && model.lidClosure === "snap") {
      const splitBtn = document.createElement("button");
      splitBtn.type = "button";
      splitBtn.className = "small";
      splitBtn.style.marginLeft = "8px";
      splitBtn.textContent = t("warn.splitLidAction");
      splitBtn.addEventListener("click", onSplitLid);
      printWarningEl.appendChild(splitBtn);
    }
  }
  printWarningEl.style.display = "block";
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** Synchronizes the Settings color swatches and Box/Lid `<input type="color">` pickers with project colors. */
export function syncColorControls(boxColor: number, lidColor: number): void {
  const boxCss = hexToCss(boxColor);
  const lidCss = hexToCss(lidColor);
  for (const id of ["box-color-input", "settings-box-color"]) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && el.value.toLowerCase() !== boxCss) el.value = boxCss;
  }
  for (const id of ["lid-color-input", "settings-lid-color"]) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && el.value.toLowerCase() !== lidCss) el.value = lidCss;
  }
  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((swatch) => {
    swatch.classList.toggle(
      "active",
      Number(swatch.dataset.box) === boxColor && Number(swatch.dataset.lid) === lidColor,
    );
  });
}

/** Toggles visibility/enabled state of individual STL part options in the export dropdown. */
export function updateExportSelectOptions(selectEl: HTMLSelectElement, visibility: Record<string, boolean>): void {
  for (const [val, visible] of Object.entries(visibility)) {
    const opt = selectEl.querySelector<HTMLOptionElement>(`option[value="${val}"]`);
    if (!opt) continue;
    opt.hidden = !visible;
    opt.disabled = !visible;
  }
}

export type StlExportPart = "box" | "lid" | "lidLip" | "din" | "buttons" | "feet" | "hingePin" | "screenFrames";

export function resolveStlExportFilename(model: EnclosureModel, part: StlExportPart): string {
  const { width: w, depth: d, height: h } = model;
  const names: Record<StlExportPart, string> = {
    box: t("export.boxFile", { w, d, h }),
    lid: t("export.lidFile", { w, d }),
    lidLip: t("export.lidLipFile"),
    din: t("export.dinFile"),
    buttons: t("export.buttonsFile", { w, d }),
    hingePin: t("export.hingePinFile", { w, d }),
    feet: t("export.feetFile", { w, d }),
    screenFrames: t("export.screenFramesFile", { w, d }),
  };
  return names[part];
}

export function canExportStlPart(model: EnclosureModel, feetEnabled: boolean, part: StlExportPart): boolean {
  const lidParts = new Set<StlExportPart>(["lid", "lidLip", "buttons", "hingePin"]);
  if (lidParts.has(part) && !hasLid(model)) return false;
  if (part === "lidLip" && !isSplitSnapLid(model)) return false;
  if (part === "feet" && !feetEnabled) return false;
  if (part === "hingePin" && !(model.lidClosure === "hinge" && model.hingeStyle === "pin")) return false;
  if (part === "screenFrames" && !model.features.some((f) => f.kind === "screen-clamp")) return false;
  return true;
}

/** Wires box/lid color pickers and preset swatch buttons to project state and active meshes. */
export function bindColorPickersAndSwatches(
  getBoxMesh: () => THREE.Mesh | null,
  getLidMesh: () => THREE.Mesh | null,
  rebuild3D: () => void,
): void {
  const applyColor = (kind: "box" | "lid", cssHex: string) => {
    const parsed = Number.parseInt(cssHex.replace("#", ""), 16);
    if (!Number.isFinite(parsed)) return;
    dispatchProject(
      patchBoxConfig(`Change ${kind} color`, kind === "box" ? { boxColor: parsed } : { lidColor: parsed }),
    );
    syncColorControls(state.doc.boxColor, state.doc.lidColor);
    const mesh = kind === "box" ? getBoxMesh() : getLidMesh();
    if (mesh?.material instanceof THREE.MeshStandardMaterial) mesh.material.color.setHex(parsed);
    if (!getBoxMesh()) rebuild3D();
  };
  for (const id of ["box-color-input", "settings-box-color"]) {
    document
      .getElementById(id)
      ?.addEventListener("input", (e) => applyColor("box", (e.currentTarget as HTMLInputElement).value));
  }
  for (const id of ["lid-color-input", "settings-lid-color"]) {
    document
      .getElementById(id)
      ?.addEventListener("input", (e) => applyColor("lid", (e.currentTarget as HTMLInputElement).value));
  }
  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      const boxColor = Number(btn.dataset.box);
      const lidColor = Number(btn.dataset.lid);
      dispatchProject(patchBoxConfig("Change enclosure color", { boxColor, lidColor }));
      syncColorControls(state.doc.boxColor, state.doc.lidColor);
      const boxMesh = getBoxMesh();
      const lidMesh = getLidMesh();
      if (boxMesh?.material instanceof THREE.MeshStandardMaterial) boxMesh.material.color.setHex(state.doc.boxColor);
      if (lidMesh?.material instanceof THREE.MeshStandardMaterial) lidMesh.material.color.setHex(state.doc.lidColor);
      if (!boxMesh) rebuild3D();
    });
  });
}

/** Binds mutually-exclusive popup menus (lid view + visibility) with outside-click and Escape close. */
export function bindToolbarMenus(
  quickLidBtn: HTMLButtonElement,
  lidViewMenu: HTMLElement,
  visibilityMenuWrap: HTMLElement,
  visibilityMenuBtn: HTMLButtonElement,
  visibilityMenu: HTMLElement,
): { closeLidMenu: () => void } {
  const closeMenu = (btn: HTMLButtonElement, menu: HTMLElement) => {
    menu.style.display = "none";
    btn.setAttribute("aria-expanded", "false");
  };
  const closeLidMenu = () => closeMenu(quickLidBtn, lidViewMenu);
  const closeVisibilityMenu = () => closeMenu(visibilityMenuBtn, visibilityMenu);
  const bindToggle = (btn: HTMLButtonElement, menu: HTMLElement, closeOther: () => void) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const opening = menu.style.display === "none";
      if (opening) closeOther();
      menu.style.display = opening ? "flex" : "none";
      btn.setAttribute("aria-expanded", String(opening));
    });
  };
  bindToggle(quickLidBtn, lidViewMenu, closeVisibilityMenu);
  bindToggle(visibilityMenuBtn, visibilityMenu, closeLidMenu);
  document.addEventListener("click", (e) => {
    const target = e.target as Node;
    if (lidViewMenu.style.display !== "none" && !quickLidBtn.parentElement?.contains(target)) closeLidMenu();
    if (visibilityMenu.style.display !== "none" && !visibilityMenuWrap.contains(target)) closeVisibilityMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeLidMenu();
      closeVisibilityMenu();
    }
  });
  return { closeLidMenu };
}

export interface VisibilitySceneRefs {
  lid: THREE.Group | null;
  pcb: THREE.Group | null;
  lidFrame: THREE.Group | null;
  wallFrame: THREE.Group | null;
  buttons: THREE.Group | null;
  screws: THREE.Group | null;
  inserts: THREE.Group | null;
  feet: THREE.Group | null;
  din: THREE.Group | null;
}

type VisibilityKey =
  | "showLid"
  | "showPcb"
  | "showLidScreenFrames"
  | "showWallScreenFrames"
  | "showButtons"
  | "showScrews"
  | "showInserts"
  | "showFeet"
  | "showDin";

const VISIBILITY_ROWS: readonly {
  ref: keyof VisibilitySceneRefs;
  key: VisibilityKey;
  labelKey: I18nKey;
  syncLid?: boolean;
}[] = [
  { ref: "lid", key: "showLid", labelKey: "view.lid", syncLid: true },
  { ref: "pcb", key: "showPcb", labelKey: "view.circuits", syncLid: true },
  { ref: "lidFrame", key: "showLidScreenFrames", labelKey: "view.lidFrame", syncLid: true },
  { ref: "wallFrame", key: "showWallScreenFrames", labelKey: "view.wallFrame", syncLid: true },
  { ref: "buttons", key: "showButtons", labelKey: "view.buttons" },
  { ref: "screws", key: "showScrews", labelKey: "view.screws", syncLid: true },
  { ref: "inserts", key: "showInserts", labelKey: "view.inserts" },
  { ref: "feet", key: "showFeet", labelKey: "view.feet" },
  { ref: "din", key: "showDin", labelKey: "view.din" },
];

/** Populates the eye visibility dropdown with toggles for elements currently present in the 3D scene. */
export function renderVisibilityMenu(
  wrap: HTMLElement,
  menu: HTMLElement,
  refs: VisibilitySceneRefs,
  t: (key: I18nKey) => string,
  quickLidBtn: HTMLButtonElement,
  onSyncLid: () => void,
  onRedraw: () => void,
): void {
  const present = VISIBILITY_ROWS.filter((r) => refs[r.ref] !== null);
  wrap.style.display = "inline-flex";
  menu.replaceChildren();
  if (present.length === 0) {
    const empty = document.createElement("span");
    empty.className = "hint";
    empty.style.padding = "4px 8px";
    empty.textContent = t("view.noElements");
    menu.appendChild(empty);
    return;
  }
  for (const row of present) {
    const active = state[row.key];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `lid-view-item${active ? " active" : ""}`;
    btn.setAttribute("role", "menuitemcheckbox");
    btn.setAttribute("aria-checked", String(active));
    const dot = document.createElement("span");
    dot.className = "dot";
    const text = document.createElement("span");
    text.textContent = t(row.labelKey);
    btn.append(dot, text);
    btn.addEventListener("click", () => {
      const next = !state[row.key];
      state[row.key] = next;
      if (row.key === "showLid") quickLidBtn.classList.toggle("active", next);
      const obj = refs[row.ref];
      if (obj) obj.visible = next;
      if (row.syncLid) onSyncLid();
      onRedraw();
      renderVisibilityMenu(wrap, menu, refs, t, quickLidBtn, onSyncLid, onRedraw);
    });
    menu.appendChild(btn);
  }
}

/** Formats the 3D viewport status line, appending a localized font-fallback notice when TTF assets failed to load. */
export function formatBuildStatus(
  model: Pick<EnclosureModel, "width" | "depth" | "height">,
  elapsedMs: number,
  failedFonts: readonly string[] | undefined,
  t: (key: I18nKey, vars?: Record<string, string | number>) => string,
): string {
  const dims = `${model.width}×${model.depth}×${model.height} mm (${elapsedMs.toFixed(0)} ms)`;
  return failedFonts && failedFonts.length > 0
    ? `${dims} • ${t("status.fontFallback", { fonts: failedFonts.join(", ") })}`
    : dims;
}
