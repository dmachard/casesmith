import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { importPcb } from "../src/cad/project/projectStore";

const mocks = vi.hoisted(() => ({
  recomputeProposals: vi.fn(),
  evictPcb3dCache: vi.fn(),
  refreshPcbPreviewGroup: vi.fn(),
  setOrbitEnabled: vi.fn(),
  setCanvasCursor: vi.fn(),
  hidePlacementGuides: vi.fn(),
}));

vi.mock("../src/ui/actions", () => ({
  actions: {
    dispatchProject: (cmd: Parameters<typeof projectStore.dispatch>[0]) => projectStore.dispatch(cmd),
    recomputeProposals: mocks.recomputeProposals,
    evictPcb3dCache: mocks.evictPcb3dCache,
    refreshPcbPreviewGroup: mocks.refreshPcbPreviewGroup,
    setOrbitEnabled: mocks.setOrbitEnabled,
    setCanvasCursor: mocks.setCanvasCursor,
    hidePlacementGuides: mocks.hidePlacementGuides,
  },
}));
vi.mock("../src/ui/viewport/sceneHelpers", () => ({ attachRowHoverActions: vi.fn() }));
vi.mock("../src/ui/i18n", () => ({ t: (key: string) => key }));

type FakeListener = (event: unknown) => void;

class FakeElement {
  style: Record<string, string> = {};
  className = "";
  classList = {
    add() {},
    contains: () => false,
  };
  textContent = "";
  innerHTML = "";
  children: FakeElement[] = [];
  private listeners = new Map<string, FakeListener[]>();

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  click(): void {
    for (const listener of this.listeners.get("click") ?? []) listener({ target: this });
  }
}

const elements = new Map<string, FakeElement>();

function findByText(element: FakeElement, text: string): FakeElement | undefined {
  if (element.textContent === text) return element;
  for (const child of element.children) {
    const match = findByText(child, text);
    if (match) return match;
  }
  return undefined;
}

import { cancelActiveTool, projectStore, state } from "../src/ui/state";

describe("PCB inspector cache lifecycle", () => {
  beforeEach(() => {
    for (const element of elements.values()) {
      element.children = [];
      element.innerHTML = "";
      element.style = {};
    }
    Object.assign(globalThis, {
      document: {
        getElementById: (id: string) => {
          let element = elements.get(id);
          if (!element) {
            element = new FakeElement();
            elements.set(id, element);
          }
          return element;
        },
        querySelectorAll: () => [],
        createElement: () => new FakeElement(),
      },
    });

    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      importPcb({ id: "pcb-1", name: "Board", width: 50, depth: 30, height: 10, holeInset: 0 }, false),
    );
    state.selectedPcbId = "pcb-1";
    mocks.recomputeProposals.mockClear();
    mocks.evictPcb3dCache.mockClear();
    mocks.refreshPcbPreviewGroup.mockClear();
  });

  it("keeps the cached 3D model when rotating a PCB in the inspector", async () => {
    const { renderPcbList } = await import("../src/ui/panels/pcbPanel");
    renderPcbList();

    const rotateButton = findByText(elements.get("pcb-inspector")!, "circuits.rotate90");
    expect(rotateButton).toBeDefined();
    rotateButton!.click();

    expect(state.doc.pcbs[0].rotationDeg).toBe(90);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
    expect(mocks.evictPcb3dCache).not.toHaveBeenCalled();
  });

  it("evicts the cached 3D model when deleting a PCB from the inspector", async () => {
    const { renderPcbList } = await import("../src/ui/panels/pcbPanel");
    renderPcbList();

    const deleteButton = findByText(elements.get("pcb-inspector")!, "circuits.delete");
    expect(deleteButton).toBeDefined();
    deleteButton!.click();

    expect(state.doc.pcbs).toHaveLength(0);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
    expect(mocks.evictPcb3dCache).toHaveBeenCalledWith("pcb-1");
  });
});
