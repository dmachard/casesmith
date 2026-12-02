import { describe, it, expect } from "vitest";
import { parseProject, serializeProject } from "../src/cad/project";

describe("Casesmith Project Save / Load", () => {
  it("serializes and reloads a full project (PCBs, options, cutouts/text, 3D mesh)", () => {
    const raw = serializeProject({
      pcbs: [{ id: "eda_1", name: "Power_Board", width: 90, depth: 40, height: 18, holeInset: 0 }],
      boxForm: "box",
      lidStyle: "screws",
      multiLayout: "stack",
      ventilation: "sides",
      mountingTabs: true,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [
        {
          id: "user_hole_1",
          label: '"LORA"',
          sizeText: "6 mm • 90°",
          faceLabel: "Couvercle",
          feature: { id: "user_hole_1", kind: "text", face: "lid", text: "LORA", u: 45, v: 20, fontSize: 6, depth: 0.6, rotation: 90 },
        },
      ],
      pcb3dSources: {
        eda_1: { name: "Power_Board", objText: "v 0 0 0\nv 90 40 18\n" },
      },
    });

    const loaded = parseProject(raw);
    expect(loaded.app).toBe("casesmith");
    expect(loaded.pcbs.length).toBe(1);
    expect(loaded.pcbs[0].name).toBe("Power_Board");
    expect(loaded.boxForm).toBe("box");
    expect(loaded.lidStyle).toBe("screws");
    expect(loaded.multiLayout).toBe("stack");
    expect(loaded.ventilation).toBe("sides");
    expect(loaded.mountingTabs).toBe(true);
    expect(loaded.customHoles.length).toBe(1);
    expect(loaded.pcb3dSources.eda_1.objText).toContain("v 90 40 18");
  });

  it("serializes/reloads a freeform enclosure without PCBs and stays backward-compatible with .minicad.json", () => {
    const freeRaw = serializeProject({
      freeBox: true,
      pcbs: [],
      boxForm: "round",
      lidStyle: "snap",
      customWidth: 95,
      customDepth: 95,
      customHeight: 42,
      multiLayout: "col",
      ventilation: "none",
      mountingTabs: false,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [],
      pcb3dSources: {},
    });
    const freeLoaded = parseProject(freeRaw);
    expect(freeLoaded.freeBox).toBe(true);
    expect(freeLoaded.pcbs).toHaveLength(0);
    expect(freeLoaded.customWidth).toBe(95);
    expect(freeLoaded.customHeight).toBe(42);

    const legacyRaw = JSON.stringify({
      app: "mini-cad-elec",
      version: 1,
      pcbs: [],
      boxForm: "box",
      lidStyle: "snap",
      multiLayout: "col",
      ventilation: "none",
      mountingTabs: false,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [],
      pcb3dSources: {},
    });
    expect(parseProject(legacyRaw).app).toBe("casesmith");
  });

  it("rejects a JSON file that is not a Casesmith project", () => {
    expect(() => parseProject('{"docType":"3","shape":[]}')).toThrow(/projet Casesmith/i);
    expect(() => parseProject("not json")).toThrow(/invalide/i);
  });
});
