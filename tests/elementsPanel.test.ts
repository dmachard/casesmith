// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { upsertCustomFeature } from "../src/cad/project/projectStore";
import { cancelActiveTool, clearSelection, projectStore, selectBoxElem, state } from "../src/ui/state";
import { mountIndexHtml } from "./helpers/domTestEnv";

const mocks = vi.hoisted(() => ({
  setPlacingHole: vi.fn(),
  setMovingRib: vi.fn(),
  refreshCustomHighlight: vi.fn(),
  hoverActions: [] as { title: string; onClick: () => void; del?: boolean }[],
  computeVentElements: vi.fn(() => [] as unknown[]),
  computeMountAutoElements: vi.fn(() => [] as unknown[]),
  getRibHeightBounds: vi.fn(() => ({ min: 1, max: 34 })),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    setPlacingHole: mocks.setPlacingHole,
    setMovingRib: mocks.setMovingRib,
    refreshCustomHighlight: mocks.refreshCustomHighlight,
  },
}));
vi.mock("../src/ui/rowHoverActions", () => ({
  attachRowHoverActions: (_row: unknown, actions: typeof mocks.hoverActions) => {
    mocks.hoverActions = actions;
  },
}));
vi.mock("../src/cad/enclosure/enclosureElements", () => ({
  computeDividerElements: () => [],
  computeLidElements: () => [],
  computeMountAutoElements: mocks.computeMountAutoElements,
  computeReinforcementElements: () => [],
  computeVentElements: mocks.computeVentElements,
  getRibHeightBounds: mocks.getRibHeightBounds,
  isHandleElementId: (id: string) => id === "__handles__" || id.startsWith("__handle_"),
  isTabElementId: (id: string) => id === "__tabs__" || id.startsWith("__tab_"),
  isFootElementId: (id: string) => id === "__feet__" || id.startsWith("__foot_"),
}));
vi.mock("../src/cad/enclosure/enclosureMetrics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/cad/enclosure/enclosureMetrics")>();
  return {
    ...actual,
    getHandleMetrics: () => ({ valid: true, handleW: 21, handleH: 9, handleZ: 30, handlePos: 45 }),
    getSlideEntryWall: () => "front",
    hasLid: (model?: { hollow?: boolean; lidClosure?: string }) =>
      Boolean(model?.hollow && model?.lidClosure !== "open"),
  };
});
vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
  localizeAutoElement: (element: { id: string }) => ({ label: element.id, sizeText: "", faceLabel: "" }),
}));

describe("elements panel model helpers", () => {
  let getAutoPortFeatures: typeof import("../src/ui/autoElementTools").getAutoPortFeatures;
  let getRibMoveAxis: typeof import("../src/ui/autoElementTools").getRibMoveAxis;
  let renderBoxElements: typeof import("../src/ui/panels/elementsPanel").renderBoxElements;

  beforeAll(async () => {
    mountIndexHtml();
    ({ getAutoPortFeatures, getRibMoveAxis } = await import("../src/ui/autoElementTools"));
    ({ renderBoxElements } = await import("../src/ui/panels/elementsPanel"));
  });

  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    state.model.features = [];
    state.model.mountingTabs = false;
    state.model.keyholeMounts = false;
    state.model.gasketGroove = false;
    state.model.dinRailClip = false;
    clearSelection();
    mocks.hoverActions = [];
  });

  it("limits auto-port results to wall/lid cutouts and excludes custom items", () => {
    const customPort = {
      id: "custom_port",
      kind: "wall-cutout" as const,
      wall: "front" as const,
      pos: 10,
      z: 8,
      width: 6,
      height: 6,
      shape: "round" as const,
    };
    projectStore.dispatch(
      upsertCustomFeature({
        id: "custom_port",
        label: "Hole",
        sizeText: "Ø6 mm",
        faceLabel: "Front",
        feature: customPort,
      }),
    );
    state.model.features = [
      { ...customPort, id: "front_port" },
      { id: "lid_port", kind: "lid-cutout", x: 10, y: 10, width: 8, height: 8, shape: "round" },
      customPort,
      { id: "engraving", kind: "text", face: "lid", u: 20, v: 20, text: "HI", fontSize: 6, depth: 0.6 },
    ];

    expect(getAutoPortFeatures().map((feature) => feature.id)).toEqual(["front_port", "lid_port"]);
  });

  it("routes movable element IDs to the correct drag axis", () => {
    expect(getRibMoveAxis("lid_screw_0")).toBe("xy");
    expect(getRibMoveAxis("vent_lid")).toBe("xy");
    expect(getRibMoveAxis("rib_floor_x_0")).toBe("y");
    expect(getRibMoveAxis("rib_floor_y_0")).toBe("x");
    expect(getRibMoveAxis("wall_gusset_0")).toBe("x");

    state.model.handleStyle = "side";
    expect(getRibMoveAxis("__handles__")).toBe("yz");
    state.model.handleStyle = "frontNotch";
    expect(getRibMoveAxis("__handles__")).toBe("x");
  });

  it("lists enabled handles in Box Elements with a move action", () => {
    mocks.computeMountAutoElements.mockReturnValueOnce([
      {
        id: "__handles__",
        kind: "mount",
        label: "Side handles",
        faceLabel: "Left",
        sizeText: "21×9",
        box: { cx: 1, cy: 45, z0: 30, w: 3, d: 24, h: 12 },
      },
    ]);

    renderBoxElements();
    const listEl = document.getElementById("box-elements-list");
    expect(listEl?.textContent).toContain("__handles__");
    expect(mocks.hoverActions.some((a) => !a.del)).toBe(true);
  });

  it("deleting an automatic port records its suppression in ProjectStore", () => {
    state.model.features = [
      { id: "usb_front", kind: "wall-cutout", wall: "front", pos: 20, z: 10, width: 12, height: 6, shape: "slot" },
    ];

    renderBoxElements();
    mocks.hoverActions.find((action) => action.del)?.onClick();

    expect(state.doc.autoElementEdits.suppressedIds).toEqual(["usb_front"]);
  });

  it("lists lid-button features under Lid Elements and supports size override and suppression", () => {
    state.model.hollow = true;
    state.model.lidClosure = "snap";
    state.model.features = [
      {
        id: "lid_btn_p1_1",
        kind: "lid-button",
        x: 25,
        y: 18,
        shape: "round",
        width: 5.5,
        height: 5.5,
        contactZ: 12.1,
      },
    ];
    selectBoxElem("lid_btn_p1_1");

    renderBoxElements();
    const lidList = document.getElementById("lid-elements-list")!;
    expect(lidList.children.length).toBeGreaterThanOrEqual(1);

    const lidInspector = document.getElementById("lid-elem-inspector")!;
    const diamInput = lidInspector.querySelector<HTMLInputElement>('input[type="number"]');
    expect(diamInput).not.toBeNull();
    diamInput!.value = "7";
    diamInput!.dispatchEvent(new Event("change"));
    expect(state.doc.autoElementEdits.featureOverrides["lid_btn_p1_1"]).toMatchObject({
      width: 7,
      height: 7,
    });

    mocks.hoverActions.find((action) => action.del)?.onClick();
    expect(state.doc.autoElementEdits.suppressedIds).toContain("lid_btn_p1_1");
  });

  it("assigns yz move axis to vent_left and vent_right for both horizontal and vertical dragging", async () => {
    const { getRibMoveAxis } = await import("../src/ui/autoElementTools");
    expect(getRibMoveAxis("vent_front")).toBe("xz");
    expect(getRibMoveAxis("vent_back")).toBe("xz");
    expect(getRibMoveAxis("vent_left")).toBe("yz");
    expect(getRibMoveAxis("vent_right")).toBe("yz");
  });

  it("shows slot count and slot height instead of X/Z coordinates when editing a wall vent", () => {
    mocks.computeVentElements.mockReturnValueOnce([
      {
        id: "vent_back",
        kind: "vent",
        label: "Wall vent",
        sizeText: "10 slots",
        faceLabel: "Back",
        box: { cx: 40, cy: 58, z0: 14, w: 30, d: 2, h: 8 },
      },
    ]);
    selectBoxElem("vent_back");

    renderBoxElements();
    const inspector = document.getElementById("box-elem-inspector")!;
    expect(inspector.textContent).not.toContain("elem.positionAxis");
    expect(inspector.textContent).toContain("box.ventCount");
    expect(inspector.textContent).toContain("box.ventHeight");

    const inputs = Array.from(inspector.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    expect(inputs).toHaveLength(2);
    inputs[0]!.value = "14";
    inputs[0]!.dispatchEvent(new Event("change"));
    inputs[1]!.value = "12";
    inputs[1]!.dispatchEvent(new Event("change"));

    expect(state.doc.wallVentCount).toBe(14);
    expect(state.doc.wallVentHeight).toBe(12);
  });

  it("lists deduplicated __feet__ and __hinges__ in Box Elements and disables them on delete", () => {
    mocks.computeMountAutoElements.mockReturnValueOnce([
      {
        id: "__feet__",
        kind: "mount",
        label: "Snap-in feet",
        faceLabel: "Floor",
        sizeText: "4×",
        box: { cx: 40, cy: 30, z0: -4, w: 80, d: 60, h: 4 },
      },
      {
        id: "__feet__",
        kind: "mount",
        label: "Snap-in feet",
        faceLabel: "Floor",
        sizeText: "4×",
        box: { cx: 40, cy: 30, z0: -4, w: 80, d: 60, h: 4 },
      },
      {
        id: "__hinges__",
        kind: "mount",
        label: "Hinge",
        faceLabel: "Back",
        sizeText: "Pin",
        box: { cx: 40, cy: 62, z0: 32, w: 60, d: 6, h: 6 },
      },
    ]);

    projectStore.replace({ ...createDefaultProjectConfig(), feet: true, lidStyle: "hinge" });
    renderBoxElements();
    const listEl = document.getElementById("box-elements-list")!;
    expect(listEl.textContent?.match(/__feet__/g)).toHaveLength(1);
    expect(listEl.textContent?.match(/__hinges__/g)).toHaveLength(1);

    // Deleting the last rendered mount element (__hinges__) switches lidStyle to open
    mocks.hoverActions.find((action) => action.del)?.onClick();
    expect(state.doc.lidStyle).toBe("open");
  });

  it("treats __tabs__ and __feet__ (linked or individual) as movable elements with matching drag axes", () => {
    state.model.mountingTabPlacement = "sides";
    expect(getRibMoveAxis("__tabs__")).toBe("y");
    expect(getRibMoveAxis("__tab_0__")).toBe("y");
    state.model.mountingTabPlacement = "frontBack";
    expect(getRibMoveAxis("__tabs__")).toBe("x");
    expect(getRibMoveAxis("__tab_1__")).toBe("x");
    expect(getRibMoveAxis("__feet__")).toBe("xy");
    expect(getRibMoveAxis("__foot_0__")).toBe("xy");
  });

  it("renders rib height input using bounds from getRibHeightBounds and dispatches size override", async () => {
    mocks.getRibHeightBounds.mockReturnValueOnce({ min: 2, max: 24.5 });
    const { renderAutoElInspector } = await import("../src/ui/panels/elementsInspector");
    const container = document.createElement("div");
    renderAutoElInspector(
      container,
      {
        id: "rib_front_0",
        kind: "rib",
        label: "Wall rib",
        faceLabel: "Front",
        sizeText: "2×24.5 mm",
        box: { cx: 45, cy: 3, z0: 2, w: 2, d: 2, h: 24.5 },
      },
      true,
      "x",
    );
    expect(mocks.getRibHeightBounds).toHaveBeenCalledWith(state.model, "rib_front_0");
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    const heightInput = inputs[inputs.length - 1]!;
    expect(heightInput.min).toBe("2");
    expect(heightInput.max).toBe("24.5");
    heightInput.value = "12.5";
    heightInput.dispatchEvent(new Event("change"));
    expect(state.doc.autoElementEdits.sizeOverrides?.rib_front_0_h).toBe(12.5);
  });
});
