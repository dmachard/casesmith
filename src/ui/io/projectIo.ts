import { CadError } from "../../cad/errors";
import { type ProjectFileData } from "../../cad/project/project";
import { MAX_PROJECT_FILE_BYTES, parseProject } from "../../cad/project/projectCodec";
import { localizeError, t } from "../i18n";
import { downloadBlob } from "../viewport/sceneHelpers";

interface FilePickerWindow extends Window {
  showSaveFilePicker?: (opts?: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (opts?: {
    multiple?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle[]>;
}

export interface ProjectIoCallbacks {
  hasActiveEnclosure: () => boolean;
  getDefaultName: () => string;
  buildProjectJson: () => string;
  setStatus: (text: string) => void;
  applyLoadedProject: (data: ProjectFileData) => Promise<void>;
  onProjectSaved?: () => void;
  onProjectLoaded?: () => void;
}

/** Yields past the next browser paint so loading overlays render before heavy sync work. */
export const nextPaint = (): Promise<void> => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/**
 * Wires project Save/Open controls and Ctrl+S shortcut.
 * Uses the File System Access API for in-place saves when available,
 * falling back to a filename modal + blob download otherwise.
 */
export function initProjectIo(cb: ProjectIoCallbacks): {
  setLoadingProgress: (label: string | null) => void;
  setSaveEnabled: (enabled: boolean) => void;
  loadProjectText: (rawText: string, fileName: string) => Promise<void>;
} {
  const openProjectBtn = document.getElementById("open-project") as HTMLButtonElement;
  const saveProjectBtn = document.getElementById("save-project") as HTMLButtonElement;
  const projectInput = document.getElementById("project-input") as HTMLInputElement;
  const saveModal = document.getElementById("save-modal")!;
  const saveNameInput = document.getElementById("save-name-input") as HTMLInputElement;
  const confirmSaveBtn = document.getElementById("confirm-save") as HTMLButtonElement;
  const loadingOverlay = document.getElementById("loading-overlay")!;
  const loadingLabelEl = document.getElementById("loading-label")!;

  let currentFileHandle: FileSystemFileHandle | null = null;
  let currentProjectName = "";

  const setLoadingProgress = (label: string | null) => {
    if (label === null) {
      loadingOverlay.style.display = "none";
      return;
    }
    loadingLabelEl.textContent = label;
    loadingOverlay.style.display = "flex";
  };

  const writeToHandle = async (handle: FileSystemFileHandle, json: string) => {
    const writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
  };

  const openSaveModal = () => {
    if (!cb.hasActiveEnclosure()) return;
    const fallback = (currentProjectName || cb.getDefaultName() || t("save.defaultName")).replace(
      /[^a-zA-Z0-9_-]+/g,
      "_",
    );
    saveNameInput.value = fallback;
    saveModal.classList.add("open");
    saveNameInput.focus();
    saveNameInput.select();
  };

  const closeSaveModal = () => {
    saveModal.classList.remove("open");
  };

  const performSaveProjectDownload = () => {
    if (!cb.hasActiveEnclosure()) return;
    const rawName = saveNameInput.value.trim() || cb.getDefaultName() || t("save.defaultName");
    const cleanName = rawName
      .replace(/\.casesmith\.json$/i, "")
      .replace(/\.json$/i, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "_");
    currentProjectName = cleanName;
    downloadBlob(new Blob([cb.buildProjectJson()], { type: "application/json" }), `${cleanName}.casesmith.json`);
    cb.onProjectSaved?.();
    closeSaveModal();
  };

  const handleSaveProject = async () => {
    if (!cb.hasActiveEnclosure()) return;
    const json = cb.buildProjectJson();
    const pickerWin = window as FilePickerWindow;

    if (currentFileHandle) {
      try {
        await writeToHandle(currentFileHandle, json);
        cb.onProjectSaved?.();
        cb.setStatus(t("status.savedTo", { name: currentFileHandle.name }));
        return;
      } catch {
        currentFileHandle = null;
      }
    }

    if (pickerWin.showSaveFilePicker) {
      try {
        const suggested = `${(currentProjectName || cb.getDefaultName() || t("save.defaultName")).replace(/[^a-zA-Z0-9_-]+/g, "_")}.casesmith.json`;
        const handle = await pickerWin.showSaveFilePicker({
          suggestedName: suggested,
          types: [
            {
              description: "Casesmith Project",
              accept: { "application/json": [".casesmith.json", ".json"] },
            },
          ],
        });
        await writeToHandle(handle, json);
        currentFileHandle = handle;
        currentProjectName = handle.name.replace(/\.casesmith\.json$/i, "").replace(/\.json$/i, "");
        cb.onProjectSaved?.();
        cb.setStatus(t("status.savedTo", { name: handle.name }));
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }

    openSaveModal();
  };

  const loadProjectFromText = async (rawText: string, fileName: string, handle: FileSystemFileHandle | null) => {
    setLoadingProgress(t("status.readingProject"));
    await nextPaint();
    try {
      const data = parseProject(rawText);
      await cb.applyLoadedProject(data);
      currentFileHandle = handle;
      currentProjectName = fileName.replace(/\.casesmith\.json$/i, "").replace(/\.json$/i, "");
      cb.onProjectLoaded?.();
    } finally {
      setLoadingProgress(null);
    }
  };

  const readProjectFileText = async (file: File): Promise<string> => {
    if (file.size > MAX_PROJECT_FILE_BYTES) {
      throw new CadError("ERR_PROJECT_TOO_LARGE", "Project file exceeds the supported size or element limit.");
    }
    return file.text();
  };

  const handleOpenProject = async () => {
    const pickerWin = window as FilePickerWindow;
    if (pickerWin.showOpenFilePicker) {
      try {
        const [handle] = await pickerWin.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: "Casesmith Project",
              accept: { "application/json": [".casesmith.json", ".json"] },
            },
          ],
        });
        const file = await handle.getFile();
        await loadProjectFromText(await readProjectFileText(file), file.name, handle);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        cb.setStatus(t("status.openError", { msg: localizeError(err) }));
        return;
      }
    }
    projectInput.value = "";
    projectInput.click();
  };

  saveProjectBtn.addEventListener("click", () => {
    void handleSaveProject();
  });
  document.getElementById("close-save")!.addEventListener("click", closeSaveModal);
  document.getElementById("cancel-save")!.addEventListener("click", closeSaveModal);
  saveModal.addEventListener("click", (e) => {
    if (e.target === saveModal) closeSaveModal();
  });
  confirmSaveBtn.addEventListener("click", performSaveProjectDownload);
  saveNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") performSaveProjectDownload();
    if (e.key === "Escape") closeSaveModal();
  });
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void handleSaveProject();
    }
  });
  openProjectBtn.addEventListener("click", () => {
    void handleOpenProject();
  });
  projectInput.addEventListener("change", async () => {
    const file = projectInput.files?.[0];
    if (!file) return;
    try {
      await loadProjectFromText(await readProjectFileText(file), file.name, null);
    } catch (err) {
      cb.setStatus(t("status.openError", { msg: localizeError(err) }));
    }
  });

  return {
    setLoadingProgress,
    setSaveEnabled: (enabled: boolean) => {
      saveProjectBtn.disabled = !enabled;
    },
    loadProjectText: (rawText: string, fileName: string) => loadProjectFromText(rawText, fileName, null),
  };
}
