import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

// UI boot smoke test: loads src/main.ts against real index.html IDs
// with a minimal DOM + mocked WebGLRenderer (no jsdom dependency).
// Catches: init TDZ (e.g. synchronous callback in createThreeViewport),
// missing DOM IDs in index.html, incomplete registerActions, listener crashes.

class FakeClassList {
  private set = new Set<string>();
  add(...cls: string[]) {
    for (const c of cls) this.set.add(c);
  }
  remove(...cls: string[]) {
    for (const c of cls) this.set.delete(c);
  }
  toggle(c: string, force?: boolean) {
    const next = force ?? !this.set.has(c);
    if (next) this.set.add(c);
    else this.set.delete(c);
    return next;
  }
  contains(c: string) {
    return this.set.has(c);
  }
}

class FakeElement {
  id = "";
  tagName: string;
  className = "";
  classList = new FakeClassList();
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  textContent = "";
  innerHTML = "";
  value = "";
  title = "";
  type = "";
  disabled = false;
  clientWidth = 800;
  clientHeight = 600;
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  private listeners = new Map<string, ((e: unknown) => void)[]>();

  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
  }
  appendChild(child: FakeElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  removeChild(child: FakeElement) {
    this.children = this.children.filter((c) => c !== child);
    child.parentElement = null;
    return child;
  }
  remove() {
    this.parentElement?.removeChild(this);
  }
  addEventListener(ev: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(ev) ?? [];
    arr.push(fn);
    this.listeners.set(ev, arr);
  }
  removeEventListener(ev: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(ev);
    if (arr)
      this.listeners.set(
        ev,
        arr.filter((f) => f !== fn),
      );
  }
  dispatchEvent(ev: string, payload: Record<string, unknown> = {}) {
    const event = {
      type: ev,
      target: this,
      stopPropagation: () => {},
      preventDefault: () => {},
      ...payload,
    };
    for (const fn of this.listeners.get(ev) ?? []) fn(event);
  }
  click() {
    this.dispatchEvent("click");
  }
  focus() {}
  blur() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
  }
  getContext() {
    return {
      clearRect: () => {},
      fillRect: () => {},
      drawImage: () => {},
      strokeRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      arc: () => {},
      fill: () => {},
      save: () => {},
      restore: () => {},
      setLineDash: () => {},
      fillText: () => {},
      measureText: () => ({ width: 10 }),
    };
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string) {
    return findMatches(collectDescendants(this), selector);
  }
}

function collectDescendants(element: FakeElement): FakeElement[] {
  return element.children.flatMap((child) => [child, ...collectDescendants(child)]);
}

function matchesSimpleSelector(element: FakeElement, selector: string): boolean {
  if (selector === "*") return true;
  const tagMatch = selector.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch && element.tagName !== tagMatch[0].toUpperCase()) return false;
  for (const [, id] of selector.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
    if (element.id !== id) return false;
  }
  for (const [, className] of selector.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    if (!element.classList.contains(className)) return false;
  }
  for (const [, name, expected] of selector.matchAll(/\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/g)) {
    const actual = name.startsWith("data-")
      ? element.dataset[name.slice(5).replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())]
      : element.attributes.get(name);
    if (actual === undefined || (expected !== undefined && actual !== expected)) return false;
  }
  return Boolean(tagMatch || /[#.[\]]/.test(selector));
}

function matchesSelector(element: FakeElement, selector: string): boolean {
  const parts = selector.trim().split(/\s+/);
  if (!matchesSimpleSelector(element, parts[parts.length - 1])) return false;
  let ancestor = element.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (ancestor && !matchesSimpleSelector(ancestor, parts[i])) ancestor = ancestor.parentElement;
    if (!ancestor) return false;
    ancestor = ancestor.parentElement;
  }
  return true;
}

function findMatches(elements: FakeElement[], selector: string): FakeElement[] {
  const selectors = selector.split(",").map((s) => s.trim());
  return elements.filter((element) => selectors.some((part) => matchesSelector(element, part)));
}

function installFakeDomFromIndexHtml() {
  const html = fs.readFileSync(path.resolve("index.html"), "utf8");
  const byId = new Map<string, FakeElement>();

  // Parse the static tag tree needed by the ID and descendant selectors in the UI.
  const tagRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>/g;
  const allTags: { tag: string; attrs: string; el: FakeElement }[] = [];
  const tagStack: FakeElement[] = [];
  const voidTags = new Set([
    "AREA",
    "BASE",
    "BR",
    "COL",
    "EMBED",
    "HR",
    "IMG",
    "INPUT",
    "LINK",
    "META",
    "PARAM",
    "SOURCE",
    "TRACK",
    "WBR",
  ]);
  for (const m of html.matchAll(tagRe)) {
    const rawTag = m[0];
    const [, tag, attrs] = m;
    if (rawTag.startsWith("</")) {
      const closeIdx = tagStack.map((el) => el.tagName).lastIndexOf(tag.toUpperCase());
      if (closeIdx >= 0) tagStack.length = closeIdx;
      continue;
    }
    const el = new FakeElement(tag);
    tagStack[tagStack.length - 1]?.appendChild(el);
    const idMatch = attrs.match(/\bid="([^"]+)"/);
    if (idMatch) {
      el.id = idMatch[1];
      byId.set(el.id, el);
    }
    for (const [, name, value = ""] of attrs.matchAll(/\b([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:="([^"]*)")?/g)) {
      el.attributes.set(name, value);
    }
    const clsMatch = attrs.match(/\bclass="([^"]+)"/);
    if (clsMatch) {
      el.className = clsMatch[1];
      for (const c of clsMatch[1].split(/\s+/)) if (c) el.classList.add(c);
    }
    const valMatch = attrs.match(/\bvalue="([^"]+)"/);
    if (valMatch) el.value = valMatch[1];
    for (const dm of attrs.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/g)) {
      const camel = dm[1].replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
      el.dataset[camel] = dm[2];
    }
    allTags.push({ tag, attrs, el });
    if (!voidTags.has(el.tagName) && !rawTag.endsWith("/>")) tagStack.push(el);
  }

  const body = allTags.find(({ tag }) => tag.toUpperCase() === "BODY")?.el ?? new FakeElement("body");
  const winListeners = new Map<string, ((e: unknown) => void)[]>();
  const animationFrames = new Map<number, FrameRequestCallback>();
  let nextAnimationFrameId = 1;

  const fakeDocument = {
    body,
    activeElement: null,
    getElementById(id: string) {
      return byId.get(id) ?? null;
    },
    createElement(tag: string) {
      return new FakeElement(tag);
    },
    querySelectorAll(selector: string) {
      return findMatches(
        allTags.map(({ el }) => el),
        selector,
      );
    },
    querySelector(selector: string) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    addEventListener(ev: string, fn: (e: unknown) => void) {
      const arr = winListeners.get(ev) ?? [];
      arr.push(fn);
      winListeners.set(ev, arr);
    },
  };

  const fakeWindow = {
    devicePixelRatio: 1,
    addEventListener(ev: string, fn: (e: unknown) => void) {
      const arr = winListeners.get(ev) ?? [];
      arr.push(fn);
      winListeners.set(ev, arr);
    },
    dispatchEvent(ev: string, payload: Record<string, unknown> = {}) {
      const event = {
        type: ev,
        target: body,
        preventDefault: () => {},
        stopPropagation: () => {},
        ...payload,
      };
      for (const fn of winListeners.get(ev) ?? []) fn(event);
    },
    removeEventListener(ev: string, fn: (e: unknown) => void) {
      const arr = winListeners.get(ev);
      if (arr)
        winListeners.set(
          ev,
          arr.filter((f) => f !== fn),
        );
    },
  };

  Object.assign(globalThis, {
    document: fakeDocument,
    window: fakeWindow,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = nextAnimationFrameId++;
      animationFrames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: () => {},
    HTMLElement: FakeElement,
    HTMLButtonElement: FakeElement,
    HTMLInputElement: FakeElement,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });

  return {
    byId,
    fakeDocument,
    fakeWindow,
    pendingAnimationFrames: () => animationFrames.size,
    flushAnimationFrames: () => {
      const pendingFrames = [...animationFrames.values()];
      animationFrames.clear();
      for (const callback of pendingFrames) callback(0);
    },
  };
}

vi.mock("manifold-3d", () => ({
  default: vi.fn(async () => ({ setup: () => {} })),
}));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "mock.wasm" }));
vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    domElement = new FakeElement("canvas");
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

describe("UI boot smoke test", () => {
  it("loads src/main.ts without runtime errors and validates basic interactions", async () => {
    const { byId, fakeWindow, pendingAnimationFrames, flushAnimationFrames } = installFakeDomFromIndexHtml();

    await expect(import("../src/main")).resolves.toBeDefined();
    const { projectStore, state } = await import("../src/ui/state");
    const dom = await import("../src/ui/dom");

    expect(dom.sidebarTabBtns).toHaveLength(4);
    expect(dom.formPillBtns).toHaveLength(5);
    expect(dom.lidPillBtns).toHaveLength(5);
    expect(dom.wallThickBtns).toHaveLength(4);
    expect(dom.ventPillBtns).toHaveLength(4);

    dom.sidebarTabBtns.find((btn) => btn.dataset.tab === "box")!.click();
    expect(byId.get("tab-pane-box")!.classList.contains("active")).toBe(true);

    dom.formPillBtns.find((btn) => btn.dataset.form === "round")!.click();
    expect(projectStore.getSnapshot().boxForm).toBe("round");
    dom.lidPillBtns.find((btn) => btn.dataset.lid === "open")!.click();
    expect(projectStore.getSnapshot().lidStyle).toBe("open");
    dom.wallThickBtns.find((btn) => btn.dataset.wall === "3")!.click();
    expect(projectStore.getSnapshot().wallThickness).toBe(3);
    dom.ventPillBtns.find((btn) => btn.dataset.vent === "sides")!.click();
    expect(projectStore.getSnapshot().ventilation).toBe("sides");

    expect(pendingAnimationFrames()).toBe(1);
    flushAnimationFrames();
    expect(pendingAnimationFrames()).toBe(0);
    fakeWindow.dispatchEvent("keydown", { key: "x", target: byId.get("reinforced-btn") });
    expect(pendingAnimationFrames()).toBe(1);
    flushAnimationFrames();
    expect(pendingAnimationFrames()).toBe(0);

    // All critical elements were found in index.html and wired up
    const toggleMeasure = byId.get("toggle-measure")!;
    expect(toggleMeasure).toBeTruthy();

    // Basic UI interactions (no exceptions on registered actions)
    expect(() => toggleMeasure.click()).not.toThrow();
    expect(() => toggleMeasure.click()).not.toThrow();

    const reinforcedBtn = byId.get("reinforced-btn")!;
    expect(() => reinforcedBtn.click()).not.toThrow();
    expect(projectStore.getSnapshot().reinforced).toBe(true);
    expect(state.model.reinforced).toBe(true);

    const undoBtn = byId.get("undo-project")!;
    const redoBtn = byId.get("redo-project")!;
    expect(undoBtn.disabled).toBe(false);
    undoBtn.click();
    expect(projectStore.getSnapshot().reinforced).toBe(false);
    expect(state.model.reinforced).toBeFalsy();
    expect(redoBtn.disabled).toBe(false);
    redoBtn.click();
    expect(projectStore.getSnapshot().reinforced).toBe(true);
    expect(state.model.reinforced).toBe(true);

    fakeWindow.dispatchEvent("keydown", {
      key: "z",
      ctrlKey: true,
      shiftKey: false,
      target: byId.get("reinforced-btn"),
    });
    expect(projectStore.getSnapshot().reinforced).toBe(false);
    fakeWindow.dispatchEvent("keydown", {
      key: "z",
      ctrlKey: true,
      shiftKey: true,
      target: byId.get("reinforced-btn"),
    });
    expect(projectStore.getSnapshot().reinforced).toBe(true);

    fakeWindow.dispatchEvent("keydown", {
      key: "z",
      ctrlKey: true,
      shiftKey: false,
      target: byId.get("project-input"),
    });
    expect(projectStore.getSnapshot().reinforced).toBe(true);

    const resetAutoPortsBtn = byId.get("reset-auto-ports")!;
    expect(() => resetAutoPortsBtn.click()).not.toThrow();

    const { actions } = await import("../src/ui/actions");
    const { createDefaultProjectConfig, parseProject, serializeProjectConfig } = await import("../src/cad/project");
    const THREE = await import("three");
    projectStore.replace(createDefaultProjectConfig());

    const pcb = { id: "history-pcb", name: "History PCB", width: 50, depth: 30, height: 10, holeInset: 0 };
    state.loadedPcb3dMap.set("history-pcb", {
      group: new THREE.Group(),
      info: { scale: 1, minX: 0, minY: 0, minZ: 0, widthMm: 50, depthMm: 30, heightMm: 10 },
      alignedToJson: false,
    });
    state.loadedPcb3dSources.set("history-pcb", {
      name: "History PCB",
      objText: "v 0 0 0\nv 50 30 10\n",
    });
    actions.dispatchProject({ label: "Import PCB", reduce: (doc) => ({ ...doc, pcbs: [pcb] }) });
    actions.dispatchProject({ label: "Delete PCB", reduce: (doc) => ({ ...doc, pcbs: [] }) });
    actions.evictPcb3dCache("history-pcb");

    expect(projectStore.undo()).toBe(true);
    expect(state.doc.pcbs.map((item) => item.id)).toContain("history-pcb");
    expect(state.loadedPcb3dMap.has("history-pcb")).toBe(true);
    const saved = serializeProjectConfig(state.doc, Object.fromEntries(state.loadedPcb3dSources));
    expect(parseProject(saved).pcb3dSources["history-pcb"].objText).toContain("v 50 30 10");
  });

  it("cadWorkerClient coalesces rapid rebuilds and drops stale responses", async () => {
    const posted: { type: string; reqId?: number; model?: { width: number } }[] = [];
    let workerInstance: { onmessage: ((ev: { data: unknown }) => void) | null } | null = null;
    class FakeWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      constructor() {
        workerInstance = this;
      }
      postMessage(msg: { type: string; reqId?: number; model?: { width: number } }) {
        posted.push(msg);
      }
    }
    const prevWorker = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = FakeWorker;
    try {
      const { createCadWorkerClient } = await import("../src/ui/cadWorkerClient");
      const builtVols: number[] = [];
      const client = createCadWorkerClient({
        onBuilt: (r) => builtVols.push(r.totalVol),
        onError: () => {},
      });
      const mkModel = (width: number) => ({
        width,
        depth: 40,
        height: 20,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        cornerRadius: 3,
        lidClosure: "snap" as const,
        features: [],
      });

      // 3 rapid requests: only the 1st starts immediately, the next 2 coalesce into one (width=100)
      client.requestBuild(mkModel(60), 2.4);
      client.requestBuild(mkModel(80), 2.4);
      client.requestBuild(mkModel(100), 2.4);
      expect(posted).toHaveLength(1);
      expect(posted[0].model?.width).toBe(60);

      const dummyMesh = { vertices: new Float32Array(), normals: new Float32Array(), triangles: new Uint32Array() };
      // Build 1 finishes (stale since build 100 is queued) -> must not call onBuilt, must start build width=100
      workerInstance!.onmessage!({
        data: {
          type: "built",
          reqId: posted[0].reqId,
          box: dummyMesh,
          lid: null,
          din: null,
          totalVol: 111,
          elapsedMs: 5,
        },
      });
      expect(builtVols).toEqual([]);
      expect(posted).toHaveLength(2);
      expect(posted[1].model?.width).toBe(100);

      // Build 2 finishes (latest) -> calls onBuilt
      workerInstance!.onmessage!({
        data: {
          type: "built",
          reqId: posted[1].reqId,
          box: dummyMesh,
          lid: null,
          din: null,
          totalVol: 222,
          elapsedMs: 4,
        },
      });
      expect(builtVols).toEqual([222]);
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
  });

  it("cadWorkerClient unblocks pending STL exports, terminates dead worker, and flushes queued build on crash", async () => {
    const instances: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: ((ev: { message?: string }) => void) | null;
      onmessageerror: (() => void) | null;
      terminated: boolean;
      posted: { type: string; reqId?: number; model?: { width: number } }[];
    }[] = [];

    class CrashableWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: ((ev: { message?: string }) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      posted: { type: string; reqId?: number; model?: { width: number } }[] = [];
      constructor() {
        instances.push(this);
      }
      postMessage(msg: { type: string; reqId?: number; model?: { width: number } }) {
        this.posted.push(msg);
      }
      terminate() {
        this.terminated = true;
      }
    }

    const prevWorker = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = CrashableWorker;
    try {
      const { createCadWorkerClient } = await import("../src/ui/cadWorkerClient");
      const errors: string[] = [];
      const builtVols: number[] = [];
      const client = createCadWorkerClient({
        onBuilt: (r) => builtVols.push(r.totalVol),
        onError: (msg) => errors.push(msg),
      });
      const mkModel = (width: number) => ({
        width,
        depth: 40,
        height: 20,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        cornerRadius: 3,
        lidClosure: "snap" as const,
        features: [],
      });

      // Build 1 starts in worker #1, build 2 queues behind it, and two STL exports are requested
      client.requestBuild(mkModel(60), 2.4);
      client.requestBuild(mkModel(90), 2.4);
      const stlBoxPromise = client.exportStl("box");
      const stlLidPromise = client.exportStl("lid");
      expect(instances).toHaveLength(1);

      // Worker #1 crashes with WASM trap
      instances[0].onerror!({ message: "RuntimeError: unreachable" });

      // Pending STL promises must resolve to null instead of hanging forever
      const raceTimeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 50));
      await expect(Promise.race([stlBoxPromise, raceTimeout])).resolves.toBeNull();
      await expect(Promise.race([stlLidPromise, raceTimeout])).resolves.toBeNull();

      expect(errors).toEqual(["RuntimeError: unreachable"]);
      expect(instances[0].terminated).toBe(true);

      // Queued build (width=90) must be dispatched on a fresh worker #2
      expect(instances).toHaveLength(2);
      expect(instances[1].posted).toHaveLength(1);
      expect(instances[1].posted[0].model?.width).toBe(90);

      const dummyMesh = { vertices: new Float32Array(), normals: new Float32Array(), triangles: new Uint32Array() };
      instances[1].onmessage!({
        data: {
          type: "built",
          reqId: instances[1].posted[0].reqId,
          box: dummyMesh,
          lid: null,
          din: null,
          totalVol: 333,
          elapsedMs: 6,
        },
      });
      expect(builtVols).toEqual([333]);
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
  });
});
