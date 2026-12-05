import type * as THREE from "three";
import { parseEasyEdaJson } from "../cad/easyeda";
import { parseEagleBrd } from "../cad/eagle";
import { parseKicadPcb } from "../cad/kicad";
import type { ObjBoundsInfo } from "../cad/easyedaObj";
import type { PcbSpec } from "../cad/pcbLayout";
import {
  buildPcbFromPhoto,
  imagePointToCropUV,
  normalizeCrop,
  type PhotoCrop,
  type PhotoHoleClick,
} from "../cad/photoPcb";
import type { SavedPcb3dSource } from "../cad/project";
import { localizeError, onLangChange, t } from "./i18n";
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
  const photoInput = document.getElementById("photo-input") as HTMLInputElement;
  const photoEditorEl = document.getElementById("photo-editor")!;
  const photoToolBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#photo-tool-bar .seg-btn"));
  const photoHoleDiamSel = document.getElementById("photo-hole-diam") as HTMLInputElement;
  const photoClearHolesBtn = document.getElementById("photo-clear-holes") as HTMLButtonElement;
  const photoCanvas = document.getElementById("photo-canvas") as HTMLCanvasElement;
  const photoHintEl = document.getElementById("photo-hint")!;
  const photoNameInput = document.getElementById("photo-name") as HTMLInputElement;
  const photoWInput = document.getElementById("photo-w") as HTMLInputElement;
  const photoDInput = document.getElementById("photo-d") as HTMLInputElement;
  const photoHInput = document.getElementById("photo-h") as HTMLInputElement;
  const runImportBtn = document.getElementById("run-import") as HTMLButtonElement;
  const importAppendInput = document.getElementById("import-append") as HTMLInputElement;
  const importErrorEl = document.getElementById("import-error")!;

  let importTab: ImportType | null = null;
  let pendingPcbFile: File | null = null;
  let pendingObjFile: File | null = null;
  let photoImg: HTMLImageElement | null = null;
  let photoFileName = "";
  let photoTool: "crop" | "hole" = "crop";
  let photoCrop: PhotoCrop = { x: 0, y: 0, w: 1, h: 1 };
  let photoHoles: PhotoHoleClick[] = [];
  let photoCropDragStart: { u: number; v: number } | null = null;

  const refreshImportModal = () => {
    slotPcb.classList.toggle("loaded", Boolean(pendingPcbFile));
    slotPcbFileEl.textContent = pendingPcbFile ? `✓ ${pendingPcbFile.name}` : "";
    slotObj.classList.toggle("loaded", Boolean(pendingObjFile));
    slotObjFileEl.textContent = pendingObjFile ? `✓ ${pendingObjFile.name}` : "";
    slotPhoto.classList.toggle("loaded", Boolean(photoImg));
    slotPhotoFileEl.textContent = photoImg
      ? t("import.photoLoaded", { name: photoFileName, count: photoHoles.length })
      : "";
    runImportBtn.disabled =
      importTab === null ? true : importTab === "pcb" ? !pendingPcbFile && !pendingObjFile : !photoImg;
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

  const setPhotoTool = (tool: "crop" | "hole") => {
    photoTool = tool;
    for (const b of photoToolBtns) b.classList.toggle("selected", b.dataset.tool === tool);
    photoHintEl.textContent =
      tool === "crop" ? t("import.cropHint") : t("import.holeHint", { count: photoHoles.length });
  };

  const drawPhotoCanvas = () => {
    if (!photoImg) return;
    const maxW = 256;
    const maxH = 180;
    const scale = Math.min(maxW / photoImg.naturalWidth, maxH / photoImg.naturalHeight, 1);
    const cw = Math.max(1, Math.round(photoImg.naturalWidth * scale));
    const ch = Math.max(1, Math.round(photoImg.naturalHeight * scale));
    if (photoCanvas.width !== cw || photoCanvas.height !== ch) {
      photoCanvas.width = cw;
      photoCanvas.height = ch;
    }
    const ctx = photoCanvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(photoImg, 0, 0, cw, ch);

    const rx = photoCrop.x * cw;
    const ry = photoCrop.y * ch;
    const rw = photoCrop.w * cw;
    const rh = photoCrop.h * ch;

    ctx.fillStyle = "rgba(15, 23, 42, 0.52)";
    ctx.fillRect(0, 0, cw, ry);
    ctx.fillRect(0, ry + rh, cw, ch - (ry + rh));
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, cw - (rx + rw), rh);

    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));

    const drawPill = (text: string, cx: number, cy: number, bg = "rgba(15, 23, 42, 0.88)") => {
      ctx.font = "600 11px system-ui, sans-serif";
      const padX = 6;
      const tw = ctx.measureText(text).width;
      const bw = tw + padX * 2;
      const bh = 18;
      const bx = Math.max(2, Math.min(cw - bw - 2, cx - bw / 2));
      const by = Math.max(2, Math.min(ch - bh - 2, cy - bh / 2));
      ctx.fillStyle = bg;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = "#60a5fa";
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
    };

    const wVal = photoWInput.value || "?";
    const dVal = photoDInput.value || "?";
    const hVal = photoHInput.value || "?";
    drawPill(`↔ L ${wVal} mm`, rx + rw / 2, ry + rh - 11);
    drawPill(`↕ P ${dVal} mm`, rx + rw - 38, ry + rh / 2);
    drawPill(`▲ H ${hVal} mm`, rx + 40, ry + 11, "rgba(30, 58, 138, 0.9)");

    const wMm = Math.max(5, Number(photoWInput.value) || 20);
    const pxPerMm = rw / wMm;
    for (const h of photoHoles) {
      const hx = rx + h.u * rw;
      const hy = ry + h.v * rh;
      const rad = Math.max(4, ((h.diameter ?? 3.2) / 2) * pxPerMm);
      ctx.beginPath();
      ctx.arc(hx, hy, rad, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(34, 197, 94, 0.35)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#22c55e";
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx - 4, hy);
      ctx.lineTo(hx + 4, hy);
      ctx.moveTo(hx, hy - 4);
      ctx.lineTo(hx, hy + 4);
      ctx.stroke();
    }
  };

  const loadPhotoFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        photoImg = img;
        photoFileName = file.name || "capture.png";
        photoCrop = { x: 0, y: 0, w: 1, h: 1 };
        photoHoles = [];
        const cleanName = photoFileName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
        if (cleanName && cleanName !== "image") photoNameInput.value = cleanName.slice(0, 28);
        setImportTab("photo");
        setPhotoTool("crop");
        photoEditorEl.style.display = "flex";
        drawPhotoCanvas();
        refreshImportModal();
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const buildCroppedPhotoDataUrl = (): string => {
    if (!photoImg) return "";
    const sx = Math.round(photoCrop.x * photoImg.naturalWidth);
    const sy = Math.round(photoCrop.y * photoImg.naturalHeight);
    const sw = Math.max(1, Math.round(photoCrop.w * photoImg.naturalWidth));
    const sh = Math.max(1, Math.round(photoCrop.h * photoImg.naturalHeight));
    const maxSide = 512;
    const ratio = Math.min(maxSide / sw, maxSide / sh, 1);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(sw * ratio));
    out.height = Math.max(1, Math.round(sh * ratio));
    const ctx = out.getContext("2d");
    ctx?.drawImage(photoImg, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out.toDataURL("image/jpeg", 0.85);
  };

  const resetAndCollapse = () => {
    pendingPcbFile = null;
    pendingObjFile = null;
    photoImg = null;
    photoFileName = "";
    photoHoles = [];
    photoCrop = { x: 0, y: 0, w: 1, h: 1 };
    photoNameInput.value = "Breakout";
    photoCanvas.getContext("2d")?.clearRect(0, 0, photoCanvas.width, photoCanvas.height);
    photoEditorEl.style.display = "none";
    pcbInput.value = "";
    objInput.value = "";
    photoInput.value = "";
    refreshImportModal();
    setImportTab(null);
  };

  slotPcb.addEventListener("click", () => pcbInput.click());
  slotObj.addEventListener("click", () => objInput.click());
  slotPhoto.addEventListener("click", () => photoInput.click());
  for (const btn of importPillBtns) {
    btn.addEventListener("click", () => {
      const target: ImportType = btn.dataset.import === "photo" ? "photo" : "pcb";
      setImportTab(importTab === target ? null : target);
    });
  }
  for (const btn of photoToolBtns) {
    btn.addEventListener("click", () => setPhotoTool(btn.dataset.tool === "hole" ? "hole" : "crop"));
  }
  photoClearHolesBtn.addEventListener("click", () => {
    photoHoles = [];
    drawPhotoCanvas();
    setPhotoTool(photoTool);
    refreshImportModal();
  });
  photoInput.addEventListener("change", () => {
    if (photoInput.files?.[0]) loadPhotoFile(photoInput.files[0]);
  });
  for (const inp of [photoWInput, photoDInput, photoHInput]) {
    inp.addEventListener("input", drawPhotoCanvas);
  }
  photoHoleDiamSel.addEventListener("input", () => {
    const d = Number(photoHoleDiamSel.value);
    if (photoHoles.length > 0 && d >= 1 && d <= 10) {
      photoHoles[photoHoles.length - 1].diameter = d;
      drawPhotoCanvas();
    }
  });

  const photoCanvasUV = (e: MouseEvent): { u: number; v: number } => {
    const rect = photoCanvas.getBoundingClientRect();
    return {
      u: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      v: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  photoCanvas.addEventListener("pointerdown", (e) => {
    if (!photoImg) return;
    const pt = photoCanvasUV(e);
    if (photoTool === "crop") {
      photoCropDragStart = pt;
      photoCanvas.setPointerCapture(e.pointerId);
    } else {
      const inside = imagePointToCropUV(pt.u, pt.v, photoCrop);
      if (!inside) return;
      const nearIdx = photoHoles.findIndex((h) => {
        const dx = (h.u - inside.u) * photoCrop.w * photoCanvas.width;
        const dy = (h.v - inside.v) * photoCrop.h * photoCanvas.height;
        return Math.hypot(dx, dy) < 11;
      });
      if (nearIdx >= 0) photoHoles.splice(nearIdx, 1);
      else photoHoles.push({ u: inside.u, v: inside.v, diameter: Number(photoHoleDiamSel.value) || 3.2 });
      drawPhotoCanvas();
      setPhotoTool("hole");
      refreshImportModal();
    }
  });

  photoCanvas.addEventListener("pointermove", (e) => {
    if (!photoCropDragStart || photoTool !== "crop") return;
    const pt = photoCanvasUV(e);
    photoCrop = normalizeCrop(photoCropDragStart.u, photoCropDragStart.v, pt.u, pt.v);
    drawPhotoCanvas();
  });

  photoCanvas.addEventListener("pointerup", () => {
    if (!photoCropDragStart) return;
    photoCropDragStart = null;
    if (photoCrop.w > 0.08 && photoCrop.h > 0.08) setPhotoTool("hole");
  });

  window.addEventListener("paste", (e) => {
    if (!tabPaneCircuits.classList.contains("active")) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName.toLowerCase();
    if (target?.isContentEditable || tag === "input" || tag === "textarea") return;
    for (const item of Array.from(e.clipboardData?.items ?? [])) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          loadPhotoFile(file);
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
        loadPhotoFile(file);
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
        if (!photoImg) throw new Error(t("import.noPhotoErr"));
        const newId = cb.nextPcbId("photo");
        const photoSpec = buildPcbFromPhoto({
          id: newId,
          name: photoNameInput.value.trim() || "Breakout",
          width: Number(photoWInput.value),
          depth: Number(photoDInput.value),
          height: Number(photoHInput.value),
          holes: photoHoles,
          photoDataUrl: buildCroppedPhotoDataUrl(),
        });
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
      runImportBtn.disabled =
        importTab === null ? true : importTab === "pcb" ? !pendingPcbFile && !pendingObjFile : !photoImg;
    }
  });

  onLangChange(() => {
    if (photoImg) setPhotoTool(photoTool);
    if (importTab !== null) refreshImportModal();
  });

  setImportTab(null);
  return { collapse: resetAndCollapse };
}
