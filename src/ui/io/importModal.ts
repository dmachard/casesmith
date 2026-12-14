import type * as THREE from "three";
import { parseEasyEdaJson } from "../../cad/importers/easyeda";
import { parseEagleBrd } from "../../cad/importers/eagle";
import { parseKicadPcb } from "../../cad/importers/kicad";
import type { ObjBoundsInfo } from "../../cad/importers/easyedaObj";
import type { PcbButton, PcbImportGeometry, PcbPort } from "../../cad/importers/pcbImport";
import type { PcbSpec } from "../../cad/pcb/pcbLayout";
import type { SavedPcb3dSource } from "../../cad/project/project";
import { byId, onClickAll, queryAll } from "../dom";
import { localizeError, onLangChange, t } from "../i18n";
import { createPhotoImportEditor } from "./photoImportEditor";
import { parseAndBuildPcb3d } from "../viewport/sceneHelpers";

export interface ImportedPcb3d {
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

type ImportType = "pcb" | "photo";

/**
 * Wires the inline PCB Import panel inside the PCB sidebar tab supporting two workflows:
 * 1. EasyEDA Standard JSON, Eagle board, or KiCad PCB + optional 3D OBJ/ZIP model
 * 2. Calibrated breakout photo with interactive crop rectangle and mounting-hole clicks
 */
export function initImportModal(cb: ImportModalCallbacks): { collapse: () => void } {
  const tabPaneCustom = byId("tab-pane-custom");
  const importOptionsSection = byId("import-options-section");
  const importPillBtns = queryAll<HTMLButtonElement>("#import-pills [data-import]");
  const importPanePcb = byId("import-pane-pcb");
  const importPanePhoto = byId("import-pane-photo");
  const slotPcb = byId("slot-pcb");
  const slotObj = byId("slot-obj");
  const slotPcbFileEl = byId("slot-pcb-file");
  const slotObjFileEl = byId("slot-obj-file");
  const pcbInput = byId<HTMLInputElement>("pcb-input");
  const objInput = byId<HTMLInputElement>("obj-input");
  const slotPhoto = byId("slot-photo");
  const slotPhotoFileEl = byId("slot-photo-file");
  const runImportBtn = byId<HTMLButtonElement>("run-import");
  const importAppendInput = byId<HTMLInputElement>("import-append");
  const importErrorEl = byId("import-error");
  const importPreviewSection = byId("import-preview-section");
  const importPreviewSummary = byId("import-preview-summary");
  const importPreviewPortsEl = byId("import-preview-ports");
  const importPreviewButtonsEl = byId("import-preview-buttons");

  let importTab: ImportType | null = null;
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

  const isRunDisabled = () =>
    importTab === null ? true : importTab === "pcb" ? !pendingPcbFile && !pendingObjFile : !photoEditor.hasPhoto();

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

    if (parsedPreview.ports.length === 0) {
      const hint = document.createElement("span");
      hint.className = "hint";
      hint.textContent = t("import.previewNoPorts");
      importPreviewPortsEl.appendChild(hint);
    } else {
      for (const entry of parsedPreview.ports) {
        const row = document.createElement("div");
        row.className = "import-port-row";

        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = entry.enabled;
        checkbox.addEventListener("change", () => {
          entry.enabled = checkbox.checked;
          updatePreviewSummary();
        });

        const title = document.createElement("span");
        title.textContent = entry.port.label;
        const wallTag = document.createElement("span");
        wallTag.className = "pcb-tag";
        wallTag.textContent = t(`elem.wall.${entry.port.wall}`);
        label.append(checkbox, title, wallTag);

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

      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = entry.enabled;
      checkbox.addEventListener("change", () => {
        entry.enabled = checkbox.checked;
      });

      const title = document.createElement("span");
      title.textContent = entry.button.label;
      const lidTag = document.createElement("span");
      lidTag.className = "pcb-tag";
      lidTag.textContent = t("elem.wall.lid");
      label.append(checkbox, title, lidTag);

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

  const parsePcbFile = async (file: File) => {
    const isEagleBoard = file.name.toLowerCase().endsWith(".brd");
    const isKicadBoard = file.name.toLowerCase().endsWith(".kicad_pcb");
    const text = await file.text();
    const parsed = isEagleBoard
      ? parseEagleBrd(text)
      : isKicadBoard
        ? parseKicadPcb(text)
        : parseEasyEdaJson(JSON.parse(text) as unknown);
    return { parsed, isEagleBoard, isKicadBoard };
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

  const refreshImportModal = () => {
    slotPcb.classList.toggle("loaded", Boolean(pendingPcbFile));
    slotPcbFileEl.textContent = pendingPcbFile ? `✓ ${pendingPcbFile.name}` : "";
    slotObj.classList.toggle("loaded", Boolean(pendingObjFile));
    slotObjFileEl.textContent = pendingObjFile ? `✓ ${pendingObjFile.name}` : "";
    slotPhoto.classList.toggle("loaded", photoEditor.hasPhoto());
    slotPhotoFileEl.textContent = photoEditor.getStatusText();
    runImportBtn.disabled = isRunDisabled();
    if (!previewError) importErrorEl.style.display = "none";
    renderPcbPreview();
  };

  const setImportTab = (tab: ImportType | null) => {
    const wasClosed = importTab === null;
    importTab = tab;
    for (const b of importPillBtns) b.classList.toggle("selected", b.dataset.import === tab);
    if (tab === null) {
      importOptionsSection.style.display = "none";
      return;
    }
    if (wasClosed) importAppendInput.checked = cb.hasExistingPcbs();
    importOptionsSection.style.display = "flex";
    importPanePcb.style.display = tab === "pcb" ? "flex" : "none";
    importPanePhoto.style.display = tab === "photo" ? "flex" : "none";
    refreshImportModal();
  };

  const photoEditor = createPhotoImportEditor({
    onPhotoLoaded: () => setImportTab("photo"),
    onStateChange: refreshImportModal,
  });

  const resetAndCollapse = () => {
    previewSeq++;
    pendingPcbFile = null;
    pendingObjFile = null;
    parsedPreview = null;
    previewError = null;
    pendingPreviewPromise = null;
    photoEditor.reset();
    pcbInput.value = "";
    objInput.value = "";
    refreshImportModal();
    setImportTab(null);
    const pcbImportPanel = document.getElementById("pcb-import-panel");
    if (pcbImportPanel) pcbImportPanel.style.display = "none";
    const customEditorSection = document.getElementById("custom-editor-section");
    if (customEditorSection) customEditorSection.style.display = "none";
    document.getElementById("custom-pcb-btn")?.classList.remove("selected");
  };

  slotPcb.addEventListener("click", () => pcbInput.click());
  slotObj.addEventListener("click", () => objInput.click());
  onClickAll(importPillBtns, (btn) => {
    const target: ImportType = btn.dataset.import === "photo" ? "photo" : "pcb";
    setImportTab(importTab === target ? null : target);
  });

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
      loadPendingPcbFile(pcbInput.files[0]);
    }
  });
  objInput.addEventListener("change", () => {
    if (objInput.files?.[0]) {
      pendingObjFile = objInput.files[0];
      refreshImportModal();
    }
  });

  tabPaneCustom.addEventListener("dragover", (e) => e.preventDefault());
  tabPaneCustom.addEventListener("drop", (e) => {
    e.preventDefault();
    let sawPcbFile = false;
    for (const file of Array.from(e.dataTransfer?.files ?? [])) {
      const lower = file.name.toLowerCase();
      if (file.type.startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
        photoEditor.loadFile(file);
        return;
      }
      if (lower.endsWith(".json") || lower.endsWith(".brd") || lower.endsWith(".kicad_pcb")) {
        loadPendingPcbFile(file);
        sawPcbFile = true;
      } else if (lower.endsWith(".zip") || lower.endsWith(".obj")) {
        pendingObjFile = file;
        sawPcbFile = true;
      }
    }
    if (sawPcbFile) setImportTab("pcb");
    else refreshImportModal();
  });

  runImportBtn.addEventListener("click", async () => {
    importErrorEl.style.display = "none";
    runImportBtn.disabled = true;
    runImportBtn.textContent = t("import.running");

    try {
      const appendMode = importAppendInput.checked;

      if (importTab === "photo") {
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

      if (pendingPreviewPromise) await pendingPreviewPromise;
      if (previewError) throw previewError;

      const isEagleBoard = parsedPreview?.isEagleBoard ?? pendingPcbFile?.name.toLowerCase().endsWith(".brd") ?? false;
      const isKicadBoard =
        parsedPreview?.isKicadBoard ?? pendingPcbFile?.name.toLowerCase().endsWith(".kicad_pcb") ?? false;
      const parsedPcb = parsedPreview?.parsed ?? (pendingPcbFile ? (await parsePcbFile(pendingPcbFile)).parsed : null);
      const selectedPorts = parsedPreview
        ? parsedPreview.ports.filter((entry) => entry.enabled).map((entry) => entry.port)
        : (parsedPcb?.usbPorts ?? []);
      const selectedButtons = parsedPreview
        ? parsedPreview.buttons.filter((entry) => entry.enabled).map((entry) => entry.button)
        : (parsedPcb?.buttons ?? []);

      let pcb3d: ImportedPcb3d | null = null;
      if (pendingObjFile) {
        pcb3d = await parseAndBuildPcb3d(
          pendingObjFile,
          parsedPcb && !isEagleBoard && !isKicadBoard
            ? { minX: parsedPcb.originMinX, maxY: parsedPcb.originMaxY }
            : undefined,
        );
      }

      const newId = cb.nextPcbId(isEagleBoard ? "eagle" : isKicadBoard ? "kicad" : "eda");
      if (parsedPcb && pendingPcbFile) {
        const name = pendingPcbFile.name.replace(/\.(json|brd|kicad_pcb)$/i, "");
        const pcbH = pcb3d ? Math.ceil(pcb3d.info.heightMm) : 18;
        cb.onImportComplete({
          appendMode,
          pcb: {
            id: newId,
            name,
            width: parsedPcb.width,
            depth: parsedPcb.depth,
            height: pcbH,
            holeInset: 0,
            holes: parsedPcb.holes,
            ports: selectedPorts,
            ...(selectedButtons.length > 0 ? { buttons: selectedButtons } : {}),
          },
          pcb3d,
          statusText: t("import.statusPcb", { posts: parsedPcb.holes.length, ports: selectedPorts.length }),
        });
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
          statusText: t("import.status3d", {
            w: pcb3d.info.widthMm,
            d: pcb3d.info.depthMm,
            h: pcb3d.info.heightMm,
          }),
        });
      }
      resetAndCollapse();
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
    if (importTab !== null) refreshImportModal();
  });

  setImportTab(null);
  return { collapse: resetAndCollapse };
}
