import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  buildDinClip: vi.fn(),
  buildEnclosure: vi.fn(),
  buildLid: vi.fn(),
  hasLid: vi.fn(),
  manifoldToBinaryStl: vi.fn(),
  manifoldToMeshData: vi.fn(),
  setManifold: vi.fn(),
}));

vi.mock("manifold-3d", () => ({
  default: vi.fn(async () => ({ setup: vi.fn() })),
}));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "mock.wasm" }));
vi.mock("../src/cad/enclosure/enclosure", () => mocks);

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
});
