import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadIndexHtml } from "./helpers/domTestEnv";
import { parseEasyEdaJson } from "../src/cad/importers/easyeda";
import {
  computeLidElements,
  computeReinforcementElements,
  computeVentElements,
} from "../src/cad/enclosure/enclosureElements";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { buildPcbFromPhoto } from "../src/cad/importers/photoPcb";
import { parseProject } from "../src/cad/project/projectCodec";
import {
  applyI18n,
  getLang,
  I18N_DICT,
  localizeAutoElement,
  localizeError,
  localizeFeatureFace,
  onLangChange,
  setLang,
  t,
  type I18nKey,
} from "../src/ui/i18n";
import { CadError } from "../src/cad/errors";

describe("UI Internationalization (EN default / FR)", () => {
  beforeEach(() => {
    setLang("en");
  });

  it("defaults to English and switches cleanly between EN and FR with interpolation", () => {
    expect(getLang()).toBe("en");
    expect(t("hdr.open")).toBe("Open");
    expect(t("hdr.save")).toBe("Save");
    expect(t("tab.custom")).toBe("Add");
    expect(t("circuits.title")).toBe("Imported PCBs");

    setLang("fr");
    expect(getLang()).toBe("fr");
    expect(t("hdr.open")).toBe("Ouvrir");
    expect(t("hdr.save")).toBe("Sauvegarder");
    expect(t("tab.custom")).toBe("Ajouts");
    expect(t("circuits.title")).toBe("PCB importés");

    expect(t("status.error3d", { msg: "boom" })).toContain("boom");
    setLang("en");
    expect(t("status.error3d", { msg: "boom" })).toContain("boom");
    expect(t("status.error3d", { msg: "boom" })).not.toBe(I18N_DICT.fr["status.error3d"].replace("{msg}", "boom"));
  });

  it("keeps EN and FR dictionaries strictly in sync with non-empty values", () => {
    const enKeys = Object.keys(I18N_DICT.en).sort();
    const frKeys = Object.keys(I18N_DICT.fr).sort();
    expect(frKeys).toEqual(enKeys);
    for (const k of enKeys as I18nKey[]) {
      expect(I18N_DICT.en[k].trim().length, `empty EN key ${k}`).toBeGreaterThan(0);
      expect(I18N_DICT.fr[k].trim().length, `empty FR key ${k}`).toBeGreaterThan(0);
    }
  });

  it("notifies listeners on language change and supports unsubscribe", () => {
    const listener = vi.fn();
    const unsub = onLangChange(listener);
    setLang("fr");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("fr");
    // Setting the same language is a no-op
    setLang("fr");
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
    setLang("en");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("applies translations to data-i18n, data-i18n-title, and data-i18n-placeholder attributes", () => {
    const textEl = {
      dataset: { i18n: "hdr.open" },
      textContent: "",
    };
    const titleEl = {
      dataset: { i18nTitle: "hdr.settings" },
      title: "",
    };
    const phEl = {
      dataset: { i18nPlaceholder: "save.placeholder" },
      placeholder: "",
    };
    const fakeRoot = {
      querySelectorAll: (sel: string) => {
        if (sel === "[data-i18n]") return [textEl];
        if (sel === "[data-i18n-title]") return [titleEl];
        if (sel === "[data-i18n-placeholder]") return [phEl];
        return [];
      },
    };

    setLang("en");
    applyI18n(fakeRoot as unknown as ParentNode);
    expect(textEl.textContent).toBe("Open");
    expect(titleEl.title).toBe("Settings");
    expect(phEl.placeholder).toBe("my-enclosure");

    setLang("fr");
    applyI18n(fakeRoot as unknown as ParentNode);
    expect(textEl.textContent).toBe("Ouvrir");
    expect(titleEl.title).toBe("Préférences");
    expect(phEl.placeholder).toBe("mon-boitier");
  });

  it("ensures index.html defaults to lang='en' and every data-i18n* key exists in I18N_DICT", () => {
    const html = loadIndexHtml();
    expect(html).toMatch(/<html\s+lang="en">/);
    expect(html).toContain('id="lang-pills"');

    const keys = [...html.matchAll(/data-i18n(?:-title|-placeholder)?="([^"]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(50);
    for (const k of keys) {
      expect(k in I18N_DICT.en, `missing i18n key in index.html: ${k}`).toBe(true);
    }
  });

  it("localizes CAD errors into English and French via localizeError", () => {
    const catchErr = (fn: () => unknown): unknown => {
      try {
        fn();
      } catch (e) {
        return e;
      }
      throw new Error("Expected function to throw");
    };

    const badJsonErr = catchErr(() => parseProject("not-json"));
    const schematicErr = catchErr(() => parseEasyEdaJson({ head: { docType: "1" }, shape: [] }));
    const photoDimsErr = catchErr(() =>
      buildPcbFromPhoto({ id: "p1", name: "B", width: 2, depth: 2, height: 1, holes: [], photoDataUrl: "data:," }),
    );

    setLang("en");
    expect(localizeError(badJsonErr)).toMatch(/Invalid project JSON/i);
    expect(localizeError(schematicErr)).toMatch(/EasyEDA Schematic/i);
    expect(localizeError(photoDimsErr)).toMatch(/Invalid dimensions/i);

    setLang("fr");
    expect(localizeError(badJsonErr)).toMatch(/JSON invalide/i);
    expect(localizeError(schematicErr)).toMatch(/Schéma électrique EasyEDA/i);
    expect(localizeError(photoDimsErr)).toMatch(/Dimensions invalides/i);
  });

  it("localizes ZIP size-limit errors in both supported languages", () => {
    const error = new CadError("ERR_ZIP_TOO_LARGE", "ZIP extraction exceeded its size limit.");

    setLang("en");
    expect(localizeError(error)).toMatch(/ZIP.*too much/i);
    setLang("fr");
    expect(localizeError(error)).toMatch(/ZIP.*trop de données/i);
  });

  it("localizes auto-generated elements and feature faces dynamically across EN and FR", () => {
    const model: EnclosureModel = {
      width: 90,
      depth: 65,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      lidClosure: "screws",
      screwSize: "M3",
      ventilation: "both",
      reinforced: true,
      features: [],
    };
    const vents = computeVentElements(model);
    const ribs = computeReinforcementElements(model);
    const lidEls = computeLidElements(model);

    setLang("en");
    const enVent = localizeAutoElement(vents[0]);
    expect(enVent.label).toBe("Wall vent");
    expect(enVent.sizeText).toMatch(/slots$/);
    expect(enVent.faceLabel).toBe("Front");

    const enRib = localizeAutoElement(ribs.find((r) => r.id.startsWith("rib_floor_x_"))!);
    expect(enRib.label).toMatch(/^Floor rib X/);
    expect(enRib.faceLabel).toBe("Floor");

    const enScrew = localizeAutoElement(lidEls.find((e) => e.id === "lid_screw_0")!);
    expect(enScrew.label).toBe("Lid screw #1");
    expect(enScrew.faceLabel).toBe("Lid");

    const rawScrew = lidEls.find((e) => e.id === "lid_screw_0")!;
    expect(rawScrew.label).toBe("Lid screw #1");
    expect(rawScrew.faceLabel).toBe("Lid");

    const slideLockEls = computeLidElements({ ...model, lidClosure: "slide", slideLockScrew: true });
    const rawLock = slideLockEls.find((e) => e.id === "lid_slide_lock")!;
    expect(rawLock.label).toBe("Locking screw");
    expect(rawLock.faceLabel).toBe("Lid");

    expect(
      localizeFeatureFace(
        { id: "h1", kind: "wall-cutout", wall: "right", shape: "round", pos: 10, z: 8, width: 6, height: 6 },
        "Droite",
      ),
    ).toBe("Right");
    expect(
      localizeFeatureFace(
        { id: "t1", kind: "text", face: "lid", text: "OK", u: 10, v: 10, fontSize: 6, depth: 0.6 },
        "Couvercle",
      ),
    ).toBe("Lid");

    setLang("fr");
    expect(localizeAutoElement(vents[0]).label).toBe("Aération paroi");
    expect(localizeAutoElement(vents[0]).sizeText).toMatch(/fentes$/);
    expect(
      localizeFeatureFace(
        { id: "h1", kind: "wall-cutout", wall: "right", shape: "round", pos: 10, z: 8, width: 6, height: 6 },
        "Right",
      ),
    ).toBe("Droite");
  });

  it("leaves no hardcoded French user-facing literals in src/ui/ (outside i18n.ts and locales/) or src/main.ts", () => {
    const uiDir = resolve(process.cwd(), "src/ui");
    const cadDir = resolve(process.cwd(), "src/cad");
    const files = [
      resolve(process.cwd(), "src/main.ts"),
      ...readdirSync(cadDir, { recursive: true })
        .filter((f): f is string => typeof f === "string" && f.endsWith(".ts"))
        .map((f) => resolve(cadDir, f)),
      ...readdirSync(uiDir, { recursive: true })
        .filter(
          (f): f is string => typeof f === "string" && f.endsWith(".ts") && f !== "i18n.ts" && !f.startsWith("locales"),
        )
        .map((f) => resolve(uiDir, f)),
    ];
    expect(files.length).toBeGreaterThanOrEqual(40);
    const forbidden = [
      "Nom du circuit",
      "Revenir en Rectangulaire",
      "Désactiver ",
      "Ouverture couvercle",
      "Erreur Web Worker",
      "plot(s)",
      "prise(s)",
      '"boitier"',
      "`boitier-",
      "`couvercle-",
      "Emboîté",
      "Coulissant (glissière)",
      "Boîtier ",
      "Pupitre incliné",
      "Aération paroi",
      "Aération couvercle",
      "Renfort fond",
      "Renfort paroi",
      "Couvercle sur rail",
      "prise(s)",
      "plots",
      "Alim / Bornier",
      "Interrupteur",
      "Avant-Gauche",
      "Arrière-Droite",
      "Vis couvercle",
      "Vis de blocage",
      '"Couvercle"',
    ];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const lit of forbidden) {
        expect(src, `${file} still contains hardcoded French literal: ${lit}`).not.toContain(lit);
      }
    }
  });
});
