import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { parseEasyEdaJson } from "../src/cad/importers/easyeda";
import { buildEnclosureConfig } from "../src/cad/pcb/pcbLayout";

const MM_TO_EASY = 1 / 0.254; // 1 EasyEDA unit = 10 mil = 0.254 mm

describe("EasyEDA JSON Import -> 3D Enclosure", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  }, 30_000);

  it("extracts layer 10 outline (50x30 mm) and 4 mounting holes, then builds a valid enclosure", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 50 * MM_TO_EASY;
    const y1 = y0 + 30 * MM_TO_EASY;
    const holeR = 1.6 * MM_TO_EASY; // Ø3.2 mm

    const easyEdaDoc = {
      head: { docType: "3", editorVersion: "6.5.40" },
      canvas: "CA~1000~1000~#000000~yes~#FFFFFF~10~1000~1000~line~10~mm~1~45~~0.5~4000~3000~0~none",
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `HOLE~${x0 + 4 * MM_TO_EASY}~${y0 + 4 * MM_TO_EASY}~${holeR}~gge2~0`,
        `HOLE~${x1 - 4 * MM_TO_EASY}~${y0 + 4 * MM_TO_EASY}~${holeR}~gge3~0`,
        `HOLE~${x0 + 4 * MM_TO_EASY}~${y1 - 4 * MM_TO_EASY}~${holeR}~gge4~0`,
        `HOLE~${x1 - 4 * MM_TO_EASY}~${y1 - 4 * MM_TO_EASY}~${holeR}~gge5~0`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.width).toBeCloseTo(50, 1);
    expect(parsed.depth).toBeCloseTo(30, 1);
    expect(parsed.holes.length).toBe(4);
    expect(parsed.holes[0].diameter).toBeCloseTo(3.2, 1);
    expect(parsed.holes[0].x).toBeCloseTo(4, 1);

    const proposal = buildEnclosureConfig(
      [
        {
          id: "eda_1",
          name: "MonPCB",
          width: parsed.width,
          depth: parsed.depth,
          height: 14,
          holeInset: 0,
          holes: parsed.holes,
          ports: parsed.usbPorts,
        },
      ],
      "box",
      "col",
      "snap",
    );
    expect(proposal.model.width).toBeGreaterThanOrEqual(50 + 4 + 2);
    expect(proposal.model.depth).toBeGreaterThanOrEqual(30 + 4 + 2);
    const standoffs = proposal.model.features.filter((f) => f.kind === "standoff");
    expect(standoffs.length).toBe(4);

    const built = buildEnclosure(proposal.model);
    expect(built.volume).toBeGreaterThan(0);
    built.solid.delete();
  });

  it("falls back to BBox when no layer 10 outline track is present", () => {
    const easyEdaDoc = {
      BBox: { x: 100, y: 200, width: 60 * MM_TO_EASY, height: 40 * MM_TO_EASY },
      shape: [],
    };
    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.width).toBeCloseTo(60, 1);
    expect(parsed.depth).toBeCloseTo(40, 1);
    expect(parsed.holes.length).toBe(0);
  });

  it("detects a left-edge USB-C connector in LIB~ and places a wall cutout", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 50 * MM_TO_EASY;
    const y1 = y0 + 30 * MM_TO_EASY;

    const easyEdaDoc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 2 * MM_TO_EASY}~${y0 + 15 * MM_TO_EASY}~package\`USB-C-SMD\`~0~~gge99`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.usbPorts.length).toBe(1);
    expect(parsed.usbPorts[0].wall).toBe("left");

    const proposal = buildEnclosureConfig(
      [
        {
          id: "eda_1",
          name: "Board",
          width: parsed.width,
          depth: parsed.depth,
          height: 18,
          holeInset: 0,
          holes: parsed.holes,
          ports: parsed.usbPorts,
        },
      ],
      "box",
      "col",
      "snap",
    );
    const wallCutouts = proposal.model.features.filter((f) => f.kind === "wall-cutout");
    expect(wallCutouts.length).toBe(1);
    expect(wallCutouts[0].kind === "wall-cutout" && wallCutouts[0].wall).toBe("left");
  });

  it("detects edge USB-C and JST/CONN connectors while ignoring vertical pin headers", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;

    const easyEdaDoc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 3 * MM_TO_EASY}~${y0 + 10 * MM_TO_EASY}~package\`USB-C-SMD_TYPE-C16PIN\`~0~~gge9`,
        `LIB~${x0 + 15 * MM_TO_EASY}~${y1 - 7.5 * MM_TO_EASY}~package\`CONN-TH_S2B-PH-K-S-GW\`~0~~gge10`,
        `LIB~${x1 - 3 * MM_TO_EASY}~${y0 + 20 * MM_TO_EASY}~package\`HDR-TH_4P-P2.54-V-M\`~0~~gge11`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.usbPorts.length).toBe(2);
    expect(parsed.usbPorts[0]).toMatchObject({ label: "USB-C", wall: "left", width: 11.5, height: 5.2, shape: "slot" });
    expect(parsed.usbPorts[1]).toMatchObject({
      label: "JST / Conn",
      wall: "front",
      width: 9.0,
      height: 6.0,
      shape: "rect",
    });
  });

  it("ignores top-actuated tactile push buttons near the board edge while keeping slide switches", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;

    const easyEdaDoc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 15 * MM_TO_EASY}~${y1 - 2.5 * MM_TO_EASY}~package\`SW-SMD_4P-L5.1-W5.1-P3.70-LS6.5\`~0~~gge20`,
        `LIB~${x0 + 25 * MM_TO_EASY}~${y1 - 2.5 * MM_TO_EASY}~package\`TACTILE_SWITCH_SMD_4.6X2.8MM\`~0~~gge21`,
        `LIB~${x0 + 40 * MM_TO_EASY}~${y1 - 2.5 * MM_TO_EASY}~package\`SW-TH_SS-12D00G3\`~0~~gge22`,
        `LIB~${x1 - 2.5 * MM_TO_EASY}~${y0 + 20 * MM_TO_EASY}~package\`SLIDE-SWITCH-SMD\`~0~~gge23`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.usbPorts).toHaveLength(2);
    expect(parsed.usbPorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Switch", wall: "front", pos: 40 }),
        expect.objectContaining({ label: "Switch", wall: "right", pos: 20 }),
      ]),
    );
  });

  it("ignores child PAD net names and TEXT inside LIB~ so buttons/ICs on CONN or USB nets do not create ports", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;

    const easyEdaDoc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 15 * MM_TO_EASY}~${y1 - 2.5 * MM_TO_EASY}~package\`SW-SMD_4P-L5.1-W5.1\`~0~~gge20#@$PAD~RECT~4050~3140~4~4~1~BTN_CONN~1~0~~0~gge21`,
        `LIB~${x0 + 25 * MM_TO_EASY}~${y1 - 2.5 * MM_TO_EASY}~package\`SW-SMD_4P-L5.1-W5.1-P3.70-LS6.5\`Manufacturer\`XKB Connection\`Manufacturer Part\`TS-1187A-B-A-B\`~0~~gge25`,
        `LIB~${x0 + 3 * MM_TO_EASY}~${y0 + 10 * MM_TO_EASY}~package\`UFQFPN-32_L5.0-W5.0\`~0~~gge30#@$PAD~RECT~4010~3040~2~2~1~USB_P~1~0~~0~gge31`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.usbPorts).toHaveLength(0);
    expect(parsed.buttons).toHaveLength(2);
  });

  it("detects interior tactile push buttons anywhere on the board without maxEdgeDist limit", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;

    const easyEdaDoc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 30 * MM_TO_EASY}~${y1 - 20 * MM_TO_EASY}~package\`B3F-1000_THT\`Prefix\`SW1\`~0~~gge20`,
        `LIB~${x0 + 45 * MM_TO_EASY}~${y1 - 25 * MM_TO_EASY}~package\`SLIDE-SWITCH-SMD\`Prefix\`SW2\`~0~~gge21`,
      ],
    };

    const parsed = parseEasyEdaJson(easyEdaDoc);
    expect(parsed.buttons).toEqual([
      expect.objectContaining({ x: 30, y: 20, label: "SW1", actuatorHeight: 5, shape: "round" }),
    ]);
  });

  it("rejects JSON containing no EasyEDA PCB geometry", () => {
    expect(() => parseEasyEdaJson({ hello: "world" })).toThrow(/EasyEDA/i);
  });

  it("clearly explains when the user imports an EasyEDA Schematic (docType 5) instead of a PCB", () => {
    expect(() =>
      parseEasyEdaJson({ editorVersion: "6.5.54", docType: "5", schematics: [{ docType: "1", dataStr: {} }] }),
    ).toThrow(/EasyEDA Schematic/i);
  });

  it("parses the licensed EasyEDA Standard PCB fixtures with useful mechanical data", () => {
    const fixtures = [
      { file: "CanoKey-Nano-A.json", minimumHoles: 0 },
      { file: "CanoKey-NFC-A.json", minimumHoles: 1 },
      { file: "CanoKey-NFC-C.json", minimumHoles: 1 },
    ];

    for (const fixture of fixtures) {
      const url = new URL(`./fixtures/pcb/easyeda-standard/canokey/${fixture.file}`, import.meta.url);
      const parsed = parseEasyEdaJson(JSON.parse(readFileSync(url, "utf8")));
      expect(parsed.width).toBeGreaterThan(5);
      expect(parsed.depth).toBeGreaterThan(5);
      expect(parsed.holes.length).toBeGreaterThanOrEqual(fixture.minimumHoles);
    }
  });

  it("handles >100k outline points without overflowing the call stack and rejects excessive shape lists", () => {
    const x0 = 1000;
    const y0 = 1000;
    const pts: string[] = [];
    for (let i = 0; i < 100_000; i++) {
      pts.push(`${x0 + (i % 200)} ${y0 + (i % 150)}`);
    }
    const parsed = parseEasyEdaJson({
      shape: [`TRACK~1~10~~${pts.join(" ")}~gge1~0`],
    });
    expect(parsed.width).toBeGreaterThan(5);
    expect(parsed.depth).toBeGreaterThan(5);

    const tooManyShapes = Array.from({ length: 100_001 }, () => "");
    expect(() => parseEasyEdaJson({ shape: tooManyShapes })).toThrow(/too large/i);
  });
});
