import { describe, it, expect, beforeAll } from "vitest";
import Module from "manifold-3d";
import { buildDinClip } from "../src/cad/enclosure/dinClip";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { getConsoleSlopeMetrics, getLidScrewPositions } from "../src/cad/enclosure/enclosureMetrics";
import { manifoldToBinaryStl, setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { SCREW_BOSS_RADIUS } from "../src/cad/enclosure/enclosureTypes";
import {
  adjustLayoutForLidClosure,
  buildEnclosureConfig,
  clampPcbPosition,
  flipPcbSpecX,
  rotatePcbSpec90,
  type LidStyle,
  type PcbSpec,
} from "../src/cad/pcb/pcbLayout";

describe("PCB Layout & Enclosure Generator", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  }, 30_000);

  it("proposes fitted enclosures for 1 PCB with 4 corner standoffs", () => {
    const pcbs: PcbSpec[] = [{ id: "esp", name: "ESP32", width: 52, depth: 28, height: 12, holeInset: 3 }];
    const compact = buildEnclosureConfig(pcbs, "box", "col", "snap");
    // Outer width >= PCB + 2*wall(2) + 2*margin(3)
    expect(compact.model.width).toBeGreaterThanOrEqual(52 + 4 + 6);
    expect(compact.model.depth).toBeGreaterThanOrEqual(28 + 4 + 6);
    expect(compact.model.height).toBeGreaterThanOrEqual(2 + 5 + 12 + 3);
    // 4 PCB standoffs placed automatically
    const standoffs = compact.model.features.filter((f) => f.kind === "standoff");
    expect(standoffs.length).toBe(4);
    expect(compact.placements.length).toBe(1);

    // The 4 M3 screws configuration expands to fit posts without overlapping the PCB
    const screws = buildEnclosureConfig(pcbs, "box", "col", "screws");
    expect(screws.model.width).toBeGreaterThan(compact.model.width);
  });

  it("places 2 PCBs without overlap inside the enclosure walls", () => {
    const pcbs: PcbSpec[] = [
      { id: "p1", name: "ESP32", width: 52, depth: 28, height: 12, holeInset: 3 },
      { id: "p2", name: "Relais", width: 50, depth: 26, height: 18, holeInset: 3 },
    ];
    const lids: LidStyle[] = ["snap", "slide", "screws", "clamshell", "open"];

    for (const lid of lids) {
      const prop = buildEnclosureConfig(pcbs, "box", "col", lid);
      const { width, depth, wallThickness } = prop.model;
      expect(prop.placements.length).toBe(2);

      for (const pl of prop.placements) {
        expect(pl.x).toBeGreaterThanOrEqual(wallThickness);
        expect(pl.x + pl.width).toBeLessThanOrEqual(width - wallThickness + 1e-6);
        expect(pl.y).toBeGreaterThanOrEqual(wallThickness);
        expect(pl.y + pl.depth).toBeLessThanOrEqual(depth - wallThickness + 1e-6);
      }

      const [a, b] = prop.placements;
      const separated = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.depth <= b.y || b.y + b.depth <= a.y;
      expect(separated).toBe(true);

      const built = buildEnclosure(prop.model);
      expect(built.volume).toBeGreaterThan(0);
      built.solid.delete();
    }
  });

  it("combines 2 EasyEDA PCBs (with real holes and ports) in the same enclosure", () => {
    const pcbs: PcbSpec[] = [
      {
        id: "eda1",
        name: "Power_Board",
        width: 90,
        depth: 40,
        height: 18,
        holeInset: 0,
        holes: [
          { x: 4, y: 4, diameter: 3.2 },
          { x: 86, y: 36, diameter: 3.2 },
        ],
        ports: [
          { wall: "left", pos: 12, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        ],
      },
      {
        id: "eda2",
        name: "Sensor_Board",
        width: 50,
        depth: 30,
        height: 10,
        holeInset: 0,
        holes: [
          { x: 3, y: 3, diameter: 3.0 },
          { x: 47, y: 27, diameter: 3.0 },
        ],
      },
    ];
    const col = buildEnclosureConfig(pcbs, "box", "col", "snap");
    expect(col.placements.length).toBe(2);
    // With EasyEDA ports, PCBs sit 1 mm from the wall (wall=2 -> x=3, y=3)
    expect(col.placements[0].x).toBe(3);
    expect(col.placements[0].y).toBe(3);
    expect(col.model.features.filter((f) => f.kind === "standoff").length).toBe(4);
    expect(col.model.features.filter((f) => f.kind === "wall-cutout").length).toBe(1);
    const built = buildEnclosure(col.model);
    expect(built.volume).toBeGreaterThan(0);
    built.solid.delete();
  });

  it("auto-expands the enclosure in 4-screw M3 mode without overlapping the PCB and restores in snap mode", () => {
    const pcbs: PcbSpec[] = [
      {
        id: "eda1",
        name: "Power_Board",
        width: 90,
        depth: 40,
        height: 18,
        holeInset: 0,
        holes: [{ x: 4, y: 4, diameter: 3.2 }],
        ports: [
          { wall: "left", pos: 12, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        ],
      },
    ];
    const compact = buildEnclosureConfig(pcbs, "box", "col", "snap");
    expect(compact.model.lidClosure).toBe("snap");
    const origW = compact.model.width;
    const origD = compact.model.depth;

    const expanded = adjustLayoutForLidClosure(compact.model, compact.placements, "screws", null);
    expect(expanded.model.lidClosure).toBe("screws");
    // Port only on left wall -> keeps left wall flush with PCB (pl.x unchanged) and only expands portless walls!
    expect(expanded.placements[0].x).toBe(compact.placements[0].x);
    expect(expanded.model.width).toBeGreaterThan(origW);

    // No overlap between the 4 auto-placed M3 posts and the PCB rectangle (+ >= 2 mm for protruding connectors)
    const pl = expanded.placements[0];
    const screws = getLidScrewPositions(expanded.model);
    expect(screws.length).toBe(4);
    for (const [sx, sy] of screws) {
      const closestX = Math.max(pl.x, Math.min(sx, pl.x + pl.width));
      const closestY = Math.max(pl.y, Math.min(sy, pl.y + pl.depth));
      const dist = Math.hypot(sx - closestX, sy - closestY);
      expect(dist).toBeGreaterThan(SCREW_BOSS_RADIUS + 2.0);
    }

    // Switching back to snap-fit restores the exact original size
    const restored = adjustLayoutForLidClosure(expanded.model, expanded.placements, "snap", expanded.appliedPad);
    expect(restored.model.width).toBe(origW);
    expect(restored.model.depth).toBe(origD);
    expect(restored.placements[0].x).toBe(compact.placements[0].x);
    expect(restored.placements[0].y).toBe(compact.placements[0].y);
  });

  it("stacks 2 PCBs in tiers with distinct Z heights and reduced footprint", () => {
    const pcbs: PcbSpec[] = [
      { id: "p1", name: "Power", width: 90, depth: 40, height: 18, holeInset: 3 },
      { id: "p2", name: "ESP32", width: 52, depth: 30, height: 12, holeInset: 3 },
    ];
    const colSnap = buildEnclosureConfig(pcbs, "box", "col", "snap");
    const stackSnap = buildEnclosureConfig(pcbs, "box", "stack", "snap");
    expect(stackSnap.model.depth).toBeLessThan(colSnap.model.depth);
    expect(stackSnap.model.height).toBeGreaterThan(colSnap.model.height);
    expect(stackSnap.placements[1].z!).toBeGreaterThan(stackSnap.placements[0].z! + 18);

    // No tall standoff for the 2nd PCB should pass through the 1st PCB -> replaced by wall ledges (shelfLedges)
    const tallStandoffs = stackSnap.model.features.filter((f) => f.kind === "standoff" && f.height > 10);
    expect(tallStandoffs.length).toBe(0);
    expect((stackSnap.model.shelfLedges ?? []).length).toBeGreaterThanOrEqual(2);

    const built = buildEnclosure(stackSnap.model);
    expect(built.volume).toBeGreaterThan(0);
    built.solid.delete();
  });

  it("generates vertical guide rails for each PCB in tower mode", () => {
    const pcbs: PcbSpec[] = [
      { id: "p1", name: "Power", width: 90, depth: 40, height: 18, holeInset: 3 },
      { id: "p2", name: "ESP32", width: 52, depth: 30, height: 12, holeInset: 3 },
    ];
    const tower = buildEnclosureConfig(pcbs, "box", "col", "snap", undefined, { verticalMount: true });
    expect(tower.model.verticalGuides?.length).toBe(2);

    const towerPlain = buildEnclosure({ ...tower.model, verticalGuides: [] });
    const towerGuided = buildEnclosure(tower.model);
    expect(towerGuided.volume).toBeGreaterThan(towerPlain.volume);
    towerPlain.solid.delete();
    towerGuided.solid.delete();
  });

  it("auto-flips the PCB in tower mode to point ports upward and cuts all openings", () => {
    const pcbs: PcbSpec[] = [
      {
        id: "pwr",
        name: "Power_Board",
        width: 90,
        depth: 40,
        height: 18,
        holeInset: 0,
        ports: [
          { wall: "left", pos: 10, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
          { wall: "front", pos: 30, label: "JST", width: 9, height: 6, centerAbovePcb: 2.5, shape: "rect" },
        ],
      },
    ];
    const tower = buildEnclosureConfig(pcbs, "box", "col", "snap", undefined, { verticalMount: true });

    // Tower: front -> rotated upward (lid-cutout) + left on wall (wall-cutout) -> 2 cutouts for 2 ports
    expect(tower.placements[0].flipped).toBe(true);
    expect(tower.model.features.filter((f) => f.kind === "wall-cutout" || f.kind === "lid-cutout").length).toBe(2);

    // In Tower mode with 2 boards of different heights having top-facing ports, both align within <=1.5 mm of the lid with a bottom stop
    const pcbs2: PcbSpec[] = [
      ...pcbs,
      {
        id: "esp",
        name: "ESP32",
        width: 54,
        depth: 34.6,
        height: 12,
        holeInset: 0,
        ports: [
          { wall: "back", pos: 27, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        ],
      },
    ];
    const tower2 = buildEnclosureConfig(pcbs2, "box", "col", "snap", undefined, { verticalMount: true });
    for (const pl of tower2.placements) {
      const topGap = tower2.model.height - ((pl.z ?? 0) + pl.depth);
      expect(topGap).toBeGreaterThanOrEqual(0.5);
      expect(topGap).toBeLessThanOrEqual(1.5);
    }
    const shortGuide = tower2.model.verticalGuides![1];
    expect(shortGuide.pcbBottomZ).toBeGreaterThan(6);
    const built2 = buildEnclosure(tower2.model);
    expect(built2.volume).toBeGreaterThan(0);
    built2.solid.delete();
  });

  it("guarantees in multi-PCB (col, row, stack) that no PCB extends outside the box or overlaps another in 3D", () => {
    const pcbs: PcbSpec[] = [
      { id: "p1", name: "Power_Board", width: 90.05, depth: 39.74, height: 18, holeInset: 0 },
      { id: "p2", name: "ESP32_LoRa", width: 52, depth: 30, height: 12, holeInset: 0 },
    ];
    for (const layout of ["col", "row", "stack"] as const) {
      for (const lid of ["snap", "slide", "screws", "clamshell", "open"] as const) {
        const prop = buildEnclosureConfig(pcbs, "box", layout, lid);
        const { width, depth, wallThickness } = prop.model;
        for (const pl of prop.placements) {
          expect(pl.x, `${layout}/${lid}`).toBeGreaterThanOrEqual(wallThickness);
          expect(pl.y, `${layout}/${lid}`).toBeGreaterThanOrEqual(wallThickness);
          expect(pl.x + pl.width, `${layout}/${lid}`).toBeLessThanOrEqual(width - wallThickness + 1e-6);
          expect(pl.y + pl.depth, `${layout}/${lid}`).toBeLessThanOrEqual(depth - wallThickness + 1e-6);
        }
        const [a, b] = prop.placements;
        const separated3D =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.depth <= b.y ||
          b.y + b.depth <= a.y ||
          (a.z ?? 7) + 18 <= (b.z ?? 7) ||
          (b.z ?? 7) + 12 <= (a.z ?? 7);
        expect(separated3D, `${layout}/${lid} 3D collision-free`).toBe(true);
      }
    }
  });

  it("in 4-screw M3 mode with 2 PCBs (ports on left, front, back), keeps all 3 ported walls at 1 mm without overlapping M3 posts", () => {
    const pcbs: PcbSpec[] = [
      {
        id: "pwr",
        name: "Power_Board",
        width: 90,
        depth: 40,
        height: 18,
        holeInset: 0,
        ports: [
          { wall: "left", pos: 10, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
          { wall: "front", pos: 30, label: "JST", width: 9, height: 6, centerAbovePcb: 2.5, shape: "rect" },
        ],
      },
      {
        id: "esp",
        name: "ESP32_LoRa",
        width: 52,
        depth: 30,
        height: 12,
        holeInset: 0,
        ports: [
          { wall: "back", pos: 15, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        ],
      },
    ];
    const screws = buildEnclosureConfig(pcbs, "box", "col", "screws");
    const [pl1, pl2] = screws.placements;
    const { depth, wallThickness } = screws.model;

    // Walls with ports (left, front, back) stay flush at 1 mm (wall=2 -> coord=3)
    expect(pl1.x).toBe(wallThickness + 1);
    expect(pl1.y).toBe(wallThickness + 1);
    expect(pl2.x).toBe(wallThickness + 1);
    expect(pl2.y + pl2.depth).toBeCloseTo(depth - wallThickness - 1, 1);

    // All 4 M3 posts placed without touching any PCB (+ >= 2 mm clearance)
    const cols = getLidScrewPositions(screws.model);
    expect(cols.length).toBe(4);
    for (const [sx, sy] of cols) {
      for (const pl of screws.placements) {
        const cx = Math.max(pl.x, Math.min(sx, pl.x + pl.width));
        const cy = Math.max(pl.y, Math.min(sy, pl.y + pl.depth));
        expect(Math.hypot(sx - cx, sy - cy)).toBeGreaterThan(SCREW_BOSS_RADIUS + 2.0);
      }
    }
  });

  it("rotates a PCB by 90° (dimensions, holes, ports) and 4 rotations return to the exact initial state", () => {
    const orig: PcbSpec = {
      id: "esp",
      name: "ESP32",
      width: 52,
      depth: 30,
      height: 12,
      holeInset: 0,
      holes: [{ x: 4, y: 5, diameter: 3.0 }],
      ports: [
        { wall: "back", pos: 15, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
        { wall: "left", pos: 10, label: "JST", width: 9, height: 6, centerAbovePcb: 2.5, shape: "rect" },
      ],
    };

    const r90 = rotatePcbSpec90(orig);
    expect(r90.width).toBe(30);
    expect(r90.depth).toBe(52);
    expect(r90.rotationDeg).toBe(90);
    expect(r90.holes![0]).toEqual({ x: 25, y: 4, diameter: 3.0 });
    expect(r90.ports![0].wall).toBe("left");
    expect(r90.ports![0].pos).toBe(15);
    expect(r90.ports![1].wall).toBe("front");
    expect(r90.ports![1].pos).toBe(20);

    // 4 rotations of 90° = exact identity
    const r360 = rotatePcbSpec90(rotatePcbSpec90(rotatePcbSpec90(r90)));
    expect(r360.width).toBe(orig.width);
    expect(r360.depth).toBe(orig.depth);
    expect(r360.rotationDeg).toBe(0);
    expect(r360.holes).toEqual(orig.holes);
    expect(r360.ports).toEqual(orig.ports);
  });

  it("flips a PCB (flipPcbSpecX) mirroring hole X and ports, and 2 flips return to the initial state", () => {
    const orig: PcbSpec = {
      id: "aht",
      name: "AHT20",
      width: 10.5,
      depth: 15.2,
      height: 4,
      holeInset: 0,
      holes: [{ x: 2.1, y: 4.3, diameter: 3.2 }],
      ports: [
        { wall: "left", pos: 6, label: "USB", width: 10, height: 5, centerAbovePcb: 2, shape: "slot" },
        { wall: "front", pos: 3, label: "JST", width: 8, height: 5, centerAbovePcb: 2, shape: "rect" },
      ],
    };
    const f1 = flipPcbSpecX(orig);
    expect(f1.flippedFace).toBe(true);
    expect(f1.holes![0]).toEqual({ x: 8.4, y: 4.3, diameter: 3.2 });
    expect(f1.ports![0].wall).toBe("right");
    expect(f1.ports![1]).toMatchObject({ wall: "front", pos: 7.5 });

    const f2 = flipPcbSpecX(f1);
    expect(f2.flippedFace).toBe(false);
    expect(f2.holes).toEqual(orig.holes);
    expect(f2.ports).toEqual(orig.ports);

    // Combining 90° rotation + flip preserves canonical form (F ∘ R = R^-1 ∘ F)
    const rf = flipPcbSpecX(rotatePcbSpec90(orig));
    expect(rf.rotationDeg).toBe(270);
    expect(rf.flippedFace).toBe(true);
  });

  it("independently combines form, verticalMount, layout (col/row/stack), and lid via buildEnclosureConfig", () => {
    const pcbs: PcbSpec[] = [
      { id: "p1", name: "Power", width: 90, depth: 40, height: 18, holeInset: 3 },
      { id: "p2", name: "ESP32", width: 52, depth: 30, height: 12, holeInset: 3 },
    ];
    const towerSlide = buildEnclosureConfig(pcbs, "box", "col", "slide", undefined, { verticalMount: true });
    expect(towerSlide.model.lidClosure).toBe("slide");
    expect(towerSlide.model.stabilizerFoot).toBe(true);

    const towerRow = buildEnclosureConfig(pcbs, "box", "row", "snap", undefined, { verticalMount: true });
    const towerStack = buildEnclosureConfig(pcbs, "box", "stack", "snap", undefined, { verticalMount: true });
    expect(towerRow.model.width).toBeGreaterThan(towerSlide.model.width);
    expect(towerStack.model.height).toBeGreaterThan(towerSlide.model.height);

    const built = buildEnclosure(towerSlide.model);
    expect(built.volume).toBeGreaterThan(0);
    built.solid.delete();

    // Custom screw configuration: 2 M2 screws and 6 M4 screws
    const twoM2 = buildEnclosureConfig(pcbs, "box", "col", "screws", { size: "M2", count: 2 });
    expect(twoM2.model.screwSize).toBe("M2");
    expect(getLidScrewPositions(twoM2.model).length).toBe(2);

    const sixM4 = buildEnclosureConfig(pcbs, "box", "col", "screws", { size: "M4", count: 6 });
    expect(sixM4.model.screwSize).toBe("M4");
    expect(getLidScrewPositions(sixM4.model).length).toBe(6);

    // Vertical mount + screwed lid (4 M3 screws) with base preserved
    const towerScrews = buildEnclosureConfig(
      pcbs,
      "box",
      "col",
      "screws",
      { size: "M3", count: 4 },
      { verticalMount: true },
    );
    expect(towerScrews.model.lidClosure).toBe("screws");
    expect(towerScrews.model.stabilizerFoot).toBe(true);
    expect(getLidScrewPositions(towerScrews.model).length).toBe(4);
    const builtTowerScrews = buildEnclosure(towerScrews.model);
    expect(builtTowerScrews.volume).toBeGreaterThan(0);
    builtTowerScrews.solid.delete();

    // Flat round enclosure (puck / pebble style)
    const roundBox = buildEnclosureConfig(pcbs, "round", "col", "screws", { size: "M3", count: 4 });
    expect(roundBox.model.profileShape).toBe("cylinder");
    expect(roundBox.model.width).toBe(roundBox.model.depth);
    expect(roundBox.model.height).toBeLessThan(roundBox.model.width);
    expect(getLidScrewPositions(roundBox.model).length).toBe(4);
    const builtRound = buildEnclosure(roundBox.model);
    expect(builtRound.volume).toBeGreaterThan(0);
    builtRound.solid.delete();

    // Sliding mode: groove underside (height - 3.9 mm) clears tallest component (>= 1.5 mm gap)
    const slideBox = buildEnclosureConfig(pcbs, "box", "col", "slide");
    const maxCompZ = Math.max(...slideBox.placements.map((pl, i) => (pl.z ?? 7) + pcbs[i].height));
    const grooveZ = slideBox.model.height - 3.9;
    expect(grooveZ - maxCompZ).toBeGreaterThanOrEqual(1.5);
  });

  it("packs a small breakout into free space beside a shorter board instead of expanding the enclosure", () => {
    const cases: { layout: "col" | "row"; two: PcbSpec[]; breakouts: PcbSpec[] }[] = [
      {
        layout: "col",
        two: [
          { id: "pwr", name: "Power", width: 90, depth: 40, height: 19, holeInset: 0 },
          { id: "esp", name: "ESP", width: 54, depth: 35, height: 12, holeInset: 0 },
        ],
        breakouts: [
          { id: "aht", name: "AHT20", width: 10.5, depth: 15.2, height: 4, holeInset: 0 },
          { id: "bme", name: "BME280", width: 11.5, depth: 15, height: 4, holeInset: 0 },
          { id: "sgp", name: "SGP30", width: 12, depth: 15, height: 4, holeInset: 0 },
        ],
      },
      {
        layout: "row",
        two: [
          { id: "pwr", name: "Power", width: 40, depth: 90, height: 19, holeInset: 0 },
          { id: "esp", name: "ESP", width: 35, depth: 54, height: 12, holeInset: 0 },
        ],
        breakouts: [
          { id: "aht", name: "AHT20", width: 15.2, depth: 10.5, height: 4, holeInset: 0 },
          { id: "bme", name: "BME280", width: 15, depth: 11.5, height: 4, holeInset: 0 },
          { id: "sgp", name: "SGP30", width: 15, depth: 12, height: 4, holeInset: 0 },
        ],
      },
    ];

    for (const { layout, two, breakouts } of cases) {
      const cfg2 = buildEnclosureConfig(two, "box", layout, "snap");
      const cfg5 = buildEnclosureConfig([...two, ...breakouts], "box", layout, "snap");
      // The 3 small breakouts must fit in 2D inside the free pocket without expanding the enclosure
      expect(cfg5.model.width).toBe(cfg2.model.width);
      expect(cfg5.model.depth).toBe(cfg2.model.depth);
      for (let i = 0; i < cfg5.placements.length; i++) {
        for (let j = i + 1; j < cfg5.placements.length; j++) {
          const a = cfg5.placements[i];
          const b = cfg5.placements[j];
          const sep = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.depth <= b.y || b.y + b.depth <= a.y;
          expect(sep, `${layout} ${a.pcbId}/${b.pcbId}`).toBe(true);
        }
      }
    }
  });

  it("applies manualPos on a PCB: standoffs follow, clamped inside the box, and rotating it does not move neighbors", () => {
    const big: PcbSpec = {
      id: "main",
      name: "Main",
      width: 90,
      depth: 40,
      height: 15,
      holeInset: 3,
      ports: [{ wall: "front", pos: 20, label: "USB", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" }],
    };
    const blue: PcbSpec = {
      id: "b1",
      name: "Bleu",
      width: 10,
      depth: 15,
      height: 4,
      holeInset: 0,
      holes: [{ x: 3, y: 3, diameter: 3.2 }],
      manualPos: { x: 60, y: 45.5 },
    };
    const purple: PcbSpec = {
      id: "b2",
      name: "Violet",
      width: 15,
      depth: 11,
      height: 4,
      holeInset: 0,
      holes: [{ x: 3, y: 3, diameter: 3.2 }],
    };

    const before = buildEnclosureConfig([big, blue, purple], "box", "col", "snap");
    const blueBefore = before.placements.find((p) => p.pcbId === "b1")!;
    const purpleBefore = before.placements.find((p) => p.pcbId === "b2")!;
    expect(blueBefore.x).toBeCloseTo(60, 1);
    expect(blueBefore.y).toBeCloseTo(45.5, 1);

    // The blue PCB standoff follows its manual position
    const blueStandoff = before.model.features.find(
      (f) => f.kind === "standoff" && Math.abs(f.x - 63) < 0.2 && Math.abs(f.y - 48.5) < 0.2,
    );
    expect(blueStandoff).toBeDefined();

    // Rotating the blue PCB keeps its center fixed AND does NOT move the purple PCB!
    const blueRot = rotatePcbSpec90(blue);
    const after = buildEnclosureConfig([big, blueRot, purple], "box", "col", "snap");
    const blueAfter = after.placements.find((p) => p.pcbId === "b1")!;
    const purpleAfter = after.placements.find((p) => p.pcbId === "b2")!;
    expect(blueAfter.x + blueAfter.width / 2).toBeCloseTo(blueBefore.x + blueBefore.width / 2, 1);
    expect(blueAfter.y + blueAfter.depth / 2).toBeCloseTo(blueBefore.y + blueBefore.depth / 2, 1);
    expect(purpleAfter.x).toBeCloseTo(purpleBefore.x, 1);
    expect(purpleAfter.y).toBeCloseTo(purpleBefore.y, 1);

    // An excessive offset stays clamped inside the walls
    const clamped = clampPcbPosition({
      x: 999,
      y: -50,
      pcbW: 12,
      pcbD: 15,
      boxW: after.model.width,
      boxD: after.model.depth,
      wall: 2,
      profileShape: "rounded",
    });
    expect(clamped.x).toBeLessThanOrEqual(after.model.width - 2.5 - 12);
    expect(clamped.y).toBeGreaterThanOrEqual(2.5);
  });

  it("builds sloped console, outdoor TPU gasket, 35 mm DIN rail, chamfered corners, custom height, and keyhole mounts", () => {
    const pcb: PcbSpec = {
      id: "esp",
      name: "ESP32",
      width: 52,
      depth: 28,
      height: 12,
      holeInset: 3,
    };

    // 1. 35 mm DIN rail (2 support-free parts)
    const dinCfg = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, { dinRailClip: true });
    const dinBox = buildEnclosure(dinCfg.model);
    expect(dinBox.volume).toBeGreaterThan(2000);
    expect(dinCfg.model.dinRailClip).toBe(true);
    expect(dinCfg.model.depth).toBeGreaterThanOrEqual(44);
    expect(dinBox.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
    const clip = buildDinClip();
    expect(clip.volume).toBeGreaterThan(2000);
    expect(clip.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
    expect(clip.solid.boundingBox().max[2]).toBeCloseTo(20, 2);
    expect(manifoldToBinaryStl(clip.solid).byteLength).toBeGreaterThan(1000);
    clip.solid.delete();
    dinBox.solid.delete();

    // 2. Sloped face option (20°) on rectangular box: flat floor, taller back wall, flat support-free printable lid
    const consoleCfg = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, { slopedFace: true });
    const slope = getConsoleSlopeMetrics(consoleCfg.model);
    expect(slope.angleDeg).toBe(20);
    expect(slope.backH).toBeGreaterThan(slope.frontH + 10);
    const consoleBox = buildEnclosure(consoleCfg.model);
    expect(consoleBox.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
    expect(consoleBox.solid.boundingBox().max[2]).toBeCloseTo(slope.backH, 0);
    const consoleLid = buildLid(consoleCfg.model);
    expect(consoleLid.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
    expect(consoleLid.solid.boundingBox().max[1]).toBeCloseTo(slope.slopeLen, 1);
    consoleBox.solid.delete();
    consoleLid.solid.delete();

    // 3. TPU gasket groove option: wall >= 3 mm, groove cut in rim + compression rib on lid
    const wpCfg = buildEnclosureConfig([pcb], "box", "col", "screws", undefined, { gasketGroove: true });
    expect(wpCfg.model.wallThickness).toBeGreaterThanOrEqual(3);
    expect(wpCfg.model.gasketGroove).toBe(true);
    const wpBox = buildEnclosure(wpCfg.model);
    const wpNoGroove = buildEnclosure({ ...wpCfg.model, gasketGroove: false });
    expect(wpBox.volume).toBeLessThan(wpNoGroove.volume - 100);
    const wpLid = buildLid(wpCfg.model);
    const wpLidNoRidge = buildLid({ ...wpCfg.model, gasketGroove: false });
    expect(wpLid.volume).toBeGreaterThan(wpLidNoRidge.volume + 50);
    wpBox.solid.delete();
    wpNoGroove.solid.delete();
    wpLid.solid.delete();
    wpLidNoRidge.solid.delete();

    // 4. Chamfered corners (formerly Octagonal as a box option) + custom height + keyhole mounts
    const customCfg = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, {
      cornerStyle: "chamfer",
      cornerSize: 6,
      customHeight: 45,
      keyholeMounts: true,
    });
    expect(customCfg.model.profileShape).toBe("octagon");
    expect(customCfg.model.cornerRadius).toBe(6);
    expect(customCfg.model.height).toBe(45);
    expect(customCfg.model.keyholeMounts).toBe(true);
    const withKeyholes = buildEnclosure(customCfg.model);
    const withoutKeyholes = buildEnclosure({ ...customCfg.model, keyholeMounts: false });
    expect(withKeyholes.volume).toBeLessThan(withoutKeyholes.volume - 100);
    expect(withKeyholes.solid.boundingBox().min[2]).toBeCloseTo(0, 2);
    expect(withKeyholes.solid.boundingBox().max[2]).toBeCloseTo(45, 1);
    withKeyholes.solid.delete();
    withoutKeyholes.solid.delete();
  });

  it("prevents moving or placing a PCB on top of an existing PCB", () => {
    const other = { x: 10, y: 10, width: 40, depth: 30 };
    // Attempt to place a 20x15 PCB right on top of `other` (x=20, y=15) in a 100x80 box
    const res = clampPcbPosition({
      x: 20,
      y: 15,
      pcbW: 20,
      pcbD: 15,
      boxW: 100,
      boxD: 80,
      wall: 2,
      profileShape: "rounded",
      obstacles: [other],
      fallback: { x: 60, y: 50 },
    });
    const separatedX = res.x + 20 + 1.4 <= other.x || res.x >= other.x + other.width + 1.4;
    const separatedY = res.y + 15 + 1.4 <= other.y || res.y >= other.y + other.depth + 1.4;
    expect(separatedX || separatedY).toBe(true);

    // Same guarantee via buildEnclosureConfig if a PCB has a manualPos overlapping its neighbor
    const p1: PcbSpec = { id: "a", name: "A", width: 40, depth: 30, height: 8, holeInset: 3 };
    const p2: PcbSpec = {
      id: "b",
      name: "B",
      width: 20,
      depth: 15,
      height: 6,
      holeInset: 2,
      manualPos: { x: 10, y: 10 },
    };
    const cfg = buildEnclosureConfig([p1, p2], "box", "col", "snap");
    const plA = cfg.placements.find((p) => p.pcbId === "a")!;
    const plB = cfg.placements.find((p) => p.pcbId === "b")!;
    const noOverlapX = plB.x + plB.width + 1.4 <= plA.x || plB.x >= plA.x + plA.width + 1.4;
    const noOverlapY = plB.y + plB.depth + 1.4 <= plA.y || plB.y >= plA.y + plA.depth + 1.4;
    expect(noOverlapX || noOverlapY).toBe(true);
  });

  it("builds a valid freeform enclosure with no PCB (dimensions, forms, lid, and 3D geometry)", () => {
    const rect = buildEnclosureConfig(
      [],
      "box",
      "col",
      "screws",
      { size: "M3", count: 4 },
      {
        customWidth: 110,
        customDepth: 75,
        customHeight: 40,
        wall: 2.5,
        lid: 2.4,
      },
    );
    expect(rect.placements).toHaveLength(0);
    expect(rect.model.width).toBe(110);
    expect(rect.model.depth).toBe(75);
    expect(rect.model.height).toBe(40);
    expect(rect.model.lidClosure).toBe("screws");

    const boxRes = buildEnclosure(rect.model);
    const lidRes = buildLid(rect.model);
    expect(boxRes.volume).toBeGreaterThan(0);
    expect(lidRes.volume).toBeGreaterThan(0);
    expect(boxRes.solid.boundingBox().max[0] - boxRes.solid.boundingBox().min[0]).toBeCloseTo(110, 1);
    expect(boxRes.solid.boundingBox().max[1] - boxRes.solid.boundingBox().min[1]).toBeCloseTo(75, 1);
    boxRes.solid.delete();
    lidRes.solid.delete();

    const round = buildEnclosureConfig([], "round", "col", "snap", undefined, {
      customWidth: 90,
      customDepth: 50,
      customHeight: 30,
    });
    expect(round.model.profileShape).toBe("cylinder");
    expect(round.model.width).toBe(90);
    expect(round.model.depth).toBe(90);

    const din = buildEnclosureConfig([], "box", "col", "snap", undefined, {
      dinRailClip: true,
      customWidth: 60,
      customDepth: 30,
      customHeight: 35,
    });
    expect(din.model.dinRailClip).toBe(true);
    expect(din.model.depth).toBeGreaterThanOrEqual(44);
  });

  it("expands PCB enclosure width and depth while keeping the PCB centered and never shrinking below auto fit", () => {
    const pcb: PcbSpec = {
      id: "holder-1",
      name: "18650 Holder",
      width: 21,
      depth: 76,
      height: 20,
      holeInset: 0,
      ports: [{ label: "Wire", wall: "front", pos: 10.5, centerAbovePcb: 6, width: 8, height: 4, shape: "slot" }],
    };

    const base = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, {});
    const targetW = base.model.width + 20;
    const targetD = base.model.depth + 10;
    const expanded = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, {
      enclosureWidth: targetW,
      enclosureDepth: targetD,
    });

    expect(expanded.model.width).toBeCloseTo(targetW, 1);
    expect(expanded.model.depth).toBeCloseTo(targetD, 1);
    expect(expanded.placements[0].x).toBeCloseTo(base.placements[0].x + 10, 1);
    expect(expanded.placements[0].y).toBeCloseTo(base.placements[0].y + 5, 1);
    expect(expanded.model.pcbCradles).toHaveLength(1);
    expect(expanded.model.pcbCradles![0].x).toBeCloseTo(base.model.pcbCradles![0].x + 10, 1);
    expect(expanded.model.pcbCradles![0].y).toBeCloseTo(base.model.pcbCradles![0].y + 5, 1);

    const basePort = base.model.features.find((f) => f.kind === "wall-cutout");
    const expandedPort = expanded.model.features.find((f) => f.kind === "wall-cutout");
    if (basePort?.kind === "wall-cutout" && expandedPort?.kind === "wall-cutout") {
      expect(expandedPort.pos).toBeCloseTo(basePort.pos + 10, 1);
    }

    const baseRes = buildEnclosure(base.model);
    const expandedRes = buildEnclosure(expanded.model);
    expect(expandedRes.solid.status()).toBe("NoError");
    expect(expandedRes.volume).toBeGreaterThan(baseRes.volume);
    baseRes.solid.delete();
    expandedRes.solid.delete();

    // Shrinking below the PCB + cradle clearance clamps so corner cradles never enter the walls.
    const clamped = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, {
      enclosureWidth: 20,
      enclosureDepth: 20,
    });
    const cradleMinPad = 2 + 1.85; // wall + cradle gap (0.25) + rimT (1.6)
    expect(clamped.model.width).toBeGreaterThanOrEqual(pcb.width + 2 * cradleMinPad);
    expect(clamped.model.depth).toBeGreaterThanOrEqual(pcb.depth + 2 * cradleMinPad);
  });

  it("allows shrinking a no-port holder enclosure below auto tightMargin without pushing cradles into walls", () => {
    const holder: PcbSpec = {
      id: "holder-shrink",
      name: "18650 Holder",
      width: 77,
      depth: 21,
      height: 20,
      holeInset: 0,
      ports: [],
    };
    const base = buildEnclosureConfig([holder], "box", "col", "snap", undefined, {});
    expect(base.model.width).toBe(87);

    const tighter = buildEnclosureConfig([holder], "box", "col", "snap", undefined, { enclosureWidth: 86 });
    expect(tighter.model.width).toBe(86);

    const minFit = buildEnclosureConfig([holder], "box", "col", "snap", undefined, { enclosureWidth: 20 });
    expect(minFit.model.width).toBeCloseTo(84.8, 1);
    const cradle = minFit.model.pcbCradles![0];
    // Cradle outer rim (gap 0.25 + rimT 1.6 = 1.85 mm) stays clear of the 2 mm inner walls.
    expect(cradle.x - 1.85).toBeGreaterThanOrEqual(2 - 0.01);
    expect(cradle.x + cradle.width + 1.85).toBeLessThanOrEqual(minFit.model.width - 2 + 0.01);
  });

  it("allows freely dragging a PCB to the edge inside an expanded enclosure with its cradle following", () => {
    const pcb: PcbSpec = {
      id: "holder-drag",
      name: "18650 Holder",
      width: 21,
      depth: 77,
      height: 20,
      holeInset: 0,
      ports: [],
    };
    const base = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, {});
    const expandedW = base.model.width + 30;
    const moved: PcbSpec = { ...pcb, manualPos: { x: 4, y: base.placements[0].y } };
    const res = buildEnclosureConfig([moved], "box", "col", "snap", undefined, {
      enclosureWidth: expandedW,
    });

    expect(res.model.width).toBeCloseTo(expandedW, 1);
    expect(res.placements[0].x).toBeCloseTo(4, 1);
    expect(res.model.pcbCradles).toHaveLength(1);
    expect(res.model.pcbCradles![0].x).toBeCloseTo(4, 1);

    // Dragging too close to a wall stops at the cradle outer rim clearance (wall + 1.9 mm).
    const pushed = buildEnclosureConfig([{ ...pcb, manualPos: { x: 2.5, y: 2.5 } }], "box", "col", "snap", undefined, {
      enclosureWidth: expandedW,
      enclosureDepth: base.model.depth + 20,
    });
    expect(pushed.placements[0].x).toBeGreaterThanOrEqual(2 + 1.85);
    expect(pushed.placements[0].y).toBeGreaterThanOrEqual(2 + 1.85);
  });

  it("transforms PCB buttons on rotate/flip, projects lid-buttons in flat/stack/round/din, and ignores vertical & obstructed lower stacked PCBs", () => {
    const pcb: PcbSpec = {
      id: "btn-pcb",
      name: "Ctrl",
      width: 60,
      depth: 40,
      height: 15,
      holeInset: 3,
      buttons: [
        { x: 12, y: 10, label: "SW1", shape: "round", capDiameter: 5.5, actuatorHeight: 3.5 },
        { x: 45, y: 25, label: "SW2", shape: "rect", capDiameter: 7, capHeight: 5, actuatorHeight: 5 },
      ],
    };

    const r90 = rotatePcbSpec90(pcb);
    expect(r90.buttons![0]).toMatchObject({ x: 30, y: 12, shape: "round", capDiameter: 5.5 });
    expect(r90.buttons![1]).toMatchObject({ x: 15, y: 45, shape: "rect", capDiameter: 5, capHeight: 7 });

    const flipped = flipPcbSpecX(pcb);
    expect(flipped.buttons![0]).toMatchObject({ x: 48, y: 10 });
    expect(flipped.buttons![1]).toMatchObject({ x: 15, y: 25 });

    // Flat box projects both buttons with world contactZ = floor(2) + standoff(5) + pcbThick(1.6) + actuatorHeight
    const flat = buildEnclosureConfig([pcb], "box", "col", "snap");
    const flatBtns = flat.model.features.filter((f) => f.kind === "lid-button");
    expect(flatBtns).toHaveLength(2);
    expect(flatBtns[0]).toMatchObject({
      id: "lid_btn_btn-pcb_1",
      kind: "lid-button",
      shape: "round",
      width: 5.5,
      height: 5.5,
      contactZ: 12.1,
    });
    expect(flatBtns[1]).toMatchObject({
      id: "lid_btn_btn-pcb_2",
      kind: "lid-button",
      shape: "rect",
      width: 7,
      height: 5,
      contactZ: 13.6,
    });

    // Vertical mount ignores lid buttons
    const vert = buildEnclosureConfig([pcb], "box", "col", "snap", undefined, { verticalMount: true });
    expect(vert.model.features.some((f) => f.kind === "lid-button")).toBe(false);

    // Stack layout ignores lower PCB buttons obstructed by an upper PCB, while keeping top PCB buttons
    const topPcb: PcbSpec = {
      id: "top-pcb",
      name: "Top",
      width: 60,
      depth: 40,
      height: 10,
      holeInset: 3,
      buttons: [{ x: 20, y: 20, label: "TOP_SW", shape: "round", capDiameter: 5.5, actuatorHeight: 3.5 }],
    };
    const stacked = buildEnclosureConfig([pcb, topPcb], "box", "stack", "snap");
    const stackBtns = stacked.model.features.filter((f) => f.kind === "lid-button");
    expect(stackBtns.map((b) => b.id)).toEqual(["lid_btn_top-pcb_1"]);

    // Auto box height accounts for tall actuatorHeight so lidInnerWorldZ clears contactZ
    const tallActuatorPcb: PcbSpec = {
      id: "tall-btn",
      name: "TallBtn",
      width: 40,
      depth: 30,
      height: 6,
      holeInset: 3,
      buttons: [{ x: 20, y: 15, label: "SW1", shape: "round", capDiameter: 5.5, actuatorHeight: 12 }],
    };
    const tallCfg = buildEnclosureConfig([tallActuatorPcb], "box", "col", "snap");
    const tallBtn = tallCfg.model.features.find((f) => f.kind === "lid-button");
    expect(
      tallBtn && tallBtn.kind === "lid-button" ? tallCfg.model.height - tallBtn.contactZ : 0,
    ).toBeGreaterThanOrEqual(2.5);
  });

  it("uses per-PCB thickness for port cutout Z and lid-button contactZ (defaults to 1.6 mm)", () => {
    const base: PcbSpec = {
      id: "t-pcb",
      name: "Thin",
      width: 40,
      depth: 30,
      height: 10,
      holeInset: 3,
      ports: [{ wall: "left", pos: 15, label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" }],
      buttons: [{ x: 20, y: 15, label: "SW1", shape: "round", capDiameter: 5.5, actuatorHeight: 3.5 }],
    };
    const defaultCfg = buildEnclosureConfig([base], "box", "col", "snap");
    const thinCfg = buildEnclosureConfig([{ ...base, thickness: 1.2 }], "box", "col", "snap");

    const defPort = defaultCfg.model.features.find((f) => f.kind === "wall-cutout");
    const thinPort = thinCfg.model.features.find((f) => f.kind === "wall-cutout");
    const defBtn = defaultCfg.model.features.find((f) => f.kind === "lid-button");
    const thinBtn = thinCfg.model.features.find((f) => f.kind === "lid-button");

    expect(
      defPort?.kind === "wall-cutout" && thinPort?.kind === "wall-cutout" ? defPort.z - thinPort.z : 0,
    ).toBeCloseTo(0.4, 1);
    expect(
      defBtn?.kind === "lid-button" && thinBtn?.kind === "lid-button" ? defBtn.contactZ - thinBtn.contactZ : 0,
    ).toBeCloseTo(0.4, 1);
  });

  it("preserves every allowed lid style for PCB + round and PCB + box proposals", () => {
    const pcb: PcbSpec = { id: "p-lids", name: "Main", width: 40, depth: 30, height: 12, holeInset: 3 };
    for (const lid of ["snap", "screws", "clamshell", "swivel", "thread", "open"] as const) {
      const prop = buildEnclosureConfig([pcb], "round", "col", lid);
      expect(prop.model.lidClosure, `round/${lid}`).toBe(lid);
    }
    for (const lid of ["snap", "slide", "screws", "clamshell", "hinge", "swivel", "open"] as const) {
      const prop = buildEnclosureConfig([pcb], "box", "col", lid);
      expect(prop.model.lidClosure, `box/${lid}`).toBe(lid);
    }
  });
});
