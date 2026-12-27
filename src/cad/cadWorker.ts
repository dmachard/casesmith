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
import { ensureTtfFontLoaded, isTtfFontLoaded, isTtfTextFont, setTtfFontLoader } from "./enclosure/ttfFont";
import { computePartCacheKeys, type CacheablePart } from "./partCacheKeys";
import { createFetchFontLoader } from "../fontLoader";

setTtfFontLoader(createFetchFontLoader());

export interface MeshTransfer {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
}

export type StlExportPart = CacheablePart;

export type CadWorkerRequest =
  | { type: "init" }
  | { type: "build"; reqId: number; model: EnclosureModel; lidThickness: number; forceFullMesh?: boolean }
  | { type: "clear" }
  | { type: "exportStl"; reqId: number; part: StlExportPart }
  | { type: "export3mf"; reqId: number; boxColor: number; lidColor: number };

export type CadWorkerResponse =
  | { type: "ready" }
  | {
      type: "built";
      reqId: number;
      box: MeshTransfer | null;
      boxUnchanged?: boolean;
      lid: MeshTransfer | null;
      lidUnchanged?: boolean;
      lidLip: MeshTransfer | null;
      din: MeshTransfer | null;
      buttons: MeshTransfer | null;
      feet: MeshTransfer | null;
      hasHingePin: boolean;
      screenFrames: MeshTransfer | null;
      lidScreenFrames: MeshTransfer | null;
      totalVol: number;
      elapsedMs: number;
      failedFonts?: string[];
    }
  | {
      type: "stl";
      reqId: number;
      part: StlExportPart;
      buffer: ArrayBuffer | null;
    }
  | { type: "error"; reqId?: number; code?: CadErrorCode; message: string };

interface CachedPart {
  key: string;
  solid: Manifold;
  volume: number;
}

let initPromise: Promise<void> | null = null;
// Live WASM solids retained for incremental rebuilds and subsequent STL/3MF export requests
let currentModel: EnclosureModel | null = null;
let currentKeys: Record<StlExportPart, string> | null = null;
let lastSentKeys: Record<StlExportPart, string> | null = null;
let lastLidPreviewVol = { buttons: 0, lidScreenFrames: 0 };
const cachedParts = new Map<StlExportPart, CachedPart>();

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
  const solids = Array.from(cachedParts.values(), (entry) => entry.solid);
  currentModel = null;
  currentKeys = null;
  lastSentKeys = null;
  lastLidPreviewVol = { buttons: 0, lidScreenFrames: 0 };
  cachedParts.clear();
  safeDelete(...solids);
}

/** Evicts only solids whose input cache key changed, freeing WASM memory before rebuilding replacements. */
function evictInvalidatedParts(nextKeys: Record<StlExportPart, string>) {
  const stale: Manifold[] = [];
  for (const [part, entry] of cachedParts) {
    if (entry.key !== nextKeys[part]) {
      cachedParts.delete(part);
      stale.push(entry.solid);
    }
  }
  safeDelete(...stale);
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

async function loadMissingFonts(model: EnclosureModel): Promise<string[]> {
  const neededFonts = new Set<string>();
  for (const f of model.features ?? []) {
    if (f.kind === "text" && isTtfTextFont(f.font) && !isTtfFontLoaded(f.font)) neededFonts.add(f.font);
  }
  if (neededFonts.size === 0) return [];
  const results = await Promise.all(
    Array.from(neededFonts, async (font) => ({ font, ok: await ensureTtfFontLoaded(font as never) })),
  );
  return results.filter((r) => !r.ok).map((r) => r.font);
}

/** Writes a cached part, freeing any previous distinct WASM solid to prevent memory leaks. */
function setCachedPart(part: StlExportPart, entry: CachedPart): void {
  const prev = cachedParts.get(part);
  if (prev && prev.solid !== entry.solid) safeDelete(prev.solid);
  cachedParts.set(part, entry);
}

function getOrBuildLazySolid(part: StlExportPart, build: (model: EnclosureModel) => Manifold | null): Manifold | null {
  const cached = cachedParts.get(part);
  if (cached) return cached.solid;
  if (!currentModel) return null;
  const solid = build(currentModel);
  if (solid && currentKeys) setCachedPart(part, { key: currentKeys[part], solid, volume: 0 });
  return solid;
}

const LAZY_BUILDERS: Partial<Record<StlExportPart, (model: EnclosureModel) => Manifold | null>> = {
  buttons: (model) => (hasLid(model) ? (buildButtonsExport(model)?.solid ?? null) : null),
  feet: (model) => buildFeetExport(model)?.solid ?? null,
  screenFrames: (model) => buildScreenFramesExport(model)?.solid ?? null,
};

function resolveExportSolid(part: StlExportPart): Manifold | null {
  const lazy = LAZY_BUILDERS[part];
  return lazy ? getOrBuildLazySolid(part, lazy) : (cachedParts.get(part)?.solid ?? null);
}

function buildOptionalScreenFramesPreview(
  model: EnclosureModel,
  skipLidFrames: boolean,
): {
  mesh: MeshTransfer | null;
  lidMesh: MeshTransfer | null;
  volume: number;
  lidVolume: number;
} {
  const wallPrev = buildWallScreenFramesPreview(model);
  const lidPrev = skipLidFrames ? null : buildLidScreenFramesPreview(model);
  try {
    const lidVolume = skipLidFrames ? lastLidPreviewVol.lidScreenFrames : (lidPrev?.volume ?? 0);
    return {
      mesh: wallPrev ? manifoldToMeshData(wallPrev.solid) : null,
      lidMesh: lidPrev ? manifoldToMeshData(lidPrev.solid) : null,
      volume: (wallPrev?.volume ?? 0) + lidVolume,
      lidVolume,
    };
  } finally {
    safeDelete(wallPrev?.solid, lidPrev?.solid);
  }
}

interface StagedPart {
  part: StlExportPart;
  entry: CachedPart;
}

function getOrBuildCachedPart(
  part: StlExportPart,
  key: string,
  staged: StagedPart[],
  build: () => { solid: Manifold; volume: number } | null,
): { solid: Manifold; volume: number } | null {
  const cached = cachedParts.get(part);
  if (cached && cached.key === key) {
    return { solid: cached.solid, volume: cached.volume };
  }
  const built = build();
  if (!built) return null;
  staged.push({ part, entry: { key, solid: built.solid, volume: built.volume } });
  return built;
}

function buildTransientMesh(build: () => { solid: Manifold; volume: number } | null): {
  mesh: MeshTransfer | null;
  volume: number;
} {
  const res = build();
  if (!res) return { mesh: null, volume: 0 };
  try {
    return { mesh: manifoldToMeshData(res.solid), volume: res.volume };
  } finally {
    safeDelete(res.solid);
  }
}

function canReuseSentPart(part: StlExportPart, nextKeys: Record<StlExportPart, string>, forceFull: boolean): boolean {
  return !forceFull && lastSentKeys !== null && lastSentKeys[part] === nextKeys[part] && cachedParts.has(part);
}

function canReuseSentLid(model: EnclosureModel, nextKeys: Record<StlExportPart, string>, forceFull: boolean): boolean {
  if (forceFull || !lastSentKeys || !cachedParts.has("lid")) return false;
  if (isSplitSnapLid(model) && !cachedParts.has("lidLip")) return false;
  return (
    lastSentKeys.lid === nextKeys.lid &&
    lastSentKeys.lidLip === nextKeys.lidLip &&
    lastSentKeys.buttons === nextKeys.buttons &&
    lastSentKeys.screenFrames === nextKeys.screenFrames
  );
}

function buildLidOutputs(
  model: EnclosureModel,
  lidThickness: number,
  nextKeys: Record<StlExportPart, string>,
  lidUnchanged: boolean,
  staged: StagedPart[],
) {
  let volume = 0;
  let lid: MeshTransfer | null = null;
  let lidLip: MeshTransfer | null = null;
  let buttons: MeshTransfer | null = null;
  let buttonsVol = 0;
  let hasHingePin = false;

  const lidRes = getOrBuildCachedPart("lid", nextKeys.lid, staged, () =>
    buildLid(model, { thickness: lidThickness, lipHeight: 2 }),
  )!;
  volume += lidRes.volume;
  if (!lidUnchanged) lid = manifoldToMeshData(lidRes.solid);

  if (isSplitSnapLid(model)) {
    const lipRes = getOrBuildCachedPart("lidLip", nextKeys.lidLip, staged, () =>
      buildLidLipExport(model, { thickness: lidThickness, lipHeight: 2 }),
    )!;
    volume += lipRes.volume;
    if (!lidUnchanged) lidLip = manifoldToMeshData(lipRes.solid);
  }
  const hingePinRes = getOrBuildCachedPart("hingePin", nextKeys.hingePin, staged, () => buildHingePinExport(model));
  if (hingePinRes) {
    volume += hingePinRes.volume;
    hasHingePin = true;
  }
  if (lidUnchanged) {
    buttonsVol = lastLidPreviewVol.buttons;
    volume += buttonsVol;
  } else {
    const btnPrev = buildTransientMesh(() => buildLidButtonsPreview(model));
    buttons = btnPrev.mesh;
    buttonsVol = btnPrev.volume;
    volume += btnPrev.volume;
  }
  return { lid, lidLip, buttons, buttonsVol, hasHingePin, volume };
}

async function handleBuildMessage(msg: Extract<CadWorkerRequest, { type: "build" }>): Promise<void> {
  const failedFonts = await loadMissingFonts(msg.model);
  const lidThickness = msg.model.lidThickness ?? msg.lidThickness;
  const nextKeys = computePartCacheKeys(msg.model, lidThickness);
  evictInvalidatedParts(nextKeys);

  const t0 = performance.now();
  const staged: StagedPart[] = [];
  try {
    const forceFull = Boolean(msg.forceFullMesh);
    const boxUnchanged = canReuseSentPart("box", nextKeys, forceFull);
    const boxRes = getOrBuildCachedPart("box", nextKeys.box, staged, () => buildEnclosure(msg.model))!;
    const box = boxUnchanged ? null : manifoldToMeshData(boxRes.solid);
    const lidEnabled = hasLid(msg.model);
    const lidUnchanged = lidEnabled && canReuseSentLid(msg.model, nextKeys, forceFull);
    const lidOut = lidEnabled
      ? buildLidOutputs(msg.model, lidThickness, nextKeys, lidUnchanged, staged)
      : { lid: null, lidLip: null, buttons: null, buttonsVol: 0, hasHingePin: false, volume: 0 };
    let din: MeshTransfer | null = null;
    let totalVol = boxRes.volume + lidOut.volume;

    if (msg.model.dinRailClip) {
      const dinRes = getOrBuildCachedPart("din", nextKeys.din, staged, () =>
        buildDinClip({ railSize: msg.model.dinRailSize, clipWidth: msg.model.dinClipWidth }),
      )!;
      totalVol += dinRes.volume;
      din = manifoldToMeshData(dinRes.solid);
    }

    const feetPrev = buildTransientMesh(() => buildFeetPreview(msg.model));
    const feet = feetPrev.mesh;
    totalVol += feetPrev.volume;

    const screenFramesRes = buildOptionalScreenFramesPreview(msg.model, lidUnchanged);
    const screenFrames = screenFramesRes.mesh;
    const lidScreenFrames = screenFramesRes.lidMesh;
    totalVol += screenFramesRes.volume;

    const elapsedMs = performance.now() - t0;
    const transfer: Transferable[] = [];
    for (const m of [box, lidOut.lid, lidOut.lidLip, din, lidOut.buttons, feet, screenFrames, lidScreenFrames]) {
      pushMeshBuffers(m, transfer);
    }
    workerSelf.postMessage(
      {
        type: "built",
        reqId: msg.reqId,
        box,
        ...(boxUnchanged ? { boxUnchanged: true } : {}),
        lid: lidOut.lid,
        ...(lidUnchanged ? { lidUnchanged: true } : {}),
        lidLip: lidOut.lidLip,
        din,
        buttons: lidOut.buttons,
        feet,
        hasHingePin: lidOut.hasHingePin,
        screenFrames,
        lidScreenFrames,
        totalVol,
        elapsedMs,
        ...(failedFonts.length > 0 ? { failedFonts } : {}),
      },
      transfer,
    );
    currentModel = msg.model;
    currentKeys = nextKeys;
    lastSentKeys = nextKeys;
    lastLidPreviewVol = { buttons: lidOut.buttonsVol, lidScreenFrames: screenFramesRes.lidVolume };
    for (const { part, entry } of staged) {
      setCachedPart(part, entry);
    }
    staged.length = 0;
  } catch (err) {
    safeDelete(...staged.map((s) => s.entry.solid));
    clearSolids();
    throw err;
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

let messageQueue: Promise<void> = Promise.resolve();

async function dispatchMessage(msg: CadWorkerRequest): Promise<void> {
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
}

workerSelf.onmessage = (ev: MessageEvent<CadWorkerRequest>) => {
  const next = messageQueue.then(() => dispatchMessage(ev.data));
  messageQueue = next.catch(() => undefined);
  return next;
};
