/**
 * Lightweight zero-dependency UI internationalization (English default, French supported).
 * Persists user preference in localStorage and updates static `[data-i18n*]` DOM nodes live.
 */

import { FEATURE_CAPABILITIES, isWallFace } from "../cad/enclosure/featureRegistry";
import { isFootElementId, isHandleElementId, isTabElementId } from "../cad/enclosure/enclosureElements";
import type { BoxAutoElement, EnclosureFeature } from "../cad/enclosure/enclosureTypes";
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
  ERR_PROJECT_TOO_LARGE: "err.projectTooLarge",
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
  switch (FEATURE_CAPABILITIES[feature.kind].faceSource) {
    case "wallField":
      return "wall" in feature ? t(`elem.wall.${feature.wall}`) : fallback;
    case "lid":
      return t("elem.wall.lid");
    case "standoff":
      if (feature.kind === "standoff") {
        if (isWallFace(feature.face)) return t(`elem.wall.${feature.face}`);
        return feature.onLid || feature.face === "lid" ? t("elem.wall.lid") : t("elem.wall.floor");
      }
      return fallback;
    case "faceField":
      if ("face" in feature) {
        if (feature.face === "lid") return t("elem.wall.lid");
        if (isWallFace(feature.face)) return t(`elem.wall.${feature.face}`);
      }
      return fallback;
    case "floor":
      return fallback;
  }
}

const WALL_LABEL_KEY: Record<string, I18nKey> = {
  Front: "elem.wall.front",
  Back: "elem.wall.back",
  Left: "elem.wall.left",
  Right: "elem.wall.right",
  front: "elem.wall.front",
  back: "elem.wall.back",
  left: "elem.wall.left",
  right: "elem.wall.right",
};

function localizeRibOrDivider(
  el: BoxAutoElement,
  numSuffix: string,
): { label: string; sizeText: string; faceLabel: string } | null {
  if (el.id.startsWith("rib_floor_")) {
    const isX = el.id.startsWith("rib_floor_x_");
    const roundKey = isX ? "elem.ribFloorRoundX" : "elem.ribFloorRoundY";
    const stdKey = isX ? "elem.ribFloorX" : "elem.ribFloorY";
    const marker = isX ? "(X)" : "(Y)";
    return {
      label: el.label.includes(marker) ? t(roundKey) : `${t(stdKey)}${numSuffix}`,
      sizeText: el.sizeText,
      faceLabel: t("elem.wall.floor"),
    };
  }
  if (el.id.startsWith("gusset_")) {
    const cKey = el.id.slice("gusset_".length) as "fl" | "fr" | "bl" | "br";
    return { label: t("elem.gusset"), sizeText: el.sizeText, faceLabel: t(`elem.corner.${cKey}`) };
  }
  if (el.id.startsWith("div_x_") || el.id.startsWith("div_y_")) {
    const [, , idxRaw, segRaw] = el.id.split("_");
    const segSuffix = segRaw ? ` (${Number(segRaw.slice(1)) + 1})` : "";
    const kindKey = el.id.startsWith("div_x_") ? "elem.divVertical" : "elem.divHorizontal";
    return {
      label: `${t(kindKey)} #${Number(idxRaw) + 1}${segSuffix}`,
      sizeText: el.sizeText,
      faceLabel: t("elem.wall.floor"),
    };
  }
  if (el.id.startsWith("rib_")) {
    const wallKey = WALL_LABEL_KEY[el.id.split("_")[1] ?? ""];
    return {
      label: `${t("elem.ribWall")}${numSuffix}`,
      sizeText: el.sizeText,
      faceLabel: wallKey ? t(wallKey) : el.faceLabel,
    };
  }
  return null;
}

function localizeVentOrScrew(el: BoxAutoElement): { label: string; sizeText: string; faceLabel: string } | null {
  if (el.id === "vent_lid" || el.id.startsWith("vent_")) {
    const isLid = el.id === "vent_lid";
    const wallKey = isLid ? "elem.wall.lid" : (WALL_LABEL_KEY[el.id.slice("vent_".length)] ?? "elem.wall.front");
    const count = parseInt(el.sizeText, 10);
    return {
      label: t(isLid ? "elem.ventLid" : "elem.ventWall"),
      sizeText: Number.isFinite(count) ? t("elem.ventSlots", { count }) : el.sizeText,
      faceLabel: t(wallKey),
    };
  }
  if (el.id.startsWith("lid_screw_")) {
    return {
      label: t("elem.lidScrew", { index: Number(el.id.slice("lid_screw_".length)) + 1 }),
      sizeText: el.sizeText,
      faceLabel: t("elem.wall.lid"),
    };
  }
  if (el.id === "lid_slide_lock") {
    return { label: t("elem.slideLockScrew"), sizeText: el.sizeText, faceLabel: t("elem.wall.lid") };
  }
  return null;
}

/** Dynamically localizes `label`, `sizeText`, and `faceLabel` of an auto-generated CAD element. */
export function localizeAutoElement(el: BoxAutoElement): { label: string; sizeText: string; faceLabel: string } {
  const numSuffix = el.label.match(/ #\d+$/)?.[0] ?? "";
  const rib = localizeRibOrDivider(el, numSuffix);
  if (rib) return rib;
  const vent = localizeVentOrScrew(el);
  if (vent) return vent;
  if (isHandleElementId(el.id)) {
    return {
      label: t("elem.handles"),
      sizeText: el.sizeText,
      faceLabel: t(WALL_LABEL_KEY[el.faceLabel] ?? "elem.wall.left"),
    };
  }
  if (isTabElementId(el.id)) return { label: t("elem.tabs"), sizeText: el.sizeText, faceLabel: el.faceLabel };
  if (isFootElementId(el.id)) return { label: t("elem.feet"), sizeText: el.sizeText, faceLabel: t("elem.wall.floor") };
  if (el.id === "__hinges__") return { label: t("elem.hinges"), sizeText: el.sizeText, faceLabel: t("elem.wall.back") };
  return { label: el.label, sizeText: el.sizeText, faceLabel: el.faceLabel };
}
