// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountIndexHtml } from "./helpers/domTestEnv";

vi.mock("manifold-3d", () => ({
  default: vi.fn(async () => ({ setup: () => {} })),
}));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "mock.wasm" }));
vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, type: 0, autoUpdate: false, needsUpdate: false };
    toneMapping = 0;
    toneMappingExposure = 1;
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  }
  return { ...actual, WebGLRenderer: MockWebGLRenderer };
});
vi.mock("three/examples/jsm/controls/OrbitControls.js", () => ({
  OrbitControls: class {
    enabled = true;
    enableDamping = false;
    target = { set: () => {}, copy: () => {} };
    addEventListener() {}
    update() {}
    dispose() {}
  },
}));

describe("reactive projectStore -> render pipeline", () => {
  beforeEach(() => {
    mountIndexHtml();
  });

  it("recomputes state.model automatically on dispatch, undo, and redo without manual recompute calls", async () => {
    await import("../src/main");
    const { actions } = await import("../src/ui/actions");
    const { projectStore, state } = await import("../src/ui/state");
    const { patchBoxConfig, upsertCustomFeature, deleteCustomFeature } =
      await import("../src/cad/project/projectStore");

    const initialWall = state.model.wallThickness;
    const nextWall = initialWall === 3.5 ? 4 : 3.5;

    expect(actions.dispatchProject(patchBoxConfig("Change wall thickness", { wallThickness: nextWall }))).toBe(true);
    expect(state.model.wallThickness).toBe(nextWall);

    expect(actions.undoProject()).toBe(true);
    expect(state.model.wallThickness).toBe(initialWall);

    expect(actions.redoProject()).toBe(true);
    expect(state.model.wallThickness).toBe(nextWall);

    // Custom feature add/delete automatically updates DOM list and state.model
    const customList = document.getElementById("custom-holes-list")!;
    expect(customList.querySelectorAll(".pcb-row").length).toBe(0);
    actions.dispatchProject(
      upsertCustomFeature({
        id: "hole_reactive_1",
        label: "Test Hole",
        faceLabel: "Floor",
        sizeText: "Ø6 mm",
        feature: { id: "hole_reactive_1", kind: "cutout", x: 20, y: 20, width: 6, height: 6 },
      }),
    );
    expect(state.model.features.some((f) => f.id === "hole_reactive_1")).toBe(true);
    expect(customList.querySelectorAll(".pcb-row").length).toBe(1);

    actions.dispatchProject(deleteCustomFeature("hole_reactive_1"));
    expect(state.model.features.some((f) => f.id === "hole_reactive_1")).toBe(false);
    expect(customList.querySelectorAll(".pcb-row").length).toBe(0);

    // Color-only change updates color input without rebuilding the enclosure model object
    const modelRefBeforeColor = state.model;
    const nextColor = projectStore.getSnapshot().boxColor === 0x112233 ? 0x445566 : 0x112233;
    actions.dispatchProject(patchBoxConfig("Change box color", { boxColor: nextColor }));
    expect(state.model).toBe(modelRefBeforeColor);
    expect((document.getElementById("box-color-input") as HTMLInputElement).value).toBe(
      `#${nextColor.toString(16).padStart(6, "0")}`,
    );

    // Face dimension lock syncs input disabled state reactively across dispatch, undo, and redo without rebuilding
    const widthInput = document.getElementById("box-width-input") as HTMLInputElement;
    expect(widthInput.disabled).toBe(false);
    const modelRefBeforeLock = state.model;
    actions.dispatchProject(patchBoxConfig("Toggle face dimension lock", { lockedFaceDims: ["customWidth"] }));
    expect(state.model).toBe(modelRefBeforeLock);
    expect(widthInput.disabled).toBe(true);

    expect(actions.undoProject()).toBe(true);
    expect(widthInput.disabled).toBe(false);

    expect(actions.redoProject()).toBe(true);
    expect(widthInput.disabled).toBe(true);
  });
});
