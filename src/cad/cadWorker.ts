/**
 * Web Worker owning the Manifold 3D WASM instance and the latest built solids.
 * Keeps CSG off the main thread, transfers flat mesh buffers zero-copy,
 * and reuses cached Manifold solids for binary STL exports without rebuilding.
 */
import ManifoldModule, { type Manifold } from "manifold-3d";
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url";
import { CadError, type CadErrorCode } from "./errors";
import { buildButtonsExport, buildLidButtonsPreview } from "./enclosure/enclosureButtons";
import { buildDinClip } from "./enclosure/dinClip";
import { buildEnclosure } from "./enclosure/buildEnclosure";
import { buildFeetExport, buildFeetPreview } from "./enclosure/box/boxMounts";
import { buildHingePinExport, buildLid, buildLidLipExport } from "./enclosure/enclosureLid";
import {
  buildLidScreenFramesPreview,
  buildScreenFramesExport,
  buildWallScreenFramesPreview,
} from "./enclosure/screenClamp";
import { hasLid } from "./enclosure/enclosureMetrics";
import { isSplitSnapLid } from "./enclosure/enclosureElements";
import { manifoldToBinaryStl, manifoldToMeshData, setManifold, safeDelete } from "./enclosure/manifoldPrimitives";
import type { EnclosureModel } from "./enclosure/enclosureTypes";
import { build3mfArchive, type Export3mfPart } from "./enclosure/export3mf";
import { ensureTtfFontLoaded, isTtfFontLoaded, setTtfFontLoader } from "./enclosure/ttfFont";
import { createFetchFontLoader } from "../fontLoader";

setTtfFontLoader(createFetchFontLoader());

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
const cachedSolids = new Map<StlExportPart, Manifold>();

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
  const solids = Array.from(cachedSolids.values());
  currentModel = null;
  cachedSolids.clear();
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

function getOrBuildLazySolid(part: StlExportPart, build: (model: EnclosureModel) => Manifold | null): Manifold | null {
  let solid = cachedSolids.get(part) ?? null;
  if (!solid && currentModel) {
    solid = build(currentModel);
    if (solid) cachedSolids.set(part, solid);
  }
  return solid;
}

const LAZY_BUILDERS: Partial<Record<StlExportPart, (model: EnclosureModel) => Manifold | null>> = {
  buttons: (model) => (hasLid(model) ? (buildButtonsExport(model)?.solid ?? null) : null),
  feet: (model) => buildFeetExport(model)?.solid ?? null,
  screenFrames: (model) => buildScreenFramesExport(model)?.solid ?? null,
};

function resolveExportSolid(part: StlExportPart): Manifold | null {
  const lazy = LAZY_BUILDERS[part];
  return lazy ? getOrBuildLazySolid(part, lazy) : (cachedSolids.get(part) ?? null);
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
      const lidThickness = msg.model.lidThickness ?? msg.lidThickness;
      const lidRes = buildLid(msg.model, { thickness: lidThickness, lipHeight: 2 });
      lidSolid = lidRes.solid;
      totalVol += lidRes.volume;
      lid = manifoldToMeshData(lidSolid);

      if (isSplitSnapLid(msg.model)) {
        const lipRes = buildLidLipExport(msg.model, { thickness: lidThickness, lipHeight: 2 });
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
    const builtSolids: [StlExportPart, Manifold | null][] = [
      ["box", boxSolid],
      ["lid", lidSolid],
      ["lidLip", lidLipSolid],
      ["din", dinSolid],
      ["hingePin", hingePinSolid],
    ];
    for (const [part, solid] of builtSolids) {
      if (solid) cachedSolids.set(part, solid);
    }
    boxSolid = null;
    lidSolid = null;
    lidLipSolid = null;
    dinSolid = null;
    hingePinSolid = null;
  } finally {
    safeDelete(boxSolid, lidSolid, lidLipSolid, dinSolid, buttonsPreviewSolid, feetPreviewSolid, hingePinSolid);
  }
}

const EXPORT_3MF_PARTS: { part: StlExportPart; name: string; color: "boxColor" | "lidColor" }[] = [
  { part: "box", name: "Enclosure", color: "boxColor" },
  { part: "lid", name: "Lid", color: "lidColor" },
  { part: "lidLip", name: "Lid Lip", color: "lidColor" },
  { part: "din", name: "35mm DIN Clip", color: "boxColor" },
  { part: "buttons", name: "Push-Buttons", color: "lidColor" },
  { part: "feet", name: "Snap-in Feet", color: "boxColor" },
  { part: "hingePin", name: "Hinge Pins", color: "boxColor" },
  { part: "screenFrames", name: "Screen Clamp Frames", color: "boxColor" },
];

function handleExport3mfMessage(msg: Extract<CadWorkerRequest, { type: "export3mf" }>): void {
  const parts: Export3mfPart[] = [];
  for (const spec of EXPORT_3MF_PARTS) {
    const solid = resolveExportSolid(spec.part);
    if (solid) parts.push({ name: spec.name, solid, colorHex: msg[spec.color] });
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
