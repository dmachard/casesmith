import { describe, expect, it } from "vitest";
import { computeReinforcementElements } from "../src/cad/enclosure/elements/reinforcements";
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
});
