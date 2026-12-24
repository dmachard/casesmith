// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { importPcb } from "../src/cad/project/projectStore";
import { cancelActiveTool, projectStore, state } from "../src/ui/state";
import { mountIndexHtml } from "./helpers/domTestEnv";

const mocks = vi.hoisted(() => ({
  recomputeProposals: vi.fn(),
  evictPcb3dCache: vi.fn(),
  refreshPcbPreviewGroup: vi.fn(),
  setOrbitEnabled: vi.fn(),
  setCanvasCursor: vi.fn(),
  hidePlacementGuides: vi.fn(),
  attachRowHoverActions: vi.fn(),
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
vi.mock("../src/ui/viewport/sceneHelpers", () => ({ attachRowHoverActions: mocks.attachRowHoverActions }));
vi.mock("../src/ui/i18n", () => ({ t: (key: string) => key }));

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((btn) => btn.textContent === text);
}

describe("PCB inspector cache lifecycle", () => {
  let renderPcbList: typeof import("../src/ui/panels/pcbPanel").renderPcbList;

  beforeAll(async () => {
    mountIndexHtml();
    ({ renderPcbList } = await import("../src/ui/panels/pcbPanel"));
  });

  beforeEach(() => {
    projectStore.replace(createDefaultProjectConfig());
    cancelActiveTool({ restoreBackup: false });
    projectStore.dispatch(
      importPcb({ id: "pcb-1", name: "Board", width: 50, depth: 30, height: 10, holeInset: 0 }, false),
    );
    state.selectedPcbId = "pcb-1";
    mocks.recomputeProposals.mockClear();
    mocks.evictPcb3dCache.mockClear();
    mocks.refreshPcbPreviewGroup.mockClear();
    mocks.attachRowHoverActions.mockClear();
  });

  it("keeps the cached 3D model when rotating a PCB in the inspector", () => {
    renderPcbList();

    const inspector = document.getElementById("pcb-inspector")!;
    const rotateButton = findButtonByText(inspector, "circuits.rotate90");
    expect(rotateButton).toBeDefined();
    rotateButton!.click();

    expect(state.doc.pcbs[0].rotationDeg).toBe(90);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
    expect(mocks.evictPcb3dCache).not.toHaveBeenCalled();
  });

  it("evicts the cached 3D model when deleting a PCB via row actions and omits duplicate inspector move/delete buttons", () => {
    renderPcbList();

    const inspector = document.getElementById("pcb-inspector")!;
    expect(findButtonByText(inspector, "circuits.delete")).toBeUndefined();
    expect(findButtonByText(inspector, "circuits.moveBtn")).toBeUndefined();

    const rowActions = mocks.attachRowHoverActions.mock.calls.at(-1)?.[1] as { del?: boolean; onClick: () => void }[];
    const deleteAction = rowActions?.find((a) => a.del);
    expect(deleteAction).toBeDefined();
    deleteAction!.onClick();

    expect(state.doc.pcbs).toHaveLength(0);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);
    expect(mocks.evictPcb3dCache).toHaveBeenCalledWith("pcb-1");
  });

  it("allows adding, editing, and deleting PCB push-buttons from the selected PCB inspector", () => {
    renderPcbList();
    const inspector = document.getElementById("pcb-inspector")!;
    const addBtn = findButtonByText(inspector, "circuits.addButton");
    expect(addBtn).toBeDefined();
    addBtn!.click();

    expect(state.doc.pcbs[0].buttons).toHaveLength(1);
    expect(mocks.recomputeProposals).toHaveBeenCalledWith(true);

    renderPcbList();
    const nums = inspector.querySelectorAll<HTMLInputElement>('input[type="number"]');
    expect(nums.length).toBeGreaterThanOrEqual(5);
    nums[0].value = "1.2";
    nums[0].dispatchEvent(new Event("change"));
    expect(state.doc.pcbs[0].thickness).toBe(1.2);

    const heightInput = nums[nums.length - 1];
    heightInput.value = "5.5";
    heightInput.dispatchEvent(new Event("change"));
    expect(state.doc.pcbs[0].buttons?.[0].actuatorHeight).toBe(5.5);

    const delBtn = inspector.querySelector<HTMLButtonElement>('[data-btn-del="0"]');
    expect(delBtn).not.toBeNull();
    delBtn!.click();
    expect(state.doc.pcbs[0].buttons).toHaveLength(0);
  });
});
