import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { collectAssemblyScrews } from "../src/ui/viewport/assemblyHardware";

function makeModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 70,
    depth: 60,
    height: 35,
    wallThickness: 2.4,
    floorThickness: 2.4,
    cornerRadius: 4,
    hollow: true,
    lidClosure: "screws",
    lidThickness: 2.4,
    screwSize: "M2.5",
    features: [{ id: "so-1", kind: "standoff", x: 15, y: 15, outerDiameter: 6, holeDiameter: 2.8, height: 5 }],
    ...overrides,
  };
}

describe("collectAssemblyScrews metadata", () => {
  it("populates screw size and length for lid screws and PCB standoff screws", () => {
    const screws = collectAssemblyScrews(makeModel(), 2.4, true);
    const lidScrews = screws.filter((s) => s.group === "lid");
    const pcbScrews = screws.filter((s) => s.group === "pcb");
    expect(lidScrews.length).toBeGreaterThan(0);
    expect(lidScrews.every((s) => s.size === "M2.5" && s.length > 0)).toBe(true);
    expect(pcbScrews).toHaveLength(1);
    expect(pcbScrews[0]?.size).toBe("M3");
    expect(pcbScrews[0]?.length).toBe(5);
  });

  it("populates M3 size for swivel pivot screw", () => {
    const screws = collectAssemblyScrews(makeModel({ lidClosure: "swivel", swivelMode: "screw" }), 2.4, false);
    expect(screws).toHaveLength(1);
    expect(screws[0]?.group).toBe("lid");
    expect(screws[0]?.size).toBe("M3");
    expect(screws[0]?.length).toBeGreaterThanOrEqual(5);
  });

  it("populates oriented screen-clamp screws matching screwCount and screwSize", () => {
    const model = makeModel({
      lidClosure: "snap",
      profileShape: "cylinder",
      cornerRadius: 0,
      width: 70,
      depth: 70,
      features: [
        {
          id: "scr-1",
          kind: "screen-clamp",
          face: "front",
          u: 35,
          v: 22,
          windowWidth: 23,
          windowHeight: 13,
          pcbWidth: 27.3,
          pcbHeight: 27.3,
          pcbThickness: 1.6,
          screwCount: 4,
          screwSize: "M2",
          angleDeg: -37,
        },
      ],
    });
    const screws = collectAssemblyScrews(model, 2.4, false);
    expect(screws).toHaveLength(4);
    expect(screws.every((s) => s.group === "screen" && s.size === "M2" && s.rot !== undefined)).toBe(true);
    const rad = (-37 * Math.PI) / 180;
    const shaftDir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(...screws[0]!.rot!, "ZYX"));
    expect(shaftDir.x).toBeCloseTo(Math.cos(rad), 4);
    expect(shaftDir.y).toBeCloseTo(Math.sin(rad), 4);
    expect(shaftDir.z).toBeCloseTo(0, 4);
  });

  it("infers PCB standoff screw size from standoff holeDiameter instead of hardcoding M3", () => {
    const model = makeModel({
      lidClosure: "snap",
      features: [
        { id: "so-m17", kind: "standoff", x: 5, y: 10, outerDiameter: 4.5, holeDiameter: 1.5, height: 4 },
        { id: "so-m2", kind: "standoff", x: 10, y: 10, outerDiameter: 5, holeDiameter: 1.8, height: 4 },
        { id: "so-m25", kind: "standoff", x: 20, y: 10, outerDiameter: 5.5, holeDiameter: 2.2, height: 4 },
      ],
    });
    const screws = collectAssemblyScrews(model, 2.4, true);
    expect(screws.map((s) => s.size)).toEqual(["M1.7", "M2", "M2.5"]);
  });

  it("keeps screen-clamp screw tips inside the outer wall (even with flutes or thin walls)", () => {
    const model = makeModel({
      lidClosure: "snap",
      profileShape: "cylinder",
      cornerRadius: 0,
      width: 70,
      depth: 70,
      wallThickness: 2.0,
      wallFlutes: true,
      features: [
        {
          id: "scr-oled",
          kind: "screen-clamp",
          face: "front",
          u: 35,
          v: 22,
          windowWidth: 23,
          windowHeight: 13,
          pcbWidth: 27.3,
          pcbHeight: 27.3,
          pcbThickness: 3.3,
          screwCount: 4,
          screwSize: "M1.7",
        },
      ],
    });
    const R = 35;
    const screws = collectAssemblyScrews(model, 2.0, false);
    expect(screws).toHaveLength(4);
    for (const s of screws) {
      const shaftDir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(...s.rot!, "ZYX"));
      const tipX = s.x + shaftDir.x * s.length;
      const tipY = s.y + shaftDir.y * s.length;
      expect(Math.hypot(tipX - R, tipY - R)).toBeLessThanOrEqual(R - 1.2);
    }
  });
});
