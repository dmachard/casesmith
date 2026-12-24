import { describe, expect, it } from "vitest";
import {
  createDefaultProjectConfig,
  getAllowedLids,
  projectDataToConfig,
  serializeProject,
} from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";
import { setPcbThickness } from "../src/cad/project/pcbCommands";
import {
  ProjectStore,
  addPcbButton,
  deleteCustomFeature,
  deletePcb,
  deletePcbButton,
  flipPcb,
  importPcb,
  isLidAutoElementId,
  moveAutoElement,
  movePcb,
  patchBoxConfig,
  renamePcb,
  resetAllAutoElements,
  resetLidAutoElements,
  resetPcbPosition,
  rotatePcb,
  setAutoElementSizeOverride,
  setAutoPortOverride,
  setCornerStyle,
  setGasketGroove,
  suppressAutoElement,
  toggleAutoElementLock,
  updatePcbButton,
  upsertCustomFeature,
} from "../src/cad/project/projectStore";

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
    expect(getAllowedLids("round")).toEqual(["snap", "screws", "clamshell", "swivel", "thread", "open"]);
    expect(getAllowedLids("box", false, true)).toEqual(["snap", "open"]);
    expect(getAllowedLids("box", true, false)).toEqual(["snap", "slide", "screws", "open"]);

    const store = new ProjectStore({ ...createDefaultProjectConfig(), boxForm: "box", lidStyle: "slide" });
    store.dispatch({
      label: "Switch to round form",
      reduce: (doc) => ({ ...doc, boxForm: "round" }),
    });
    expect(store.getSnapshot().lidStyle).toBe("snap");

    const raw = serializeProject({
      freeBox: true,
      pcbs: [],
      boxForm: "round",
      lidStyle: "slide",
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

describe("Project commands", () => {
  it("applies box config patches and enforces gasket wall thickness and corner size reset invariants", () => {
    const store = new ProjectStore({ ...createDefaultProjectConfig(), wallThickness: 2, cornerSize: 5 });

    store.dispatch(patchBoxConfig("Change enclosure width", { customWidth: 110 }));
    expect(store.getSnapshot().customWidth).toBe(110);

    store.dispatch(setGasketGroove(true));
    expect(store.getSnapshot().gasketGroove).toBe(true);
    expect(store.getSnapshot().wallThickness).toBe(3);

    store.dispatch(setGasketGroove(false, "Disable gasket groove"));
    expect(store.getSnapshot().gasketGroove).toBe(false);
    expect(store.getSnapshot().wallThickness).toBe(3);

    store.dispatch(setCornerStyle("chamfer"));
    expect(store.getSnapshot().cornerStyle).toBe("chamfer");
    expect(store.getSnapshot().cornerSize).toBeUndefined();
  });

  it("manages PCB import, rename, move, rotate, flip, position reset, and delete lifecycle", () => {
    const store = new ProjectStore({
      ...createDefaultProjectConfig(),
      autoElementEdits: { suppressedIds: ["vent_lid"], featureOverrides: {}, ribPositionOverrides: {} },
    });
    const pcbA = { id: "pcb-a", name: "Main", width: 60, depth: 40, height: 12, holeInset: 3 };
    const pcbB = { id: "pcb-b", name: "Sensor", width: 30, depth: 20, height: 8, holeInset: 2 };

    // Replace mode clears prior autoElementEdits
    store.dispatch(importPcb(pcbA, false));
    expect(store.getSnapshot().pcbs).toHaveLength(1);
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual([]);

    // Append mode preserves autoElementEdits and existing PCBs
    store.dispatch(suppressAutoElement("vent_front"));
    store.dispatch(importPcb(pcbB, true));
    expect(store.getSnapshot().pcbs.map((p) => p.id)).toEqual(["pcb-a", "pcb-b"]);
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["vent_front"]);

    // Rename trims whitespace and ignores blank names
    store.dispatch(renamePcb("pcb-a", "  Controller  "));
    expect(store.getSnapshot().pcbs[0].name).toBe("Controller");
    expect(store.dispatch(renamePcb("pcb-a", "   "))).toBe(false);

    // Move rounds to 0.1 mm, rotate preserves optional uncommitted drag position, reset clears manualPos
    store.dispatch(movePcb("pcb-a", { x: 12.34, y: 18.76 }));
    expect(store.getSnapshot().pcbs[0].manualPos).toEqual({ x: 12.3, y: 18.8 });

    store.dispatch(rotatePcb("pcb-a", { x: 15.04, y: 20.06 }));
    expect(store.getSnapshot().pcbs[0].width).toBe(40);
    expect(store.getSnapshot().pcbs[0].depth).toBe(60);
    expect(store.getSnapshot().pcbs[0].rotationDeg).toBe(90);

    store.dispatch(flipPcb("pcb-a"));
    expect(store.getSnapshot().pcbs[0].flippedFace).toBe(true);

    store.dispatch(resetPcbPosition("pcb-a"));
    expect(store.getSnapshot().pcbs[0].manualPos).toBeUndefined();

    store.dispatch(deletePcb("pcb-a"));
    expect(store.getSnapshot().pcbs.map((p) => p.id)).toEqual(["pcb-b"]);
  });

  it("upserts and deletes custom features with deep-cloned payloads", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const hole = {
      id: "user_hole_1",
      label: "USB",
      sizeText: "12×6 mm",
      faceLabel: "Front",
      feature: {
        id: "user_hole_1",
        kind: "wall-cutout" as const,
        wall: "front" as const,
        pos: 20,
        z: 10,
        width: 12,
        height: 6,
        shape: "rect" as const,
      },
    };

    store.dispatch(upsertCustomFeature(hole, "Add custom feature"));
    hole.label = "MUTATED_OUTSIDE";
    expect(store.getSnapshot().customHoles[0].label).toBe("USB");

    store.dispatch(upsertCustomFeature({ ...hole, label: "USB-C" }, "Edit custom feature"));
    expect(store.getSnapshot().customHoles).toHaveLength(1);
    expect(store.getSnapshot().customHoles[0].label).toBe("USB-C");

    store.dispatch(deleteCustomFeature("user_hole_1"));
    expect(store.getSnapshot().customHoles).toEqual([]);
  });

  it("manages automatic port/element overrides and selective lid vs full resets", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const portFeature = {
      id: "port_1",
      kind: "wall-cutout" as const,
      wall: "front" as const,
      pos: 25,
      z: 10,
      width: 14,
      height: 8,
      shape: "slot" as const,
    };

    store.dispatch(suppressAutoElement("port_1", "Delete automatic port"));
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["port_1"]);

    // Overriding a suppressed port restores it and records its override
    store.dispatch(setAutoPortOverride("port_1", portFeature, "Move automatic port"));
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual([]);
    expect(store.getSnapshot().autoElementEdits.featureOverrides.port_1).toEqual(portFeature);

    // Suppressing again removes its featureOverride
    store.dispatch(suppressAutoElement("port_1", "Delete automatic port"));
    expect(store.getSnapshot().autoElementEdits.featureOverrides.port_1).toBeUndefined();
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["port_1"]);

    // Add both box and lid element overrides, then reset lid elements only
    store.dispatch(suppressAutoElement("lid_screw_0"));
    store.dispatch(moveAutoElement({ rib_floor_x_0: 14.26, vent_lid_x: 33.34, lid_slide_lock: 21.04 }));
    expect(store.getSnapshot().autoElementEdits.ribPositionOverrides).toEqual({
      rib_floor_x_0: 14.3,
      vent_lid_x: 33.3,
      lid_slide_lock: 21,
    });

    store.dispatch(resetLidAutoElements());
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual(["port_1"]);
    expect(store.getSnapshot().autoElementEdits.ribPositionOverrides).toEqual({ rib_floor_x_0: 14.3 });

    store.dispatch(resetAllAutoElements());
    expect(store.getSnapshot().autoElementEdits).toEqual({
      suppressedIds: [],
      featureOverrides: {},
      ribPositionOverrides: {},
    });
  });

  it("manages PCB push-buttons via named commands and resets lid_btn_ edits with lid reset", () => {
    expect(isLidAutoElementId("lid_btn_pcb1_1")).toBe(true);

    const store = new ProjectStore({ ...createDefaultProjectConfig(), lidStyle: "slide" });
    const pcb = { id: "pcb-1", name: "Main", width: 50, depth: 30, height: 12, holeInset: 3 };
    store.dispatch(importPcb(pcb, false));
    expect(store.getSnapshot().lidStyle).toBe("slide");

    // Adding a push-button normalizes incompatible slide lid -> snap
    store.dispatch(
      addPcbButton("pcb-1", {
        x: 25,
        y: 15,
        label: "SW1",
        shape: "round",
        capDiameter: 5.5,
        actuatorHeight: 3.5,
      }),
    );
    expect(store.getSnapshot().pcbs[0].buttons).toHaveLength(1);
    expect(store.getSnapshot().lidStyle).toBe("snap");

    store.dispatch(updatePcbButton("pcb-1", 0, { capDiameter: 6.5, actuatorHeight: 5 }));
    expect(store.getSnapshot().pcbs[0].buttons?.[0]).toMatchObject({ capDiameter: 6.5, actuatorHeight: 5 });

    store.dispatch(
      setAutoPortOverride("lid_btn_pcb-1_1", {
        id: "lid_btn_pcb-1_1",
        kind: "lid-button",
        x: 28,
        y: 18,
        shape: "round",
        width: 7,
        height: 7,
        contactZ: 13.6,
      }),
    );
    store.dispatch(suppressAutoElement("lid_btn_pcb-1_1"));
    store.dispatch(resetLidAutoElements());
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toEqual([]);
    expect(store.getSnapshot().autoElementEdits.featureOverrides["lid_btn_pcb-1_1"]).toBeUndefined();

    store.dispatch(deletePcbButton("pcb-1", 0));
    expect(store.getSnapshot().pcbs[0].buttons).toEqual([]);
  });

  it("clears suppressed divider IDs when re-enabling dividers", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Enable dividers", { dividers: true }));
    store.dispatch(suppressAutoElement("div_x_0"));
    expect(store.getSnapshot().autoElementEdits.suppressedIds).toContain("div_x_0");

    store.dispatch(patchBoxConfig("Disable dividers", { dividers: false }));
    store.dispatch(patchBoxConfig("Re-enable dividers", { dividers: true }));
    expect(store.getSnapshot().autoElementEdits.suppressedIds).not.toContain("div_x_0");
  });

  it("toggles persisted auto-element dimension locks with undo and redo", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(toggleAutoElementLock("__handles__", "maxZ"));
    expect(store.getSnapshot().autoElementEdits.lockedAutoDims).toEqual({ __handles__: ["maxZ"] });

    store.dispatch(toggleAutoElementLock("__handles__", "minX"));
    expect(store.getSnapshot().autoElementEdits.lockedAutoDims).toEqual({ __handles__: ["maxZ", "minX"] });

    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().autoElementEdits.lockedAutoDims).toEqual({ __handles__: ["maxZ"] });

    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().autoElementEdits.lockedAutoDims).toEqual({ __handles__: ["maxZ", "minX"] });

    store.dispatch(toggleAutoElementLock("__handles__", "maxZ"));
    store.dispatch(toggleAutoElementLock("__handles__", "minX"));
    expect(store.getSnapshot().autoElementEdits.lockedAutoDims).toBeUndefined();
  });

  it("sets per-element size overrides with undo and redo", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(setAutoElementSizeOverride("__foot_0__", 18.24));
    expect(store.getSnapshot().autoElementEdits.sizeOverrides).toEqual({ __foot_0__: 18.2 });
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().autoElementEdits.sizeOverrides).toBeUndefined();
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().autoElementEdits.sizeOverrides).toEqual({ __foot_0__: 18.2 });
  });

  it("restores freeBox mode when deleting the last PCB, with undo and redo", () => {
    const store = new ProjectStore({ ...createDefaultProjectConfig(), freeBox: false });
    const pcb = { id: "pcb-only", name: "Main", width: 50, depth: 30, height: 12, holeInset: 3 };
    store.dispatch(importPcb(pcb, false));
    expect(store.getSnapshot().freeBox).toBe(false);

    store.dispatch(deletePcb("pcb-only"));
    expect(store.getSnapshot().pcbs).toEqual([]);
    expect(store.getSnapshot().freeBox).toBe(true);

    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().pcbs).toHaveLength(1);
    expect(store.getSnapshot().freeBox).toBe(false);

    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().pcbs).toEqual([]);
    expect(store.getSnapshot().freeBox).toBe(true);
  });

  it("updates PCB thickness with clamping, default omission, undo, and redo", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    const pcb = { id: "pcb-t", name: "Main", width: 50, depth: 30, height: 12, holeInset: 3 };
    store.dispatch(importPcb(pcb, false));

    store.dispatch(setPcbThickness("pcb-t", 1.24));
    expect(store.getSnapshot().pcbs[0].thickness).toBe(1.2);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().pcbs[0].thickness).toBeUndefined();
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().pcbs[0].thickness).toBe(1.2);

    store.dispatch(setPcbThickness("pcb-t", 1.6));
    expect(store.getSnapshot().pcbs[0].thickness).toBeUndefined();
  });
});
