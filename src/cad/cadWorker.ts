/**
 * Web Worker owning the Manifold 3D WASM instance and the latest built solids.
 * Keeps CSG off the main thread, transfers flat mesh buffers zero-copy,
 * and reuses cached Manifold solids for binary STL exports without rebuilding.
 */
import ManifoldModule, { type Manifold } from "manifold-3d";
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url";
import { CadError, type CadErrorCode } from "./errors";
import {
  buildButtonsExport,
  buildDinClip,
  buildEnclosure,
  buildFeetExport,
  buildFeetPreview,
  buildHingePinExport,
  buildLid,
  buildLidButtonsPreview,
  buildLidLipExport,
  buildLidScreenFramesPreview,
  buildScreenFramesExport,
  buildWallScreenFramesPreview,
  hasLid,
  isSplitSnapLid,
  manifoldToBinaryStl,
  manifoldToMeshData,
  setManifold,
  type EnclosureModel,
} from "./enclosure/enclosure";
import { build3mfArchive, type Export3mfPart } from "./enclosure/export3mf";
import { safeDelete } from "./enclosure/manifoldPrimitives";
import { ensureTtfFontLoaded, isTtfFontLoaded } from "./enclosure/ttfFont";

export interface MeshTransfer {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
}

export type StlExportPart = "box" | "lid" | "lidLip" | "din" | "buttons" | "feet" | "hingePin" | "screenFrames";

export type CadWorkerRequest =
  | { type: "init" }
  | { type: "build"; reqId: number; model: EnclosureModel; lidThickness: number }
  | { type: "clear" }
  | { type: "exportStl"; reqId: number; part: StlExportPart }
  | { type: "export3mf"; reqId: number; boxColor: number; lidColor: number };

export type CadWorkerResponse =
  | { type: "ready" }
  | {
      type: "built";
      reqId: number;
      box: MeshTransfer;
      lid: MeshTransfer | null;
      lidLip: MeshTransfer | null;
      din: MeshTransfer | null;
      buttons: MeshTransfer | null;
      feet: MeshTransfer | null;
      hingePin: MeshTransfer | null;
      screenFrames: MeshTransfer | null;
      lidScreenFrames: MeshTransfer | null;
      totalVol: number;
      elapsedMs: number;
    }
  | {
      type: "stl";
      reqId: number;
      part: StlExportPart;
      buffer: ArrayBuffer | null;
    }
  | { type: "error"; reqId?: number; code?: CadErrorCode; message: string };

let initPromise: Promise<void> | null = null;
// Live WASM solids retained for subsequent STL/3MF export requests
let currentModel: EnclosureModel | null = null;
let currentBoxSolid: Manifold | null = null;
let currentLidSolid: Manifold | null = null;
let currentLidLipSolid: Manifold | null = null;
let currentDinSolid: Manifold | null = null;
let currentButtonsSolid: Manifold | null = null;
let currentFeetSolid: Manifold | null = null;
let currentHingePinSolid: Manifold | null = null;
let currentScreenFramesSolid: Manifold | null = null;

/** Lazily loads and initializes the Manifold WASM module once per worker lifecycle. */
function ensureManifold(): Promise<void> {
  if (!initPromise) {
    initPromise = ManifoldModule({ locateFile: () => manifoldWasmUrl })
      .then((wasm) => {
        wasm.setup();
        setManifold(wasm);
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

/** Releases all cached WASM solids to prevent linear-memory leaks across rebuilds. */
function clearSolids() {
  const solids = [
    currentBoxSolid,
    currentLidSolid,
    currentLidLipSolid,
    currentDinSolid,
    currentButtonsSolid,
    currentFeetSolid,
    currentHingePinSolid,
    currentScreenFramesSolid,
  ];
  currentModel = null;
  currentBoxSolid = null;
  currentLidSolid = null;
  currentLidLipSolid = null;
  currentDinSolid = null;
  currentButtonsSolid = null;
  currentFeetSolid = null;
  currentHingePinSolid = null;
  currentScreenFramesSolid = null;
  safeDelete(...solids);
}

/** Collects underlying ArrayBuffers so mesh data is transferred zero-copy to the main thread. */
function pushMeshBuffers(m: MeshTransfer | null, out: Transferable[]) {
  if (!m) return;
  out.push(m.vertices.buffer, m.normals.buffer, m.triangles.buffer);
}

// Minimal worker global typing to avoid adding the "webworker" lib to the DOM tsconfig
interface WorkerScope {
  onmessage: ((ev: MessageEvent<CadWorkerRequest>) => void) | null;
  postMessage(message: CadWorkerResponse, transfer?: Transferable[]): void;
}
const workerSelf = self as unknown as WorkerScope;

async function loadMissingFonts(model: EnclosureModel): Promise<void> {
  const neededFonts = new Set<string>();
  for (const f of model.features ?? []) {
    if (f.kind === "text" && f.font && !isTtfFontLoaded(f.font)) neededFonts.add(f.font);
  }
  if (neededFonts.size > 0) {
    await Promise.all(Array.from(neededFonts, (font) => ensureTtfFontLoaded(font as never)));
  }
}

function ensureLazyButtonsSolid(): Manifold | null {
  if (!currentButtonsSolid && currentModel && hasLid(currentModel)) {
    currentButtonsSolid = buildButtonsExport(currentModel)?.solid ?? null;
  }
  return currentButtonsSolid;
}

function ensureLazyFeetSolid(): Manifold | null {
  if (!currentFeetSolid && currentModel) {
    currentFeetSolid = buildFeetExport(currentModel)?.solid ?? null;
  }
  return currentFeetSolid;
}

function ensureLazyScreenFramesSolid(): Manifold | null {
  if (!currentScreenFramesSolid && currentModel) {
    currentScreenFramesSolid = buildScreenFramesExport(currentModel)?.solid ?? null;
  }
  return currentScreenFramesSolid;
}

function resolveExportSolid(part: string): Manifold | null {
  const map: Record<string, () => Manifold | null> = {
    box: () => currentBoxSolid,
    lid: () => currentLidSolid,
    lidLip: () => currentLidLipSolid,
    buttons: ensureLazyButtonsSolid,
    feet: ensureLazyFeetSolid,
    hingePin: () => currentHingePinSolid,
    screenFrames: ensureLazyScreenFramesSolid,
    din: () => currentDinSolid,
  };
  return (map[part] ?? (() => currentDinSolid))();
}

function buildOptionalScreenFramesPreview(model: EnclosureModel): {
  mesh: MeshTransfer | null;
  lidMesh: MeshTransfer | null;
  volume: number;
} {
  const wallPrev = buildWallScreenFramesPreview(model);
  const lidPrev = buildLidScreenFramesPreview(model);
  try {
    return {
      mesh: wallPrev ? manifoldToMeshData(wallPrev.solid) : null,
      lidMesh: lidPrev ? manifoldToMeshData(lidPrev.solid) : null,
      volume: (wallPrev?.volume ?? 0) + (lidPrev?.volume ?? 0),
    };
  } finally {
    safeDelete(wallPrev?.solid, lidPrev?.solid);
  }
}

async function handleBuildMessage(msg: Extract<CadWorkerRequest, { type: "build" }>): Promise<void> {
  clearSolids();
  await loadMissingFonts(msg.model);
  const t0 = performance.now();
  let boxSolid: Manifold | null = null;
  let lidSolid: Manifold | null = null;
  let lidLipSolid: Manifold | null = null;
  let dinSolid: Manifold | null = null;
  let buttonsPreviewSolid: Manifold | null = null;
  let feetPreviewSolid: Manifold | null = null;
  let hingePinSolid: Manifold | null = null;
  try {
    const boxRes = buildEnclosure(msg.model);
    boxSolid = boxRes.solid;
    const box = manifoldToMeshData(boxSolid);
    let lid: MeshTransfer | null = null;
    let lidLip: MeshTransfer | null = null;
    let din: MeshTransfer | null = null;
    let buttons: MeshTransfer | null = null;
    let feet: MeshTransfer | null = null;
    let hingePin: MeshTransfer | null = null;
    let totalVol = boxRes.volume;

    if (hasLid(msg.model)) {
      const lidRes = buildLid(msg.model, { thickness: msg.model.lidThickness ?? msg.lidThickness, lipHeight: 2 });
      lidSolid = lidRes.solid;
      totalVol += lidRes.volume;
      lid = manifoldToMeshData(lidSolid);

      if (isSplitSnapLid(msg.model)) {
        const lipRes = buildLidLipExport(msg.model, { thickness: msg.lidThickness, lipHeight: 2 });
        lidLipSolid = lipRes.solid;
        totalVol += lipRes.volume;
        lidLip = manifoldToMeshData(lidLipSolid);
      }
      const hingePinRes = buildHingePinExport(msg.model);
      if (hingePinRes) {
        hingePinSolid = hingePinRes.solid;
        totalVol += hingePinRes.volume;
        hingePin = manifoldToMeshData(hingePinSolid);
      }
      const previewRes = buildLidButtonsPreview(msg.model);
      if (previewRes) {
        buttonsPreviewSolid = previewRes.solid;
        totalVol += previewRes.volume;
        buttons = manifoldToMeshData(buttonsPreviewSolid);
        safeDelete(buttonsPreviewSolid);
        buttonsPreviewSolid = null;
      }
    }

    if (msg.model.dinRailClip) {
      const dinRes = buildDinClip({ railSize: msg.model.dinRailSize, clipWidth: msg.model.dinClipWidth });
      dinSolid = dinRes.solid;
      totalVol += dinRes.volume;
      din = manifoldToMeshData(dinRes.solid);
    }

    const feetPreviewRes = buildFeetPreview(msg.model);
    if (feetPreviewRes) {
      feetPreviewSolid = feetPreviewRes.solid;
      totalVol += feetPreviewRes.volume;
      feet = manifoldToMeshData(feetPreviewSolid);
      safeDelete(feetPreviewSolid);
      feetPreviewSolid = null;
    }

    const screenFramesRes = buildOptionalScreenFramesPreview(msg.model);
    const screenFrames = screenFramesRes.mesh;
    const lidScreenFrames = screenFramesRes.lidMesh;
    totalVol += screenFramesRes.volume;

    const elapsedMs = performance.now() - t0;
    const transfer: Transferable[] = [];
    for (const m of [box, lid, lidLip, din, buttons, feet, hingePin, screenFrames, lidScreenFrames]) {
      pushMeshBuffers(m, transfer);
    }
    workerSelf.postMessage(
      {
        type: "built",
        reqId: msg.reqId,
        box,
        lid,
        lidLip,
        din,
        buttons,
        feet,
        hingePin,
        screenFrames,
        lidScreenFrames,
        totalVol,
        elapsedMs,
      },
      transfer,
    );
    currentModel = msg.model;
    currentBoxSolid = boxSolid;
    currentLidSolid = lidSolid;
    currentLidLipSolid = lidLipSolid;
    currentDinSolid = dinSolid;
    currentHingePinSolid = hingePinSolid;
    boxSolid = null;
    lidSolid = null;
    lidLipSolid = null;
    dinSolid = null;
    hingePinSolid = null;
  } finally {
    safeDelete(boxSolid, lidSolid, lidLipSolid, dinSolid, buttonsPreviewSolid, feetPreviewSolid, hingePinSolid);
  }
}

function handleExport3mfMessage(msg: Extract<CadWorkerRequest, { type: "export3mf" }>): void {
  const buttonsSolid = ensureLazyButtonsSolid();
  const feetSolid = ensureLazyFeetSolid();
  const screenFramesSolid = ensureLazyScreenFramesSolid();
  const parts: Export3mfPart[] = [];
  if (currentBoxSolid) parts.push({ name: "Enclosure", solid: currentBoxSolid, colorHex: msg.boxColor });
  if (currentLidSolid) parts.push({ name: "Lid", solid: currentLidSolid, colorHex: msg.lidColor });
  if (currentLidLipSolid) parts.push({ name: "Lid Lip", solid: currentLidLipSolid, colorHex: msg.lidColor });
  if (currentDinSolid) parts.push({ name: "35mm DIN Clip", solid: currentDinSolid, colorHex: msg.boxColor });
  if (buttonsSolid) parts.push({ name: "Push-Buttons", solid: buttonsSolid, colorHex: msg.lidColor });
  if (feetSolid) parts.push({ name: "Snap-in Feet", solid: feetSolid, colorHex: msg.boxColor });
  if (currentHingePinSolid) parts.push({ name: "Hinge Pins", solid: currentHingePinSolid, colorHex: msg.boxColor });
  if (screenFramesSolid) {
    parts.push({ name: "Screen Clamp Frames", solid: screenFramesSolid, colorHex: msg.boxColor });
  }
  if (parts.length === 0) {
    workerSelf.postMessage({ type: "stl", reqId: msg.reqId, part: "box", buffer: null });
    return;
  }
  const buffer = build3mfArchive(parts);
  workerSelf.postMessage({ type: "stl", reqId: msg.reqId, part: "box", buffer }, [buffer]);
}

workerSelf.onmessage = async (ev: MessageEvent<CadWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === "init") {
      await ensureManifold();
      workerSelf.postMessage({ type: "ready" });
      return;
    }
    if (msg.type === "clear") {
      clearSolids();
      return;
    }
    await ensureManifold();
    if (msg.type === "build") return await handleBuildMessage(msg);
    if (msg.type === "export3mf") return handleExport3mfMessage(msg);

    if (msg.type === "exportStl") {
      const solid = resolveExportSolid(msg.part);
      if (!solid) {
        workerSelf.postMessage({ type: "stl", reqId: msg.reqId, part: msg.part, buffer: null });
        return;
      }
      const buffer = manifoldToBinaryStl(solid);
      workerSelf.postMessage({ type: "stl", reqId: msg.reqId, part: msg.part, buffer }, [buffer]);
    }
  } catch (err) {
    const reqId = "reqId" in msg ? msg.reqId : undefined;
    workerSelf.postMessage({
      type: "error",
      reqId,
      code: err instanceof CadError ? err.code : undefined,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
