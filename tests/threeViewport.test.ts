// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const rendererState = vi.hoisted(() => ({
  render: vi.fn(),
  shadowMap: { enabled: false, type: 0, autoUpdate: true, needsUpdate: false },
  canvas: null as HTMLCanvasElement | null,
  throwOnCreate: false,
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
      if (rendererState.throwOnCreate) throw new Error("WebGL context creation failed");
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
  it("renders a fallback alert inside pane3d and rethrows when WebGLRenderer creation fails", () => {
    document.body.innerHTML = `<div id="pane"></div>`;
    const pane = document.getElementById("pane")!;
    rendererState.throwOnCreate = true;
    try {
      expect(() => createThreeViewport(pane)).toThrow(/WebGL/);
      const alert = pane.querySelector('[role="alert"]');
      expect(alert).not.toBeNull();
      expect(alert?.textContent).toMatch(/WebGL/i);
    } finally {
      rendererState.throwOnCreate = false;
    }
  });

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

  it("guards releasePointerCapture against uncaptured pointer IDs (mobile multi-touch OrbitControls bug)", () => {
    document.body.innerHTML = `
      <div id="pane"></div>
      <button id="settings-btn"></button>
      <div id="settings-popover"></div>
      <div id="theme-pills"></div>
      <div id="grid-pills"></div>
      <div id="lang-pills"></div>
    `;
    const captured = new Set<number>([1]);
    const origRelease = vi.fn((id: number) => {
      if (!captured.has(id)) throw new DOMException("Invalid pointer id", "NotFoundError");
      captured.delete(id);
    });
    const hasCapture = vi.fn((id: number) => captured.has(id));
    const origProtoRelease = HTMLCanvasElement.prototype.releasePointerCapture;
    const origProtoHas = HTMLCanvasElement.prototype.hasPointerCapture;
    HTMLCanvasElement.prototype.releasePointerCapture = origRelease;
    HTMLCanvasElement.prototype.hasPointerCapture = hasCapture;
    try {
      createThreeViewport(document.getElementById("pane")!);
      const canvas = rendererState.canvas!;

      // Uncaptured pointer #2 must not throw or call underlying release
      expect(() => canvas.releasePointerCapture(2)).not.toThrow();
      expect(origRelease).not.toHaveBeenCalled();

      // Captured pointer #1 must still be released
      canvas.releasePointerCapture(1);
      expect(origRelease).toHaveBeenCalledWith(1);

      // Even if hasPointerCapture returns true (Firefox/mobile quirk), NotFoundError must not escape
      hasCapture.mockReturnValue(true);
      origRelease.mockImplementationOnce(() => {
        throw new DOMException("Invalid pointer id", "NotFoundError");
      });
      expect(() => canvas.releasePointerCapture(3)).not.toThrow();
    } finally {
      HTMLCanvasElement.prototype.releasePointerCapture = origProtoRelease;
      HTMLCanvasElement.prototype.hasPointerCapture = origProtoHas;
    }
  });
});
