import { describe, expect, it } from "vitest";
import { computeReinforcementElements, getRibHeightBounds } from "../src/cad/enclosure/elements/reinforcements";
import { getClamshellSplitZ } from "../src/cad/enclosure/enclosureMetrics";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

const baseBox = (overrides: Partial<EnclosureModel> = {}): EnclosureModel => ({
  width: 90,
  depth: 70,
  height: 36,
  hollow: true,
  wallThickness: 2,
  floorThickness: 2,
  lidThickness: 2,
  cornerRadius: 3,
  reinforced: true,
  features: [],
  ...overrides,
});

describe("per-rib height override via elementSizeOverrides", () => {
  it("overrides and clamps floor rib height for box enclosures", () => {
    const def = computeReinforcementElements(baseBox());
    const floorRibDef = def.find((e) => e.id === "rib_floor_x_0");
    expect(floorRibDef).toBeDefined();

    const custom = computeReinforcementElements(baseBox({ elementSizeOverrides: { rib_floor_x_0_h: 9.5 } }));
    const floorRib = custom.find((e) => e.id === "rib_floor_x_0");
    expect(floorRib?.box.h).toBeCloseTo(9.5, 4);
    expect(floorRib?.sizeText).toContain("9.5");

    // Clamped to innerH (36 - 2 = 34)
    const tooTall = computeReinforcementElements(baseBox({ elementSizeOverrides: { rib_floor_x_0_h: 200 } }));
    expect(tooTall.find((e) => e.id === "rib_floor_x_0")?.box.h).toBeCloseTo(34, 4);

    // Clamped to minimum 1 mm
    const tooShort = computeReinforcementElements(baseBox({ elementSizeOverrides: { rib_floor_x_0_h: 0.1 } }));
    expect(tooShort.find((e) => e.id === "rib_floor_x_0")?.box.h).toBeCloseTo(1, 4);
  });

  it("overrides and clamps wall rib height", () => {
    const def = computeReinforcementElements(baseBox());
    const wallRibDef = def.find((e) => e.id === "rib_front_0");
    expect(wallRibDef).toBeDefined();
    const maxWallH = wallRibDef!.box.h;

    const custom = computeReinforcementElements(baseBox({ elementSizeOverrides: { rib_front_0_h: 12 } }));
    const wallRib = custom.find((e) => e.id === "rib_front_0");
    expect(wallRib?.box.h).toBeCloseTo(12, 4);

    const tooTall = computeReinforcementElements(baseBox({ elementSizeOverrides: { rib_front_0_h: 500 } }));
    expect(tooTall.find((e) => e.id === "rib_front_0")?.box.h).toBeCloseTo(maxWallH, 4);
  });

  it("overrides floor cross-rib height on round enclosures", () => {
    const round = computeReinforcementElements(
      baseBox({
        profileShape: "cylinder",
        cornerRadius: 0,
        width: 80,
        depth: 80,
        elementSizeOverrides: { rib_floor_x_0_h: 8 },
      }),
    );
    expect(round.find((e) => e.id === "rib_floor_x_0")?.box.h).toBeCloseTo(8, 4);
  });

  it("overrides and clamps corner gusset height", () => {
    const def = computeReinforcementElements(baseBox());
    const gussetDef = def.find((e) => e.id === "gusset_fl");
    expect(gussetDef).toBeDefined();
    const maxGussetH = gussetDef!.box.h;

    const custom = computeReinforcementElements(baseBox({ elementSizeOverrides: { gusset_fl_h: 10.5 } }));
    const gusset = custom.find((e) => e.id === "gusset_fl");
    expect(gusset?.box.h).toBeCloseTo(10.5, 4);
    expect(gusset?.sizeText).toContain("10.5");

    const tooTall = computeReinforcementElements(baseBox({ elementSizeOverrides: { gusset_fl_h: 200 } }));
    expect(tooTall.find((e) => e.id === "gusset_fl")?.box.h).toBeCloseTo(maxGussetH, 4);

    const tooShort = computeReinforcementElements(baseBox({ elementSizeOverrides: { gusset_fl_h: 0.5 } }));
    expect(tooShort.find((e) => e.id === "gusset_fl")?.box.h).toBeCloseTo(2, 4);
  });

  it("clamps round floor cross-rib height to clamshell split height", () => {
    const model = baseBox({
      profileShape: "cylinder",
      cornerRadius: 0,
      width: 80,
      depth: 80,
      lidClosure: "clamshell",
      elementSizeOverrides: { rib_floor_x_0_h: 200 },
    });
    const maxH = getClamshellSplitZ(model) - model.floorThickness;
    const round = computeReinforcementElements(model);
    expect(round.find((e) => e.id === "rib_floor_x_0")?.box.h).toBeCloseTo(maxH, 4);
    expect(getRibHeightBounds(model, "rib_floor_x_0")).toEqual({ min: 1, max: maxH });
  });

  it("returns matching min/max bounds per rib type", () => {
    const box = baseBox();
    const floorBounds = getRibHeightBounds(box, "rib_floor_x_0");
    expect(floorBounds).toEqual({ min: 1, max: box.height - box.floorThickness });

    const wallDef = computeReinforcementElements(box).find((e) => e.id === "rib_front_0")!;
    expect(getRibHeightBounds(box, "rib_front_0")).toEqual({ min: 2, max: wallDef.box.h });

    const gussetDef = computeReinforcementElements(box).find((e) => e.id === "gusset_fl")!;
    expect(getRibHeightBounds(box, "gusset_fl")).toEqual({ min: 2, max: gussetDef.box.h });

    const clamshell = baseBox({ lidClosure: "clamshell" });
    const clamSplitH = getClamshellSplitZ(clamshell) - clamshell.floorThickness;
    expect(getRibHeightBounds(clamshell, "rib_floor_x_0")).toEqual({ min: 1, max: clamSplitH });

    const slide = baseBox({ lidClosure: "slide" });
    const slideWallDef = computeReinforcementElements(slide).find((e) => e.id === "rib_front_0")!;
    expect(getRibHeightBounds(slide, "rib_front_0")).toEqual({ min: 2, max: slideWallDef.box.h });
  });
});
