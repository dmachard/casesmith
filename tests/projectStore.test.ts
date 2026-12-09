import { describe, expect, it } from "vitest";
import {
  createDefaultProjectConfig,
  getAllowedLids,
  parseProject,
  projectDataToConfig,
  serializeProject,
} from "../src/cad/project/project";
import { ProjectStore } from "../src/cad/project/projectStore";

describe("ProjectStore", () => {
  it("keeps immutable snapshots and moves through undo and redo", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const initial = store.getSnapshot();

    store.dispatch({
      label: "Set enclosure width",
      reduce: (project) => ({ ...project, customWidth: 120 }),
    });

    expect(store.getSnapshot().customWidth).toBe(120);
    expect(initial.customWidth).toBe(80);
    expect(Object.isFrozen(store.getSnapshot())).toBe(true);
    expect(Object.isFrozen(store.getSnapshot().pcbs)).toBe(true);
    expect(store.canUndo).toBe(true);
    expect(store.canRedo).toBe(false);

    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().customWidth).toBe(80);
    expect(store.canRedo).toBe(true);

    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().customWidth).toBe(120);
  });

  it("reports PCB IDs retained by current, undo, and redo snapshots", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const pcb = { id: "pcb-1", name: "Board", width: 50, depth: 30, height: 10, holeInset: 0 };

    store.dispatch({ label: "Import PCB", reduce: (project) => ({ ...project, pcbs: [pcb] }) });
    expect(store.referencesPcb("pcb-1")).toBe(true);

    store.dispatch({ label: "Delete PCB", reduce: (project) => ({ ...project, pcbs: [] }) });
    expect(store.referencesPcb("pcb-1")).toBe(true);

    store.undo();
    expect(store.referencesPcb("pcb-1")).toBe(true);
    store.redo();
    expect(store.referencesPcb("pcb-1")).toBe(true);

    store.replace(createDefaultProjectConfig());
    expect(store.referencesPcb("pcb-1")).toBe(false);
  });

  it("releases PCB IDs when a new command discards the redo branch", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const pcb = { id: "pcb-1", name: "Board", width: 50, depth: 30, height: 10, holeInset: 0 };
    store.dispatch({ label: "Import PCB", reduce: (project) => ({ ...project, pcbs: [pcb] }) });
    store.undo();
    expect(store.referencesPcb("pcb-1")).toBe(true);

    store.dispatch({ label: "Set width", reduce: (project) => ({ ...project, customWidth: 100 }) });

    expect(store.referencesPcb("pcb-1")).toBe(false);
  });

  it("clears the redo branch after a new command", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch({ label: "Set width", reduce: (project) => ({ ...project, customWidth: 100 }) });
    store.undo();

    store.dispatch({ label: "Set depth", reduce: (project) => ({ ...project, customDepth: 90 }) });

    expect(store.getSnapshot().customWidth).toBe(80);
    expect(store.getSnapshot().customDepth).toBe(90);
    expect(store.canRedo).toBe(false);
  });

  it("tracks nested automatic-element edits as project history", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch({
      label: "Suppress vent",
      reduce: (project) => ({
        ...project,
        autoElementEdits: {
          ...project.autoElementEdits,
          suppressedIds: ["vent_front"],
        },
      }),
    });

    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["vent_front"]);
    store.undo();
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual([]);
    store.redo();
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["vent_front"]);
  });

  it("does not record no-op commands and resets history when replacing a project", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch({ label: "No change", reduce: (project) => ({ ...project }) });
    expect(store.canUndo).toBe(false);

    store.dispatch({ label: "Set width", reduce: (project) => ({ ...project, customWidth: 100 }) });
    store.replace({ ...createDefaultProjectConfig(), customDepth: 110 });

    expect(store.getSnapshot().customWidth).toBe(80);
    expect(store.getSnapshot().customDepth).toBe(110);
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
  });

  it("enforces lid style compatibility across getAllowedLids, projectDataToConfig, and ProjectStore.dispatch", () => {
    expect(getAllowedLids("round")).toEqual(["snap", "screws", "open"]);
    expect(getAllowedLids("box", false, true)).toEqual(["snap", "open"]);
    expect(getAllowedLids("box", true, false)).toEqual(["snap", "slide", "screws", "open"]);

    const store = new ProjectStore({ ...createDefaultProjectConfig(), boxForm: "box", lidStyle: "clamshell" });
    store.dispatch({
      label: "Switch to round form",
      reduce: (doc) => ({ ...doc, boxForm: "round" }),
    });
    expect(store.getSnapshot().lidStyle).toBe("snap");

    const raw = serializeProject({
      freeBox: true,
      pcbs: [],
      boxForm: "round",
      lidStyle: "clamshell",
      multiLayout: "col",
      ventilation: "none",
      mountingTabs: false,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [],
      pcb3dSources: {},
    });
    const cfg = projectDataToConfig(parseProject(raw));
    expect(cfg.lidStyle).toBe("snap");
  });
});
