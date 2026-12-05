import { beforeEach, describe, expect, it } from "vitest";
import { applyAutoElementEdits, clearAutoElementEdits, snapshotAutoElementEdits, state } from "../src/ui/state";
import type { AutoElementEdits } from "../src/cad/project";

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
  beforeEach(() => clearAutoElementEdits());

  it("replaces previous overrides when loading another project", () => {
    state.suppressedAutoIds.add("old_vent");
    state.autoFeatureOverrides.set("old_port", { ...feature, id: "old_port" });
    state.autoRibPosOverrides.set("old_rib", 11);

    const edits: AutoElementEdits = {
      suppressedIds: ["new_vent"],
      featureOverrides: { port_usb: feature },
      ribPositionOverrides: { new_rib: 19 },
    };
    applyAutoElementEdits(edits);

    expect(snapshotAutoElementEdits()).toEqual(edits);
    expect(state.doc.autoElementEdits).toEqual(edits);
  });

  it("clears project overrides when replacing the imported PCB set", () => {
    applyAutoElementEdits({
      suppressedIds: ["vent_front"],
      featureOverrides: { port_usb: feature },
      ribPositionOverrides: { rib_floor: 16 },
    });

    clearAutoElementEdits();

    expect(snapshotAutoElementEdits()).toEqual(emptyEdits);
    expect(state.doc.autoElementEdits).toEqual(emptyEdits);
  });
});
