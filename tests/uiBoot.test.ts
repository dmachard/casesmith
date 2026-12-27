// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { loadIndexHtml, mountIndexHtml } from "./helpers/domTestEnv";
import { readBundledCss } from "./helpers/readCss";

// UI boot smoke test: loads src/main.ts against real index.html IDs
// under happy-dom with a mocked WebGLRenderer.
// Catches: init TDZ (e.g. synchronous callback in createThreeViewport),
// missing DOM IDs in index.html, incomplete registerActions, listener crashes.

vi.mock("manifold-3d", () => ({
  default: vi.fn(async () => ({ setup: () => {} })),
}));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "mock.wasm" }));
vi.mock("../src/fontLoader", () => ({ createFetchFontLoader: () => null }));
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

describe("UI boot smoke test", () => {
  it("loads src/main.ts without runtime errors and validates basic interactions", async () => {
    const { getById, pendingAnimationFrames, flushAnimationFrames } = mountIndexHtml();

    await expect(import("../src/main")).resolves.toBeDefined();
    const { cancelActiveTool, projectStore, state } = await import("../src/ui/state");
    const dom = await import("../src/ui/dom");

    expect(dom.sidebarTabBtns).toHaveLength(3);
    expect(dom.formPillBtns).toHaveLength(2);
    expect(dom.lidPillBtns).toHaveLength(8);
    expect(dom.wallThickInput.value).toBe("2");
    expect(dom.lidVentBtn).toBeDefined();

    const smaPresetBtn = dom.customPresetGrid.children[3] as HTMLButtonElement;
    const presetNameSpan = smaPresetBtn.querySelector<HTMLElement>(".pr-name")!;
    const presetDimSpan = smaPresetBtn.querySelector<HTMLElement>(".pr-dim")!;
    expect(presetNameSpan).not.toBeNull();
    expect(presetNameSpan.dataset.i18n).toBe("preset.sma");
    expect(presetNameSpan.textContent).toBe("Antenna mount");
    expect(presetDimSpan.textContent).toBe("Ø6.5 mm");
    const { setLang } = await import("../src/ui/i18n");
    setLang("fr");
    expect(presetNameSpan.textContent).toBe("Support antenne");
    setLang("en");
    expect(presetNameSpan.textContent).toBe("Antenna mount");

    expect(dom.sidebarTabBtns.map((btn) => btn.dataset.tab)).toEqual(["box", "lid", "custom"]);
    expect(getById("tab-pane-box").classList.contains("active")).toBe(true);
    expect(getById("app-version").textContent).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(getById("orbit-hint").textContent?.trim()).toBe(
      "Drag: rotate · Right-drag: pan · Wheel: zoom · Double-click face: edit",
    );
    const animateLidBtn = getById<HTMLButtonElement>("animate-lid");
    expect(animateLidBtn.title).toBe("Animate");
    const export3mfBtn = getById<HTMLButtonElement>("export-3mf");
    expect(export3mfBtn.textContent?.trim()).toBe("3MF");
    const exportStlSelect = getById<HTMLSelectElement>("export-stl-select");
    expect(exportStlSelect.options.length).toBeGreaterThanOrEqual(7);
    const touchEditBtn = getById<HTMLButtonElement>("toggle-touch-edit");
    expect(touchEditBtn.textContent?.trim()).toBe("Edit");
    const fitCameraBtn = getById<HTMLButtonElement>("fit-camera-btn");
    expect(fitCameraBtn.getAttribute("aria-label")).toBe("Fit");
    fitCameraBtn.click();
    const optGroups = Array.from(document.querySelectorAll<HTMLDetailsElement>("#tab-pane-box details.opt-group"));
    expect(optGroups.length).toBe(3);
    expect(optGroups[0]?.open).toBe(true);
    expect(optGroups[1]?.open).toBe(false);
    expect(optGroups[2]?.open).toBe(false);
    const lidGroups = Array.from(document.querySelectorAll<HTMLDetailsElement>("#tab-pane-lid details.opt-group"));
    expect(lidGroups.length).toBe(2);
    expect(lidGroups[0]?.open).toBe(true);
    expect(lidGroups[1]?.open).toBe(false);
    expect(document.querySelectorAll("#wall-pattern-pills .pat-ico").length).toBe(13);
    expect(document.querySelectorAll("#lid-pattern-pills .pat-ico").length).toBe(13);
    touchEditBtn.click();
    expect(touchEditBtn.classList.contains("active")).toBe(true);
    touchEditBtn.click();
    expect(touchEditBtn.classList.contains("active")).toBe(false);
    setLang("fr");
    expect(animateLidBtn.title).toBe("Animer");
    expect(getById("brand-tagline").textContent).toBe("Concevez vos boîtes et boîtiers imprimables en 3D.");
    setLang("en");
    expect(getById("brand-tagline").textContent).toBe("Design your own 3D-printable boxes and enclosures.");
    const hideGridBtn = document.querySelector<HTMLButtonElement>('#grid-pills [data-grid="hide"]')!;
    const showGridBtn = document.querySelector<HTMLButtonElement>('#grid-pills [data-grid="show"]')!;
    expect(hideGridBtn).not.toBeNull();
    expect(showGridBtn.classList.contains("selected")).toBe(true);
    hideGridBtn.click();
    expect(hideGridBtn.classList.contains("selected")).toBe(true);
    expect(showGridBtn.classList.contains("selected")).toBe(false);
    showGridBtn.click();
    expect(showGridBtn.classList.contains("selected")).toBe(true);
    // Switching language must not reset #status-3d to "Loading 3D engine…" once built
    const statusEl = getById("status-3d");
    delete statusEl.dataset.i18n;
    statusEl.textContent = "80×60×35 mm (4 ms)";
    setLang("fr");
    expect(statusEl.textContent).not.toContain("Chargement");
    setLang("en");
    expect(statusEl.textContent).not.toContain("Loading");
    expect(getById("github-link").getAttribute("href")).toBe("https://github.com/dmachard/casesmith");
    expect(document.getElementById("github-icon")).not.toBeNull();
    expect(getById("brand-icon").getAttribute("src")).toBe("/favicon.svg?v=3");
    expect(document.getElementById("brand-tagline")).not.toBeNull();
    const indexHtml = loadIndexHtml();
    expect(indexHtml).toContain("Design your own 3D-printable boxes and enclosures.");
    expect(indexHtml).toContain('href="/favicon.svg?v=3"');
    expect(fs.existsSync(path.resolve("public/favicon.svg"))).toBe(true);

    dom.sidebarTabBtns.find((btn) => btn.dataset.tab === "custom")!.click();
    expect(getById("tab-pane-custom").classList.contains("active")).toBe(true);
    expect(getById("custom-editor-section").style.display).toBe("none");
    expect(getById("pcb-import-panel").style.display).toBe("none");
    expect(getById("pcb-list-section").style.display).toBe("none");
    getById<HTMLButtonElement>("custom-pcb-btn").click();
    expect(getById("custom-editor-section").style.display).toBe("flex");
    expect(getById("pcb-import-panel").style.display).toBe("flex");
    getById<HTMLButtonElement>("custom-pcb-btn").click();
    expect(getById("custom-editor-section").style.display).toBe("none");
    expect(getById("pcb-import-panel").style.display).toBe("none");
    const fontSelect = getById<HTMLSelectElement>("custom-text-font-select");
    expect(fontSelect.options.length).toBeGreaterThanOrEqual(6);
    fontSelect.value = "orbitron";
    fontSelect.dispatchEvent(new Event("change"));
    expect(fontSelect.value).toBe("orbitron");
    getById<HTMLButtonElement>("custom-hole-btn").click();
    document.querySelector<HTMLButtonElement>('#custom-diam-mode [data-mode="pocket"]')!.click();
    const holeDepth = getById<HTMLInputElement>("custom-diam-depth");
    holeDepth.value = "1.4";
    getById<HTMLButtonElement>("place-custom-diam").click();
    expect(state.tool.mode).toBe("placing");
    if (state.tool.mode === "placing" && state.tool.item.kind === "hole") {
      expect(state.tool.item.mode).toBe("pocket");
      expect(state.tool.item.depth).toBe(1.4);
    }
    getById<HTMLButtonElement>("custom-hole-btn").click();
    dom.sidebarTabBtns.find((btn) => btn.dataset.tab === "lid")!.click();
    const lidThickInput = getById<HTMLInputElement>("lid-thick-input");
    const lidClearanceInput = getById<HTMLInputElement>("lid-clearance-input");
    lidThickInput.value = "3.2";
    lidThickInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().lidThickness).toBe(3.2);
    const floorThickInput = getById<HTMLInputElement>("floor-thick-input");
    floorThickInput.value = "3.6";
    floorThickInput.dispatchEvent(new Event("change"));
    expect((projectStore.getSnapshot() as unknown as Record<string, unknown>).floorThickness).toBe(3.6);
    getById<HTMLButtonElement>("undo-project").click();
    expect((projectStore.getSnapshot() as unknown as Record<string, unknown>).floorThickness).toBe(2);
    getById<HTMLButtonElement>("redo-project").click();
    expect((projectStore.getSnapshot() as unknown as Record<string, unknown>).floorThickness).toBe(3.6);
    const stackableBtn = getById<HTMLButtonElement>("stackable-btn");
    stackableBtn.click();
    expect(projectStore.getSnapshot().stackable).toBe(true);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().stackable).toBe(false);
    const domedLidBtn = getById<HTMLButtonElement>("domed-lid-btn");
    domedLidBtn.click();
    expect(projectStore.getSnapshot().domedLid).toBe(true);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().domedLid).toBe(false);
    getById<HTMLButtonElement>("reinforced-btn").click();
    expect(projectStore.getSnapshot().reinforced).toBe(true);
    getById<HTMLButtonElement>("reinforced-exterior-btn").click();
    expect(projectStore.getSnapshot().reinforcedExterior).toBe(true);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().reinforcedExterior).toBe(false);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().reinforced).toBe(false);
    getById<HTMLButtonElement>("magnet-closure-btn").click();
    expect(projectStore.getSnapshot().magnetClosure).toBe(true);
    dom.magnetSizeBtns.find((b) => b.dataset.magsize === "8x3")!.click();
    expect(projectStore.getSnapshot().magnetSize).toBe("8x3");
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().magnetSize).toBe("6x2");
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().magnetClosure).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-lid="snap"]')!.click();
    getById<HTMLButtonElement>("lid-snap-latches-btn").click();
    expect(projectStore.getSnapshot().snapLatches).toBe(true);
    expect(state.model.snapLatches).toBe(true);
    getById<HTMLButtonElement>("undo-project").click();
    getById<HTMLButtonElement>("hinge-stop-btn").click();
    expect(projectStore.getSnapshot().hingeStop).toBe(true);
    const angleInput = getById<HTMLInputElement>("hinge-stop-angle-input");
    angleInput.value = "120";
    angleInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().hingeStopAngle).toBe(120);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().hingeStopAngle).toBe(95);
    getById<HTMLButtonElement>("undo-project").click();
    expect(projectStore.getSnapshot().hingeStop).toBe(false);
    lidClearanceInput.value = "0.15";
    lidClearanceInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().lidClearance).toBe(0.15);
    getById<HTMLButtonElement>("slide-thumb-btn").click();
    expect(projectStore.getSnapshot().slideThumbNotch).toBe(true);
    dom.slideStyleBtns.find((btn) => btn.dataset.slideStyle === "outer")!.click();
    expect(projectStore.getSnapshot().slideOuter).toBe(true);
    expect(projectStore.getSnapshot().slideStyle).toBe("outer");
    dom.slideStyleBtns.find((btn) => btn.dataset.slideStyle === "flush")!.click();
    expect(projectStore.getSnapshot().slideStyle).toBe("flush");
    getById<HTMLButtonElement>("lid-chamfer-btn").click();
    expect(projectStore.getSnapshot().lidChamfer).toBe(true);
    const lidChamferSize = getById<HTMLInputElement>("lid-chamfer-size-input");
    lidChamferSize.value = "0.9";
    lidChamferSize.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().lidChamferSize).toBe(0.9);
    getById<HTMLButtonElement>("lid-flutes-btn").click();
    expect(projectStore.getSnapshot().lidFlutes).toBe(true);
    expect(getById("lid-pattern-row").style.display).toBe("flex");
    const lidRibsBtn = getById<HTMLButtonElement>("lid-ribs-btn");
    expect(lidRibsBtn.style.display).toBe("flex");
    lidRibsBtn.click();
    expect(projectStore.getSnapshot().lidRibs).toBe(true);
    expect(lidRibsBtn.classList.contains("selected")).toBe(true);
    dom.lidPatternBtns.find((btn) => btn.dataset.pattern === "geo")!.click();
    expect(projectStore.getSnapshot().lidPattern).toBe("geo");

    dom.sidebarTabBtns.find((btn) => btn.dataset.tab === "box")!.click();
    expect(getById("tab-pane-box").classList.contains("active")).toBe(true);
    expect(dom.formPillBtns.map((btn) => btn.dataset.form)).toEqual(["box", "round"]);
    expect(getById("pcb-mount-section").style.display).toBe("none");

    const slopedFaceBtn = getById<HTMLButtonElement>("sloped-face-btn");
    expect(slopedFaceBtn.style.display).toBe("flex");
    getById<HTMLButtonElement>("feet-btn").click();
    expect(projectStore.getSnapshot().feet).toBe(true);
    const feetHeightInput = getById<HTMLInputElement>("feet-height-input");
    feetHeightInput.value = "6";
    feetHeightInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().feetHeight).toBe(6);
    getById<HTMLButtonElement>("handles-btn").click();
    expect(projectStore.getSnapshot().handles).toBe(true);
    getById<HTMLButtonElement>("din-clip-btn").click();
    expect(projectStore.getSnapshot().dinRailClip).toBe(true);
    const handleW = getById<HTMLInputElement>("handle-w-input");
    handleW.value = "32";
    handleW.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().handleWidth).toBe(32);
    const handleH = getById<HTMLInputElement>("handle-h-input");
    handleH.value = "11";
    handleH.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().handleHeight).toBe(11);
    getById<HTMLButtonElement>("wall-flutes-btn").click();
    expect(getById("wall-pattern-row").style.display).toBe("flex");
    dom.wallPatternBtns.find((btn) => btn.dataset.pattern === "geo")!.click();
    expect(projectStore.getSnapshot().wallPattern).toBe("geo");
    getById<HTMLButtonElement>("wall-flutes-btn").click();
    expect(projectStore.getSnapshot().wallFlutes).toBe(false);
    slopedFaceBtn.click();
    expect(projectStore.getSnapshot().slopedFace).toBe(true);
    expect(getById<HTMLButtonElement>("gasket-groove-btn").disabled).toBe(true);
    expect(getById("gasket-groove-btn").style.opacity).toBe("0.35");
    expect(stackableBtn.disabled).toBe(true);
    expect(stackableBtn.style.opacity).toBe("0.35");
    expect(getById("stackable-preview-row").style.display).toBe("none");
    stackableBtn.click();
    expect(projectStore.getSnapshot().stackable).toBe(false);
    slopedFaceBtn.click();
    expect(projectStore.getSnapshot().slopedFace).toBe(false);
    expect(stackableBtn.disabled).toBe(false);
    expect(stackableBtn.style.opacity).toBe("1");

    dom.formPillBtns.find((btn) => btn.dataset.form === "round")!.click();
    expect(projectStore.getSnapshot().boxForm).toBe("round");
    expect(slopedFaceBtn.style.display).toBe("none");
    dom.lidPillBtns.find((btn) => btn.dataset.lid === "open")!.click();
    expect(projectStore.getSnapshot().lidStyle).toBe("open");
    dom.lidPillBtns.find((btn) => btn.dataset.lid === "screws")!.click();
    expect(getById("screw-opts").style.display).toBe("flex");
    getById<HTMLButtonElement>("screws-inverted-btn").click();
    expect(projectStore.getSnapshot().screwsInverted).toBe(true);
    expect(state.model.screwsInverted).toBe(true);
    getById<HTMLButtonElement>("screws-inverted-btn").click();
    expect(projectStore.getSnapshot().screwsInverted).toBe(false);
    dom.lidPillBtns.find((btn) => btn.dataset.lid === "open")!.click();
    dom.wallThickInput.value = "3";
    dom.wallThickInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().wallThickness).toBe(3);
    getById<HTMLButtonElement>("vent-toggle-btn").click();
    expect(projectStore.getSnapshot().ventilation).toBe("sides");
    getById<HTMLButtonElement>("lid-vent-btn").click();
    expect(projectStore.getSnapshot().ventilation).toBe("both");
    getById<HTMLButtonElement>("vent-toggle-btn").click();
    expect(projectStore.getSnapshot().ventilation).toBe("lid");
    getById<HTMLButtonElement>("lid-vent-btn").click();
    expect(projectStore.getSnapshot().ventilation).toBe("none");

    dom.formPillBtns.find((btn) => btn.dataset.form === "box")!.click();
    const cornerToggle = getById<HTMLButtonElement>("corner-toggle-btn");
    expect(getById("corner-opts-row").style.display).toBe("none");
    cornerToggle.click();
    expect(projectStore.getSnapshot().cornerStyle).toBe("rounded");
    expect(getById("corner-opts-row").style.display).toBe("flex");
    cornerToggle.click();
    expect(projectStore.getSnapshot().cornerStyle).toBe("square");
    expect(getById("corner-opts-row").style.display).toBe("none");

    const dividersBtn = getById<HTMLButtonElement>("dividers-btn");
    dividersBtn.click();
    expect(projectStore.getSnapshot().dividers).toBe(true);
    expect(getById("dividers-opts-row").style.display).toBe("flex");
    expect(getById("dividers-dims-row").style.display).toBe("flex");
    dom.dividerDirBtns.find((btn) => btn.dataset.divdir === "both")!.click();
    expect(projectStore.getSnapshot().dividerDir).toBe("both");
    dom.dividerCountInput.value = "5";
    dom.dividerCountInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().dividerCount).toBe(5);
    dom.dividerThickInput.value = "2.2";
    dom.dividerThickInput.dispatchEvent(new Event("change"));
    expect(projectStore.getSnapshot().dividerThickness).toBe(2.2);
    dividersBtn.click();
    expect(projectStore.getSnapshot().dividers).toBe(false);

    expect(pendingAnimationFrames()).toBe(1);
    flushAnimationFrames();
    expect(pendingAnimationFrames()).toBe(0);
    // Unrelated sidebar keydown must NOT schedule a WebGL render frame
    getById("reinforced-btn").dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(pendingAnimationFrames()).toBe(0);
    // Idle canvas pointermove must NOT schedule a WebGL render frame; direct pointerdown invalidates on demand
    dom.pane3d.querySelector("canvas")!.dispatchEvent(new Event("pointermove"));
    expect(pendingAnimationFrames()).toBe(0);
    dom.pane3d.querySelector("canvas")!.dispatchEvent(new Event("pointerdown"));
    expect(pendingAnimationFrames()).toBe(1);
    flushAnimationFrames();
    expect(pendingAnimationFrames()).toBe(0);

    // All critical elements were found in index.html and wired up
    const toggleMeasure = getById<HTMLButtonElement>("toggle-measure");
    expect(toggleMeasure).toBeTruthy();

    // Basic UI interactions (no exceptions on registered actions)
    expect(() => toggleMeasure.click()).not.toThrow();
    expect(() => toggleMeasure.click()).not.toThrow();

    const reinforcedBtn = getById<HTMLButtonElement>("reinforced-btn");
    expect(() => reinforcedBtn.click()).not.toThrow();
    expect(projectStore.getSnapshot().reinforced).toBe(true);
    expect(state.model.reinforced).toBe(true);

    const undoBtn = getById<HTMLButtonElement>("undo-project");
    const redoBtn = getById<HTMLButtonElement>("redo-project");
    expect(undoBtn.disabled).toBe(false);
    undoBtn.click();
    expect(projectStore.getSnapshot().reinforced).toBe(false);
    expect(state.model.reinforced).toBeFalsy();
    expect(redoBtn.disabled).toBe(false);
    redoBtn.click();
    expect(projectStore.getSnapshot().reinforced).toBe(true);
    expect(state.model.reinforced).toBe(true);

    reinforcedBtn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: false, bubbles: true }),
    );
    expect(projectStore.getSnapshot().reinforced).toBe(false);
    reinforcedBtn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(projectStore.getSnapshot().reinforced).toBe(true);

    getById("project-input").dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: false, bubbles: true }),
    );
    expect(projectStore.getSnapshot().reinforced).toBe(true);

    const wallFlutesBtn = getById<HTMLButtonElement>("wall-flutes-btn");
    expect(() => wallFlutesBtn.click()).not.toThrow();
    expect(projectStore.getSnapshot().wallFlutes).toBe(true);
    expect(state.model.wallFlutes).toBe(true);
    wallFlutesBtn.click();
    expect(projectStore.getSnapshot().wallFlutes).toBe(false);

    for (const [id, key] of [["base-chamfer-btn", "baseChamfer"]] as const) {
      const btn = getById<HTMLButtonElement>(id);
      btn.click();
      expect(projectStore.getSnapshot()[key]).toBe(true);
      expect(state.model[key]).toBe(true);
      if (key === "baseChamfer") {
        expect(getById("base-chamfer-size-row").style.display).toBe("flex");
        const sizeInp = getById<HTMLInputElement>("base-chamfer-size-input");
        sizeInp.value = "1.2";
        sizeInp.dispatchEvent(new Event("change"));
        expect(projectStore.getSnapshot().baseChamferSize).toBe(1.2);
      }
      btn.click();
      expect(projectStore.getSnapshot()[key]).toBe(false);
    }

    const resetAutoPortsBtn = getById<HTMLButtonElement>("reset-auto-ports");
    expect(() => resetAutoPortsBtn.click()).not.toThrow();

    const { actions } = await import("../src/ui/actions");
    const { createDefaultProjectConfig, serializeProjectConfig } = await import("../src/cad/project/project");
    const { parseProject } = await import("../src/cad/project/projectCodec");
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
    const { dispatchProject } = await import("../src/ui/state");
    dispatchProject({ label: "Import PCB", reduce: (doc) => ({ ...doc, pcbs: [pcb] }) });
    dispatchProject({ label: "Delete PCB", reduce: (doc) => ({ ...doc, pcbs: [] }) });
    actions.evictPcb3dCache("history-pcb");

    expect(projectStore.undo()).toBe(true);
    expect(state.doc.pcbs.map((item) => item.id)).toContain("history-pcb");
    expect(state.loadedPcb3dMap.has("history-pcb")).toBe(true);
    const saved = serializeProjectConfig(state.doc, Object.fromEntries(state.loadedPcb3dSources));
    expect(parseProject(saved).pcb3dSources["history-pcb"].objText).toContain("v 50 30 10");

    expect(getById("pcb-mount-section").style.display).toBe("flex");
    getById<HTMLButtonElement>("mount-vertical").click();
    expect(state.doc.verticalMount).toBe(true);
    expect(state.model.stabilizerFoot).toBe(true);
    expect(state.model.verticalGuides?.length).toBe(1);

    // Export buttons option starts hidden; slide lid and sloped face disable when active PCB push-buttons exist
    const exportButtonsOpt = exportStlSelect.querySelector<HTMLOptionElement>('option[value="buttons"]')!;
    expect(exportButtonsOpt.hidden).toBe(true);
    getById<HTMLButtonElement>("mount-flat").click();
    const { addPcbButton } = await import("../src/cad/project/projectStore");
    dispatchProject(
      addPcbButton("history-pcb", {
        x: 25,
        y: 15,
        label: "SW1",
        shape: "round",
        capDiameter: 5.5,
        actuatorHeight: 3.5,
      }),
    );
    const slideLidBtn = dom.lidPillBtns.find((btn) => btn.dataset.lid === "slide")!;
    expect(slideLidBtn.disabled).toBe(true);
    expect(getById<HTMLButtonElement>("sloped-face-btn").disabled).toBe(true);

    const samplesBtn = getById<HTMLButtonElement>("samples-btn");
    const samplesPopover = getById("samples-popover");
    expect(samplesPopover.children).toHaveLength(8);
    samplesBtn.click();
    expect(samplesPopover.classList.contains("open")).toBe(true);
    const jarItem = samplesPopover.querySelector<HTMLButtonElement>('[data-sample-id="desk-organizer-jar"]')!;
    jarItem.click();
    await vi.waitFor(() => {
      flushAnimationFrames();
      expect(projectStore.getSnapshot().boxForm).toBe("round");
      expect(projectStore.getSnapshot().lidStyle).toBe("thread");
    });
    expect(samplesPopover.classList.contains("open")).toBe(false);

    state.lidViewMode = "closed";
    animateLidBtn.click();
    expect(state.showLid).toBe(true);
    expect(animateLidBtn.classList.contains("active")).toBe(true);
    animateLidBtn.click();
    expect(animateLidBtn.classList.contains("active")).toBe(false);

    // Custom box & lid color pickers (sidebar tabs + settings popover)
    const boxColorInput = getById<HTMLInputElement>("box-color-input");
    const lidColorInput = getById<HTMLInputElement>("lid-color-input");
    const settingsBoxColor = getById<HTMLInputElement>("settings-box-color");
    const settingsLidColor = getById<HTMLInputElement>("settings-lid-color");
    boxColorInput.value = "#ff3366";
    boxColorInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(projectStore.getSnapshot().boxColor).toBe(0xff3366);
    expect(settingsBoxColor.value.toLowerCase()).toBe("#ff3366");
    lidColorInput.value = "#11aa88";
    lidColorInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(projectStore.getSnapshot().lidColor).toBe(0x11aa88);
    expect(projectStore.getSnapshot().boxColor).toBe(0xff3366);
    expect(settingsLidColor.value.toLowerCase()).toBe("#11aa88");

    const toggleDimsBtn = getById<HTMLButtonElement>("toggle-dims");
    expect(state.editMode3d).toBe(false);
    expect(toggleDimsBtn.classList.contains("active")).toBe(false);
    toggleDimsBtn.click();
    expect(state.editMode3d).toBe(true);
    expect(toggleDimsBtn.classList.contains("active")).toBe(true);
    toggleDimsBtn.click();
    expect(state.editMode3d).toBe(false);
    expect(toggleDimsBtn.classList.contains("active")).toBe(false);

    const dividersScoopBtn = getById<HTMLButtonElement>("dividers-scoop-btn");
    expect(projectStore.getSnapshot().dividerScoop).toBe(false);
    dividersScoopBtn.click();
    expect(projectStore.getSnapshot().dividerScoop).toBe(true);

    // Custom tab: built-in SVG icon library + placing mode
    const customSvgBtn = getById<HTMLButtonElement>("custom-svg-btn");
    const customSvgGrid = getById("custom-svg-grid");
    customSvgBtn.click();
    expect(customSvgGrid.children.length).toBeGreaterThanOrEqual(14);
    (customSvgGrid.children[0] as HTMLButtonElement).click();
    expect(state.tool.mode).toBe("placing");
    if (state.tool.mode === "placing") {
      expect(state.tool.item.kind).toBe("svg");
    }
    cancelActiveTool();

    // 3D Section View toggle & axis/slider bar
    const toggleSectionBtn = getById<HTMLButtonElement>("toggle-section");
    const sectionBar = getById("section-bar");
    const sectionSlider = getById<HTMLInputElement>("section-slider");
    expect(sectionBar.style.display).toBe("none");
    toggleSectionBtn.click();
    expect(toggleSectionBtn.classList.contains("active")).toBe(true);
    expect(sectionBar.style.display).toBe("flex");
    sectionSlider.value = "12.5";
    sectionSlider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(getById("section-val").textContent).toBe("12.5 mm");
    flushAnimationFrames();
    sectionSlider.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
    expect(getById("section-val").textContent).toBe("13.0 mm");
    expect(pendingAnimationFrames()).toBeGreaterThan(0);
    getById<HTMLButtonElement>("section-close-btn").click();
    expect(toggleSectionBtn.classList.contains("active")).toBe(false);
    expect(sectionBar.style.display).toBe("none");

    const frontFlatBtn = document.querySelector<HTMLButtonElement>('#cyl-flat-pills [data-flatside="front"]')!;
    frontFlatBtn.click();
    expect(projectStore.getSnapshot().cylinderFlatSides).toEqual(["front"]);

    const notchBtn = document.querySelector<HTMLButtonElement>('#handle-style-pills [data-handlestyle="frontNotch"]')!;
    notchBtn.click();
    expect(projectStore.getSnapshot().handleStyle).toBe("frontNotch");

    getById<HTMLButtonElement>("stackable-btn").click();
    expect(projectStore.getSnapshot().stackable).toBe(true);
    expect(getById("stackable-preview-row").style.display).toBe("flex");
    const stackPreview2Btn = document.querySelector<HTMLButtonElement>(
      '#stackable-preview-row [data-stackpreview="2"]',
    )!;
    stackPreview2Btn.click();
    expect(state.stackPreviewCount).toBe(2);
    expect(stackPreview2Btn.classList.contains("selected")).toBe(true);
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
      const { createCadWorkerClient } = await import("../src/ui/viewport/cadWorkerClient");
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
      const { createCadWorkerClient } = await import("../src/ui/viewport/cadWorkerClient");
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

  it("cadWorkerClient times out stalled builds and STL exports, restarts worker, and reports error", async () => {
    const instances: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: ((ev: { message?: string }) => void) | null;
      onmessageerror: (() => void) | null;
      terminated: boolean;
      posted: { type: string; reqId?: number; model?: { width: number } }[];
    }[] = [];

    class HungWorker {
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
    (globalThis as { Worker?: unknown }).Worker = HungWorker;
    try {
      const { createCadWorkerClient } = await import("../src/ui/viewport/cadWorkerClient");
      const errors: string[] = [];
      const client = createCadWorkerClient(
        {
          onBuilt: () => {},
          onError: (msg) => errors.push(msg),
        },
        { buildTimeoutMs: 25, stlTimeoutMs: 25 },
      );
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

      // 1. Stalled build triggers timeout, terminates worker #1, and starts queued build on worker #2
      client.requestBuild(mkModel(50), 2.4);
      client.requestBuild(mkModel(70), 2.4);
      await new Promise((r) => setTimeout(r, 40));

      expect(instances[0].terminated).toBe(true);
      expect(errors.length).toBeGreaterThanOrEqual(1);
      expect(instances.length).toBeGreaterThanOrEqual(2);

      // Complete build on worker #2 so it doesn't time out, then test stalled exportStl
      const req2 = instances[1].posted[0];
      const dummyMesh = { vertices: new Float32Array(), normals: new Float32Array(), triangles: new Uint32Array() };
      instances[1].onmessage!({
        data: { type: "built", reqId: req2.reqId, box: dummyMesh, lid: null, din: null, totalVol: 100, elapsedMs: 2 },
      });

      const stlPromise = client.exportStl("box");
      await expect(stlPromise).resolves.toBeNull();
      expect(instances[1].terminated).toBe(true);
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
  });

  it("cadWorkerClient keeps build timeout active across clear() when a build is in flight", async () => {
    const instances: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: ((ev: { message?: string }) => void) | null;
      onmessageerror: (() => void) | null;
      terminated: boolean;
      posted: { type: string; reqId?: number; model?: { width: number } }[];
    }[] = [];

    class HungWorker {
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
    (globalThis as { Worker?: unknown }).Worker = HungWorker;
    try {
      const { createCadWorkerClient } = await import("../src/ui/viewport/cadWorkerClient");
      const client = createCadWorkerClient(
        { onBuilt: () => {}, onError: () => {} },
        { buildTimeoutMs: 25, stlTimeoutMs: 25 },
      );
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

      client.requestBuild(mkModel(50), 2.4);
      client.clear();
      client.requestBuild(mkModel(80), 2.4);

      await vi.waitFor(() => {
        expect(instances[0].terminated).toBe(true);
        expect(instances.length).toBeGreaterThanOrEqual(2);
      });
      expect(instances[1].posted[0].model?.width).toBe(80);
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
  });

  it("distinguishes grouped option headers and nested sub-options visually", () => {
    mountIndexHtml();
    expect(document.getElementById("reinforced-exterior-btn")?.classList.contains("opt-sub")).toBe(true);

    const css = readBundledCss();
    const summaryBlock = css.match(/\.opt-group\s*>\s*summary\s*\{[^}]*\}/)?.[0] ?? "";
    expect(summaryBlock).toContain("background: var(--bg);");
    const optGroupBlock = css.match(/\.opt-group\s*\{[^}]*\}/)?.[0] ?? "";
    expect(optGroupBlock).toContain("background: var(--card);");
    const optStackBlock = css.match(/(?<!>\s)\.opt-stack\s*\{[^}]*\}/)?.[0] ?? "";
    expect(optStackBlock).toContain("background: var(--card);");

    const optSubBlocks = Array.from(css.matchAll(/\.opt-row\.opt-sub[^,{]*\{[^}]*\}/g)).map((m) => m[0]);
    expect(optSubBlocks.some((b) => b.includes("background: var(--opt-sub-bg);"))).toBe(true);
    expect(css).toContain("--opt-sub-bg:");
    expect(optSubBlocks.some((b) => b.includes("padding-left: 16px;"))).toBe(false);
  });

  it("renders inline SVG icons on all top-level Box and Lid toggle rows", () => {
    mountIndexHtml();
    const btns = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "#tab-pane-box button.opt-row.clickable:not(.opt-sub), #tab-pane-lid button.opt-row.clickable:not(.opt-sub)",
      ),
    );
    expect(btns.length).toBeGreaterThanOrEqual(30);
    for (const btn of btns) {
      const ico = btn.querySelector(".o-label > svg.btn-ico[aria-hidden='true']");
      expect(ico, `${btn.id} should have .o-label > svg.btn-ico`).not.toBeNull();
    }

    const css = readBundledCss();
    expect(css).toMatch(/\.opt-row\s+\.o-label\s*\{[^}]*display:\s*inline-flex/);
    expect(css).toMatch(/\.opt-row\.clickable\.selected\s+\.btn-ico\s*\{[^}]*color:\s*var\(--accent\)/);
  });

  it("has no duplicate element IDs in index.html", () => {
    mountIndexHtml();
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const el of document.querySelectorAll("[id]")) {
      if (seen.has(el.id)) dupes.push(el.id);
      seen.add(el.id);
    }
    expect(dupes).toEqual([]);
  });

  it("places lid pry notch in Lid tab and labels handles concisely", async () => {
    mountIndexHtml();
    const lidPane = document.getElementById("tab-pane-lid");
    const boxPane = document.getElementById("tab-pane-box");
    expect(lidPane?.querySelector("#lid-pry-notch-btn")).not.toBeNull();
    expect(boxPane?.querySelector("#lid-pry-notch-btn")).toBeNull();

    const { fr } = await import("../src/ui/locales/fr");
    const { en } = await import("../src/ui/locales/en");
    expect(fr["box.opt.handles"]).toBe("Poignées");
    expect(en["box.opt.handles"]).toBe("Handles");
  });

  it("renders inline SVG icons on Box dimension input rows", () => {
    mountIndexHtml();
    const keys = ["box.wallThick", "box.floorThick", "box.width", "box.depth", "box.height"];
    for (const key of keys) {
      const label = document.querySelector(`[data-i18n="${key}"]`);
      const ico = label?.closest(".o-label")?.querySelector("svg.btn-ico[aria-hidden='true']");
      expect(ico, `${key} should have .o-label > svg.btn-ico`).toBeTruthy();
    }
  });

  it("renders inline SVG icons on Enclosure Form and Lid Type cards", () => {
    mountIndexHtml();
    const cards = Array.from(document.querySelectorAll<HTMLButtonElement>("#form-pills button, #lid-pills button"));
    expect(cards.length).toBe(10);
    for (const card of cards) {
      const ico = card.querySelector(".pcb-name > svg.btn-ico[aria-hidden='true']");
      expect(ico, `${card.dataset.form ?? card.dataset.lid} should have .pcb-name > svg.btn-ico`).toBeTruthy();
    }
  });

  it("declares a strict Content Security Policy meta tag in index.html", () => {
    const html = loadIndexHtml();
    const match = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/>/i);
    expect(match, "missing CSP meta tag in index.html").not.toBeNull();
    const csp = match![1]!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
  });
});
