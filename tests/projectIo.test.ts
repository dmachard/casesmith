// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProjectConfig, serializeProjectConfig } from "../src/cad/project/project";
import { mountIndexHtml } from "./helpers/domTestEnv";

const localizeErrorMock = vi.fn((err: unknown) => `LOC:${err instanceof Error ? err.message : String(err)}`);

vi.mock("../src/ui/i18n", () => ({
  t: (key: string, params?: Record<string, string>) => (params?.msg ? `${key}:${params.msg}` : key),
  localizeError: (err: unknown) => localizeErrorMock(err),
}));

vi.mock("../src/ui/viewport/sceneHelpers", () => ({
  downloadBlob: vi.fn(),
}));

describe("projectIo", () => {
  let initProjectIo: typeof import("../src/ui/io/projectIo").initProjectIo;

  beforeAll(async () => {
    mountIndexHtml();
    ({ initProjectIo } = await import("../src/ui/io/projectIo"));
  });

  beforeEach(() => {
    mountIndexHtml();
    localizeErrorMock.mockClear();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  });

  it("keeps the previous file handle when applyLoadedProject fails", async () => {
    const validWrite = vi.fn(async () => undefined);
    const validClose = vi.fn(async () => undefined);
    const failedWrite = vi.fn(async () => undefined);
    const failedClose = vi.fn(async () => undefined);
    const validJson = serializeProjectConfig(createDefaultProjectConfig());

    const makeHandle = (name: string, write: typeof validWrite, close: typeof validClose) => ({
      name,
      getFile: async () => new File([validJson], name, { type: "application/json" }),
      createWritable: async () => ({ write, close }),
    });

    const handleA = makeHandle("a.casesmith.json", validWrite, validClose);
    const handleB = makeHandle("b.casesmith.json", failedWrite, failedClose);
    const picker = vi.fn().mockResolvedValueOnce([handleA]).mockResolvedValueOnce([handleB]);
    Object.defineProperty(window, "showOpenFilePicker", { value: picker, configurable: true, writable: true });

    let shouldFail = false;
    let resolveLoad!: () => void;
    const setStatus = vi.fn();
    const io = initProjectIo({
      hasActiveEnclosure: () => true,
      getDefaultName: () => "default",
      buildProjectJson: () => '{"saved":true}',
      setStatus,
      applyLoadedProject: async () => {
        if (shouldFail) throw new Error("boom");
      },
      onProjectLoaded: () => resolveLoad(),
    });
    io.setSaveEnabled(true);

    const openBtn = document.getElementById("open-project") as HTMLButtonElement;
    const saveBtn = document.getElementById("save-project") as HTMLButtonElement;

    const loaded = new Promise<void>((r) => {
      resolveLoad = r;
    });
    openBtn.click();
    await loaded;

    shouldFail = true;
    openBtn.click();
    await vi.waitFor(() => expect(setStatus).toHaveBeenCalled());

    saveBtn.click();
    await vi.waitFor(() => expect(validWrite).toHaveBeenCalledWith('{"saved":true}'));
    expect(failedWrite).not.toHaveBeenCalled();
  });

  it("localizes errors when loading via fallback file input", async () => {
    const setStatus = vi.fn();
    initProjectIo({
      hasActiveEnclosure: () => true,
      getDefaultName: () => "default",
      buildProjectJson: () => "{}",
      setStatus,
      applyLoadedProject: async () => undefined,
    });

    const input = document.getElementById("project-input") as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [
        {
          name: "bad.casesmith.json",
          text: async () => "{not json",
        },
      ],
      configurable: true,
    });
    input.dispatchEvent(new Event("change"));

    await vi.waitFor(() => expect(setStatus).toHaveBeenCalled());
    expect(localizeErrorMock).toHaveBeenCalled();
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("status.openError:LOC:"));
  });
});
