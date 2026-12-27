import type * as THREE from "three";
import { CadError } from "../../cad/errors";
import type { ObjBoundsInfo } from "../../cad/importers/easyedaObj";
import type { PcbButton, PcbImportGeometry, PcbPort } from "../../cad/importers/pcbImport";
import type { PcbSpec } from "../../cad/pcb/pcbLayout";
import type { SavedPcb3dSource } from "../../cad/project/project";
import { byId } from "../dom";
import { localizeError, onLangChange, t } from "../i18n";
import { createPhotoImportEditor } from "./photoImportEditor";
import { parseAndBuildPcb3d } from "../viewport/sceneHelpers";

interface ImportedPcb3d {
  group: THREE.Group;
  info: ObjBoundsInfo;
  name: string;
  alignedToJson: boolean;
  source: SavedPcb3dSource;
}

export interface ImportModalCallbacks {
  hasExistingPcbs: () => boolean;
  nextPcbId: (prefix: string) => string;
  onImportComplete: (payload: {
    appendMode: boolean;
    pcb: PcbSpec;
    pcb3d?: ImportedPcb3d | null;
    statusText: string;
  }) => void;
}

export function initImportModal(cb: ImportModalCallbacks): { collapse: () => void } {
  const tabPaneCustom = byId("tab-pane-custom");
  const importOptionsSection = byId("import-options-section");
  const importPanePcb = byId("import-pane-pcb");
  const importPanePhoto = byId("import-pane-photo");
  const slotPcb = byId("slot-pcb");
  const slotObj = byId("slot-obj");
  const slotPcbFileEl = byId("slot-pcb-file");
  const slotObjFileEl = byId("slot-obj-file");
  const pcbInput = byId<HTMLInputElement>("pcb-input");
  const objInput = byId<HTMLInputElement>("obj-input");
  const runImportBtn = byId<HTMLButtonElement>("run-import");
  const importAppendInput = byId<HTMLInputElement>("import-append");
  const importErrorEl = byId("import-error");
  const importPreviewSection = byId("import-preview-section");
  const importPreviewSummary = byId("import-preview-summary");
  const importPreviewPortsEl = byId("import-preview-ports");
  const importPreviewButtonsEl = byId("import-preview-buttons");

  let pendingPcbFile: File | null = null;
  let pendingObjFile: File | null = null;
  let previewSeq = 0;
  let pendingPreviewPromise: Promise<void> | null = null;
  let previewError: unknown = null;
  let parsedPreview: {
    file: File;
    parsed: PcbImportGeometry;
    isEagleBoard: boolean;
    isKicadBoard: boolean;
    ports: { port: PcbPort; enabled: boolean }[];
    buttons: { button: PcbButton; enabled: boolean }[];
  } | null = null;

  const isRunDisabled = () => !pendingPcbFile && !pendingObjFile && !photoEditor.hasPhoto();

  const updatePreviewSummary = () => {
    if (!parsedPreview) return;
    const { parsed, ports } = parsedPreview;
    const enabledCount = ports.filter((p) => p.enabled).length;
    importPreviewSummary.textContent = t("import.previewSummary", {
      w: parsed.width,
      d: parsed.depth,
      holes: parsed.holes.length,
      ports: enabledCount,
    });
  };

  const makeDimInput = (initial: number, min: number, max: number, onUpdate: (val: number) => void) => {
    const inp = document.createElement("input");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = "0.5";
    inp.value = String(initial);
    inp.addEventListener("change", () => {
      const parsedVal = Number(inp.value);
      const next = Number.isFinite(parsedVal) && parsedVal > 0 ? Math.max(min, Math.min(max, parsedVal)) : initial;
      inp.value = String(next);
      onUpdate(next);
    });
    return inp;
  };

  const renderPcbPreview = () => {
    importPreviewPortsEl.replaceChildren();
    importPreviewButtonsEl.replaceChildren();
    if (!parsedPreview) {
      importPreviewSection.style.display = "none";
      return;
    }
    importPreviewSection.style.display = "flex";
    updatePreviewSummary();

    const createToggleLabel = (
      titleText: string,
      tagText: string,
      checked: boolean,
      onToggle: (v: boolean) => void,
    ) => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = checked;
      checkbox.addEventListener("change", () => onToggle(checkbox.checked));
      const title = document.createElement("span");
      title.textContent = titleText;
      const tag = document.createElement("span");
      tag.className = "pcb-tag";
      tag.textContent = tagText;
      label.append(checkbox, title, tag);
      return label;
    };

    if (parsedPreview.ports.length === 0) {
      const hint = document.createElement("span");
      hint.className = "hint";
      hint.textContent = t("import.previewNoPorts");
      importPreviewPortsEl.appendChild(hint);
    } else {
      for (const entry of parsedPreview.ports) {
        const row = document.createElement("div");
        row.className = "import-port-row";
        const label = createToggleLabel(
          entry.port.label,
          t(`elem.wall.${entry.port.wall}`),
          entry.enabled,
          (checked) => {
            entry.enabled = checked;
            updatePreviewSummary();
          },
        );
        const wInp = makeDimInput(entry.port.width, 1, 120, (v) => {
          entry.port.width = v;
        });
        const sep = document.createElement("span");
        sep.className = "hint";
        sep.textContent = "×";
        const hInp = makeDimInput(entry.port.height, 1, 120, (v) => {
          entry.port.height = v;
        });
        row.append(label, wInp, sep, hInp);
        importPreviewPortsEl.appendChild(row);
      }
    }

    for (const entry of parsedPreview.buttons) {
      const row = document.createElement("div");
      row.className = "import-port-row";
      const label = createToggleLabel(entry.button.label, t("elem.wall.lid"), entry.enabled, (checked) => {
        entry.enabled = checked;
      });

      const diamInp = makeDimInput(entry.button.capDiameter, 2, 25, (v) => {
        entry.button.capDiameter = v;
        if (entry.button.shape === "rect") entry.button.capHeight = v;
      });
      const sep = document.createElement("span");
      sep.className = "hint";
      sep.textContent = "H";
      const hInp = makeDimInput(entry.button.actuatorHeight, 0.5, 30, (v) => {
        entry.button.actuatorHeight = v;
      });
      hInp.title = t("circuits.btnHeightTitle");

      row.append(label, diamInp, sep, hInp);
      importPreviewButtonsEl.appendChild(row);
    }
  };

  const MAX_PCB_FILE_BYTES = 20 * 1024 * 1024;
  const parsePcbFile = async (file: File) => {
    const isEagleBoard = file.name.toLowerCase().endsWith(".brd");
    const isKicadBoard = file.name.toLowerCase().endsWith(".kicad_pcb");
    if (file.size > MAX_PCB_FILE_BYTES) {
      throw new CadError(
        isEagleBoard ? "ERR_EAGLE_TOO_LARGE" : isKicadBoard ? "ERR_KICAD_TOO_LARGE" : "ERR_EASYEDA_JSON",
        `PCB file is too large (exceeds ${MAX_PCB_FILE_BYTES / (1024 * 1024)} MB).`,
      );
    }
    const text = await file.text();
    if (isEagleBoard) {
      const { parseEagleBrd } = await import("../../cad/importers/eagle");
      return { parsed: parseEagleBrd(text), isEagleBoard, isKicadBoard };
    }
    if (isKicadBoard) {
      const { parseKicadPcb } = await import("../../cad/importers/kicad");
      return { parsed: parseKicadPcb(text), isEagleBoard, isKicadBoard };
    }
    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new CadError("ERR_EASYEDA_JSON", "Invalid EasyEDA JSON file.");
    }
    const { parseEasyEdaJson } = await import("../../cad/importers/easyeda");
    return { parsed: parseEasyEdaJson(json), isEagleBoard, isKicadBoard };
  };

  const loadPendingPcbFile = (file: File) => {
    pendingPcbFile = file;
    parsedPreview = null;
    previewError = null;
    const seq = ++previewSeq;
    refreshImportModal();
    const task = (async () => {
      try {
        const { parsed, isEagleBoard, isKicadBoard } = await parsePcbFile(file);
        if (seq !== previewSeq) return;
        parsedPreview = {
          file,
          parsed,
          isEagleBoard,
          isKicadBoard,
          ports: parsed.usbPorts.map((p) => ({ port: { ...p }, enabled: true })),
          buttons: (parsed.buttons ?? []).map((b) => ({ button: { ...b }, enabled: true })),
        };
        previewError = null;
      } catch (err) {
        if (seq !== previewSeq) return;
        parsedPreview = null;
        previewError = err;
      } finally {
        if (seq === previewSeq) {
          renderPcbPreview();
          if (previewError) {
            importErrorEl.textContent = localizeError(previewError);
            importErrorEl.style.display = "block";
          }
        }
      }
    })();
    pendingPreviewPromise = task;
  };

  const isImageFile = (file: File) =>
    file.type.startsWith("image/") || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name.toLowerCase());

  const clearPendingPcb = () => {
    previewSeq++;
    pendingPcbFile = null;
    pendingObjFile = null;
    parsedPreview = null;
    previewError = null;
    pendingPreviewPromise = null;
    pcbInput.value = "";
    objInput.value = "";
  };

  const loadUnifiedFile = (file: File) => {
    if (isImageFile(file)) {
      clearPendingPcb();
      photoEditor.loadFile(file);
      return;
    }
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".zip") || lower.endsWith(".obj")) {
      photoEditor.reset();
      pendingObjFile = file;
      refreshImportModal();
      return;
    }
    photoEditor.reset();
    loadPendingPcbFile(file);
  };

  const refreshImportModal = () => {
    const hasPhoto = photoEditor.hasPhoto();
    if (!pendingPcbFile && !pendingObjFile && !hasPhoto) {
      importAppendInput.checked = cb.hasExistingPcbs();
    }
    importOptionsSection.style.display = "flex";
    importPanePcb.style.display = "flex";
    importPanePhoto.style.display = hasPhoto ? "flex" : "none";
    slotObj.style.display = hasPhoto ? "none" : "flex";
    slotPcb.classList.toggle("loaded", Boolean(pendingPcbFile) || hasPhoto);
    slotPcbFileEl.textContent = hasPhoto
      ? photoEditor.getStatusText()
      : pendingPcbFile
        ? `✓ ${pendingPcbFile.name}`
        : "";
    slotObj.classList.toggle("loaded", Boolean(pendingObjFile));
    slotObjFileEl.textContent = pendingObjFile ? `✓ ${pendingObjFile.name}` : "";
    runImportBtn.disabled = isRunDisabled();
    if (!previewError) importErrorEl.style.display = "none";
    renderPcbPreview();
  };

  const photoEditor = createPhotoImportEditor({
    onPhotoLoaded: () => {
      const pcbImportPanel = document.getElementById("pcb-import-panel");
      if (pcbImportPanel && pcbImportPanel.style.display !== "flex") {
        document.getElementById("custom-pcb-btn")?.click();
      }
      refreshImportModal();
    },
    onStateChange: refreshImportModal,
  });

  const resetAndCollapse = () => {
    clearPendingPcb();
    photoEditor.reset();
    refreshImportModal();
    const pcbImportPanel = document.getElementById("pcb-import-panel");
    if (pcbImportPanel) pcbImportPanel.style.display = "none";
    const customEditorSection = document.getElementById("custom-editor-section");
    if (customEditorSection) customEditorSection.style.display = "none";
    document.getElementById("custom-pcb-btn")?.classList.remove("selected");
  };

  slotPcb.addEventListener("click", () => pcbInput.click());
  slotObj.addEventListener("click", () => objInput.click());

  window.addEventListener("paste", (e) => {
    if (!tabPaneCustom.classList.contains("active")) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName.toLowerCase();
    if (target?.isContentEditable || tag === "input" || tag === "textarea") return;
    for (const item of Array.from(e.clipboardData?.items ?? [])) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          photoEditor.loadFile(file);
          e.preventDefault();
          return;
        }
      }
    }
  });

  pcbInput.addEventListener("change", () => {
    if (pcbInput.files?.[0]) {
      loadUnifiedFile(pcbInput.files[0]);
    }
  });
  objInput.addEventListener("change", () => {
    if (objInput.files?.[0]) {
      photoEditor.reset();
      pendingObjFile = objInput.files[0];
      refreshImportModal();
    }
  });

  tabPaneCustom.addEventListener("dragover", (e) => e.preventDefault());
  tabPaneCustom.addEventListener("drop", (e) => {
    e.preventDefault();
    for (const file of Array.from(e.dataTransfer?.files ?? [])) {
      const lower = file.name.toLowerCase();
      if (isImageFile(file)) {
        loadUnifiedFile(file);
        return;
      }
      if (
        lower.endsWith(".json") ||
        lower.endsWith(".brd") ||
        lower.endsWith(".kicad_pcb") ||
        lower.endsWith(".zip") ||
        lower.endsWith(".obj")
      ) {
        loadUnifiedFile(file);
      }
    }
  });

  function emitPcbImportResult(
    appendMode: boolean,
    newId: string,
    parsedPcb: NonNullable<typeof parsedPreview>["parsed"],
    pcbFile: File,
    selectedPorts: PcbPort[],
    selectedButtons: PcbButton[],
    pcb3d: ImportedPcb3d | null,
  ): void {
    cb.onImportComplete({
      appendMode,
      pcb: {
        id: newId,
        name: pcbFile.name.replace(/\.(json|brd|kicad_pcb)$/i, ""),
        width: parsedPcb.width,
        depth: parsedPcb.depth,
        height: pcb3d ? Math.ceil(pcb3d.info.heightMm) : 18,
        holeInset: 0,
        holes: parsedPcb.holes,
        ports: selectedPorts,
        ...(selectedButtons.length > 0 ? { buttons: selectedButtons } : {}),
      },
      pcb3d,
      statusText: t("import.statusPcb", { posts: parsedPcb.holes.length, ports: selectedPorts.length }),
    });
  }

  function readSelectedImportFeatures(parsedPcb: PcbImportGeometry | null) {
    return {
      selectedPorts: parsedPreview
        ? parsedPreview.ports.filter((e) => e.enabled).map((e) => e.port)
        : (parsedPcb?.usbPorts ?? []),
      selectedButtons: parsedPreview
        ? parsedPreview.buttons.filter((e) => e.enabled).map((e) => e.button)
        : (parsedPcb?.buttons ?? []),
    };
  }

  function resolveObjOrigin(parsedPcb: PcbImportGeometry | null, isEagleBoard: boolean, isKicadBoard: boolean) {
    if (!parsedPcb || isEagleBoard || isKicadBoard) return undefined;
    return { minX: parsedPcb.originMinX, maxY: parsedPcb.originMaxY };
  }

  async function resolveImportSelection() {
    if (pendingPreviewPromise) await pendingPreviewPromise;
    if (previewError) throw previewError;
    const fileName = pendingPcbFile?.name.toLowerCase() ?? "";
    const isEagleBoard = parsedPreview?.isEagleBoard ?? fileName.endsWith(".brd");
    const isKicadBoard = parsedPreview?.isKicadBoard ?? fileName.endsWith(".kicad_pcb");
    const parsedPcb = parsedPreview?.parsed ?? (pendingPcbFile ? (await parsePcbFile(pendingPcbFile)).parsed : null);
    const { selectedPorts, selectedButtons } = readSelectedImportFeatures(parsedPcb);
    const objOrigin = resolveObjOrigin(parsedPcb, isEagleBoard, isKicadBoard);
    const pcb3d = pendingObjFile ? await parseAndBuildPcb3d(pendingObjFile, objOrigin) : null;
    const newId = cb.nextPcbId(isEagleBoard ? "eagle" : isKicadBoard ? "kicad" : "eda");
    return { parsedPcb, selectedPorts, selectedButtons, pcb3d, newId };
  }

  async function executeImportRun(): Promise<void> {
    const appendMode = importAppendInput.checked;
    if (photoEditor.hasPhoto()) {
      const photoSpec = photoEditor.buildSpec(cb.nextPcbId("photo"));
      cb.onImportComplete({
        appendMode,
        pcb: photoSpec,
        statusText: t("import.statusPhoto", {
          name: photoSpec.name,
          w: photoSpec.width,
          d: photoSpec.depth,
          h: photoSpec.height,
          posts: photoSpec.holes?.length ?? 0,
        }),
      });
      resetAndCollapse();
      return;
    }
    const { parsedPcb, selectedPorts, selectedButtons, pcb3d, newId } = await resolveImportSelection();
    if (parsedPcb && pendingPcbFile) {
      emitPcbImportResult(appendMode, newId, parsedPcb, pendingPcbFile, selectedPorts, selectedButtons, pcb3d);
    } else if (pcb3d) {
      cb.onImportComplete({
        appendMode,
        pcb: {
          id: newId,
          name: pcb3d.name,
          width: pcb3d.info.widthMm,
          depth: pcb3d.info.depthMm,
          height: Math.ceil(pcb3d.info.heightMm),
          holeInset: 0,
        },
        pcb3d,
        statusText: t("import.status3d", { w: pcb3d.info.widthMm, d: pcb3d.info.depthMm, h: pcb3d.info.heightMm }),
      });
    }
    resetAndCollapse();
  }

  runImportBtn.addEventListener("click", async () => {
    importErrorEl.style.display = "none";
    runImportBtn.disabled = true;
    runImportBtn.textContent = t("import.running");
    try {
      await executeImportRun();
    } catch (err) {
      importErrorEl.textContent = localizeError(err);
      importErrorEl.style.display = "block";
    } finally {
      runImportBtn.textContent = t("import.run");
      runImportBtn.disabled = isRunDisabled();
    }
  });

  onLangChange(() => {
    photoEditor.refreshLocale();
    refreshImportModal();
  });

  refreshImportModal();
  return { collapse: resetAndCollapse };
}
