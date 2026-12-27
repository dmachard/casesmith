import type { PcbSpec } from "../../cad/pcb/pcbLayout";
import {
  buildPcbFromPhoto,
  imagePointToCropUV,
  normalizeCrop,
  type PhotoCrop,
  type PhotoHoleClick,
} from "../../cad/importers/photoPcb";
import { byId, onClickAll, queryAll } from "../dom";
import { t } from "../i18n";

export interface PhotoImportEditor {
  hasPhoto: () => boolean;
  getStatusText: () => string;
  loadFile: (file: File) => void;
  buildSpec: (id: string) => PcbSpec;
  reset: () => void;
  refreshLocale: () => void;
}

export interface PhotoImportEditorCallbacks {
  onPhotoLoaded: () => void;
  onStateChange: () => void;
}

function drawCanvasPill(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  text: string,
  cx: number,
  cy: number,
  bg = "rgba(15, 23, 42, 0.88)",
): void {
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
}

/**
 * Interactive canvas editor for calibrated PCB breakout photos (crop rectangle + mounting-hole clicks).
 */
export function createPhotoImportEditor(cb: PhotoImportEditorCallbacks): PhotoImportEditor {
  const slotPhoto = byId("slot-photo");
  const photoInput = byId<HTMLInputElement>("photo-input");
  const photoEditorEl = byId("photo-editor");
  const photoToolBtns = queryAll<HTMLButtonElement>("#photo-tool-bar .seg-btn");
  const photoHoleDiamSel = byId<HTMLInputElement>("photo-hole-diam");
  const photoClearHolesBtn = byId<HTMLButtonElement>("photo-clear-holes");
  const photoCanvas = byId<HTMLCanvasElement>("photo-canvas");
  const photoHintEl = byId("photo-hint");
  const photoNameInput = byId<HTMLInputElement>("photo-name");
  const photoWInput = byId<HTMLInputElement>("photo-w");
  const photoDInput = byId<HTMLInputElement>("photo-d");
  const photoHInput = byId<HTMLInputElement>("photo-h");

  let photoImg: HTMLImageElement | null = null;
  let photoFileName = "";
  let photoTool: "crop" | "hole" = "crop";
  let photoCrop: PhotoCrop = { x: 0, y: 0, w: 1, h: 1 };
  let photoHoles: PhotoHoleClick[] = [];
  let photoCropDragStart: { u: number; v: number } | null = null;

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

    const wVal = photoWInput.value || "?";
    const dVal = photoDInput.value || "?";
    const hVal = photoHInput.value || "?";
    drawCanvasPill(ctx, cw, ch, t("import.pillWidth", { val: wVal }), rx + rw / 2, ry + rh - 11);
    drawCanvasPill(ctx, cw, ch, t("import.pillDepth", { val: dVal }), rx + rw - 38, ry + rh / 2);
    drawCanvasPill(ctx, cw, ch, t("import.pillHeight", { val: hVal }), rx + 40, ry + 11, "rgba(30, 58, 138, 0.9)");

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

  const MAX_PHOTO_FILE_BYTES = 25 * 1024 * 1024;
  const loadFile = (file: File) => {
    if (file.size > MAX_PHOTO_FILE_BYTES) {
      const importErrorEl = document.getElementById("import-error");
      if (importErrorEl) {
        importErrorEl.textContent = t("err.projectTooLarge");
        importErrorEl.style.display = "block";
      }
      return;
    }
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
        cb.onPhotoLoaded();
        setPhotoTool("crop");
        photoEditorEl.style.display = "flex";
        drawPhotoCanvas();
        cb.onStateChange();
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

  const photoCanvasUV = (e: MouseEvent): { u: number; v: number } => {
    const rect = photoCanvas.getBoundingClientRect();
    return {
      u: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      v: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  slotPhoto.addEventListener("click", () => photoInput.click());
  onClickAll(photoToolBtns, (btn) => setPhotoTool(btn.dataset.tool === "hole" ? "hole" : "crop"));
  photoClearHolesBtn.addEventListener("click", () => {
    photoHoles = [];
    drawPhotoCanvas();
    setPhotoTool(photoTool);
    cb.onStateChange();
  });
  photoInput.addEventListener("change", () => {
    if (photoInput.files?.[0]) loadFile(photoInput.files[0]);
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
      cb.onStateChange();
    }
  });

  photoCanvas.addEventListener("pointermove", (e) => {
    if (!photoCropDragStart || photoTool !== "crop") return;
    const pt = photoCanvasUV(e);
    photoCrop = normalizeCrop(photoCropDragStart.u, photoCropDragStart.v, pt.u, pt.v);
    drawPhotoCanvas();
  });

  photoCanvas.addEventListener("pointerup", () => {
    photoCropDragStart = null;
  });

  return {
    hasPhoto: () => Boolean(photoImg),
    getStatusText: () => (photoImg ? t("import.photoLoaded", { name: photoFileName, count: photoHoles.length }) : ""),
    loadFile,
    buildSpec: (id) => {
      if (!photoImg) throw new Error(t("import.noPhotoErr"));
      return buildPcbFromPhoto({
        id,
        name: photoNameInput.value.trim() || "Breakout",
        width: Number(photoWInput.value),
        depth: Number(photoDInput.value),
        height: Number(photoHInput.value),
        holes: photoHoles,
        photoDataUrl: buildCroppedPhotoDataUrl(),
      });
    },
    reset: () => {
      photoImg = null;
      photoFileName = "";
      photoHoles = [];
      photoCrop = { x: 0, y: 0, w: 1, h: 1 };
      photoNameInput.value = "Breakout";
      photoCanvas.getContext("2d")?.clearRect(0, 0, photoCanvas.width, photoCanvas.height);
      photoEditorEl.style.display = "none";
      photoInput.value = "";
    },
    refreshLocale: () => {
      if (photoImg) setPhotoTool(photoTool);
    },
  };
}
