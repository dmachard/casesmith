import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseEagleBrd } from "../src/cad/importers/eagle";

const fixtures = [
  { file: "adafruit/DVI.brd", width: 30.5, depth: 19.1 },
  { file: "adafruit/JST2.brd", width: 10.2, depth: 12.7 },
  { file: "adafruit/coin20mm.brd", width: 27.9, depth: 23.6 },
  { file: "sparkfun/OpenLog.brd", width: 15.2, depth: 19.1 },
  { file: "sparkfun/SparkFun_Pro_Micro.brd", width: 17.8, depth: 33 },
];

function parseFixture(file: string) {
  const url = new URL(`./fixtures/pcb/eagle/${file}`, import.meta.url);
  return parseEagleBrd(readFileSync(url, "utf8"));
}

describe("EAGLE .brd import", () => {
  it.each(fixtures)("reads dimensions from $file", ({ file, width, depth }) => {
    const parsed = parseFixture(file);
    expect(parsed.width).toBe(width);
    expect(parsed.depth).toBe(depth);
  });

  it("extracts mounting holes and near-edge connector openings", () => {
    const coinCell = parseFixture("adafruit/coin20mm.brd");
    expect(coinCell.holes.length).toBeGreaterThanOrEqual(4);

    const dvi = parseFixture("adafruit/DVI.brd");
    expect(dvi.usbPorts).toEqual(expect.arrayContaining([expect.objectContaining({ label: "HDMI" })]));

    const proMicro = parseFixture("sparkfun/SparkFun_Pro_Micro.brd");
    expect(proMicro.usbPorts).toEqual(expect.arrayContaining([expect.objectContaining({ label: "USB-C" })]));
    expect(proMicro.usbPorts).not.toEqual(expect.arrayContaining([expect.objectContaining({ label: "Switch" })]));
  });

  it("reports invalid XML and boards without a Dimension-layer outline", () => {
    expect(() => parseEagleBrd("<eagle>")).toThrow(/EAGLE/i);
    expect(() =>
      parseEagleBrd(
        '<eagle><drawing><board><plain><wire x1="0" y1="0" x2="10" y2="0" layer="21"/></plain></board></drawing></eagle>',
      ),
    ).toThrow(/EAGLE/i);
  });
});
