import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseKicadPcb } from "../src/cad/kicad";

const fixtures = [
  { file: "ecc83-pp.kicad_pcb", width: 52.1, depth: 46.4 },
  { file: "microwave.kicad_pcb", width: 292.1, depth: 120.7 },
  { file: "interf_u.kicad_pcb", width: 115.6, depth: 108.2 },
];

function parseFixture(file: string) {
  const url = new URL(`./fixtures/pcb/kicad/${file}`, import.meta.url);
  return parseKicadPcb(readFileSync(url, "utf8"));
}

describe("KiCad .kicad_pcb import", () => {
  it.each(fixtures)("reads dimensions from $file", ({ file, width, depth }) => {
    const parsed = parseFixture(file);
    expect(parsed.width).toBe(width);
    expect(parsed.depth).toBe(depth);
  });

  it("extracts mechanical mounting holes without counting ordinary through-hole pads", () => {
    const parsed = parseFixture("ecc83-pp.kicad_pcb");
    expect(parsed.holes).toHaveLength(4);
    expect(parsed.holes.every((hole) => hole.diameter === 3.2)).toBe(true);
    expect(parsed.holes[0]).toMatchObject({ x: 3.8, y: 42.5, diameter: 3.2 });
  });

  it("includes the true extrema of curved Edge.Cuts segments", () => {
    const board = `(kicad_pcb
      (gr_arc (start 0 0) (mid 5 5) (end 10 0) (layer "Edge.Cuts"))
      (gr_line (start 10 0) (end 10 -10) (layer "Edge.Cuts"))
      (gr_line (start 10 -10) (end 0 -10) (layer "Edge.Cuts"))
      (gr_line (start 0 -10) (end 0 0) (layer "Edge.Cuts"))
    )`;
    const parsed = parseKicadPcb(board);
    expect(parsed.width).toBe(10);
    expect(parsed.depth).toBe(15);
  });

  it("supports legacy angle-based Edge.Cuts arcs", () => {
    const board = `(kicad_pcb
      (gr_arc (start 0 0) (end 10 0) (angle 180) (layer "Edge.Cuts"))
      (gr_line (start 10 0) (end 10 10) (layer "Edge.Cuts"))
      (gr_line (start 10 10) (end 0 10) (layer "Edge.Cuts"))
      (gr_line (start 0 10) (end 0 0) (layer "Edge.Cuts"))
    )`;
    const parsed = parseKicadPcb(board);
    expect(parsed.width).toBe(10);
    expect(parsed.depth).toBe(15);
  });

  it("reports invalid files and boards without a usable Edge.Cuts outline", () => {
    expect(() => parseKicadPcb("(kicad_pcb")).toThrow(/KiCad/i);
    expect(() => parseKicadPcb('(not_a_board "example")')).toThrow(/KiCad/i);
    expect(() => parseKicadPcb("(kicad_pcb (version 1))")).toThrow(/KiCad/i);
  });
});
