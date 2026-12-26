import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { importPcb, upsertCustomFeature } from "../src/cad/project/projectStore";

const mocks = vi.hoisted(() => ({
  recomputeProposals: vi.fn(),
  action: vi.fn(),
  setMovingRib: vi.fn(),
  setMovingPcb: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: (cmd: Parameters<typeof projectStore.dispatch>[0]) => projectStore.dispatch(cmd),
    setMeasureMode: mocks.action,
    setPlacingHole: mocks.action,
    setMovingRib: mocks.setMovingRib,
    hidePlacementGuides: mocks.action,
  },
}));
vi.mock("../src/ui/dom", () => {
  const element = () => ({ style: {}, dataset: {}, addEventListener() {}, classList: { toggle() {} } });
  return {
    customDiamRow: element(),
    customRectRow: element(),
    customTextRow: element(),
    customScreenRow: element(),
    customSvgRow: element(),
    dimBadge1: element(),
    dimBadge2: element(),
    dimBadge3: element(),
    dimBadge4: element(),
    placeBarLabelEl: element(),
    placeCancelBtn: element(),
    placeRotateBtn: element(),
    editModeBadgeEl: element(),
    selectionBadgeEl: element(),
    toggleDimsBtn: element(),
    toggleTouchEditBtn: element(),
  };
});
vi.mock("../src/ui/panels/customPanel", () => ({ renderCustomHoles: vi.fn() }));
vi.mock("../src/ui/panels/elementsPanel", () => ({
  getAutoPortFeatures: () => [],
  isMovableRib: (el: { id: string }) => el.id === "vent_front" || el.id === "__handles__",
  renderBoxElements: vi.fn(),
  startEditingAutoPort: vi.fn(),
}));
vi.mock("../src/ui/panels/pcbPanel", () => ({
  renderPcbList: vi.fn(),
  rotateMovingPcb: vi.fn(),
  setMovingPcb: mocks.setMovingPcb,
}));
vi.mock("../src/ui/i18n", () => ({ t: (key: string) => key }));

import { initViewportInteractions } from "../src/ui/viewport/viewportInteractions";
import { handlePlacementCommit, handlePlacementMove } from "../src/ui/viewport/viewportPlacement";
import {
  cancelActiveTool,
  enterMovingPcbTool,
  enterPlacingTool,
  projectStore,
  startPcbDrag,
  state,
} from "../src/ui/state";

describe("viewport interactions", () => {
  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      importPcb({ id: "pcb_1", name: "Main", width: 50, depth: 30, height: 10, holeInset: 2 }, false),
    );
    state.activePlacements = [{ pcbId: "pcb_1", name: "Main", x: 10, y: 20, width: 50, depth: 30 }];
    enterMovingPcbTool("pcb_1");
    startPcbDrag({
      startHitX: 0,
      startHitY: 0,
      startPlX: 10,
      startPlY: 20,
      zPlane: 3,
      curDx: 1.26,
      curDy: -0.46,
    });
    mocks.recomputeProposals.mockClear();
  });

  it("commits one rounded PCB position to ProjectStore when drag ends and returns to idle on Escape", () => {
    const canvasListeners = new Map<string, (event: unknown) => void>();
    const windowListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: {
        addEventListener: (event: string, listener: (event: unknown) => void) => windowListeners.set(event, listener),
      },
    });
    const canvas = {
      style: {},
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const placement = { hidePlacementGuides: vi.fn() };
    const viewport = { camera: {}, renderer: { domElement: canvas }, controls: { enabled: false } };

    initViewportInteractions(viewport as never, {
      placement: placement as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("pointerup")?.({ button: 0 });

    expect(state.tool).toEqual({ mode: "movingPcb", pcbId: "pcb_1", drag: null });
    expect(placement.hidePlacementGuides).toHaveBeenCalledOnce();
    expect(state.doc.pcbs[0].manualPos).toEqual({ x: 11.3, y: 19.5 });
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);

    windowListeners.get("keydown")?.({ key: "Escape" });
    expect(state.tool).toEqual({ mode: "idle" });
  });

  it("selects a custom feature on single-click in idle mode without starting drag", () => {
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      upsertCustomFeature({
        id: "hole_1",
        label: "USB",
        sizeText: "12×6",
        faceLabel: "Front",
        feature: {
          id: "hole_1",
          kind: "wall-cutout",
          wall: "front",
          shape: "rect",
          pos: 40,
          z: 14,
          width: 12,
          height: 6,
        },
      }),
    );
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: { addEventListener: vi.fn() },
    });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 28));
    boxMesh.position.set(40, 30, 14);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -60, 14);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 14);
    camera.updateMatrixWorld(true);

    const switchSidebarTab = vi.fn();
    const startEditingItem = vi.fn();
    const placement = {
      hidePlacementGuides: vi.fn(),
      startEditingItem,
      getCustomFeatureBox3D: () => ({
        center: new THREE.Vector3(40, 0, 14),
        normal: new THREE.Vector3(0, -1, 0),
        w: 12,
        h: 6,
        onLid: false,
      }),
    };

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: placement as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab,
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    state.editMode3d = true;
    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 100, clientY: 100 });

    expect(state.selectedCustomId).toBe("hole_1");
    expect(state.tool).toEqual({ mode: "idle" });
    expect(switchSidebarTab).toHaveBeenCalledWith("custom");
    expect(startEditingItem).not.toHaveBeenCalled();

    // Double-click enters 3D move mode on the feature
    canvasListeners.get("dblclick")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(startEditingItem).toHaveBeenCalledOnce();
  });

  it("selects a custom hole by direct raycast even when the mesh ray misses the empty opening", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = true;
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.showLid = true;
    state.model = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      features: [],
    };
    projectStore.dispatch(
      upsertCustomFeature({
        id: "hole_ray",
        label: "Cutout",
        sizeText: "20×14 mm",
        faceLabel: "Lid",
        feature: { id: "hole_ray", kind: "lid-cutout", x: 40, y: 30, width: 20, height: 14, shape: "rect" },
      }),
    );
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, 30, 120);
    camera.up.set(0, 1, 0);
    camera.lookAt(40, 30, 0);
    camera.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        startEditingItem: vi.fn(),
        getCustomFeatureBox3D: () => ({
          center: new THREE.Vector3(40, 30, 30),
          normal: new THREE.Vector3(0, 0, 1),
          w: 20,
          h: 14,
          onLid: true,
        }),
      } as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(state.selectedCustomId).toBe("hole_ray");
  });

  it("blocks double-click move only when both position axes are locked", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = false;
    state.selectedCustomId = "hole_locked_mv";
    projectStore.dispatch(
      upsertCustomFeature({
        id: "hole_locked_mv",
        label: "Locked",
        sizeText: "10×10 mm",
        faceLabel: "Lid",
        feature: { id: "hole_locked_mv", kind: "lid-cutout", x: 40, y: 30, width: 10, height: 10, shape: "rect" },
        lockedDims: ["minX", "maxY"],
      }),
    );
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const startEditingItem = vi.fn();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, 30, 120);
    camera.up.set(0, 1, 0);
    camera.lookAt(40, 30, 0);
    camera.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        startEditingItem,
        getCustomFeatureBox3D: () => ({
          center: new THREE.Vector3(40, 30, 30),
          normal: new THREE.Vector3(0, 0, 1),
          w: 10,
          h: 10,
          onLid: true,
        }),
      } as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("dblclick")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(startEditingItem).not.toHaveBeenCalled();
  });

  it("enters 3D move mode on double-click of a movable auto element like front vent", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = true;
    state.model = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      ventilation: "sides",
      features: [],
    };
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 28));
    boxMesh.position.set(40, 30, 14);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -60, 14);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 14);
    camera.updateMatrixWorld(true);

    mocks.setMovingRib.mockClear();
    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: { hidePlacementGuides: vi.fn(), getCustomFeatureBox3D: () => null } as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("dblclick")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(mocks.setMovingRib).toHaveBeenCalledWith(expect.objectContaining({ id: "vent_front" }));
  });

  it("magnetically snaps placed feature coordinates to box centerlines within 2 mm", () => {
    cancelActiveTool({ restoreBackup: false });
    state.model = {
      width: 80,
      depth: 60,
      height: 28,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      features: [],
    };
    state.tool = {
      mode: "placing",
      item: { kind: "hole", label: "USB", width: 10, height: 4, shape: "rect" },
      editing: null,
    };
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 28));
    boxMesh.position.set(40, 30, 14);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -60, 14);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 14);
    camera.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: { hidePlacementGuides: vi.fn(), getCustomFeatureBox3D: () => null } as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    // Click slightly off-center (clientX=102, clientY=98 -> ~0.5 mm from center 40, 14)
    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 102, clientY: 98 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 102, clientY: 98 });

    const saved = state.doc.customHoles.at(-1)?.feature;
    expect(saved).toMatchObject({ kind: "wall-cutout", wall: "front", pos: 40, z: 14 });
  });

  it("deletes the selected custom feature when pressing Delete in idle mode", () => {
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      upsertCustomFeature({
        id: "hole_del",
        label: "USB",
        sizeText: "10×4",
        faceLabel: "Front",
        feature: {
          id: "hole_del",
          kind: "wall-cutout",
          wall: "front",
          shape: "rect",
          pos: 40,
          z: 14,
          width: 10,
          height: 4,
        },
      }),
    );
    state.selectedCustomId = "hole_del";
    const windowListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: { addEventListener: (ev: string, fn: (e: unknown) => void) => windowListeners.set(ev, fn) },
    });
    const canvas = { style: {}, addEventListener: vi.fn() };
    initViewportInteractions({ camera: {}, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: { hidePlacementGuides: vi.fn() } as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    windowListeners.get("keydown")?.({ key: "Delete", preventDefault: vi.fn() });

    expect(state.selectedCustomId).toBeNull();
    expect(state.doc.customHoles.some((h) => h.id === "hole_del")).toBe(false);
  });

  it("sets pointer cursor and hover highlight when hovering a selectable feature in idle mode", () => {
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      upsertCustomFeature(
        {
          id: "hole_hover",
          label: "Hole",
          sizeText: "12×6",
          faceLabel: "Front",
          feature: {
            id: "hole_hover",
            kind: "wall-cutout",
            wall: "front",
            shape: "rect",
            pos: 40,
            z: 14,
            width: 12,
            height: 6,
          },
        },
        "Add hole",
      ),
    );
    const canvasListeners = new Map<string, (e: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: { cursor: "" },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (name: string, fn: (e: unknown) => void) => canvasListeners.set(name, fn),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 28));
    boxMesh.position.set(40, 30, 14);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -60, 14);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 14);
    camera.updateMatrixWorld(true);
    const setHoverHighlight = vi.fn();

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        setHoverHighlight,
        getCustomFeatureBox3D: () => ({
          center: new THREE.Vector3(40, 0, 14),
          normal: new THREE.Vector3(0, -1, 0),
          w: 12,
          h: 6,
          onLid: false,
        }),
      } as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    // When editMode3d is off, hover does not highlight
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = false;
    canvasListeners.get("pointermove")?.({ clientX: 100, clientY: 100 });
    expect(canvas.style.cursor).toBe("");
    expect(setHoverHighlight).not.toHaveBeenCalled();

    // When editMode3d is on, hover highlights the element
    state.editMode3d = true;
    canvasListeners.get("pointermove")?.({ clientX: 100, clientY: 100 });
    expect(canvas.style.cursor).toBe("pointer");
    expect(setHoverHighlight).toHaveBeenCalledWith(expect.objectContaining({ kind: "feature", id: "hole_hover" }));
  });

  it("double-clicking an empty face activates editMode3d and shows Esc hint, and Escape exits it", async () => {
    const { editModeBadgeEl } = await import("../src/ui/dom");
    const canvasListeners = new Map<string, (e: unknown) => void>();
    const windowListeners = new Map<string, (e: unknown) => void>();
    Object.assign(globalThis, {
      window: { addEventListener: (name: string, fn: (e: unknown) => void) => windowListeners.set(name, fn) },
    });
    const canvas = {
      style: { cursor: "" },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (name: string, fn: (e: unknown) => void) => canvasListeners.set(name, fn),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 28));
    boxMesh.position.set(40, 30, 14);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -60, 14);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 14);
    camera.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        setHoverHighlight: vi.fn(),
        getLidTopWorldZ: () => 28,
        setDimGuideLines: vi.fn(),
        positionBadge: vi.fn(),
      } as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = false;
    canvasListeners.get("dblclick")?.({ clientX: 100, clientY: 100 });
    expect(state.editMode3d).toBe(true);
    expect(editModeBadgeEl.style.display).toBe("block");

    // Keep edit-mode badge visible on top line while the tool bar stacks below it.
    enterMovingPcbTool("pcb_1");
    expect(state.selectedPcbId).toBe("pcb_1");
    expect(editModeBadgeEl.style.display).toBe("block");

    // Double-clicking an empty face to show dimensions exits active movingPcb and clears selection.
    canvasListeners.get("dblclick")?.({ clientX: 100, clientY: 100 });
    expect(state.tool.mode).toBe("idle");
    expect(state.selectedPcbId).toBeNull();
    expect(state.editMode3d).toBe(true);
    expect(editModeBadgeEl.style.display).toBe("block");

    windowListeners.get("keydown")?.({ key: "Escape" });
    expect(state.editMode3d).toBe(false);
    expect(editModeBadgeEl.style.display).toBe("none");
  });

  it("clamps the placement ghost and dimensions inside the box wall bounds", () => {
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      features: [],
    };
    enterPlacingTool({ kind: "hole", label: "Rect", width: 10, height: 35, shape: "rect" }, null);
    const ghostGroup = new THREE.Group();
    const updatePlacementDimensions = vi.fn();
    handlePlacementMove(
      { altKey: false } as PointerEvent,
      () => ({
        point: new THREE.Vector3(40, 0, 29),
        normal: new THREE.Vector3(0, -1, 0),
        onLid: false,
      }),
      {
        placement: { ghostGroup, hidePlacementGuides: vi.fn(), updatePlacementDimensions },
        sceneManager: { getLidVisualOffset: () => ({ x: 0, y: 0 }) },
      } as never,
    );
    // Ghost with height=35 on a wall of height=35 must stay centered at z=17.5 (never poking above the box)
    expect(ghostGroup.position.z).toBeCloseTo(17.5, 1);
    const passedPt = updatePlacementDimensions.mock.calls[0][0] as THREE.Vector3;
    expect(passedPt.z).toBeCloseTo(17.5, 1);

    // Smaller rect (10×10) near the top-right corner clamps cleanly inside [5, 75] × [5, 30]
    enterPlacingTool({ kind: "hole", label: "Rect", width: 10, height: 10, shape: "rect" }, null);
    updatePlacementDimensions.mockClear();
    handlePlacementMove(
      { altKey: false } as PointerEvent,
      () => ({
        point: new THREE.Vector3(79, 0, 34),
        normal: new THREE.Vector3(0, -1, 0),
        onLid: false,
      }),
      {
        placement: { ghostGroup, hidePlacementGuides: vi.fn(), updatePlacementDimensions },
        sceneManager: { getLidVisualOffset: () => ({ x: 0, y: 0 }) },
      } as never,
    );
    expect(ghostGroup.position.x).toBeCloseTo(75, 1);
    expect(ghostGroup.position.z).toBeCloseTo(30, 1);
  });

  it("selects the front handle instead of the back handle when clicking straight through its opening", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = true;
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      handles: true,
      handlePlacement: "frontBack",
      handleLinked: false,
      features: [],
    };
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -100, 22);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 22);
    camera.updateMatrixWorld(true);

    // Back wall mesh only: simulates the ray passing straight through the front handle cutout
    const backWallMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 2.4, 35));
    backWallMesh.position.set(40, 58.8, 17.5);
    backWallMesh.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        startEditingItem: vi.fn(),
        getCustomFeatureBox3D: () => null,
        getLidTopWorldZ: () => 35,
        setDimGuideLines: vi.fn(),
        positionBadge: vi.fn(),
      } as never,
      sceneManager: {
        getBoxMesh: () => backWallMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(state.selectedBoxElemId).toBe("__handle_front__");
  });

  it("blocks moving a locked custom feature onto a different face", () => {
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      features: [],
    };
    const origFeature = {
      id: "st_face_lock",
      kind: "standoff" as const,
      x: 0,
      y: 0,
      outerDiameter: 8,
      holeDiameter: 3,
      height: 6,
      face: "front" as const,
      side: "outer" as const,
      pos: 40,
      z: 15,
    };
    enterPlacingTool(
      { kind: "standoff", outerDiameter: 8, holeDiameter: 3, standoffHeight: 6, side: "outer", width: 8, height: 8 },
      {
        kind: "custom",
        backup: {
          id: "st_face_lock",
          label: "Plot",
          sizeText: "Ø8 / Ø3 × 6 mm",
          faceLabel: "Front",
          feature: origFeature,
          lockedDims: ["maxZ"],
        },
      },
    );
    const ghostGroup = new THREE.Group();
    const updatePlacementDimensions = vi.fn();
    handlePlacementMove(
      { altKey: false } as PointerEvent,
      // Attempt to drag onto the RIGHT wall (different face!)
      () => ({
        point: new THREE.Vector3(80, 30, 15),
        normal: new THREE.Vector3(1, 0, 0),
        onLid: false,
      }),
      {
        placement: {
          ghostGroup,
          hidePlacementGuides: vi.fn(),
          updatePlacementDimensions,
          getCustomFeatureBox3D: () => ({
            center: new THREE.Vector3(40, -6, 15),
            normal: new THREE.Vector3(0, -1, 0),
            w: 8,
            h: 8,
            isRound: true,
            onLid: false,
          }),
        },
        sceneManager: { getLidVisualOffset: () => ({ x: 0, y: 0 }) },
      } as never,
    );
    expect(updatePlacementDimensions).not.toHaveBeenCalled();
  });

  it("enters rib move mode when double-clicking inside a frontNotch handle opening (ray misses front wall)", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = true;
    state.selectedCustomId = null;
    state.selectedBoxElemId = "__handles__";
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2.4,
      floorThickness: 2.4,
      hollow: true,
      handles: true,
      handleStyle: "frontNotch",
      handlePlacement: "front",
      features: [],
    };
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -100, 30);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 1.2, 30);
    camera.updateMatrixWorld(true);
    mocks.setMovingRib.mockClear();

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        startEditingItem: vi.fn(),
        getCustomFeatureBox3D: () => null,
        getLidTopWorldZ: () => 35,
        setDimGuideLines: vi.fn(),
        positionBadge: vi.fn(),
      } as never,
      sceneManager: {
        getBoxMesh: () => null, // ray misses front wall completely (empty notch opening)
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("dblclick")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(mocks.setMovingRib).toHaveBeenCalledWith(expect.objectContaining({ id: "__handles__" }));
  });

  it("ignores selection click when pointer orbited far and returned near start, or on pointercancel", () => {
    cancelActiveTool({ restoreBackup: false });
    state.selectedCustomId = null;
    state.selectedBoxElemId = null;
    state.model = {
      width: 80,
      depth: 60,
      height: 35,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      features: [],
    };
    projectStore.replace(createDefaultProjectConfig());
    projectStore.dispatch(
      upsertCustomFeature({
        id: "h_orbit",
        label: "Hole",
        sizeText: "Ø10 mm",
        faceLabel: "Front",
        feature: {
          id: "h_orbit",
          kind: "wall-cutout",
          wall: "front",
          pos: 40,
          z: 17.5,
          width: 10,
          height: 10,
          shape: "round",
        },
      }),
    );
    const canvasListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, { window: { addEventListener: vi.fn() } });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(80, 60, 35));
    boxMesh.position.set(40, 30, 17.5);
    boxMesh.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(40, -100, 17.5);
    camera.up.set(0, 0, 1);
    camera.lookAt(40, 30, 17.5);
    camera.updateMatrixWorld(true);

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        getCustomFeatureBox3D: () => null,
        refreshCustomHighlight: vi.fn(),
      } as never,
      sceneManager: {
        getBoxMesh: () => boxMesh,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [],
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    // Orbit 15 px away and return to start point -> must NOT select
    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointermove")?.({ button: 0, clientX: 115, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(state.selectedCustomId).toBeNull();

    // 9 px drag (exceeds 8 px threshold) -> must NOT select
    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointermove")?.({ button: 0, clientX: 109, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 109, clientY: 100 });
    expect(state.selectedCustomId).toBeNull();

    // pointercancel clears pointerDownXY
    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointercancel")?.({ button: 0 });
    expect(state.pointerDownXY).toBeNull();
  });

  it("handles PCB hover, single-click selection, and double-click move in 3D edit mode", () => {
    cancelActiveTool({ restoreBackup: false });
    state.editMode3d = true;
    state.showPcb = true;
    state.hoveredPcbId = null;
    state.selectedPcbId = null;
    mocks.setMovingPcb.mockClear();

    const canvasListeners = new Map<string, (event: unknown) => void>();
    const windowListeners = new Map<string, (event: unknown) => void>();
    Object.assign(globalThis, {
      window: {
        addEventListener: (event: string, listener: (event: unknown) => void) => windowListeners.set(event, listener),
      },
    });
    const canvas = {
      style: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      addEventListener: (event: string, listener: (event: unknown) => void) => canvasListeners.set(event, listener),
    };
    const pcbGroup = new THREE.Group();
    const pcbMesh = new THREE.Mesh(new THREE.BoxGeometry(50, 30, 4));
    pcbMesh.position.set(35, 35, 8);
    pcbGroup.add(pcbMesh);
    pcbGroup.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.set(35, 35, 100);
    camera.up.set(0, 1, 0);
    camera.lookAt(35, 35, 8);
    camera.updateMatrixWorld(true);
    const refreshPcbPreviewGroup = vi.fn();

    initViewportInteractions({ camera, renderer: { domElement: canvas }, controls: { enabled: true } } as never, {
      placement: {
        hidePlacementGuides: vi.fn(),
        setHoverHighlight: vi.fn(),
        getCustomFeatureBox3D: () => null,
        refreshCustomHighlight: vi.fn(),
        getLidTopWorldZ: () => 28,
        setDimGuideLines: vi.fn(),
        positionBadge: vi.fn(),
      } as never,
      sceneManager: {
        getBoxMesh: () => null,
        getLidMesh: () => null,
        getLidVisualOffset: () => ({ x: 0, y: 0 }),
        getPcbVisualGroups: () => [{ pcbId: "pcb_1", group: pcbGroup }],
        refreshPcbPreviewGroup,
        resetPcbVisualOffset: vi.fn(),
        setPcbVisualOffset: vi.fn(),
      } as never,
      getMeasureTool: () => null,
      setMeasureMode: vi.fn(),
      switchSidebarTab: vi.fn(),
      recomputeProposals: mocks.recomputeProposals,
      rebuild3D: vi.fn(),
    });

    canvasListeners.get("pointermove")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(state.hoveredPcbId).toBe("pcb_1");
    expect(refreshPcbPreviewGroup).toHaveBeenCalled();

    canvasListeners.get("pointerdown")?.({ button: 0, clientX: 100, clientY: 100 });
    canvasListeners.get("pointerup")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(state.selectedPcbId).toBe("pcb_1");

    canvasListeners.get("dblclick")?.({ button: 0, clientX: 100, clientY: 100 });
    expect(mocks.setMovingPcb).toHaveBeenCalledWith("pcb_1");
  });

  it("never overwrites an existing custom SVG feature when customHoleSeq lags behind saved IDs", () => {
    state.model = {
      width: 80,
      depth: 80,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      features: [],
    };
    projectStore.dispatch(
      upsertCustomFeature({
        id: "user_hole_4",
        label: "SVG",
        sizeText: "wifi • 16mm",
        faceLabel: "Lid",
        feature: {
          id: "user_hole_4",
          kind: "svg",
          face: "lid",
          name: "wifi",
          polygons: [
            [
              [-0.5, -0.5],
              [0.5, -0.5],
              [0.5, 0.5],
              [-0.5, 0.5],
            ],
          ],
          aspect: 1,
          fillRule: "EvenOdd",
          u: 40,
          v: 60,
          size: 16,
          depth: 0.6,
          mode: "engrave",
        },
      }),
    );
    // Simulate reloading a project where customHoles.length (1) < max suffix (4)
    state.customHoleSeq = 3;
    enterPlacingTool({
      kind: "text",
      text: "TEXT",
      fontSize: 6,
      mode: "engrave",
      font: "sans",
      align: "center",
      rotation: 0,
      width: 20,
      height: 6,
    });

    handlePlacementCommit(
      { altKey: false } as PointerEvent,
      () => ({ point: new THREE.Vector3(20, 40, 32), normal: new THREE.Vector3(0, 0, 1), onLid: true }),
      {
        sceneManager: { getLidVisualOffset: () => ({ x: 0, y: 0 }) },
        recomputeProposals: mocks.recomputeProposals,
      } as never,
    );

    expect(state.doc.customHoles).toHaveLength(2);
    expect(state.doc.customHoles.some((h) => h.id === "user_hole_4" && h.feature.kind === "svg")).toBe(true);
    expect(state.doc.customHoles.some((h) => h.feature.kind === "text")).toBe(true);
  });
});
