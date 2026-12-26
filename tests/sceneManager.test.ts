import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { projectStore, selectPcb, state } from "../src/ui/state";

const mocks = vi.hoisted(() => ({
  setEditMode3d: vi.fn(),
  workerClear: vi.fn(),
  workerRequestBuild: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    setEditMode3d: mocks.setEditMode3d,
  },
}));

vi.mock("../src/ui/dom", () => {
  const element = (dataset: Record<string, string> = {}) => {
    const classes = new Set<string>();
    const listeners = new Map<string, (() => void)[]>();
    return {
      style: { display: "" },
      dataset,
      textContent: "",
      disabled: false,
      value: "",
      addEventListener(type: string, cb: () => void) {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      },
      click() {
        for (const cb of listeners.get("click") ?? []) cb();
      },
      replaceChildren() {},
      appendChild() {},
      classList: {
        toggle: (cls: string, force?: boolean) => {
          const add = force ?? !classes.has(cls);
          if (add) classes.add(cls);
          else classes.delete(cls);
        },
        add: (cls: string) => classes.add(cls),
        remove: (cls: string) => classes.delete(cls),
        contains: (cls: string) => classes.has(cls),
      },
      querySelectorAll: () => [],
    };
  };
  return {
    animateLidBtn: element(),
    boxSection: element(),
    export3mfBtn: element(),
    exportStlSelect: element(),
    exportSection: element(),
    fitCameraBtn: element(),
    metricsEl: element(),
    printWarningEl: element(),
    quickLidBtn: element(),
    sidebarEl: element(),
    status3d: element(),
    lidViewMenu: element(),
    visibilityMenu: element(),
    visibilityMenuBtn: element(),
    visibilityMenuWrap: element(),
    lidViewBtns: [element({ lidView: "closed" }), element({ lidView: "exploded" }), element({ lidView: "flat" })],
    viewBarEl: element(),
  };
});

vi.mock("../src/ui/mobileMenus", () => ({
  syncViewMenuVisibility: vi.fn(),
}));

vi.mock("../src/ui/viewport/cadWorkerClient", () => ({
  createCadWorkerClient: () => ({
    clear: mocks.workerClear,
    requestBuild: mocks.workerRequestBuild,
    warmUp: vi.fn(),
    exportStl: vi.fn(),
    export3mf: vi.fn(),
  }),
}));

vi.mock("../src/ui/viewport/sceneHardware", () => ({
  bindColorPickersAndSwatches: vi.fn(),
  bindToolbarMenus: vi.fn(() => ({ closeLidMenu: vi.fn() })),
  buildAssemblyInsertsGroup: vi.fn(() => null),
  buildAssemblyScrewsGroup: vi.fn(() => null),
  buildDinPivotGroup: vi.fn(() => null),
  buildLidAssemblyGroup: vi.fn(() => null),
  buildScrewGuidesGroup: vi.fn(() => null),
  canExportStlPart: vi.fn(() => false),
  renderPrintWarningsBanner: vi.fn(),
  renderVisibilityMenu: vi.fn(),
  resolveStlExportFilename: vi.fn(() => "box.stl"),
  syncColorControls: vi.fn(),
  updateExportSelectOptions: vi.fn(),
}));

vi.mock("../src/ui/viewport/sceneSection", () => ({
  createSectionController: () => ({
    syncBounds: vi.fn(),
    applyClipping: vi.fn(),
    dispose: vi.fn(),
  }),
}));

vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
}));

import { createSceneManager } from "../src/ui/viewport/sceneManager";

describe("sceneManager.rebuild3D when enclosure is removed", () => {
  beforeEach(() => {
    projectStore.replace({ ...createDefaultProjectConfig(), freeBox: false, pcbs: [] });
    state.activePlacements = [];
    state.hoveredPcbId = "pcb_1";
    selectPcb("pcb_1");
    state.editMode3d = true;
    mocks.setEditMode3d.mockClear();
    mocks.workerClear.mockClear();
    mocks.workerRequestBuild.mockClear();
  });

  it("refreshes shadowMap, clears hoveredPcbId, and exits edit mode when no enclosure remains", () => {
    const renderer = { shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false } };
    const viewport = {
      scene: new THREE.Scene(),
      renderer,
      controls: { enabled: true },
      resize: vi.fn(),
      setGroundZ: vi.fn(),
      invalidate: vi.fn(),
      fitToBox: vi.fn(),
    };

    const manager = createSceneManager(viewport as never, {
      setSaveEnabled: vi.fn(),
      refreshCustomHighlight: vi.fn(),
    });

    manager.rebuild3D();

    expect(mocks.workerClear).toHaveBeenCalledOnce();
    expect(renderer.shadowMap.needsUpdate).toBe(true);
    expect(state.hoveredPcbId).toBeNull();
    expect(mocks.setEditMode3d).toHaveBeenCalledWith(false);
    expect(viewport.invalidate).toHaveBeenCalled();
  });

  it("keeps lidViewBtns and animateLidBtn mutually exclusive during animation", async () => {
    const dom = await import("../src/ui/dom");
    const renderer = { shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false } };
    const viewport = {
      scene: new THREE.Scene(),
      renderer,
      controls: { enabled: true, autoRotate: false, autoRotateSpeed: 0 },
      resize: vi.fn(),
      setGroundZ: vi.fn(),
      invalidate: vi.fn(),
      fitToBox: vi.fn(),
    };
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn(() => 99);
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      createSceneManager(viewport as never, {
        setSaveEnabled: vi.fn(),
        refreshCustomHighlight: vi.fn(),
      });
      state.showLid = true;
      state.lidViewMode = "exploded";
      dom.lidViewBtns[1].classList.add("active");

      // Start animation: animateLidBtn active, exploded inactive
      (dom.animateLidBtn as unknown as { click(): void }).click();
      expect(dom.animateLidBtn.classList.contains("active")).toBe(true);
      expect(dom.lidViewBtns.some((b) => b.classList.contains("active"))).toBe(false);

      // Stop animation: animateLidBtn inactive, exploded restored active
      (dom.animateLidBtn as unknown as { click(): void }).click();
      expect(dom.animateLidBtn.classList.contains("active")).toBe(false);
      expect(dom.lidViewBtns[1].classList.contains("active")).toBe(true);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
