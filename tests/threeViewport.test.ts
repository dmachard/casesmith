// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const rendererState = vi.hoisted(() => ({
  render: vi.fn(),
  shadowMap: { enabled: false, type: 0, autoUpdate: true, needsUpdate: false },
  canvas: null as HTMLCanvasElement | null,
}));

vi.mock("three", async () => {
  const actual = await vi.importActual<typeof import("three")>("three");
  class MockWebGLRenderer {
    domElement = document.createElement("canvas");
    localClippingEnabled = false;
    shadowMap = rendererState.shadowMap;
    toneMapping = 0;
    toneMappingExposure = 1;
    constructor() {
      rendererState.canvas = this.domElement;
    }
    setPixelRatio() {}
    setSize() {}
    render = rendererState.render;
  }
  return { ...actual, WebGLRenderer: MockWebGLRenderer };
});

vi.mock("three/examples/jsm/controls/OrbitControls.js", () => ({
  OrbitControls: class {
    enableDamping = false;
    addEventListener() {}
    update() {}
  },
}));

vi.mock("../src/ui/i18n", () => ({
  getLang: () => "en",
  onLangChange: () => {},
  setLang: () => {},
}));

import { createThreeViewport } from "../src/ui/viewport/threeViewport";

describe("createThreeViewport WebGL context recovery", () => {
  it("prevents default on webglcontextlost, skips rendering while lost, and re-bakes shadows on restore", () => {
    document.body.innerHTML = `
      <div id="pane"></div>
      <button id="settings-btn"></button>
      <div id="settings-popover"></div>
      <div id="theme-pills"></div>
      <div id="grid-pills"></div>
      <div id="lang-pills"></div>
    `;
    let rafCb: FrameRequestCallback | null = null;
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCb = cb;
      return 42;
    });
    const cancelSpy = vi.fn();
    globalThis.cancelAnimationFrame = cancelSpy;
    rendererState.render.mockClear();
    rendererState.shadowMap.needsUpdate = false;

    try {
      const vp = createThreeViewport(document.getElementById("pane")!);
      const canvas = rendererState.canvas!;

      // Schedule a frame, then lose WebGL context
      vp.invalidate();
      const lostEvent = new Event("webglcontextlost", { cancelable: true });
      canvas.dispatchEvent(lostEvent);
      expect(lostEvent.defaultPrevented).toBe(true);
      expect(cancelSpy).toHaveBeenCalledWith(42);

      // Invalidate while lost does nothing
      rendererState.render.mockClear();
      vp.invalidate();
      expect(rendererState.render).not.toHaveBeenCalled();

      // Restore context: re-bakes shadow map and schedules render
      rafCb = null;
      canvas.dispatchEvent(new Event("webglcontextrestored"));
      expect(rendererState.shadowMap.needsUpdate).toBe(true);
      expect(rafCb).not.toBeNull();
      (rafCb as unknown as FrameRequestCallback)(0);
      expect(rendererState.render).toHaveBeenCalledOnce();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
