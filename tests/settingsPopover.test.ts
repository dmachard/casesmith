// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../src/ui/i18n";
import { initSettingsPopover } from "../src/ui/settingsPopover";

function mountSettingsDom() {
  document.body.className = "";
  document.body.innerHTML = `
    <button id="settings-btn"></button>
    <div id="settings-popover">
      <div id="lang-pills">
        <button class="seg-btn" data-lang="en">EN</button>
        <button class="seg-btn" data-lang="fr">FR</button>
      </div>
      <div id="theme-pills">
        <button class="seg-btn selected" data-theme="light">Light</button>
        <button class="seg-btn" data-theme="dark">Dark</button>
      </div>
      <div id="grid-pills">
        <button class="seg-btn selected" data-grid="show">Show</button>
        <button class="seg-btn" data-grid="hide">Hide</button>
      </div>
    </div>
  `;
}

describe("initSettingsPopover", () => {
  beforeEach(() => {
    setLang("en");
    mountSettingsDom();
  });

  it("toggles popover on button click and closes on outside click or Escape", () => {
    initSettingsPopover({ setDarkTheme: vi.fn(), setGridVisible: vi.fn() });
    const btn = document.getElementById("settings-btn")!;
    const popover = document.getElementById("settings-popover")!;

    btn.click();
    expect(popover.classList.contains("open")).toBe(true);
    expect(btn.classList.contains("open")).toBe(true);

    // Click inside popover keeps it open
    popover.click();
    expect(popover.classList.contains("open")).toBe(true);

    // Outside click closes it
    window.dispatchEvent(new MouseEvent("click"));
    expect(popover.classList.contains("open")).toBe(false);

    // Reopen and close with Escape
    btn.click();
    expect(popover.classList.contains("open")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(popover.classList.contains("open")).toBe(false);
  });

  it("wires theme, grid, and language pills cleanly", () => {
    const setDarkTheme = vi.fn();
    const setGridVisible = vi.fn();
    initSettingsPopover({ setDarkTheme, setGridVisible });

    const darkBtn = document.querySelector<HTMLButtonElement>('#theme-pills [data-theme="dark"]')!;
    darkBtn.click();
    expect(document.body.classList.contains("dark")).toBe(true);
    expect(darkBtn.classList.contains("selected")).toBe(true);
    expect(setDarkTheme).toHaveBeenCalledWith(true);

    const hideGridBtn = document.querySelector<HTMLButtonElement>('#grid-pills [data-grid="hide"]')!;
    hideGridBtn.click();
    expect(hideGridBtn.classList.contains("selected")).toBe(true);
    expect(setGridVisible).toHaveBeenCalledWith(false);

    const frBtn = document.querySelector<HTMLButtonElement>('#lang-pills [data-lang="fr"]')!;
    const enBtn = document.querySelector<HTMLButtonElement>('#lang-pills [data-lang="en"]')!;
    expect(enBtn.classList.contains("selected")).toBe(true);
    frBtn.click();
    expect(frBtn.classList.contains("selected")).toBe(true);
    expect(enBtn.classList.contains("selected")).toBe(false);
  });
});
