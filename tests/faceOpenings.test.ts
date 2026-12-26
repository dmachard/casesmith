import { describe, expect, it } from "vitest";
import { overlapsFaceOpening } from "../src/cad/enclosure/faceOpenings";
import type { EnclosureFeature, EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

const baseModel = (features: EnclosureFeature[]): EnclosureModel => ({
  width: 100,
  depth: 80,
  height: 40,
  hollow: true,
  wallThickness: 2,
  floorThickness: 2,
  lidThickness: 2,
  cornerRadius: 3,
  features,
});

describe("overlapsFaceOpening", () => {
  it("detects overlap with a screen-clamp window on the lid and ignores unrelated faces or clear margins", () => {
    const screen: EnclosureFeature = {
      id: "scr-1",
      kind: "screen-clamp",
      face: "lid",
      u: 50,
      v: 40,
      windowWidth: 30,
      windowHeight: 20,
      pcbWidth: 40,
      pcbHeight: 30,
      pcbThickness: 1.6,
    };
    const model = baseModel([screen]);

    // Inside window opening -> blocked
    expect(overlapsFaceOpening("lid", 50, 40, 5, 5, model)).toBe(true);
    // Partially overlapping right edge of window (window spans x: 35..65) -> blocked
    expect(overlapsFaceOpening("lid", 68, 40, 5, 5, model)).toBe(true);
    // Clearly outside window on same face -> allowed
    expect(overlapsFaceOpening("lid", 80, 40, 5, 5, model)).toBe(false);
    // Different face -> allowed
    expect(overlapsFaceOpening("front", 50, 40, 5, 5, model)).toBe(false);
  });

  it("accounts for screen-clamp rotation and window margins", () => {
    const screen: EnclosureFeature = {
      id: "scr-rot",
      kind: "screen-clamp",
      face: "front",
      u: 50,
      v: 20,
      windowWidth: 20,
      windowHeight: 10,
      pcbWidth: 40,
      pcbHeight: 30,
      pcbThickness: 1.6,
      rotation: 90,
    };
    const model = baseModel([screen]);

    // Rotated 90° => window spans u: 45..55, v: 10..30
    expect(overlapsFaceOpening("front", 50, 28, 2, 2, model)).toBe(true);
    expect(overlapsFaceOpening("front", 59, 20, 2, 2, model)).toBe(false);
  });

  it("detects overlap with lid-cutout and wall-cutout openings while ignoring emboss features", () => {
    const model = baseModel([
      { id: "lc-1", kind: "lid-cutout", x: 20, y: 20, width: 10, height: 10, shape: "rect" },
      { id: "lc-emb", kind: "lid-cutout", x: 80, y: 20, width: 10, height: 10, shape: "rect", mode: "emboss" },
      { id: "wc-1", kind: "wall-cutout", wall: "left", pos: 30, z: 15, width: 12, height: 8, shape: "slot" },
    ]);

    expect(overlapsFaceOpening("lid", 20, 20, 4, 4, model)).toBe(true);
    expect(overlapsFaceOpening("lid", 80, 20, 4, 4, model)).toBe(false);
    expect(overlapsFaceOpening("left", 30, 15, 3, 3, model)).toBe(true);
    expect(overlapsFaceOpening("right", 30, 15, 3, 3, model)).toBe(false);
  });
});
