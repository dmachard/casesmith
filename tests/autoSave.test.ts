// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig, serializeProjectConfig } from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";
import { patchBoxConfig } from "../src/cad/project/projectStore";
import { AUTO_SAVE_KEY, initAutoSave, loadAutoSave } from "../src/ui/io/autoSave";
import { dispatchProject, projectStore } from "../src/ui/state";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("localStorage autoSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
    projectStore.replace({ ...createDefaultProjectConfig(), freeBox: false, pcbs: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces saves to storage on projectStore changes without heavy 3D sources", () => {
    const storage = makeMemoryStorage();
    const ctrl = initAutoSave({ applyLoadedProject: vi.fn(), storage, debounceMs: 500 });

    dispatchProject(patchBoxConfig("Enable free box", { freeBox: true, customWidth: 95 }));
    expect(storage.getItem(AUTO_SAVE_KEY)).toBeNull();
    expect(ctrl.isDirty()).toBe(true);

    vi.advanceTimersByTime(500);
    const raw = storage.getItem(AUTO_SAVE_KEY);
    expect(raw).not.toBeNull();
    const parsed = parseProject(raw!);
    expect(parsed.freeBox).toBe(true);
    expect(parsed.customWidth).toBe(95);
    expect(parsed.pcb3dSources).toEqual({});

    ctrl.dispose();
  });

  it("shows a non-blocking restore banner and restores the saved project on click", async () => {
    const storage = makeMemoryStorage();
    const savedJson = serializeProjectConfig({ ...createDefaultProjectConfig(), freeBox: true, customWidth: 120 }, {});
    storage.setItem(AUTO_SAVE_KEY, savedJson);

    const applyLoadedProject = vi.fn(async () => {});
    const ctrl = initAutoSave({ applyLoadedProject, storage });

    const banner = document.getElementById("autosave-banner");
    expect(banner).not.toBeNull();
    expect(banner!.style.top).toBe("64px");
    expect(banner!.style.background).toContain("var(--panel");
    const restoreBtn = banner!.querySelectorAll("button")[0]!;
    expect(restoreBtn.className).toBe("small primary");
    restoreBtn.click();
    await Promise.resolve();

    expect(applyLoadedProject).toHaveBeenCalledTimes(1);
    expect(applyLoadedProject).toHaveBeenCalledWith(expect.objectContaining({ customWidth: 120 }));
    expect(document.getElementById("autosave-banner")).toBeNull();
    expect(ctrl.isDirty()).toBe(true);

    ctrl.dispose();
  });

  it("clears corrupted autosave entries silently and returns null", () => {
    const storage = makeMemoryStorage();
    storage.setItem(AUTO_SAVE_KEY, "{not valid json!!!");

    expect(loadAutoSave(storage)).toBeNull();
    expect(storage.getItem(AUTO_SAVE_KEY)).toBeNull();
  });

  it("shows a dismissible warning banner on QuotaExceededError and clears it when saving succeeds", () => {
    const storage = makeMemoryStorage();
    let fail = true;
    const origSetItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (fail) throw new DOMException("Quota exceeded", "QuotaExceededError");
      origSetItem(key, value);
    };
    const ctrl = initAutoSave({ applyLoadedProject: vi.fn(), storage, debounceMs: 100 });

    dispatchProject(patchBoxConfig("Enable free box", { freeBox: true }));
    expect(() => ctrl.saveNow()).not.toThrow();
    expect(ctrl.saveNow()).toBe(false);

    const warnBanner = document.getElementById("autosave-quota-banner");
    expect(warnBanner).not.toBeNull();
    expect(document.querySelectorAll("#autosave-quota-banner")).toHaveLength(1);

    fail = false;
    expect(ctrl.saveNow()).toBe(true);
    expect(document.getElementById("autosave-quota-banner")).toBeNull();

    ctrl.dispose();
  });

  it("warns on beforeunload only when autosave is pending or failed, not after localStorage succeeds", () => {
    const storage = makeMemoryStorage();
    let failSave = false;
    const origSetItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (failSave) throw new DOMException("Quota exceeded", "QuotaExceededError");
      origSetItem(key, value);
    };
    const ctrl = initAutoSave({ applyLoadedProject: vi.fn(), storage, debounceMs: 500 });

    const cleanEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    // Pending debounce: warn before reload
    dispatchProject(patchBoxConfig("Enable free box", { freeBox: true }));
    const pendingEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(pendingEvent);
    expect(pendingEvent.defaultPrevented).toBe(true);

    // Autosave succeeded: allow reload silently (banner will restore it)
    vi.advanceTimersByTime(500);
    expect(ctrl.isDirty()).toBe(true);
    const autoSavedEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(autoSavedEvent);
    expect(autoSavedEvent.defaultPrevented).toBe(false);

    // Autosave failed: keep warning on reload until markSaved()
    failSave = true;
    dispatchProject(patchBoxConfig("Resize width", { customWidth: 110 }));
    vi.advanceTimersByTime(500);
    const failedEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(failedEvent);
    expect(failedEvent.defaultPrevented).toBe(true);

    ctrl.markSaved();
    expect(ctrl.isDirty()).toBe(false);
    const savedEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(savedEvent);
    expect(savedEvent.defaultPrevented).toBe(false);

    ctrl.dispose();
  });
});
