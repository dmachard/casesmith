import { describe, expect, it } from "vitest";
import {
  blocksClamshell,
  FEATURE_CAPABILITIES,
  isFaceUVFeature,
  isWallFace,
  isWallMountedFeature,
  type FeatureKind,
} from "../src/cad/enclosure/featureRegistry";
import { type EnclosureFeature } from "../src/cad/enclosure/enclosureTypes";
import { canRotatePlacingItem, formatPlacingLabel, rotatePlacingItem } from "../src/ui/viewport/placingRegistry";
import { type PlacingItem } from "../src/ui/state";

const ALL_FEATURE_KINDS: FeatureKind[] = [
  "hole",
  "cutout",
  "standoff",
  "wall-cutout",
  "lid-cutout",
  "lid-button",
  "text",
  "svg",
  "screen-clamp",
  "sma-bracket",
];

describe("FEATURE_CAPABILITIES", () => {
  it("defines capabilities for every EnclosureFeature kind", () => {
    for (const kind of ALL_FEATURE_KINDS) {
      expect(FEATURE_CAPABILITIES[kind]).toBeDefined();
    }
    expect(Object.keys(FEATURE_CAPABILITIES).sort()).toEqual([...ALL_FEATURE_KINDS].sort());
  });

  it("identifies wall faces strictly", () => {
    expect(isWallFace("front")).toBe(true);
    expect(isWallFace("back")).toBe(true);
    expect(isWallFace("left")).toBe(true);
    expect(isWallFace("right")).toBe(true);
    expect(isWallFace("lid")).toBe(false);
    expect(isWallFace("floor")).toBe(false);
    expect(isWallFace(undefined)).toBe(false);
  });

  it("evaluates wall-mounted status consistently", () => {
    expect(isWallMountedFeature({ kind: "wall-cutout" })).toBe(true);
    expect(isWallMountedFeature({ kind: "sma-bracket", face: "front" })).toBe(true);
    expect(isWallMountedFeature({ kind: "screen-clamp", face: "left" })).toBe(true);
    expect(isWallMountedFeature({ kind: "screen-clamp", face: "lid" })).toBe(false);
    expect(isWallMountedFeature({ kind: "standoff", face: "right" })).toBe(true);
    expect(isWallMountedFeature({ kind: "standoff", face: "floor" })).toBe(false);
    expect(isWallMountedFeature({ kind: "standoff", face: "lid" })).toBe(false);
    expect(isWallMountedFeature({ kind: "hole" })).toBe(false);
    expect(isWallMountedFeature({ kind: "lid-button" })).toBe(false);
  });

  it("flags clamshell-blocking wall attachments only when mounted off the lid", () => {
    expect(blocksClamshell({ kind: "screen-clamp", face: "front" })).toBe(true);
    expect(blocksClamshell({ kind: "screen-clamp", face: "lid" })).toBe(false);
    expect(blocksClamshell({ kind: "sma-bracket", face: "back" })).toBe(true);
    expect(blocksClamshell({ kind: "wall-cutout" })).toBe(false);
    expect(blocksClamshell({ kind: "text", face: "front" })).toBe(false);
  });

  it("narrows faceUV features cleanly", () => {
    const features: EnclosureFeature[] = [
      { id: "1", kind: "hole", x: 1, y: 2, diameter: 3 },
      { id: "2", kind: "wall-cutout", wall: "front", pos: 1, z: 2, width: 3, height: 4, shape: "rect" },
      { id: "3", kind: "text", face: "lid", text: "HI", u: 1, v: 2, fontSize: 5, depth: 0.4 },
      { id: "4", kind: "svg", face: "front", name: "a", polygons: [], aspect: 1, u: 1, v: 2, size: 10, depth: 0.4 },
      {
        id: "5",
        kind: "screen-clamp",
        face: "left",
        u: 1,
        v: 2,
        windowWidth: 20,
        windowHeight: 15,
        pcbWidth: 30,
        pcbHeight: 20,
        pcbThickness: 1.6,
      },
      { id: "6", kind: "sma-bracket", face: "back", u: 1, v: 2 },
    ];
    expect(features.filter(isFaceUVFeature).map((f) => f.kind)).toEqual(["text", "svg", "screen-clamp", "sma-bracket"]);
  });

  it("marks only text and svg as top-lid emboss capable", () => {
    const embossKinds = ALL_FEATURE_KINDS.filter((k) => FEATURE_CAPABILITIES[k].canEmbossTopLid);
    expect(embossKinds.sort()).toEqual(["svg", "text"]);
  });
});

describe("PLACING_REGISTRY", () => {
  const holeRect: PlacingItem = { kind: "hole", label: "USB", width: 10, height: 5, shape: "rect" };
  const holeRound: PlacingItem = { kind: "hole", label: "LED", width: 5, height: 5, shape: "round" };
  const text: PlacingItem = {
    kind: "text",
    text: "Hello\nWorld",
    fontSize: 6,
    width: 20,
    height: 8,
    rotation: 0,
    align: "center",
    mode: "engrave",
    font: "sans",
  };
  const svg: PlacingItem = {
    kind: "svg",
    name: "logo.svg",
    polygons: [],
    aspect: 1,
    fillRule: "EvenOdd",
    size: 12,
    depth: 0.6,
    width: 12,
    height: 10,
    rotation: 270,
    mode: "emboss",
  };
  const standoff: PlacingItem = {
    kind: "standoff",
    outerDiameter: 6,
    holeDiameter: 2.5,
    standoffHeight: 8,
    side: "inner",
    width: 6,
    height: 6,
  };
  const screenClamp: PlacingItem = {
    kind: "screen-clamp",
    windowWidth: 25,
    windowHeight: 15,
    pcbWidth: 35,
    pcbHeight: 25,
    pcbThickness: 1.6,
    pocketDepth: 0.6,
    lipWidth: 2.5,
    screwCount: 4,
    screwSize: "M2.5",
    rotation: 90,
    width: 25,
    height: 35,
  };
  const smaBracket: PlacingItem = {
    kind: "sma-bracket",
    width: 16,
    height: 10,
    depth: 16,
    thickness: 3.5,
    holeDiameter: 6.5,
    cableHoleDiameter: 4,
  };

  it("reports rotation capability accurately", () => {
    expect(canRotatePlacingItem(holeRect)).toBe(true);
    expect(canRotatePlacingItem(holeRound)).toBe(false);
    expect(canRotatePlacingItem(text)).toBe(true);
    expect(canRotatePlacingItem(svg)).toBe(true);
    expect(canRotatePlacingItem(standoff)).toBe(false);
    expect(canRotatePlacingItem(screenClamp)).toBe(true);
    expect(canRotatePlacingItem(smaBracket)).toBe(false);
  });

  it("rotates rotatable items and returns null otherwise", () => {
    expect(rotatePlacingItem(holeRect)).toEqual({ ...holeRect, width: 5, height: 10 });
    expect(rotatePlacingItem(holeRound)).toBeNull();
    expect(rotatePlacingItem(text)).toEqual({ ...text, width: 8, height: 20, rotation: 90 });
    expect(rotatePlacingItem(svg)).toEqual({ ...svg, width: 10, height: 12, rotation: 0 });
    expect(rotatePlacingItem(standoff)).toBeNull();
    expect(rotatePlacingItem(screenClamp)).toEqual({ ...screenClamp, width: 35, height: 25, rotation: 180 });
    expect(rotatePlacingItem(smaBracket)).toBeNull();
  });

  it("formats labels matching the existing toolbar display", () => {
    expect(formatPlacingLabel(holeRound)).toBe("LED Ø5 mm");
    expect(formatPlacingLabel(holeRect)).toBe("USB 10×5 mm");
    expect(formatPlacingLabel(text)).toBe('"HELLO WORLD" (6 mm • 0°)');
    expect(formatPlacingLabel(svg)).toBe("logo.svg (12 mm • 270°)");
    expect(formatPlacingLabel(standoff)).toBe("Ø6 / Ø2.5 × 8 mm");
    expect(formatPlacingLabel(screenClamp)).toBe("25×15 / PCB 35×25 mm • 90°");
    expect(formatPlacingLabel(smaBracket)).toBe("SMA Ø6.5 (16×16 mm)");
  });
});
