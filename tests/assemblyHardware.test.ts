import { describe, expect, it } from "vitest";
import type { EnclosureModel } from "../src/cad/enclosure/enclosure";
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
});
