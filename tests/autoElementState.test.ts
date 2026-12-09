import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultProjectConfig, type AutoElementEdits } from "../src/cad/project/project";
import { projectStore, snapshotAutoElementEdits, state } from "../src/ui/state";

const emptyEdits: AutoElementEdits = {
  suppressedIds: [],
  featureOverrides: {},
  ribPositionOverrides: {},
};

const feature = {
  id: "port_usb",
  kind: "wall-cutout" as const,
  wall: "front" as const,
  pos: 22,
  z: 12,
  width: 14,
  height: 7,
  shape: "rect" as const,
};

describe("Auto element project state", () => {
  beforeEach(() => projectStore.replace(createDefaultProjectConfig()));

  it("replaces previous overrides when loading another project", () => {
    const edits: AutoElementEdits = {
      suppressedIds: ["new_vent"],
      featureOverrides: { port_usb: feature },
      ribPositionOverrides: { new_rib: 19 },
    };
    projectStore.replace({ ...createDefaultProjectConfig(), autoElementEdits: edits });

    expect(snapshotAutoElementEdits()).toEqual(edits);
    expect(state.doc.autoElementEdits).toEqual(edits);
    expect(state.suppressedAutoIds.has("new_vent")).toBe(true);
    expect(state.autoRibPosOverrides.get("new_rib")).toBe(19);
  });

  it("clears project overrides when replacing the imported PCB set", () => {
    projectStore.replace({
      ...createDefaultProjectConfig(),
      autoElementEdits: {
        suppressedIds: ["vent_front"],
        featureOverrides: { port_usb: feature },
        ribPositionOverrides: { rib_floor: 16 },
      },
    });
    projectStore.dispatch({
      label: "Replace imported PCB set",
      reduce: (doc) => ({
        ...doc,
        pcbs: [],
        autoElementEdits: {
          suppressedIds: [],
          featureOverrides: {},
          ribPositionOverrides: {},
        },
      }),
    });

    expect(snapshotAutoElementEdits()).toEqual(emptyEdits);
    expect(state.doc.autoElementEdits).toEqual(emptyEdits);
  });
});
