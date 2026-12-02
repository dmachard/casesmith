import type { EnclosureModel } from "../cad/enclosure";
import type { CadWorkerRequest, CadWorkerResponse, MeshTransfer } from "../cad/cadWorker";

export interface CadBuildResult {
  box: MeshTransfer;
  lid: MeshTransfer | null;
  din: MeshTransfer | null;
  totalVol: number;
  elapsedMs: number;
}

export interface CadWorkerCallbacks {
  onBuilt: (res: CadBuildResult) => void;
  onError: (message: string) => void;
}

/**
 * Manifold Web Worker client:
 * - Keeps at most 1 CSG build in flight + 1 latest queued model (coalescing: no backlog).
 * - Drops stale responses if a newer rebuild has been requested.
 */
export function createCadWorkerClient(cb: CadWorkerCallbacks) {
  let worker: Worker | null = null;
  let seq = 0;
  let inFlightBuildId: number | null = null;
  let latestBuildId = 0;
  let pendingBuild: { model: EnclosureModel; lidThickness: number } | null = null;
  const stlResolvers = new Map<number, (buf: ArrayBuffer | null) => void>();

  function getWorker(): Worker | null {
    if (typeof Worker === "undefined") return null;
    if (!worker) {
      worker = new Worker(new URL("../cad/cadWorker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (ev: MessageEvent<CadWorkerResponse>) => {
        const msg = ev.data;
        if (msg.type === "built") {
          inFlightBuildId = null;
          if (msg.reqId === latestBuildId && !pendingBuild) {
            cb.onBuilt({
              box: msg.box,
              lid: msg.lid,
              din: msg.din,
              totalVol: msg.totalVol,
              elapsedMs: msg.elapsedMs,
            });
          }
          flushPendingBuild();
        } else if (msg.type === "stl") {
          const resolve = stlResolvers.get(msg.reqId);
          if (resolve) {
            stlResolvers.delete(msg.reqId);
            resolve(msg.buffer);
          }
        } else if (msg.type === "error") {
          if (msg.reqId !== undefined && stlResolvers.has(msg.reqId)) {
            const resolve = stlResolvers.get(msg.reqId)!;
            stlResolvers.delete(msg.reqId);
            resolve(null);
          } else if (msg.reqId === inFlightBuildId) {
            inFlightBuildId = null;
            flushPendingBuild();
          }
          cb.onError(msg.message);
        }
      };
      worker.onerror = (err) => {
        inFlightBuildId = null;
        cb.onError(err.message || "Erreur Web Worker 3D");
      };
    }
    return worker;
  }

  function flushPendingBuild() {
    if (inFlightBuildId !== null || !pendingBuild) return;
    const w = getWorker();
    if (!w) return;
    const next = pendingBuild;
    pendingBuild = null;
    const reqId = ++seq;
    latestBuildId = reqId;
    inFlightBuildId = reqId;
    w.postMessage({ type: "build", reqId, model: next.model, lidThickness: next.lidThickness } satisfies CadWorkerRequest);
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
    pendingBuild = null;
    latestBuildId = ++seq;
    worker?.postMessage({ type: "clear" } satisfies CadWorkerRequest);
  }

  function exportStl(part: "box" | "lid" | "din"): Promise<ArrayBuffer | null> {
    const w = getWorker();
    if (!w) return Promise.resolve(null);
    const reqId = ++seq;
    return new Promise((resolve) => {
      stlResolvers.set(reqId, resolve);
      w.postMessage({ type: "exportStl", reqId, part } satisfies CadWorkerRequest);
    });
  }

  return { warmUp, requestBuild, clear, exportStl };
}
