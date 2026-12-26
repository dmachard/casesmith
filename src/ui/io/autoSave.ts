import { serializeProjectConfig, type ProjectFileData } from "../../cad/project/project";
import { parseProject } from "../../cad/project/projectCodec";
import { t } from "../i18n";
import { hasActiveEnclosure, projectStore, snapshotAutoElementEdits, state } from "../state";

export const AUTO_SAVE_KEY = "casesmith:autosave";
const AUTO_SAVE_DEBOUNCE_MS = 500;

export interface AutoSaveDeps {
  applyLoadedProject: (data: ProjectFileData) => Promise<void>;
  storage?: Storage;
  debounceMs?: number;
}

export interface AutoSaveController {
  isDirty: () => boolean;
  markSaved: () => void;
  saveNow: () => boolean;
  dispose: () => void;
}

function getStorage(override?: Storage): Storage | null {
  if (override) return override;
  return typeof localStorage !== "undefined" ? localStorage : null;
}

/** Reads and validates a previously autosaved project; deletes corrupted entries silently. */
export function loadAutoSave(storageOverride?: Storage): ProjectFileData | null {
  const storage = getStorage(storageOverride);
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(AUTO_SAVE_KEY);
    if (!raw) return null;
    return parseProject(raw);
  } catch {
    try {
      storage.removeItem(AUTO_SAVE_KEY);
    } catch {
      // Ignore storage access errors
    }
    return null;
  }
}

/** Removes any stored autosave snapshot. */
function clearAutoSave(storageOverride?: Storage): void {
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(AUTO_SAVE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

const BANNER_STYLE =
  "position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:1000;display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:10px;background:var(--panel,#ffffff);border:1px solid var(--border-strong,rgba(15,23,42,0.18));color:var(--text,#0f172a);font-size:13px;font-weight:500;box-shadow:0 8px 24px rgba(0,0,0,.16);";

function showRestoreBanner(saved: ProjectFileData, onRestore: () => Promise<void>, onDismiss: () => void): HTMLElement {
  const banner = document.createElement("div");
  banner.id = "autosave-banner";
  banner.setAttribute("role", "status");
  banner.style.cssText = BANNER_STYLE;

  const label = document.createElement("span");
  label.textContent = t("autosave.restorePrompt");

  const restoreBtn = document.createElement("button");
  restoreBtn.type = "button";
  restoreBtn.className = "small primary";
  restoreBtn.textContent = t("autosave.restore");
  restoreBtn.addEventListener("click", () => {
    banner.remove();
    void onRestore();
  });

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.className = "small";
  dismissBtn.textContent = t("autosave.dismiss");
  dismissBtn.addEventListener("click", () => {
    banner.remove();
    onDismiss();
  });

  banner.append(label, restoreBtn, dismissBtn);
  document.body.appendChild(banner);
  return banner;
}

function showQuotaWarningBanner(onDismiss: () => void): HTMLElement {
  const banner = document.createElement("div");
  banner.id = "autosave-quota-banner";
  banner.setAttribute("role", "alert");
  banner.style.cssText = `${BANNER_STYLE}border-color:#d97706;`;

  const label = document.createElement("span");
  label.textContent = t("autosave.quotaWarning");

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.className = "small";
  dismissBtn.textContent = t("autosave.dismiss");
  dismissBtn.addEventListener("click", () => {
    banner.remove();
    onDismiss();
  });

  banner.append(label, dismissBtn);
  document.body.appendChild(banner);
  return banner;
}

/**
 * Debounced `localStorage` autosave (without heavy 3D OBJ sources) driven by `projectStore`,
 * with a non-blocking restore banner on boot and `beforeunload` warning when dirty.
 */
export function initAutoSave(deps: AutoSaveDeps): AutoSaveController {
  const storage = getStorage(deps.storage);
  const debounceMs = deps.debounceMs ?? AUTO_SAVE_DEBOUNCE_MS;
  let dirty = false;
  let needsStorageSave = false;
  let suppressNextChange = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let banner: HTMLElement | null = null;
  let quotaBanner: HTMLElement | null = null;
  let lastDoc = projectStore.getSnapshot();

  const clearQuotaBanner = () => {
    quotaBanner?.remove();
    quotaBanner = null;
  };

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const saveNow = (): boolean => {
    cancelTimer();
    if (!hasActiveEnclosure()) {
      clearAutoSave(storage ?? undefined);
      return false;
    }
    if (!storage) return false;
    try {
      const json = serializeProjectConfig(state.doc, {}, snapshotAutoElementEdits());
      storage.setItem(AUTO_SAVE_KEY, json);
      needsStorageSave = false;
      clearQuotaBanner();
      return true;
    } catch {
      needsStorageSave = true;
      // QuotaExceededError or blocked storage: warn user without crashing
      if (!quotaBanner && typeof document !== "undefined") {
        quotaBanner = showQuotaWarningBanner(() => {
          quotaBanner = null;
        });
      }
      return false;
    }
  };

  const markSaved = () => {
    dirty = false;
    needsStorageSave = false;
    cancelTimer();
    clearQuotaBanner();
  };

  const unsubscribe = projectStore.subscribe((doc) => {
    const prev = lastDoc;
    lastDoc = doc;
    if (prev === doc) return;
    if (suppressNextChange) {
      suppressNextChange = false;
      return;
    }
    if (!hasActiveEnclosure()) {
      dirty = false;
      needsStorageSave = false;
      cancelTimer();
      clearAutoSave(storage ?? undefined);
      return;
    }
    dirty = true;
    needsStorageSave = true;
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      saveNow();
    }, debounceMs);
  });

  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!needsStorageSave || !hasActiveEnclosure()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", handleBeforeUnload);
  }

  const saved = loadAutoSave(storage ?? undefined);
  if (saved && typeof document !== "undefined") {
    banner = showRestoreBanner(
      saved,
      async () => {
        suppressNextChange = true;
        await deps.applyLoadedProject(saved);
        dirty = true;
      },
      () => {
        clearAutoSave(storage ?? undefined);
      },
    );
  }

  return {
    isDirty: () => dirty,
    markSaved,
    saveNow,
    dispose: () => {
      cancelTimer();
      unsubscribe();
      banner?.remove();
      clearQuotaBanner();
      if (typeof window !== "undefined") {
        window.removeEventListener("beforeunload", handleBeforeUnload);
      }
    },
  };
}
