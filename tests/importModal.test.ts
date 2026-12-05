import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  parseEasyEdaJson: vi.fn(),
  parseAndBuildPcb3d: vi.fn(),
}));

vi.mock("../src/cad/easyeda", () => ({ parseEasyEdaJson: mocks.parseEasyEdaJson }));
vi.mock("../src/cad/photoPcb", () => ({
  buildPcbFromPhoto: vi.fn(),
  imagePointToCropUV: vi.fn(),
  normalizeCrop: vi.fn(),
}));
vi.mock("../src/ui/sceneHelpers", () => ({ parseAndBuildPcb3d: mocks.parseAndBuildPcb3d }));
vi.mock("../src/ui/i18n", () => ({
  t: (key: string) => key,
  localizeError: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

type FakeListener = (event: unknown) => unknown;

class FakeElement {
  id = "";
  value = "";
  textContent = "";
  innerHTML = "";
  disabled = false;
  checked = false;
  width = 400;
  height = 200;
  files: { name: string; type?: string; text: () => Promise<string> }[] | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  readonly classList = {
    values: new Set<string>(),
    add: (value: string) => this.classList.values.add(value),
    remove: (value: string) => this.classList.values.delete(value),
    contains: (value: string) => this.classList.values.has(value),
    toggle: (value: string, force?: boolean) => {
      const shouldAdd = force ?? !this.classList.values.has(value);
      if (shouldAdd) this.classList.values.add(value);
      else this.classList.values.delete(value);
      return shouldAdd;
    },
  };
  private listeners = new Map<string, FakeListener[]>();

  addEventListener(type: string, listener: FakeListener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  async dispatch(type: string): Promise<void> {
    const event = { type, target: this, preventDefault() {}, stopPropagation() {} };
    await Promise.all((this.listeners.get(type) ?? []).map((listener) => listener(event)));
  }

  getContext() {
    return { clearRect() {} };
  }
}

describe("PCB import modal", () => {
  beforeEach(() => {
    mocks.parseEasyEdaJson.mockReset();
    mocks.parseAndBuildPcb3d.mockReset();
  });

  it("reports invalid JSON and can still import the next valid file", async () => {
    const elements = new Map<string, FakeElement>();
    const getElementById = (id: string) => {
      let element = elements.get(id);
      if (!element) {
        element = new FakeElement();
        element.id = id;
        elements.set(id, element);
      }
      return element;
    };
    Object.assign(globalThis, {
      document: {
        getElementById,
        querySelectorAll: () => [],
        createElement: () => new FakeElement(),
      },
      window: { addEventListener() {} },
    });

    mocks.parseEasyEdaJson.mockReturnValue({
      width: 42,
      depth: 30,
      holes: [],
      usbPorts: [],
      originMinX: 0,
      maxY: 0,
    });
    const onImportComplete = vi.fn();
    const { initImportModal } = await import("../src/ui/importModal");
    const modal = initImportModal({
      hasExistingPcbs: () => true,
      nextPcbId: () => "eda_7",
      onImportComplete,
    });
    modal.open();
    expect(getElementById("import-append").checked).toBe(true);

    const input = getElementById("easyeda-input");
    input.files = [{ name: "board.json", text: async () => "{" }];
    await input.dispatch("change");
    await getElementById("run-import").dispatch("click");

    expect(getElementById("import-error").style.display).toBe("block");
    expect(onImportComplete).not.toHaveBeenCalled();
    expect(getElementById("run-import").disabled).toBe(false);

    input.files = [{ name: "board.json", text: async () => "{}" }];
    await input.dispatch("change");
    await getElementById("run-import").dispatch("click");

    expect(onImportComplete).toHaveBeenCalledOnce();
    expect(onImportComplete.mock.calls[0][0]).toMatchObject({
      appendMode: true,
      pcb: {
        id: "eda_7",
        name: "board",
        width: 42,
        depth: 30,
        height: 18,
        holes: [],
        ports: [],
      },
      statusText: "import.statusEda",
    });
    expect(getElementById("import-error").style.display).toBe("none");
    expect(getElementById("import-modal").classList.contains("open")).toBe(false);
  });
});
