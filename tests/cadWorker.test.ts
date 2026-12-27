import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  buildButtonsExport: vi.fn(),
  buildDinClip: vi.fn(),
  buildEnclosure: vi.fn(),
  buildFeetExport: vi.fn(() => null),
  buildFeetPreview: vi.fn(() => null),
  buildHingePinExport: vi.fn(() => null),
  buildLid: vi.fn(),
  buildLidButtonsPreview: vi.fn(),
  buildLidLipExport: vi.fn(),
  buildLidScreenFramesPreview: vi.fn(() => null),
  buildScreenFramesExport: vi.fn(() => null),
  buildWallScreenFramesPreview: vi.fn(() => null),
  hasLid: vi.fn(),
  isSplitSnapLid: vi.fn(() => false),
  manifoldToBinaryStl: vi.fn(),
  manifoldToMeshData: vi.fn(),
  setManifold: vi.fn(),
}));

vi.mock("manifold-3d", () => ({
  default: vi.fn(async () => ({ setup: vi.fn() })),
}));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "mock.wasm" }));
vi.mock("../src/cad/enclosure/enclosureButtons", () => ({
  buildButtonsExport: mocks.buildButtonsExport,
  buildLidButtonsPreview: mocks.buildLidButtonsPreview,
}));
vi.mock("../src/cad/enclosure/dinClip", () => ({ buildDinClip: mocks.buildDinClip }));
vi.mock("../src/cad/enclosure/buildEnclosure", () => ({ buildEnclosure: mocks.buildEnclosure }));
vi.mock("../src/cad/enclosure/box/boxMounts", () => ({
  buildFeetExport: mocks.buildFeetExport,
  buildFeetPreview: mocks.buildFeetPreview,
}));
vi.mock("../src/cad/enclosure/enclosureLid", () => ({
  buildHingePinExport: mocks.buildHingePinExport,
  buildLid: mocks.buildLid,
  buildLidLipExport: mocks.buildLidLipExport,
}));
vi.mock("../src/cad/enclosure/screenClamp", () => ({
  buildLidScreenFramesPreview: mocks.buildLidScreenFramesPreview,
  buildScreenFramesExport: mocks.buildScreenFramesExport,
  buildWallScreenFramesPreview: mocks.buildWallScreenFramesPreview,
}));
vi.mock("../src/cad/enclosure/enclosureMetrics", () => ({ hasLid: mocks.hasLid }));
vi.mock("../src/cad/enclosure/enclosureElements", () => ({ isSplitSnapLid: mocks.isSplitSnapLid }));
vi.mock("../src/cad/enclosure/manifoldPrimitives", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/cad/enclosure/manifoldPrimitives")>();
  return {
    ...actual,
    manifoldToBinaryStl: mocks.manifoldToBinaryStl,
    manifoldToMeshData: mocks.manifoldToMeshData,
    setManifold: mocks.setManifold,
  };
});

describe("CAD worker solid transactions", () => {
  it("clears old solids before building and frees all staged solids when a later part fails", async () => {
    const messages: { type: string; part?: string; buffer?: ArrayBuffer | null }[] = [];
    const workerScope: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: (message: { type: string; part?: string; buffer?: ArrayBuffer | null }) => void;
    } = {
      onmessage: null,
      postMessage: (message) => messages.push(message),
    };
    Object.assign(globalThis, { self: workerScope });

    const order: string[] = [];
    const oldBox = { delete: vi.fn(() => order.push("delete-old-box")) };
    const oldLid = { delete: vi.fn(() => order.push("delete-old-lid")) };
    const stagedBox = { delete: vi.fn(() => order.push("delete-staged-box")) };
    mocks.buildEnclosure
      .mockImplementationOnce(() => ({ solid: oldBox, volume: 10 }))
      .mockImplementationOnce(() => {
        order.push("build-new-box");
        return { solid: stagedBox, volume: 20 };
      });
    mocks.buildLid.mockReturnValueOnce({ solid: oldLid, volume: 5 }).mockImplementationOnce(() => {
      throw new Error("lid build failed");
    });
    mocks.hasLid.mockReturnValue(true);
    mocks.buildDinClip.mockReset();
    mocks.buildButtonsExport.mockReturnValue(null);
    mocks.buildLidButtonsPreview.mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));

    await import("../src/cad/cadWorker");
    const send = async (data: unknown) => {
      await workerScope.onmessage?.({ data } as MessageEvent);
    };

    await send({ type: "build", reqId: 1, model: { width: 100 }, lidThickness: 2 });
    await send({ type: "build", reqId: 2, model: { width: 120 }, lidThickness: 2 });

    expect(order.indexOf("delete-old-box")).toBeLessThan(order.indexOf("build-new-box"));
    expect(order.indexOf("delete-old-lid")).toBeLessThan(order.indexOf("build-new-box"));
    expect(oldBox.delete).toHaveBeenCalledOnce();
    expect(oldLid.delete).toHaveBeenCalledOnce();
    expect(stagedBox.delete).toHaveBeenCalledOnce();
    expect(messages.some((message) => message.type === "error")).toBe(true);

    await send({ type: "exportStl", reqId: 3, part: "box" });
    await send({ type: "exportStl", reqId: 4, part: "lid" });
    const exports = messages.filter((message) => message.type === "stl");
    expect(exports.map((message) => message.buffer)).toEqual([null, null]);
  });

  it("skips export-only solids during build, builds them lazily on exportStl, and frees them on clear", async () => {
    vi.resetModules();
    const messages: {
      type: string;
      part?: string;
      totalVol?: number;
      buttons?: unknown;
      buffer?: ArrayBuffer | null;
    }[] = [];
    const workerScope: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: (message: {
        type: string;
        part?: string;
        totalVol?: number;
        buttons?: unknown;
        buffer?: ArrayBuffer | null;
      }) => void;
    } = {
      onmessage: null,
      postMessage: (message) => messages.push(message),
    };
    Object.assign(globalThis, { self: workerScope });

    const boxSolid = { delete: vi.fn() };
    const lidSolid = { delete: vi.fn() };
    const buttonsExportSolid = { delete: vi.fn() };
    const buttonsPreviewSolid = { delete: vi.fn() };
    const stlBuf = new ArrayBuffer(16);

    mocks.buildEnclosure.mockReset().mockReturnValue({ solid: boxSolid, volume: 100 });
    mocks.buildLid.mockReset().mockReturnValue({ solid: lidSolid, volume: 25 });
    mocks.hasLid.mockReturnValue(true);
    mocks.buildDinClip.mockReset();
    mocks.buildButtonsExport.mockReset().mockReturnValue({ solid: buttonsExportSolid, volume: 12.5 });
    mocks.buildLidButtonsPreview.mockReset().mockReturnValue({ solid: buttonsPreviewSolid, volume: 12.5 });
    mocks.buildFeetExport.mockReset().mockReturnValue(null);
    mocks.buildFeetPreview.mockReset().mockReturnValue(null);
    mocks.buildScreenFramesExport.mockReset().mockReturnValue(null);
    mocks.buildWallScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.buildLidScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));
    mocks.manifoldToBinaryStl.mockReset().mockReturnValue(stlBuf);

    await import("../src/cad/cadWorker");
    const send = async (data: unknown) => {
      await workerScope.onmessage?.({ data } as MessageEvent);
    };

    await send({ type: "build", reqId: 10, model: {}, lidThickness: 2.4 });
    const builtMsg = messages.find((m) => m.type === "built");
    expect(builtMsg?.totalVol).toBeCloseTo(137.5, 4);
    expect(builtMsg?.buttons).not.toBeNull();
    // Preview solid is freed immediately after meshing; export-only solids are not built yet
    expect(buttonsPreviewSolid.delete).toHaveBeenCalledOnce();
    expect(mocks.buildButtonsExport).not.toHaveBeenCalled();
    expect(mocks.buildFeetExport).not.toHaveBeenCalled();
    expect(mocks.buildScreenFramesExport).not.toHaveBeenCalled();

    await send({ type: "exportStl", reqId: 11, part: "buttons" });
    expect(mocks.buildButtonsExport).toHaveBeenCalledOnce();
    expect(mocks.manifoldToBinaryStl).toHaveBeenCalledWith(buttonsExportSolid);
    const stlMsg = messages.find((m) => m.type === "stl" && m.part === "buttons");
    expect(stlMsg?.buffer).toBe(stlBuf);

    // Second export reuses the cached lazy solid instead of rebuilding
    await send({ type: "exportStl", reqId: 12, part: "buttons" });
    expect(mocks.buildButtonsExport).toHaveBeenCalledOnce();

    await send({ type: "clear" });
    expect(buttonsExportSolid.delete).toHaveBeenCalledOnce();
  });

  it("passes the resolved model.lidThickness to both buildLid and buildLidLipExport", async () => {
    vi.resetModules();
    const workerScope: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: () => void;
    } = {
      onmessage: null,
      postMessage: () => {},
    };
    Object.assign(globalThis, { self: workerScope });

    const boxSolid = { delete: vi.fn() };
    const lidSolid = { delete: vi.fn() };
    const lidLipSolid = { delete: vi.fn() };

    mocks.buildEnclosure.mockReset().mockReturnValue({ solid: boxSolid, volume: 100 });
    mocks.buildLid.mockReset().mockReturnValue({ solid: lidSolid, volume: 20 });
    mocks.buildLidLipExport.mockReset().mockReturnValue({ solid: lidLipSolid, volume: 5 });
    mocks.hasLid.mockReturnValue(true);
    mocks.isSplitSnapLid.mockReturnValue(true);
    mocks.buildHingePinExport.mockReset().mockReturnValue(null);
    mocks.buildLidButtonsPreview.mockReset().mockReturnValue(null);
    mocks.buildFeetPreview.mockReset().mockReturnValue(null);
    mocks.buildWallScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.buildLidScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));

    await import("../src/cad/cadWorker");
    await workerScope.onmessage?.({
      data: { type: "build", reqId: 20, model: { lidThickness: 3.5 }, lidThickness: 2.0 },
    } as MessageEvent);

    expect(mocks.buildLid).toHaveBeenCalledWith({ lidThickness: 3.5 }, { thickness: 3.5, lipHeight: 2 });
    expect(mocks.buildLidLipExport).toHaveBeenCalledWith({ lidThickness: 3.5 }, { thickness: 3.5, lipHeight: 2 });
  });

  it("reuses cached box solid when only lid text or DIN clip width changes", async () => {
    vi.resetModules();
    const messages: {
      type: string;
      totalVol?: number;
      box?: unknown;
      boxUnchanged?: boolean;
      lid?: unknown;
      lidUnchanged?: boolean;
    }[] = [];
    const workerScope: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: (message: (typeof messages)[number]) => void;
    } = {
      onmessage: null,
      postMessage: (message) => messages.push(message),
    };
    Object.assign(globalThis, { self: workerScope });

    const boxSolid = { delete: vi.fn() };
    const lid1 = { delete: vi.fn() };
    const lid2 = { delete: vi.fn() };
    const din1 = { delete: vi.fn() };
    const din2 = { delete: vi.fn() };

    mocks.buildEnclosure.mockReset().mockReturnValue({ solid: boxSolid, volume: 100 });
    mocks.buildLid
      .mockReset()
      .mockReturnValueOnce({ solid: lid1, volume: 20 })
      .mockReturnValueOnce({ solid: lid2, volume: 22 });
    mocks.buildDinClip
      .mockReset()
      .mockReturnValueOnce({ solid: din1, volume: 8 })
      .mockReturnValueOnce({ solid: din2, volume: 10 });
    mocks.hasLid.mockReturnValue(true);
    mocks.isSplitSnapLid.mockReturnValue(false);
    mocks.buildHingePinExport.mockReset().mockReturnValue(null);
    mocks.buildLidButtonsPreview.mockReset().mockReturnValue(null);
    mocks.buildFeetPreview.mockReset().mockReturnValue(null);
    mocks.buildWallScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.buildLidScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));

    await import("../src/cad/cadWorker");
    const send = async (data: unknown) => {
      await workerScope.onmessage?.({ data } as MessageEvent);
    };

    const baseModel = {
      width: 100,
      depth: 70,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      dinRailClip: true,
      dinRailSize: 35,
      dinClipWidth: 20,
      features: [{ id: "t1", kind: "text", face: "lid", text: "Hello", u: 50, v: 35, fontSize: 8, depth: 0.6 }],
    };

    // Build 1: builds box, lid, din
    await send({ type: "build", reqId: 30, model: baseModel, lidThickness: 2.4 });
    expect(mocks.buildEnclosure).toHaveBeenCalledTimes(1);
    expect(mocks.buildLid).toHaveBeenCalledTimes(1);
    expect(mocks.buildDinClip).toHaveBeenCalledTimes(1);

    // Build 2: change lid text only -> box & din reused, only lid rebuilt
    await send({
      type: "build",
      reqId: 31,
      model: {
        ...baseModel,
        features: [{ id: "t1", kind: "text", face: "lid", text: "World", u: 50, v: 35, fontSize: 8, depth: 0.6 }],
      },
      lidThickness: 2.4,
    });
    expect(mocks.buildEnclosure).toHaveBeenCalledTimes(1);
    expect(mocks.buildLid).toHaveBeenCalledTimes(2);
    expect(mocks.buildDinClip).toHaveBeenCalledTimes(1);
    expect(boxSolid.delete).not.toHaveBeenCalled();
    expect(lid1.delete).toHaveBeenCalledOnce();
    expect(din1.delete).not.toHaveBeenCalled();
    expect(messages.at(-1)?.box).toBeNull();
    expect(messages.at(-1)?.boxUnchanged).toBe(true);
    expect(messages.at(-1)?.lid).not.toBeNull();
    expect(messages.at(-1)?.lidUnchanged).toBeUndefined();

    // Build 3: change dinClipWidth only -> box & lid reused, only din rebuilt
    await send({
      type: "build",
      reqId: 32,
      model: {
        ...baseModel,
        dinClipWidth: 30,
        features: [{ id: "t1", kind: "text", face: "lid", text: "World", u: 50, v: 35, fontSize: 8, depth: 0.6 }],
      },
      lidThickness: 2.4,
    });
    expect(mocks.buildEnclosure).toHaveBeenCalledTimes(1);
    expect(mocks.buildLid).toHaveBeenCalledTimes(2);
    expect(mocks.buildDinClip).toHaveBeenCalledTimes(2);
    expect(boxSolid.delete).not.toHaveBeenCalled();
    expect(lid2.delete).not.toHaveBeenCalled();
    expect(din1.delete).toHaveBeenCalledOnce();
    expect(messages.at(-1)?.box).toBeNull();
    expect(messages.at(-1)?.boxUnchanged).toBe(true);
    expect(messages.at(-1)?.lid).toBeNull();
    expect(messages.at(-1)?.lidUnchanged).toBe(true);
    expect(messages.at(-1)?.totalVol).toBe(132);

    // Build 4: forceFullMesh re-sends meshes without rebuilding cached solids
    await send({
      type: "build",
      reqId: 33,
      forceFullMesh: true,
      model: {
        ...baseModel,
        dinClipWidth: 30,
        features: [{ id: "t1", kind: "text", face: "lid", text: "World", u: 50, v: 35, fontSize: 8, depth: 0.6 }],
      },
      lidThickness: 2.4,
    });
    expect(mocks.buildEnclosure).toHaveBeenCalledTimes(1);
    expect(mocks.buildLid).toHaveBeenCalledTimes(2);
    expect(messages.at(-1)?.box).not.toBeNull();
    expect(messages.at(-1)?.boxUnchanged).toBeUndefined();
    expect(messages.at(-1)?.lid).not.toBeNull();
    expect(messages.at(-1)?.lidUnchanged).toBeUndefined();
  });

  it("reports failedFonts in built response when a requested TTF font cannot be loaded", async () => {
    vi.resetModules();
    const { setTtfFontLoader } = await import("../src/cad/enclosure/ttfFont");
    const messages: { type: string; failedFonts?: string[] }[] = [];
    const workerScope: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: (message: { type: string; failedFonts?: string[] }) => void;
    } = {
      onmessage: null,
      postMessage: (message) => messages.push(message),
    };
    Object.assign(globalThis, { self: workerScope });

    const boxSolid = { delete: vi.fn() };
    mocks.buildEnclosure.mockReset().mockReturnValue({ solid: boxSolid, volume: 100 });
    mocks.hasLid.mockReturnValue(false);
    mocks.buildFeetPreview.mockReset().mockReturnValue(null);
    mocks.buildWallScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.buildLidScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));

    await import("../src/cad/cadWorker");
    setTtfFontLoader(async () => null);
    try {
      await workerScope.onmessage?.({
        data: {
          type: "build",
          reqId: 40,
          model: {
            width: 80,
            depth: 60,
            height: 25,
            features: [
              {
                id: "t1",
                kind: "text",
                face: "front",
                text: "Hi",
                font: "orbitron",
                u: 40,
                v: 12,
                fontSize: 6,
                depth: 0.6,
              },
            ],
          },
          lidThickness: 2.4,
        },
      } as MessageEvent);
      expect(messages.find((m) => m.type === "built")?.failedFonts).toEqual(["orbitron"]);
    } finally {
      setTtfFontLoader(null);
    }
  });

  it("serializes concurrent messages while build awaits font loading", async () => {
    vi.resetModules();
    const { setTtfFontLoader } = await import("../src/cad/enclosure/ttfFont");
    const order: string[] = [];
    const messages: { type: string; part?: string; buffer?: ArrayBuffer | null }[] = [];
    const workerScope: {
      onmessage: ((event: MessageEvent) => Promise<void> | void) | null;
      postMessage: (message: { type: string; part?: string; buffer?: ArrayBuffer | null }) => void;
    } = {
      onmessage: null,
      postMessage: (message) => {
        order.push(`post:${message.type}`);
        messages.push(message);
      },
    };
    Object.assign(globalThis, { self: workerScope });

    const boxSolid = { delete: vi.fn(() => order.push("delete:box")) };
    const stlBuf = new ArrayBuffer(8);
    mocks.buildEnclosure.mockReset().mockImplementation(() => {
      order.push("build:box");
      return { solid: boxSolid, volume: 100 };
    });
    mocks.hasLid.mockReturnValue(false);
    mocks.buildFeetPreview.mockReset().mockReturnValue(null);
    mocks.buildWallScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.buildLidScreenFramesPreview.mockReset().mockReturnValue(null);
    mocks.manifoldToMeshData.mockImplementation(() => ({
      vertices: new Float32Array([0]),
      normals: new Float32Array([0]),
      triangles: new Uint32Array([0]),
    }));
    mocks.manifoldToBinaryStl.mockReset().mockReturnValue(stlBuf);

    let releaseFont!: () => void;
    const fontGate = new Promise<void>((resolve) => {
      releaseFont = resolve;
    });

    await import("../src/cad/cadWorker");
    setTtfFontLoader(async () => {
      await fontGate;
      return null;
    });

    try {
      const pBuild = workerScope.onmessage?.({
        data: {
          type: "build",
          reqId: 50,
          model: {
            width: 80,
            depth: 60,
            height: 25,
            features: [
              {
                id: "t1",
                kind: "text",
                face: "front",
                text: "Hi",
                font: "orbitron",
                u: 40,
                v: 12,
                fontSize: 6,
                depth: 0.6,
              },
            ],
          },
          lidThickness: 2.4,
        },
      } as MessageEvent);
      // Fire exportStl and clear while build is suspended on font loading
      const pExport = workerScope.onmessage?.({ data: { type: "exportStl", reqId: 51, part: "box" } } as MessageEvent);
      const pClear = workerScope.onmessage?.({ data: { type: "clear" } } as MessageEvent);

      releaseFont();
      await Promise.all([pBuild, pExport, pClear]);

      expect(order).toEqual(["build:box", "post:built", "post:stl", "delete:box"]);
      expect(messages.find((m) => m.type === "stl")?.buffer).toBe(stlBuf);
    } finally {
      setTtfFontLoader(null);
    }
  });
});

describe("createCadWorkerClient export serialization", () => {
  it("defers exportStl/export3mf until a queued pendingBuild has been sent and completed", async () => {
    const posted: { type: string; reqId?: number; part?: string }[] = [];
    let workerInstance: {
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: ErrorEvent) => void) | null;
      onmessageerror: (() => void) | null;
      postMessage: (msg: { type: string; reqId?: number; part?: string }) => void;
      terminate: ReturnType<typeof vi.fn>;
    } | null = null;

    class MockWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminate = vi.fn();
      constructor() {
        workerInstance = this;
      }
      postMessage(msg: { type: string; reqId?: number; part?: string }) {
        posted.push(msg);
      }
    }

    const origWorker = globalThis.Worker;
    Object.assign(globalThis, { Worker: MockWorker });
    try {
      const { createCadWorkerClient } = await import("../src/ui/viewport/cadWorkerClient");
      const onBuilt = vi.fn();
      const client = createCadWorkerClient({ onBuilt, onError: vi.fn() });
      const baseModel = {
        width: 60,
        depth: 40,
        height: 20,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        features: [],
      };

      // Build #1 in flight, Build #2 queued in pendingBuild
      client.requestBuild(baseModel, 2);
      client.requestBuild({ ...baseModel, width: 90 }, 2);
      const exportPromise = client.exportStl("box");

      // Only build #1 should have been posted so far; exportStl must wait for build #2
      expect(posted.map((m) => m.type)).toEqual(["build"]);

      // Finish build #1 -> client should flush build #2, still NOT post exportStl
      workerInstance!.onmessage?.({
        data: {
          type: "built",
          reqId: posted[0].reqId,
          box: null,
          lid: null,
          lidLip: null,
          din: null,
          buttons: null,
          feet: null,
          hasHingePin: false,
          screenFrames: null,
          lidScreenFrames: null,
          totalVol: 100,
          elapsedMs: 1,
        },
      } as MessageEvent);
      expect(posted.map((m) => m.type)).toEqual(["build", "build"]);

      // Finish build #2 -> client now posts exportStl
      workerInstance!.onmessage?.({
        data: {
          type: "built",
          reqId: posted[1].reqId,
          box: null,
          lid: null,
          lidLip: null,
          din: null,
          buttons: null,
          feet: null,
          hasHingePin: false,
          screenFrames: null,
          lidScreenFrames: null,
          totalVol: 200,
          elapsedMs: 1,
        },
      } as MessageEvent);
      expect(posted.map((m) => m.type)).toEqual(["build", "build", "exportStl"]);

      const stlBuf = new ArrayBuffer(12);
      workerInstance!.onmessage?.({
        data: { type: "stl", reqId: posted[2].reqId, part: "box", buffer: stlBuf },
      } as MessageEvent);
      expect(await exportPromise).toBe(stlBuf);
    } finally {
      Object.assign(globalThis, { Worker: origWorker });
    }
  });
});
