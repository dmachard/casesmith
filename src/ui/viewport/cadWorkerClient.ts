import type { EnclosureModel } from "../../cad/enclosure/enclosureTypes";
import type { CadWorkerRequest, CadWorkerResponse, MeshTransfer, StlExportPart } from "../../cad/cadWorker";
import { localizeError, t } from "../i18n";

export interface CadBuildResult {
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

export interface CadWorkerCallbacks {
  onBuilt: (res: CadBuildResult) => void;
  onError: (message: string) => void;
}

export interface CadWorkerOptions {
  buildTimeoutMs?: number;
  stlTimeoutMs?: number;
}

const DEFAULT_WORKER_TIMEOUT_MS = 45_000;

/**
 * Manifold Web Worker client:
 * - Keeps at most 1 CSG build in flight + 1 latest queued model (coalescing: no backlog).
 * - Drops stale responses if a newer rebuild has been requested.
 * - Terminates and restarts the worker if a build or STL export exceeds the timeout.
 */
export function createCadWorkerClient(cb: CadWorkerCallbacks, opts: CadWorkerOptions = {}) {
  const buildTimeoutMs = opts.buildTimeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS;
  const stlTimeoutMs = opts.stlTimeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS;
  let worker: Worker | null = null;
  let seq = 0;
  let inFlightBuildId: number | null = null;
  let latestBuildId = 0;
  let droppedSinceLastApply = false;
  let pendingBuild: { model: EnclosureModel; lidThickness: number } | null = null;
  let buildTimer: ReturnType<typeof setTimeout> | null = null;
  const stlResolvers = new Map<number, (buf: ArrayBuffer | null) => void>();
  const stlTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const pendingExports: {
    buildMsg: (reqId: number) => CadWorkerRequest;
    resolve: (buf: ArrayBuffer | null) => void;
  }[] = [];

  function clearBuildTimer() {
    if (buildTimer !== null) {
      clearTimeout(buildTimer);
      buildTimer = null;
    }
  }

  function clearStlTimer(reqId: number) {
    const timer = stlTimers.get(reqId);
    if (timer !== undefined) {
      clearTimeout(timer);
      stlTimers.delete(reqId);
    }
  }

  function drainStlResolvers() {
    for (const timer of stlTimers.values()) {
      clearTimeout(timer);
    }
    stlTimers.clear();
    for (const resolve of stlResolvers.values()) {
      resolve(null);
    }
    stlResolvers.clear();
    for (const item of pendingExports.splice(0)) {
      item.resolve(null);
    }
  }

  function handleWorkerCrash(message: string) {
    clearBuildTimer();
    const dead = worker;
    worker = null;
    inFlightBuildId = null;
    dead?.terminate();
    drainStlResolvers();
    cb.onError(message);
    flushPendingBuild();
  }

  function getWorker(): Worker | null {
    if (typeof Worker === "undefined") return null;
    if (!worker) {
      worker = new Worker(new URL("../../cad/cadWorker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (ev: MessageEvent<CadWorkerResponse>) => {
        const msg = ev.data;
        if (msg.type === "built") {
          clearBuildTimer();
          inFlightBuildId = null;
          if (msg.reqId === latestBuildId && !pendingBuild) {
            droppedSinceLastApply = false;
            cb.onBuilt({
              box: msg.box,
              boxUnchanged: msg.boxUnchanged,
              lid: msg.lid,
              lidUnchanged: msg.lidUnchanged,
              lidLip: msg.lidLip ?? null,
              din: msg.din,
              buttons: msg.buttons ?? null,
              feet: msg.feet ?? null,
              hasHingePin: Boolean(msg.hasHingePin),
              screenFrames: msg.screenFrames,
              lidScreenFrames: msg.lidScreenFrames,
              totalVol: msg.totalVol,
              elapsedMs: msg.elapsedMs,
              failedFonts: msg.failedFonts,
            });
          } else {
            droppedSinceLastApply = true;
          }
          flushPendingBuild();
        } else if (msg.type === "stl") {
          clearStlTimer(msg.reqId);
          const resolve = stlResolvers.get(msg.reqId);
          if (resolve) {
            stlResolvers.delete(msg.reqId);
            resolve(msg.buffer);
          }
        } else if (msg.type === "error") {
          if (msg.reqId !== undefined && stlResolvers.has(msg.reqId)) {
            clearStlTimer(msg.reqId);
            const resolve = stlResolvers.get(msg.reqId)!;
            stlResolvers.delete(msg.reqId);
            resolve(null);
          } else if (msg.reqId === inFlightBuildId || msg.reqId === undefined) {
            clearBuildTimer();
            inFlightBuildId = null;
            flushPendingBuild();
          }
          cb.onError(localizeError(msg.message, msg.code));
        }
      };
      worker.onerror = (err) => {
        handleWorkerCrash(err.message || t("err.worker"));
      };
      worker.onmessageerror = () => {
        handleWorkerCrash(t("err.worker"));
      };
    }
    return worker;
  }

  function dispatchBinaryExport(
    buildMsg: (reqId: number) => CadWorkerRequest,
    resolve: (buf: ArrayBuffer | null) => void,
  ) {
    const w = getWorker();
    if (!w) {
      resolve(null);
      return;
    }
    const reqId = ++seq;
    stlResolvers.set(reqId, resolve);
    stlTimers.set(
      reqId,
      setTimeout(() => {
        if (stlResolvers.has(reqId)) {
          handleWorkerCrash(t("err.workerTimeout"));
        }
      }, stlTimeoutMs),
    );
    w.postMessage(buildMsg(reqId));
  }

  function flushPendingExports() {
    if (inFlightBuildId !== null || pendingBuild !== null || pendingExports.length === 0) return;
    for (const item of pendingExports.splice(0)) {
      dispatchBinaryExport(item.buildMsg, item.resolve);
    }
  }

  function flushPendingBuild() {
    if (inFlightBuildId !== null) return;
    if (!pendingBuild) {
      flushPendingExports();
      return;
    }
    const w = getWorker();
    if (!w) return;
    const next = pendingBuild;
    pendingBuild = null;
    const reqId = ++seq;
    latestBuildId = reqId;
    inFlightBuildId = reqId;
    clearBuildTimer();
    buildTimer = setTimeout(() => {
      if (inFlightBuildId === reqId) {
        handleWorkerCrash(t("err.workerTimeout"));
      }
    }, buildTimeoutMs);
    w.postMessage({
      type: "build",
      reqId,
      model: next.model,
      lidThickness: next.lidThickness,
      ...(droppedSinceLastApply ? { forceFullMesh: true } : {}),
    } satisfies CadWorkerRequest);
  }

  function warmUp() {
    const w = getWorker();
    w?.postMessage({ type: "init" } satisfies CadWorkerRequest);
  }

  function requestBuild(model: EnclosureModel, lidThickness: number) {
    // Snapshot clone to freeze data sent to the worker
    pendingBuild = { model: structuredClone(model), lidThickness };
    latestBuildId = seq + 1;
    flushPendingBuild();
  }

  function clear() {
    if (inFlightBuildId === null) clearBuildTimer();
    pendingBuild = null;
    latestBuildId = ++seq;
    drainStlResolvers();
    worker?.postMessage({ type: "clear" } satisfies CadWorkerRequest);
  }

  function requestBinaryExport(buildMsg: (reqId: number) => CadWorkerRequest): Promise<ArrayBuffer | null> {
    if (typeof Worker === "undefined") return Promise.resolve(null);
    return new Promise((resolve) => {
      if (inFlightBuildId !== null || pendingBuild !== null) {
        pendingExports.push({ buildMsg, resolve });
        return;
      }
      dispatchBinaryExport(buildMsg, resolve);
    });
  }

  function exportStl(part: StlExportPart): Promise<ArrayBuffer | null> {
    return requestBinaryExport((reqId) => ({ type: "exportStl", reqId, part }));
  }

  function export3mf(boxColor: number, lidColor: number): Promise<ArrayBuffer | null> {
    return requestBinaryExport((reqId) => ({ type: "export3mf", reqId, boxColor, lidColor }));
  }

  return { warmUp, requestBuild, clear, exportStl, export3mf };
}
