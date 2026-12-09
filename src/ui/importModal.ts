import type * as THREE from "three";
import { parseEasyEdaJson } from "../cad/easyeda";
import { parseEagleBrd } from "../cad/eagle";
import { parseKicadPcb } from "../cad/kicad";
import type { ObjBoundsInfo } from "../cad/easyedaObj";
import type { PcbSpec } from "../cad/pcbLayout";
import type { SavedPcb3dSource } from "../cad/project";
import { localizeError, onLangChange, t } from "./i18n";
import { createPhotoImportEditor } from "./photoImportEditor";
import { parseAndBuildPcb3d } from "./sceneHelpers";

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
  const tabPaneCircuits = document.getElementById("tab-pane-circuits")!;
  const importOptionsSection = document.getElementById("import-options-section")!;
  const importPillBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#import-pills [data-import]"));
  const importPanePcb = document.getElementById("import-pane-pcb")!;
  const importPanePhoto = document.getElementById("import-pane-photo")!;
  const slotPcb = document.getElementById("slot-pcb")!;
  const slotObj = document.getElementById("slot-obj")!;
  const slotPcbFileEl = document.getElementById("slot-pcb-file")!;
  const slotObjFileEl = document.getElementById("slot-obj-file")!;
  const pcbInput = document.getElementById("pcb-input") as HTMLInputElement;
  const objInput = document.getElementById("obj-input") as HTMLInputElement;
  const slotPhoto = document.getElementById("slot-photo")!;
  const slotPhotoFileEl = document.getElementById("slot-photo-file")!;
  const runImportBtn = document.getElementById("run-import") as HTMLButtonElement;
  const importAppendInput = document.getElementById("import-append") as HTMLInputElement;
  const importErrorEl = document.getElementById("import-error")!;

  let importTab: ImportType | null = null;
  let pendingPcbFile: File | null = null;
  let pendingObjFile: File | null = null;

  const isRunDisabled = () =>
    importTab === null ? true : importTab === "pcb" ? !pendingPcbFile && !pendingObjFile : !photoEditor.hasPhoto();

  const refreshImportModal = () => {
    slotPcb.classList.toggle("loaded", Boolean(pendingPcbFile));
    slotPcbFileEl.textContent = pendingPcbFile ? `✓ ${pendingPcbFile.name}` : "";
    slotObj.classList.toggle("loaded", Boolean(pendingObjFile));
    slotObjFileEl.textContent = pendingObjFile ? `✓ ${pendingObjFile.name}` : "";
    slotPhoto.classList.toggle("loaded", photoEditor.hasPhoto());
    slotPhotoFileEl.textContent = photoEditor.getStatusText();
    runImportBtn.disabled = isRunDisabled();
    importErrorEl.style.display = "none";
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
    pendingPcbFile = null;
    pendingObjFile = null;
    photoEditor.reset();
    pcbInput.value = "";
    objInput.value = "";
    refreshImportModal();
    setImportTab(null);
  };

  slotPcb.addEventListener("click", () => pcbInput.click());
  slotObj.addEventListener("click", () => objInput.click());
  for (const btn of importPillBtns) {
    btn.addEventListener("click", () => {
      const target: ImportType = btn.dataset.import === "photo" ? "photo" : "pcb";
      setImportTab(importTab === target ? null : target);
    });
  }

  window.addEventListener("paste", (e) => {
    if (!tabPaneCircuits.classList.contains("active")) return;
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
      pendingPcbFile = pcbInput.files[0];
      refreshImportModal();
    }
  });
  objInput.addEventListener("change", () => {
    if (objInput.files?.[0]) {
      pendingObjFile = objInput.files[0];
      refreshImportModal();
    }
  });

  tabPaneCircuits.addEventListener("dragover", (e) => e.preventDefault());
  tabPaneCircuits.addEventListener("drop", (e) => {
    e.preventDefault();
    let sawPcbFile = false;
    for (const file of Array.from(e.dataTransfer?.files ?? [])) {
      const lower = file.name.toLowerCase();
      if (file.type.startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
        photoEditor.loadFile(file);
        return;
      }
      if (lower.endsWith(".json") || lower.endsWith(".brd") || lower.endsWith(".kicad_pcb")) {
        pendingPcbFile = file;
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

      const isEagleBoard = pendingPcbFile?.name.toLowerCase().endsWith(".brd") ?? false;
      const isKicadBoard = pendingPcbFile?.name.toLowerCase().endsWith(".kicad_pcb") ?? false;
      const parsedPcb = pendingPcbFile
        ? isEagleBoard
          ? parseEagleBrd(await pendingPcbFile.text())
          : isKicadBoard
            ? parseKicadPcb(await pendingPcbFile.text())
            : parseEasyEdaJson(JSON.parse(await pendingPcbFile.text()) as unknown)
        : null;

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
            ports: parsedPcb.usbPorts,
          },
          pcb3d,
          statusText: t("import.statusPcb", { posts: parsedPcb.holes.length, ports: parsedPcb.usbPorts.length }),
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
