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

    await send({ type: "build", reqId: 1, model: {}, lidThickness: 2 });
    await send({ type: "build", reqId: 2, model: {}, lidThickness: 2 });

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
});
