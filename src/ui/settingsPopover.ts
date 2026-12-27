import { getLang, onLangChange, setLang, type Lang } from "./i18n";

export interface SettingsPopoverDeps {
  setDarkTheme: (isDark: boolean) => void;
  setGridVisible: (visible: boolean) => void;
}

/** Wires the `#settings-popover` toggle, theme switcher, grid visibility pills, and language selector. */
export function initSettingsPopover({ setDarkTheme, setGridVisible }: SettingsPopoverDeps): void {
  const settingsBtn = document.getElementById("settings-btn") as HTMLButtonElement;
  const settingsPopover = document.getElementById("settings-popover")!;
  const setSettingsOpen = (open: boolean) => {
    settingsPopover.classList.toggle("open", open);
    settingsBtn.classList.toggle("open", open);
  };
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsPopover.classList.contains("open"));
  });
  settingsPopover.addEventListener("click", (e) => e.stopPropagation());
  window.addEventListener("click", () => {
    if (settingsPopover.classList.contains("open")) setSettingsOpen(false);
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && settingsPopover.classList.contains("open")) setSettingsOpen(false);
  });

  const themeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#theme-pills .seg-btn"));
  for (const btn of themeBtns) {
    btn.addEventListener("click", () => {
      const isDark = btn.dataset.theme === "dark";
      for (const b of themeBtns) b.classList.toggle("selected", (b.dataset.theme === "dark") === isDark);
      document.body.classList.toggle("dark", isDark);
      setDarkTheme(isDark);
    });
  }

  const gridBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#grid-pills .seg-btn"));
  for (const btn of gridBtns) {
    btn.addEventListener("click", () => {
      const visible = btn.dataset.grid !== "hide";
      for (const b of gridBtns) b.classList.toggle("selected", (b.dataset.grid !== "hide") === visible);
      setGridVisible(visible);
    });
  }

  const langBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#lang-pills .seg-btn"));
  const syncLangPills = (lang: Lang) => {
    for (const b of langBtns) b.classList.toggle("selected", b.dataset.lang === lang);
  };
  syncLangPills(getLang());
  onLangChange(syncLangPills);
  for (const btn of langBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.lang;
      if (next === "en" || next === "fr") setLang(next);
    });
  }
}
