import { describe, expect, it } from "vitest";
import { computePartCacheKeys } from "../src/cad/partCacheKeys";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

function makeBaseModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 80,
    depth: 60,
    height: 30,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 4,
    hollow: true,
    lidClosure: "snap",
    features: [],
    ...overrides,
  };
}

describe("computePartCacheKeys", () => {
  it("keeps boxKey stable on lid-only changes and lidKey stable on box-only changes", () => {
    const base = computePartCacheKeys(makeBaseModel(), 2.4);
    const lidChanged = computePartCacheKeys(
      makeBaseModel({ lidFlutes: true, lidPattern: "rings", dinClipWidth: 30 }),
      2.4,
    );
    expect(lidChanged.box).toBe(base.box);
    expect(lidChanged.lid).not.toBe(base.lid);

    const boxChanged = computePartCacheKeys(makeBaseModel({ wallFlutes: true, feet: true, dinRailClip: true }), 2.4);
    expect(boxChanged.lid).toBe(base.lid);
    expect(boxChanged.box).not.toBe(base.box);
  });

  it("invalidates feetKey when unlinked foot sizes, floor/wall thickness, or cylinder flats change", () => {
    const baseModel = makeBaseModel({
      feet: true,
      feetLinked: false,
      profileShape: "cylinder",
      cylinderFlatSides: ["front"],
      cylinderFlatDepth: 4,
    });
    const base = computePartCacheKeys(baseModel, 2.4).feet;

    expect(computePartCacheKeys({ ...baseModel, elementSizeOverrides: { foot_0: 14 } }, 2.4).feet).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, floorThickness: 3.2 }, 2.4).feet).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, wallThickness: 3.0 }, 2.4).feet).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, cylinderFlatSides: ["front", "back"] }, 2.4).feet).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, cylinderFlatDepth: 6 }, 2.4).feet).not.toBe(base);
  });

  it("invalidates buttonsKey when slopeAngleDeg, lidClearance, or lidButtonSleeves change", () => {
    const baseModel = makeBaseModel({
      features: [{ id: "btn_1", kind: "lid-button", x: 30, y: 30, width: 6, height: 6, shape: "round", contactZ: 20 }],
    });
    const base = computePartCacheKeys(baseModel, 2.4).buttons;

    expect(computePartCacheKeys({ ...baseModel, slopeAngleDeg: 15 }, 2.4).buttons).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, lidClearance: 0.35 }, 2.4).buttons).not.toBe(base);
    expect(computePartCacheKeys({ ...baseModel, lidButtonSleeves: true }, 2.4).buttons).not.toBe(base);
  });

  it("invalidates screenFramesKey when wallThickness or lidThickness changes", () => {
    const baseModel = makeBaseModel({
      features: [
        {
          id: "scr_1",
          kind: "screen-clamp",
          face: "front",
          u: 40,
          v: 15,
          windowWidth: 20,
          windowHeight: 12,
          pcbWidth: 28,
          pcbHeight: 18,
          pcbThickness: 1.6,
          pocketDepth: 0.6,
          lipWidth: 2.5,
          screwCount: 4,
          screwSize: "M2.5",
        },
      ],
    });
    const base = computePartCacheKeys(baseModel, 2.4).screenFrames;

    expect(computePartCacheKeys({ ...baseModel, wallThickness: 3.2 }, 2.4).screenFrames).not.toBe(base);
    expect(computePartCacheKeys(baseModel, 3.2).screenFrames).not.toBe(base);
  });
});
