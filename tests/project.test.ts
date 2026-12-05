import { describe, it, expect } from "vitest";
import {
  buildProposalFromConfig,
  createDefaultProjectConfig,
  parseProject,
  projectDataToConfig,
  serializeProject,
  serializeProjectConfig,
  type AutoElementEdits,
  type ProjectConfig,
} from "../src/cad/project";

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
          feature: {
            id: "user_hole_1",
            kind: "text",
            face: "lid",
            text: "LORA",
            u: 45,
            v: 20,
            fontSize: 6,
            depth: 0.6,
            rotation: 90,
          },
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
    expect(parseProject(legacyRaw).autoElementEdits).toEqual({
      suppressedIds: [],
      featureOverrides: {},
      ribPositionOverrides: {},
    });
  });

  it("migrates retired enclosure forms from version 1 projects", () => {
    const makeProject = (boxForm: string) =>
      JSON.stringify({
        app: "casesmith",
        version: 1,
        pcbs: [],
        boxForm,
        customHoles: [],
      });

    const octagon = parseProject(makeProject("octagon"));
    expect(octagon.boxForm).toBe("box");
    expect(octagon.cornerStyle).toBe("chamfer");

    const weatherproof = parseProject(makeProject("weatherproof"));
    expect(weatherproof.boxForm).toBe("box");
    expect(weatherproof.gasketGroove).toBe(true);

    expect(parseProject(makeProject("cylinder")).boxForm).toBe("round");
  });

  it("rejects a JSON file that is not a Casesmith project", () => {
    expect(() => parseProject('{"docType":"3","shape":[]}')).toThrow(/Casesmith project/i);
    expect(() => parseProject("not json")).toThrow(/invalid/i);
  });

  it("provides isolated default ProjectConfig instances", () => {
    const a = createDefaultProjectConfig();
    const b = createDefaultProjectConfig();
    expect(a).toEqual(b);
    expect(a.freeBox).toBe(true);
    expect(a.wallThickness).toBe(2);
    expect(a.lidThickness).toBe(2.4);
    expect(a.screwSize).toBe("M3");
    expect(a.screwCount).toBe(4);
    expect(a.customWidth).toBe(80);
    expect(a.customDepth).toBe(60);
    expect(a.ventilation).toBe("none");
    expect(a.mountingTabs).toBe(false);
    a.pcbs.push({ id: "p1", name: "Test", width: 30, depth: 20, height: 10, holeInset: 0 });
    expect(b.pcbs).toHaveLength(0);
  });

  it("round-trips every ProjectConfig setting via serializeProjectConfig and projectDataToConfig", () => {
    const cfg: ProjectConfig = {
      ...createDefaultProjectConfig(),
      freeBox: false,
      pcbs: [{ id: "eda_1", name: "Main_PCB", width: 70, depth: 50, height: 15, holeInset: 3 }],
      boxForm: "box",
      lidStyle: "slide",
      screwSize: "M4",
      screwCount: 6,
      slideLockScrew: true,
      wallThickness: 3.2,
      lidThickness: 3,
      cornerStyle: "chamfer",
      cornerSize: 5,
      customWidth: 120,
      customDepth: 90,
      customHeight: 45,
      multiLayout: "row",
      ventilation: "both",
      mountingTabs: true,
      keyholeMounts: true,
      gasketGroove: true,
      reinforced: true,
      boxColor: 0x223344,
      lidColor: 0x556677,
      customHoles: [
        {
          id: "h1",
          label: "USB",
          sizeText: "12×6 mm",
          faceLabel: "Avant",
          feature: { id: "h1", kind: "wall-cutout", wall: "front", shape: "rect", pos: 20, z: 8, width: 12, height: 6 },
        },
      ],
    };

    const json = serializeProjectConfig(cfg, { eda_1: { name: "Main_PCB", objText: "v 0 0 0\n" } });
    const rawObj = JSON.parse(json) as Record<string, unknown>;
    // Free-box dimensions and flag are omitted when PCBs drive the footprint
    expect(rawObj.freeBox).toBeUndefined();
    expect(rawObj.customWidth).toBeUndefined();
    expect(rawObj.customDepth).toBeUndefined();

    const parsed = parseProject(json);
    const restored = projectDataToConfig(parsed);
    expect(restored).toEqual({
      ...cfg,
      customWidth: 80,
      customDepth: 60,
    });
  });

  it("builds an EnclosureProposal directly from ProjectConfig including ventilation and mountingTabs", () => {
    const cfg: ProjectConfig = {
      ...createDefaultProjectConfig(),
      boxForm: "box",
      lidStyle: "screws",
      screwSize: "M4",
      screwCount: 4,
      wallThickness: 3,
      lidThickness: 2.8,
      customWidth: 110,
      customDepth: 75,
      customHeight: 35,
      ventilation: "both",
      mountingTabs: true,
      keyholeMounts: true,
      gasketGroove: true,
      reinforced: true,
    };

    const proposal = buildProposalFromConfig(cfg);
    expect(proposal.model.width).toBe(110);
    expect(proposal.model.depth).toBe(75);
    expect(proposal.model.height).toBe(35);
    expect(proposal.model.wallThickness).toBe(3);
    expect(proposal.model.lidThickness).toBe(2.8);
    expect(proposal.model.screwSize).toBe("M4");
    expect(proposal.model.ventilation).toBe("both");
    expect(proposal.model.mountingTabs).toBe(true);
    expect(proposal.model.keyholeMounts).toBe(true);
    expect(proposal.model.gasketGroove).toBe(true);
    expect(proposal.model.reinforced).toBe(true);
  });

  it("round-trips auto element deletions and manual overrides", () => {
    const edits: AutoElementEdits = {
      suppressedIds: ["vent_front", "rib_floor_x_0"],
      featureOverrides: {
        port_usb: {
          id: "port_usb",
          kind: "wall-cutout",
          wall: "front",
          pos: 22,
          z: 12,
          width: 14,
          height: 7,
          shape: "rect",
        },
      },
      ribPositionOverrides: { rib_floor_x_1: 18.5 },
    };

    const raw = serializeProjectConfig(createDefaultProjectConfig(), {}, edits);
    const parsed = parseProject(raw);

    expect(parsed.autoElementEdits).toEqual(edits);
    expect(projectDataToConfig(parsed).autoElementEdits).toEqual(edits);
  });

  it("rejects malformed auto element overrides", () => {
    const raw = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      autoElementEdits: {
        suppressedIds: ["vent_front"],
        featureOverrides: {},
        ribPositionOverrides: { rib_floor: "invalid" },
      },
    });

    expect(() => parseProject(raw)).toThrow(/automatic element edits/i);
  });

  it("rejects corrupted PCB specs in parseProject", () => {
    const makeRaw = (pcb: unknown) =>
      JSON.stringify({
        app: "casesmith",
        version: 1,
        pcbs: [pcb],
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

    // Non-numeric width
    expect(() =>
      parseProject(makeRaw({ id: "p1", name: "Board", width: "abc", depth: 40, height: 15, holeInset: 0 })),
    ).toThrow(/PCB/i);
    // Zero or negative dimension
    expect(() =>
      parseProject(makeRaw({ id: "p1", name: "Board", width: 50, depth: -5, height: 15, holeInset: 0 })),
    ).toThrow(/PCB/i);
    // Missing id or name
    expect(() =>
      parseProject(makeRaw({ id: "", name: "Board", width: 50, depth: 40, height: 15, holeInset: 0 })),
    ).toThrow(/PCB/i);
    // Invalid mounting hole inside PCB
    expect(() =>
      parseProject(
        makeRaw({
          id: "p1",
          name: "Board",
          width: 50,
          depth: 40,
          height: 15,
          holeInset: 0,
          holes: [{ x: 3, y: 3, diameter: -2 }],
        }),
      ),
    ).toThrow(/PCB/i);
    // Invalid manualPos
    expect(() =>
      parseProject(
        makeRaw({
          id: "p1",
          name: "Board",
          width: 50,
          depth: 40,
          height: 15,
          holeInset: 0,
          manualPos: { x: "left", y: 10 },
        }),
      ),
    ).toThrow(/PCB/i);
  });

  it("rejects corrupted customHoles and pcb3dSources in parseProject", () => {
    const base = {
      app: "casesmith",
      version: 1,
      pcbs: [],
      boxForm: "box",
      lidStyle: "snap",
      multiLayout: "col",
      ventilation: "none",
      mountingTabs: false,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [] as unknown,
      pcb3dSources: {} as unknown,
    };

    // Negative cutout width
    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          customHoles: [
            {
              id: "h1",
              label: "USB",
              sizeText: "12×6 mm",
              faceLabel: "Avant",
              feature: {
                id: "h1",
                kind: "wall-cutout",
                wall: "front",
                shape: "rect",
                pos: 10,
                z: 5,
                width: -12,
                height: 6,
              },
            },
          ],
        }),
      ),
    ).toThrow(/découpe|customHole|feature/i);

    // Invalid wall side
    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          customHoles: [
            {
              id: "h1",
              label: "USB",
              sizeText: "12×6 mm",
              faceLabel: "Dessous",
              feature: {
                id: "h1",
                kind: "wall-cutout",
                wall: "bottom",
                shape: "rect",
                pos: 10,
                z: 5,
                width: 12,
                height: 6,
              },
            },
          ],
        }),
      ),
    ).toThrow(/découpe|customHole|feature/i);

    // Empty engraved text
    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          customHoles: [
            {
              id: "t1",
              label: '""',
              sizeText: "6 mm",
              faceLabel: "Couvercle",
              feature: { id: "t1", kind: "text", face: "lid", text: "   ", u: 20, v: 20, fontSize: 6, depth: 0.6 },
            },
          ],
        }),
      ),
    ).toThrow(/découpe|customHole|feature/i);

    // pcb3dSources passed as an array instead of a record
    expect(() => parseProject(JSON.stringify({ ...base, pcb3dSources: ["bad"] }))).toThrow(/3D|pcb3dSources/i);

    // pcb3dSources entry with non-string objText
    expect(() =>
      parseProject(JSON.stringify({ ...base, pcb3dSources: { p1: { name: "Board", objText: 123 } } })),
    ).toThrow(/3D|pcb3dSources/i);
  });
});
