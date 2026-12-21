import { describe, expect, it } from "vitest";
import { buildEnclosureConfig } from "../src/cad/pcb/pcbLayout";
import { PCB_PRESETS, createPcbFromPreset } from "../src/cad/pcb/pcbPresets";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { ProjectStore, importPcb } from "../src/cad/project/projectStore";

describe("Built-in PCB presets", () => {
  it("provides ESP32 DevKit, ESP32-C3 SuperMini, Arduino Nano, Raspberry Pi Zero/4/5, and 18650 holder presets", () => {
    const ids = PCB_PRESETS.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "esp32-devkit",
        "esp32-c3-supermini",
        "arduino-nano",
        "rpi-zero",
        "rpi-4",
        "rpi-5",
        "18650-holder-1x",
      ]),
    );
  });

  it("defines valid dimensions, mounting holes inside board bounds, and ports for every preset", () => {
    for (const preset of PCB_PRESETS) {
      expect(preset.width).toBeGreaterThan(10);
      expect(preset.depth).toBeGreaterThan(10);
      expect(preset.height).toBeGreaterThan(1.6);
      for (const hole of preset.holes) {
        expect(hole.x).toBeGreaterThan(0);
        expect(hole.x).toBeLessThan(preset.width);
        expect(hole.y).toBeGreaterThan(0);
        expect(hole.y).toBeLessThan(preset.depth);
        expect(hole.diameter).toBeGreaterThan(1);
      }
      for (const port of preset.ports) {
        expect(["left", "right", "front", "back"]).toContain(port.wall);
        expect(port.width).toBeGreaterThan(0);
        expect(port.height).toBeGreaterThan(0);
      }
    }
  });

  it("creates an isolated PcbSpec clone and builds a valid enclosure proposal", () => {
    const pcb = createPcbFromPreset("esp32-devkit", "preset_1");
    expect(pcb).not.toBeNull();
    expect(pcb!.id).toBe("preset_1");
    expect(pcb!.name).toContain("ESP32");

    // Mutating the returned spec must not mutate the catalog
    pcb!.holes![0]!.x = 999;
    const second = createPcbFromPreset("esp32-devkit", "preset_2");
    expect(second!.holes![0]!.x).not.toBe(999);

    const proposal = buildEnclosureConfig([second!], "box", "col", "snap");
    expect(proposal.placements).toHaveLength(1);
    expect(proposal.model.width).toBeGreaterThan(second!.width);
    expect(proposal.model.depth).toBeGreaterThan(second!.depth);
  });

  it("returns null for an unknown preset id", () => {
    expect(createPcbFromPreset("unknown-board", "preset_x")).toBeNull();
  });

  it("does not invent a fallback USB-C cutout for presets that declare ports: [] (18650 holder)", () => {
    const holder = createPcbFromPreset("18650-holder-1x", "preset_1")!;
    const proposal = buildEnclosureConfig([holder], "box", "col", "snap");
    const wallCutouts = proposal.model.features.filter((f) => f.kind === "wall-cutout");
    expect(wallCutouts).toHaveLength(0);
  });

  it("auto-orients an appended PCB so its ports face an exposed outer wall", () => {
    const store = new ProjectStore({ ...createDefaultProjectConfig(), multiLayout: "col" });
    const first = createPcbFromPreset("rpi-zero", "preset_1")!;
    const second = createPcbFromPreset("rpi-zero", "preset_2")!;
    store.dispatch(importPcb(first, false));
    store.dispatch(importPcb(second, true));

    const storedSecond = store.getSnapshot().pcbs[1]!;
    expect(storedSecond.rotationDeg).toBe(180);
    expect(storedSecond.ports?.every((p) => p.wall === "back")).toBe(true);

    store.replace({ ...createDefaultProjectConfig(), multiLayout: "row" });
    const esp1 = createPcbFromPreset("esp32-devkit", "esp_1")!;
    const esp2 = createPcbFromPreset("esp32-devkit", "esp_2")!;
    store.dispatch(importPcb(esp1, false));
    store.dispatch(importPcb(esp2, true));

    const storedEsp2 = store.getSnapshot().pcbs[1]!;
    expect(storedEsp2.rotationDeg).toBe(180);
    expect(storedEsp2.ports?.every((p) => p.wall === "right")).toBe(true);
  });
});
