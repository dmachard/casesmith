/**
 * Lightweight zero-dependency UI internationalization (English default, French supported).
 * Persists user preference in localStorage and updates static `[data-i18n*]` DOM nodes live.
 */

import {
  isFootElementId,
  isHandleElementId,
  isTabElementId,
  type BoxAutoElement,
  type EnclosureFeature,
} from "../cad/enclosure/enclosure";
import { CadError, type CadErrorCode } from "../cad/errors";
import { en, type I18nKey } from "./locales/en";
import { fr } from "./locales/fr";

export type { I18nKey };
export type Lang = "en" | "fr";

const STORAGE_KEY = "casesmith.lang";

export const I18N_DICT: Record<Lang, Record<I18nKey, string>> = { en, fr };

function readInitialLang(): Lang {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === "fr" || saved === "en") return saved;
  } catch {
    // Storage unavailable (private mode / Node test environment)
  }
  return "en";
}

let currentLang: Lang = readInitialLang();
const listeners = new Set<(lang: Lang) => void>();

/** Returns the currently active UI language code (`"en"` or `"fr"`). */
export function getLang(): Lang {
  return currentLang;
}

/** Switches the active UI language, persists it to `localStorage`, and notifies registered listeners. */
export function setLang(next: Lang): void {
  if (next !== "en" && next !== "fr") return;
  if (next === currentLang) return;
  currentLang = next;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage errors
  }
  for (const fn of listeners) fn(next);
}

/** Subscribes `fn` to language switches and returns an unsubscribe callback. */
export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Looks up a translation key in the active language and interpolates `{var}` placeholders. */
export function t(key: I18nKey, vars?: Record<string, string | number>): string {
  let out = I18N_DICT[currentLang][key] ?? I18N_DICT.en[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

/** Applies the active language to all `[data-i18n]`, `[data-i18n-title]`, and `[data-i18n-placeholder]` elements. */
export function applyI18n(root?: ParentNode): void {
  const target: ParentNode | null = root ?? (typeof document !== "undefined" ? document : null);
  if (!target) return;

  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = currentLang;
  }

  const textNodes = target.querySelectorAll<HTMLElement>("[data-i18n]");
  for (const el of textNodes) {
    const key = el.dataset.i18n as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.textContent = t(key);
  }

  const titleNodes = target.querySelectorAll<HTMLElement>("[data-i18n-title]");
  for (const el of titleNodes) {
    const key = el.dataset.i18nTitle as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.title = t(key);
  }

  const phNodes = target.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-i18n-placeholder]");
  for (const el of phNodes) {
    const key = el.dataset.i18nPlaceholder as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.placeholder = t(key);
  }
}

const CAD_ERROR_KEY_MAP: Record<CadErrorCode, I18nKey> = {
  ERR_MANIFOLD_NOT_INIT: "err.manifoldNotInit",
  ERR_BOX_DIMS: "err.boxDims",
  ERR_PHOTO_DIMS: "err.photoDims",
  ERR_EASYEDA_JSON: "err.easyedaJson",
  ERR_EASYEDA_SCHEMATIC: "err.easyedaSchematic",
  ERR_EASYEDA_OUTLINE: "err.easyedaOutline",
  ERR_EASYEDA_NOT_PCB: "err.easyedaNotPcb",
  ERR_EASYEDA_DIMS: "err.easyedaDims",
  ERR_EAGLE_XML: "err.eagleXml",
  ERR_EAGLE_BOARD: "err.eagleBoard",
  ERR_EAGLE_OUTLINE: "err.eagleOutline",
  ERR_EAGLE_DIMS: "err.eagleDims",
  ERR_EAGLE_TOO_LARGE: "err.eagleTooLarge",
  ERR_KICAD_FORMAT: "err.kicadFormat",
  ERR_KICAD_BOARD: "err.kicadBoard",
  ERR_KICAD_OUTLINE: "err.kicadOutline",
  ERR_KICAD_DIMS: "err.kicadDims",
  ERR_KICAD_TOO_LARGE: "err.kicadTooLarge",
  ERR_OBJ_NO_VERTICES: "err.objNoVertices",
  ERR_ZIP_INVALID: "err.zipInvalid",
  ERR_ZIP_TOO_LARGE: "err.zipTooLarge",
  ERR_ZIP_METHOD: "err.zipMethod",
  ERR_ZIP_NO_OBJ: "err.zipNoObj",
  ERR_PROJECT_JSON: "err.projectJson",
  ERR_PROJECT_FORMAT: "err.projectFormat",
  ERR_PROJECT_NOT_CASESMITH: "err.projectNotCasesmith",
  ERR_PROJECT_PCB: "err.projectPcb",
  ERR_PROJECT_CUSTOM_HOLE: "err.projectCustomHole",
  ERR_PROJECT_3D_SOURCE: "err.project3dSource",
  ERR_PROJECT_AUTO_ELEMENT_EDITS: "err.projectAutoElementEdits",
  ERR_SVG_PARSE: "custom.svgImportError",
};

/** Translates a `CadError` (or structured-cloned worker error code) into the active UI language. */
export function localizeError(err: unknown, code?: CadErrorCode): string {
  if (err instanceof CadError) {
    return t(CAD_ERROR_KEY_MAP[err.code], err.params);
  }
  if (code && code in CAD_ERROR_KEY_MAP) {
    return t(CAD_ERROR_KEY_MAP[code]);
  }
  if (err instanceof SyntaxError) {
    return t("err.easyedaJson");
  }
  return err instanceof Error ? err.message : String(err);
}

/** Dynamically localizes the face badge of an `EnclosureFeature` (`Front`/`Avant`, `Lid`/`Couvercle`, etc.). */
export function localizeFeatureFace(feature: EnclosureFeature, fallback = ""): string {
  if (feature.kind === "wall-cutout") return t(`elem.wall.${feature.wall}`);
  if (feature.kind === "lid-cutout" || feature.kind === "lid-button") return t("elem.wall.lid");
  if (feature.kind === "standoff") {
    if (feature.face === "front" || feature.face === "back" || feature.face === "left" || feature.face === "right") {
      return t(`elem.wall.${feature.face}`);
    }
    return feature.onLid || feature.face === "lid" ? t("elem.wall.lid") : t("elem.wall.floor");
  }
  if (feature.kind === "text") {
    return feature.face === "lid" ? t("elem.wall.lid") : t(`elem.wall.${feature.face}`);
  }
  return fallback;
}

/** Dynamically localizes `label`, `sizeText`, and `faceLabel` of an auto-generated CAD element. */
export function localizeAutoElement(el: BoxAutoElement): { label: string; sizeText: string; faceLabel: string } {
  const numSuffix = el.label.match(/ #\d+$/)?.[0] ?? "";
  let label = el.label;
  let sizeText = el.sizeText;
  let faceLabel = el.faceLabel;

  if (el.id.startsWith("rib_floor_x_")) {
    label = el.label.includes("(X)") ? t("elem.ribFloorRoundX") : `${t("elem.ribFloorX")}${numSuffix}`;
    faceLabel = t("elem.wall.floor");
  } else if (el.id.startsWith("rib_floor_y_")) {
    label = el.label.includes("(Y)") ? t("elem.ribFloorRoundY") : `${t("elem.ribFloorY")}${numSuffix}`;
    faceLabel = t("elem.wall.floor");
  } else if (el.id === "gusset_fl" || el.id === "gusset_fr" || el.id === "gusset_bl" || el.id === "gusset_br") {
    const cKey = el.id.slice("gusset_".length) as "fl" | "fr" | "bl" | "br";
    label = t("elem.gusset");
    faceLabel = t(`elem.corner.${cKey}`);
  } else if (el.id.startsWith("div_x_") || el.id.startsWith("div_y_")) {
    const [, , idxRaw, segRaw] = el.id.split("_");
    const idx = Number(idxRaw) + 1;
    const segSuffix = segRaw ? ` (${Number(segRaw.slice(1)) + 1})` : "";
    label = `${el.id.startsWith("div_x_") ? t("elem.divVertical") : t("elem.divHorizontal")} #${idx}${segSuffix}`;
    faceLabel = t("elem.wall.floor");
  } else if (el.id.startsWith("rib_")) {
    const wall = el.id.split("_")[1] as "front" | "back" | "left" | "right";
    label = `${t("elem.ribWall")}${numSuffix}`;
    if (wall === "front" || wall === "back" || wall === "left" || wall === "right") {
      faceLabel = t(`elem.wall.${wall}`);
    }
  } else if (el.id === "vent_front" || el.id === "vent_back" || el.id === "vent_left" || el.id === "vent_right") {
    const wall = el.id.slice("vent_".length) as "front" | "back" | "left" | "right";
    label = t("elem.ventWall");
    faceLabel = t(`elem.wall.${wall}`);
    const count = parseInt(el.sizeText, 10);
    if (Number.isFinite(count)) sizeText = t("elem.ventSlots", { count });
  } else if (el.id === "vent_lid") {
    label = t("elem.ventLid");
    faceLabel = t("elem.wall.lid");
    const count = parseInt(el.sizeText, 10);
    if (Number.isFinite(count)) sizeText = t("elem.ventSlots", { count });
  } else if (el.id.startsWith("lid_screw_")) {
    const idx = Number(el.id.slice("lid_screw_".length)) + 1;
    label = t("elem.lidScrew", { index: idx });
    faceLabel = t("elem.wall.lid");
  } else if (el.id === "lid_slide_lock") {
    label = t("elem.slideLockScrew");
    faceLabel = t("elem.wall.lid");
  } else if (isHandleElementId(el.id)) {
    label = t("elem.handles");
    faceLabel =
      el.faceLabel === "Front"
        ? t("elem.wall.front")
        : el.faceLabel === "Back"
          ? t("elem.wall.back")
          : el.faceLabel === "Right"
            ? t("elem.wall.right")
            : t("elem.wall.left");
  } else if (isTabElementId(el.id)) {
    label = t("elem.tabs");
    faceLabel = el.faceLabel;
  } else if (isFootElementId(el.id)) {
    label = t("elem.feet");
    faceLabel = t("elem.wall.floor");
  } else if (el.id === "__hinges__") {
    label = t("elem.hinges");
    faceLabel = t("elem.wall.back");
  }

  return { label, sizeText, faceLabel };
}
