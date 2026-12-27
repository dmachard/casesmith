import { describe, it, expect } from "vitest";
import {
  buildProposalFromConfig,
  createDefaultProjectConfig,
  getAllowedLids,
  hasActiveLidButtons,
  normalizeProjectLid,
  projectDataToConfig,
  serializeProject,
  serializeProjectConfig,
  type AutoElementEdits,
  type ProjectConfig,
} from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";

describe("Casesmith Project Save / Load", () => {
  it("serializes and reloads a full project (PCBs, options, cutouts/text, 3D mesh)", () => {
    const raw = serializeProject({
      pcbs: [{ id: "eda_1", name: "Power_Board", width: 90, depth: 40, height: 18, holeInset: 0 }],
      boxForm: "box",
      lidStyle: "screws",
      multiLayout: "stack",
      ventilation: "sides",
      mountingTabs: true,
      slopedFace: true,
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
    expect(loaded.slopedFace).toBe(true);
    expect(loaded.customHoles.length).toBe(1);
    expect(loaded.pcb3dSources.eda_1.objText).toContain("v 90 40 18");
  });

  it("serializes and reloads a freeform enclosure without PCBs", () => {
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
    expect(freeLoaded.autoElementEdits).toEqual({
      suppressedIds: [],
      featureOverrides: {},
      ribPositionOverrides: {},
    });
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
    expect(a.lidClearance).toBe(0.2);
    expect(a.cornerStyle).toBe("square");
    expect(a.screwSize).toBe("M3");
    expect(a.screwCount).toBe(4);
    expect(a.screwsInverted).toBe(false);
    expect(a.customWidth).toBe(80);
    expect(a.customDepth).toBe(60);
    expect(a.ventilation).toBe("none");
    expect(a.mountingTabs).toBe(false);
    expect(a.verticalMount).toBe(false);
    expect(a.wallFlutes).toBe(false);
    expect(a.wallPattern).toBe("flutes");
    expect(a.baseChamfer).toBe(false);
    expect(a.baseChamferSize).toBe(0.6);
    expect(a.lidChamfer).toBe(false);
    expect(a.lidChamferSize).toBe(0.6);
    expect(a.lidFlutes).toBe(false);
    expect(a.lidPattern).toBe("flutes");
    expect(a.feet).toBe(false);
    expect(a.feetHeight).toBe(4);
    expect(a.handles).toBe(false);
    expect(a.dinRailClip).toBe(false);
    expect(a.handleWidth).toBeUndefined();
    expect(a.handleHeight).toBeUndefined();
    expect(a.slopeAngleDeg).toBe(20);
    expect(a.mountingTabScrewSize).toBe("M4");
    expect(a.lidPryNotch).toBe(false);
    expect(a.dividers).toBe(false);
    expect(a.dividerDir).toBe("vertical");
    expect(a.dividerCount).toBe(3);
    expect(a.dividerThickness).toBe(1.5);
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
      screwsInverted: true,
      slideLockScrew: true,
      wallThickness: 3.2,
      lidThickness: 3,
      lidClearance: 0.35,
      cornerStyle: "chamfer",
      cornerSize: 5,
      customWidth: 120,
      customDepth: 90,
      customHeight: 45,
      multiLayout: "row",
      ventilation: "both",
      mountingTabs: true,
      mountingTabScrewSize: "M2",
      keyholeMounts: true,
      dinRailClip: true,
      gasketGroove: true,
      reinforced: true,
      wallFlutes: true,
      wallPattern: "geo",
      baseChamfer: true,
      baseChamferSize: 1.2,
      lidChamfer: true,
      lidChamferSize: 1.0,
      lidFlutes: true,
      lidPattern: "geo",
      feet: true,
      feetHeight: 6,
      handles: true,
      handleWidth: 32,
      handleHeight: 11,
      slopeAngleDeg: 15,
      lidPryNotch: true,
      dividers: true,
      dividerDir: "both",
      dividerCount: 5,
      dividerThickness: 2.2,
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

  it("falls back to the default lid fit clearance when the saved value is missing or out of range", () => {
    const base = JSON.parse(serializeProjectConfig(createDefaultProjectConfig())) as Record<string, unknown>;
    for (const bad of [undefined, -0.1, 0, 0.01, 5, "0.3"]) {
      const restored = projectDataToConfig(parseProject(JSON.stringify({ ...base, lidClearance: bad })));
      expect(restored.lidClearance).toBe(0.2);
    }
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, lidClearance: 0.05 }))).lidClearance).toBe(0.05);
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, lidClearance: 1 }))).lidClearance).toBe(1);
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, cornerSize: 0 }))).cornerSize).toBeUndefined();
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, cornerSize: 25 }))).cornerSize).toBeUndefined();
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, cornerSize: 1 }))).cornerSize).toBe(1);
    expect(projectDataToConfig(parseProject(JSON.stringify({ ...base, cornerSize: 20 }))).cornerSize).toBe(20);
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
      lidClearance: 0.4,
      customWidth: 110,
      customDepth: 75,
      customHeight: 35,
      ventilation: "both",
      mountingTabs: true,
      mountingTabScrewSize: "M2",
      keyholeMounts: true,
      dinRailClip: true,
      gasketGroove: true,
      reinforced: true,
      wallFlutes: true,
      wallPattern: "geo",
      baseChamfer: true,
      baseChamferSize: 1.2,
      lidChamfer: true,
      lidChamferSize: 1.0,
      lidFlutes: true,
      lidPattern: "geo",
      feet: true,
      feetHeight: 6,
      handles: true,
      handleWidth: 32,
      handleHeight: 11,
      slopeAngleDeg: 15,
      lidPryNotch: true,
      dividers: true,
      dividerDir: "both",
      dividerCount: 5,
      dividerThickness: 2.2,
      dividerHeight: 18.5,
    };

    const proposal = buildProposalFromConfig(cfg);
    expect(proposal.model.dividerHeight).toBe(18.5);
    expect(
      projectDataToConfig(
        parseProject(
          serializeProjectConfig(cfg, {}, { suppressedIds: [], featureOverrides: {}, ribPositionOverrides: {} }),
        ),
      ).dividerHeight,
    ).toBe(18.5);
    expect(proposal.model.width).toBe(110);
    expect(proposal.model.depth).toBe(75);
    expect(proposal.model.height).toBe(35);
    expect(proposal.model.wallThickness).toBe(3);
    expect(proposal.model.lidThickness).toBe(2.8);
    expect(proposal.model.lidClearance).toBe(0.4);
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

  it("round-trips valid lockedDims on custom holes and strips unknown keys", () => {
    const cfg = createDefaultProjectConfig();
    cfg.customHoles = [
      {
        id: "hole_locked",
        label: "USB",
        sizeText: "10×6 mm",
        faceLabel: "Lid",
        feature: { id: "hole_locked", kind: "lid-cutout", x: 30, y: 20, width: 10, height: 6, shape: "rect" },
        lockedDims: ["minX", "width", "bogusKey"],
      },
    ];
    const parsed = parseProject(
      serializeProjectConfig(cfg, {}, { suppressedIds: [], featureOverrides: {}, ribPositionOverrides: {} }),
    );
    expect(parsed.customHoles[0].lockedDims).toEqual(["minX", "width"]);
  });

  it("round-trips lockedFaceDims and filters invalid keys", () => {
    const cfg = createDefaultProjectConfig();
    cfg.lockedFaceDims = ["customWidth", "customHeight"];
    const raw = serializeProjectConfig(cfg, {}, { suppressedIds: [], featureOverrides: {}, ribPositionOverrides: {} });
    const parsed = parseProject(raw);
    expect(parsed.lockedFaceDims).toEqual(["customWidth", "customHeight"]);

    const injected = JSON.parse(raw) as Record<string, unknown>;
    injected.lockedFaceDims = ["customDepth", "unknownKey"];
    expect(parseProject(JSON.stringify(injected)).lockedFaceDims).toEqual(["customDepth"]);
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

  it("round-trips PCB push-buttons and lid-button featureOverrides while staying backwards-compatible", () => {
    const def = createDefaultProjectConfig();
    const cfg = {
      ...def,
      freeBox: false,
      pcbs: [
        {
          id: "p1",
          name: "Main",
          width: 50,
          depth: 35,
          height: 12,
          holeInset: 3,
          buttons: [{ x: 25, y: 18, label: "SW1", shape: "round" as const, capDiameter: 5.5, actuatorHeight: 3.5 }],
        },
      ],
    };
    const edits: AutoElementEdits = {
      suppressedIds: [],
      featureOverrides: {
        lid_btn_p1_1: {
          id: "lid_btn_p1_1",
          kind: "lid-button",
          x: 28,
          y: 21,
          shape: "rect",
          width: 6.5,
          height: 6.5,
          contactZ: 12.1,
        },
      },
      ribPositionOverrides: {},
    };
    const raw = serializeProjectConfig(cfg, {}, edits);
    const parsed = parseProject(raw);
    expect(parsed.pcbs[0].buttons).toEqual(cfg.pcbs[0].buttons);
    expect(parsed.autoElementEdits.featureOverrides.lid_btn_p1_1).toEqual(edits.featureOverrides.lid_btn_p1_1);

    // Backwards-compatible legacy .casesmith.json without buttons or lid-button
    const legacyRaw = serializeProject({
      freeBox: false,
      pcbs: [{ id: "old", name: "Legacy", width: 40, depth: 30, height: 10, holeInset: 2 }],
      boxForm: "box",
      lidStyle: "slide",
      multiLayout: "col",
      ventilation: "none",
      mountingTabs: false,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [],
      pcb3dSources: {},
    });
    const legacyCfg = projectDataToConfig(parseProject(legacyRaw));
    expect(legacyCfg.pcbs[0].buttons).toBeUndefined();
    expect(legacyCfg.lidStyle).toBe("slide");
  });

  it("detects active lid buttons and enforces lid/slopedFace compatibility", () => {
    const btnPcb = {
      id: "p1",
      name: "Board",
      width: 50,
      depth: 35,
      height: 12,
      holeInset: 3,
      buttons: [{ x: 25, y: 18, label: "SW1", shape: "round" as const, capDiameter: 5.5, actuatorHeight: 3.5 }],
    };
    const base = { ...createDefaultProjectConfig(), freeBox: false, pcbs: [btnPcb] };

    expect(hasActiveLidButtons(base)).toBe(true);
    expect(getAllowedLids("box", false, false, true)).toEqual(["snap", "screws", "clamshell", "hinge", "open"]);
    expect(getAllowedLids("box", false, false, true)).not.toContain("slide");
    expect(getAllowedLids("box", false, false, true)).not.toContain("swivel");
    expect(getAllowedLids("round", false, false, true)).toEqual(["snap", "screws", "clamshell", "open"]);
    expect(getAllowedLids("round", false, false, true)).not.toContain("swivel");
    expect(getAllowedLids("round", false, false, true)).not.toContain("thread");
    expect(getAllowedLids("box", false, false, true)).toContain("open");
    expect(getAllowedLids("round", false, false, false)).toContain("thread");
    expect(getAllowedLids("round", false, false, false)).toContain("clamshell");
    expect(getAllowedLids("round", false, false, false)).toContain("swivel");
    expect(getAllowedLids("box", false, false, false)).not.toContain("thread");

    // normalizeProjectLid switches "slide" -> "snap" and disables slopedFace
    const normalizedSlide = normalizeProjectLid({ ...base, lidStyle: "slide", slopedFace: true });
    expect(normalizedSlide.lidStyle).toBe("snap");
    expect(normalizedSlide.slopedFace).toBe(false);

    // "open" remains selectable when active buttons exist
    const normalizedOpen = normalizeProjectLid({ ...base, lidStyle: "open" });
    expect(normalizedOpen.lidStyle).toBe("open");

    // Suppressed only button or verticalMount or obstructed lower PCB in stack -> no active lid buttons
    expect(
      hasActiveLidButtons({
        ...base,
        autoElementEdits: { suppressedIds: ["lid_btn_p1_1"], featureOverrides: {}, ribPositionOverrides: {} },
      }),
    ).toBe(false);
    expect(hasActiveLidButtons({ ...base, verticalMount: true })).toBe(false);
    expect(
      hasActiveLidButtons({
        ...base,
        multiLayout: "stack",
        pcbs: [btnPcb, { id: "p2", name: "Top", width: 50, depth: 35, height: 10, holeInset: 3 }],
      }),
    ).toBe(false);

    // Heterogeneous stack: large lower PCB with button outside smaller upper PCB -> active!
    const largeBottom = {
      id: "bot",
      name: "Bottom",
      width: 80,
      depth: 60,
      height: 12,
      holeInset: 3,
      buttons: [{ x: 70, y: 50, label: "SW1", shape: "round" as const, capDiameter: 5.5, actuatorHeight: 3.5 }],
    };
    const smallTop = { id: "top", name: "Top", width: 30, depth: 30, height: 10, holeInset: 3 };
    const heteroStack = {
      ...base,
      multiLayout: "stack" as const,
      lidStyle: "slide" as const,
      pcbs: [largeBottom, smallTop],
    };
    expect(hasActiveLidButtons(heteroStack)).toBe(true);
    expect(normalizeProjectLid(heteroStack).lidStyle).toBe("snap");

    // Stack with manualPos moving the upper PCB directly over the button -> obstructed -> inactive
    const coveredByManualTop = {
      ...heteroStack,
      pcbs: [largeBottom, { ...smallTop, manualPos: { x: 60, y: 40 } }],
    };
    expect(hasActiveLidButtons(coveredByManualTop)).toBe(false);
  });

  it("rejects dangerous prototype-pollution keys and out-of-bounds button dimensions in parseProject", () => {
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
      customHoles: [],
    };

    for (const key of ["__proto__", "constructor", "prototype"]) {
      const badOverrides = `{"app":"casesmith","version":1,"pcbs":[],"autoElementEdits":{"suppressedIds":[],"featureOverrides":{"${key}":{"id":"${key}","kind":"lid-button","x":10,"y":10,"shape":"round","width":5,"height":5,"contactZ":12}},"ribPositionOverrides":{}}}`;
      expect(() => parseProject(badOverrides)).toThrow(/automatic element edits/i);

      const badSources = `{"app":"casesmith","version":1,"pcbs":[],"pcb3dSources":{"${key}":{"name":"X","objText":"v 0 0 0"}}}`;
      expect(() => parseProject(badSources)).toThrow(/3D/i);
    }

    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          pcbs: [
            {
              id: "p1",
              name: "Board",
              width: 50,
              depth: 40,
              height: 12,
              holeInset: 3,
              buttons: [{ x: 20, y: 20, label: "SW1", shape: "round", capDiameter: 250, actuatorHeight: 3.5 }],
            },
          ],
        }),
      ),
    ).toThrow(/PCB/i);

    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          autoElementEdits: {
            suppressedIds: [],
            featureOverrides: {
              lid_btn_p1_1: {
                id: "lid_btn_p1_1",
                kind: "lid-button",
                x: 20,
                y: 20,
                shape: "round",
                width: 300,
                height: 300,
                contactZ: 12,
              },
            },
            ribPositionOverrides: {},
          },
        }),
      ),
    ).toThrow(/automatic element edits/i);
  });

  it("preserves text mode (emboss/cutout) and font (bold/stencil) across project save and reload", () => {
    const base = createDefaultProjectConfig();
    const doc = {
      ...base,
      lidBorder: true,
      lidBorderMode: "engrave" as const,
      customHoles: [
        {
          id: "t1",
          label: "TEXT",
          sizeText: "10×4",
          faceLabel: "Lid",
          feature: {
            id: "t1",
            kind: "text" as const,
            face: "lid" as const,
            text: "MORGANE",
            u: 50,
            v: 30,
            fontSize: 8,
            depth: 0.6,
            mode: "emboss" as const,
            font: "stencil" as const,
          },
        },
      ],
    };
    const loaded = projectDataToConfig(parseProject(serializeProjectConfig(doc)));
    expect(loaded.lidBorderMode).toBe("engrave");
    expect(loaded.customHoles[0].feature).toMatchObject({
      kind: "text",
      mode: "emboss",
      font: "stencil",
    });
  });

  it("auto-enables splitLid when lidRibs and top emboss relief are active together", () => {
    const base = {
      ...createDefaultProjectConfig(),
      lidStyle: "hinge" as const,
      lidRibs: true,
      splitLid: false,
      customHoles: [
        {
          id: "t1",
          label: "TEXT",
          sizeText: "10×4",
          faceLabel: "Lid",
          feature: {
            id: "t1",
            kind: "text" as const,
            face: "lid" as const,
            text: "MORGANE",
            u: 50,
            v: 30,
            fontSize: 8,
            depth: 0.6,
            mode: "emboss" as const,
          },
        },
      ],
    };
    expect(buildProposalFromConfig(base).model.splitLid).toBe(true);
    expect(buildProposalFromConfig({ ...base, customHoles: [] }).model.splitLid).toBe(false);
  });

  it("parses, defaults, and propagates floorThickness into the enclosure model", () => {
    const def = createDefaultProjectConfig() as unknown as Record<string, unknown>;
    expect(def.floorThickness).toBe(2);

    const parsed = projectDataToConfig(
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          wallThickness: 2.5,
          floorThickness: 3.4,
        }),
      ),
    );
    expect(parsed.floorThickness).toBe(3.4);
    expect(buildProposalFromConfig(parsed).model.floorThickness).toBe(3.4);

    // Legacy files without floorThickness fall back to Math.max(2, wallThickness)
    const legacy = projectDataToConfig(
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          wallThickness: 3.5,
        }),
      ),
    );
    expect(legacy.floorThickness).toBe(3.5);

    // Out-of-range values fall back
    const invalid = projectDataToConfig(
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          wallThickness: 2,
          floorThickness: 12,
        }),
      ),
    );
    expect(invalid.floorThickness).toBe(2);
  });

  it("round-trips and validates autoElementEdits.lockedAutoDims in project codec", () => {
    const raw = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      autoElementEdits: {
        suppressedIds: [],
        featureOverrides: {},
        ribPositionOverrides: {},
        lockedAutoDims: {
          __handles__: ["maxZ", "invalidKey", "minX"],
          usb_0: ["maxX"],
        },
      },
    });
    const parsed = projectDataToConfig(parseProject(raw));
    expect(parsed.autoElementEdits.lockedAutoDims).toEqual({
      __handles__: ["maxZ", "minX"],
      usb_0: ["maxX"],
    });

    const serialized = serializeProjectConfig(parsed);
    const reparsed = projectDataToConfig(parseProject(serialized));
    expect(reparsed.autoElementEdits.lockedAutoDims).toEqual({
      __handles__: ["maxZ", "minX"],
      usb_0: ["maxX"],
    });

    // Rejects malformed lockedAutoDims
    expect(() =>
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          autoElementEdits: { lockedAutoDims: "bad" },
        }),
      ),
    ).toThrow(/automatic element edits/i);

    // Round-trips valid sizeOverrides and rejects invalid ones
    const withSizes = projectDataToConfig(
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          autoElementEdits: { sizeOverrides: { __foot_0__: 18.5 } },
        }),
      ),
    );
    expect(withSizes.autoElementEdits.sizeOverrides).toEqual({ __foot_0__: 18.5 });
    expect(() =>
      parseProject(
        JSON.stringify({
          app: "casesmith",
          version: 1,
          pcbs: [],
          autoElementEdits: { sizeOverrides: { __foot_0__: -4 } },
        }),
      ),
    ).toThrow(/automatic element edits/i);
  });

  it("disables clamshell lid in normalizeProjectLid when a wall-mounted screen-clamp or sma-bracket exists", () => {
    const base = createDefaultProjectConfig();
    const withWallScreen = {
      ...base,
      boxForm: "round" as const,
      lidStyle: "clamshell" as const,
      customHoles: [
        {
          id: "scr_1",
          label: "Screen",
          sizeText: "20×10 mm",
          faceLabel: "Front",
          feature: {
            id: "scr_1",
            kind: "screen-clamp" as const,
            face: "front" as const,
            u: 30,
            v: 18,
            windowWidth: 20,
            windowHeight: 10,
            pcbWidth: 26,
            pcbHeight: 16,
            pcbThickness: 1.6,
            pocketDepth: 0,
            lipWidth: 2,
            screwCount: 2 as const,
            screwSize: "M2" as const,
            rotation: 0,
          },
        },
      ],
    };
    expect(normalizeProjectLid(withWallScreen).lidStyle).toBe("snap");

    const withWallSma = {
      ...base,
      boxForm: "box" as const,
      lidStyle: "clamshell" as const,
      customHoles: [
        {
          id: "sma_1",
          label: "SMA",
          sizeText: "SMA",
          faceLabel: "Right",
          feature: {
            id: "sma_1",
            kind: "sma-bracket" as const,
            face: "right" as const,
            u: 30,
            v: 18,
            holeDiameter: 6.5,
            holeOffset: 10,
            armLength: 14,
            thickness: 3,
          },
        },
      ],
    };
    expect(normalizeProjectLid(withWallSma).lidStyle).toBe("snap");

    const withLidScreen = {
      ...withWallScreen,
      customHoles: [
        {
          ...withWallScreen.customHoles[0],
          feature: { ...withWallScreen.customHoles[0].feature, face: "lid" as const },
        },
      ],
    };
    expect(normalizeProjectLid(withLidScreen).lidStyle).toBe("clamshell");
  });

  it("rejects oversized .casesmith.json payloads and excessive PCB/customHole counts with ERR_PROJECT_TOO_LARGE", () => {
    expect(() => parseProject(" ".repeat(32 * 1024 * 1024 + 1))).toThrowError(/exceeds/i);
    try {
      parseProject(" ".repeat(32 * 1024 * 1024 + 1));
    } catch (err) {
      expect((err as { code?: string }).code).toBe("ERR_PROJECT_TOO_LARGE");
    }

    const tooManyPcbs = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: Array.from({ length: 33 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, width: 20, depth: 20, height: 10 })),
    });
    expect(() => parseProject(tooManyPcbs)).toThrowError(/exceeds/i);

    const tooManyHoles = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      customHoles: Array.from({ length: 501 }, () => ({})),
    });
    expect(() => parseProject(tooManyHoles)).toThrowError(/exceeds/i);
  });

  it("validates photoDataUrl scheme and length cap in parseProject", () => {
    const makeWithPhoto = (photoDataUrl: string) =>
      JSON.stringify({
        app: "casesmith",
        version: 1,
        pcbs: [{ id: "p1", name: "Photo", width: 30, depth: 20, height: 8, holeInset: 0, photoDataUrl }],
      });

    expect(parseProject(makeWithPhoto("data:image/jpeg;base64,/9j/4AAQSkZJRg==")).pcbs[0].photoDataUrl).toBe(
      "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    );
    expect(parseProject(makeWithPhoto("data:image/png;base64,iVBORw0KGgo=")).pcbs[0].photoDataUrl).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(() => parseProject(makeWithPhoto("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="))).toThrowError(/photo/i);
    expect(() => parseProject(makeWithPhoto("https://evil.example/a.png"))).toThrowError(/photo/i);
    expect(() => parseProject(makeWithPhoto(`data:image/png;base64,${"A".repeat(2 * 1024 * 1024 + 10)}`))).toThrowError(
      /photo/i,
    );
  });

  it("rejects excessive SVG points, oversized text features, and unbounded autoElementEdits in parseProject", () => {
    const hugePoly = Array.from({ length: 25_001 }, (_, i) => [i * 0.0001, 0]);
    const hugeSvgProject = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      customHoles: [
        {
          id: "svg_1",
          label: "Huge",
          sizeText: "10 mm",
          faceLabel: "Lid",
          feature: {
            id: "svg_1",
            kind: "svg",
            face: "lid",
            name: "huge",
            polygons: [hugePoly],
            aspect: 1,
            u: 10,
            v: 10,
            size: 10,
            depth: 1,
          },
        },
      ],
    });
    expect(() => parseProject(hugeSvgProject)).toThrowError(/custom cutout|feature/i);

    const hugeTextProject = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      customHoles: [
        {
          id: "txt_1",
          label: "Text",
          sizeText: "6 mm",
          faceLabel: "Lid",
          feature: {
            id: "txt_1",
            kind: "text",
            face: "lid",
            text: "A".repeat(501),
            u: 10,
            v: 10,
            fontSize: 6,
            depth: 0.6,
          },
        },
      ],
    });
    expect(() => parseProject(hugeTextProject)).toThrowError(/custom cutout|feature/i);

    const hugeEditsProject = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      autoElementEdits: {
        suppressedIds: Array.from({ length: 501 }, (_, i) => `rib_${i}`),
        featureOverrides: {},
        ribPositionOverrides: {},
      },
    });
    expect(() => parseProject(hugeEditsProject)).toThrowError(/automatic element edits/i);
  });
});
