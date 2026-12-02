import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyI18n,
  getLang,
  I18N_DICT,
  onLangChange,
  setLang,
  t,
  type I18nKey,
} from "../src/ui/i18n";

describe("UI Internationalization (EN default / FR)", () => {
  beforeEach(() => {
    setLang("en");
  });

  it("defaults to English and switches cleanly between EN and FR with interpolation", () => {
    expect(getLang()).toBe("en");
    expect(t("hdr.open")).toBe("Open");
    expect(t("hdr.save")).toBe("Save");

    setLang("fr");
    expect(getLang()).toBe("fr");
    expect(t("hdr.open")).toBe("Ouvrir");
    expect(t("hdr.save")).toBe("Sauvegarder");

    expect(t("status.error3d", { msg: "boom" })).toContain("boom");
    setLang("en");
    expect(t("status.error3d", { msg: "boom" })).toContain("boom");
    expect(t("status.error3d", { msg: "boom" })).not.toBe(
      I18N_DICT.fr["status.error3d"].replace("{msg}", "boom")
    );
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
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(html).toMatch(/<html\s+lang="en">/);
    expect(html).toContain('id="lang-pills"');

    const keys = [
      ...html.matchAll(/data-i18n(?:-title|-placeholder)?="([^"]+)"/g),
    ].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(50);
    for (const k of keys) {
      expect(k in I18N_DICT.en, `missing i18n key in index.html: ${k}`).toBe(true);
    }
  });
});
