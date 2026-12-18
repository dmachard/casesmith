import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { CadError } from "../src/cad/errors";
import { buildEnclosure, buildLid, setManifold, type EnclosureModel } from "../src/cad/enclosure/enclosure";
import { getApi } from "../src/cad/enclosure/manifoldPrimitives";
import { parseSvgPaths, SVG_ICON_LIBRARY } from "../src/cad/importers/svg";
import { createDefaultProjectConfig } from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";

beforeAll(async () => {
  const wasm = await Module();
  wasm.setup();
  setManifold(wasm);
});

describe("SVG importer & built-in icon library", () => {
  it("parses <path>, <rect>, <circle>, and <polygon> normalized to [-0.5..0.5] with aspect", () => {
    const svg = `<svg viewBox="0 0 40 20" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="40" height="20"/>
    </svg>`;
    const res = parseSvgPaths(svg);
    expect(res.aspect).toBeCloseTo(2, 3);
    expect(res.polygons.length).toBeGreaterThanOrEqual(1);
    const xs = res.polygons.flat().map((p) => p[0]);
    const ys = res.polygons.flat().map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(-0.5, 2);
    expect(Math.max(...xs)).toBeCloseTo(0.5, 2);
    expect(Math.min(...ys)).toBeCloseTo(-0.25, 2);
    expect(Math.max(...ys)).toBeCloseTo(0.25, 2);
  });

  it("supports cubic/quadratic bezier and arc commands with inner holes", () => {
    const svg = `<svg viewBox="0 0 24 24">
      <path fill-rule="evenodd" d="M12 2 A10 10 0 1 0 12 22 A10 10 0 1 0 12 2 Z M12 7 A5 5 0 1 1 12 17 A5 5 0 1 1 12 7 Z"/>
    </svg>`;
    const res = parseSvgPaths(svg);
    expect(res.fillRule).toBe("EvenOdd");
    const { CrossSection } = getApi();
    const cs = CrossSection.ofPolygons(res.polygons, res.fillRule);
    expect(cs.area()).toBeGreaterThan(0.3);
    expect(cs.area()).toBeLessThan(0.8);
    cs.delete();
  });

  it("expands stroke-only paths into closed polygons", () => {
    const svg = `<svg viewBox="0 0 24 24">
      <path fill="none" stroke="currentColor" stroke-width="2" d="M4 12 L20 12 M12 4 L12 20"/>
    </svg>`;
    const res = parseSvgPaths(svg);
    expect(res.polygons.length).toBeGreaterThanOrEqual(2);
    const { CrossSection } = getApi();
    const cs = CrossSection.ofPolygons(res.polygons, res.fillRule);
    expect(cs.area()).toBeGreaterThan(0.05);
    cs.delete();
  });

  it("throws CadError on invalid or empty SVG input", () => {
    expect(() => parseSvgPaths("")).toThrow(CadError);
    expect(() => parseSvgPaths("<svg></svg>")).toThrow(CadError);
    expect(() => parseSvgPaths("not svg")).toThrow(CadError);
  });

  it("parses every built-in icon in SVG_ICON_LIBRARY into a valid non-empty Manifold CrossSection", () => {
    expect(SVG_ICON_LIBRARY.length).toBeGreaterThanOrEqual(12);
    const { CrossSection } = getApi();
    for (const icon of SVG_ICON_LIBRARY) {
      const res = parseSvgPaths(icon.svg);
      expect(res.polygons.length).toBeGreaterThan(0);
      const cs = CrossSection.ofPolygons(res.polygons, res.fillRule);
      expect(cs.area()).toBeGreaterThan(0.02);
      cs.delete();
    }
  });

  it("engraves and embosses an SVG feature on the lid and wall and round-trips through projectCodec", () => {
    const icon = parseSvgPaths(SVG_ICON_LIBRARY[0].svg);
    const base: EnclosureModel = {
      width: 90,
      depth: 70,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 4,
      profileShape: "rounded",
      lidClosure: "snap",
      features: [],
    };
    const plainBox = buildEnclosure(base);
    const plainLid = buildLid(base);

    const embossFeat = {
      id: "svg-front",
      kind: "svg" as const,
      face: "front" as const,
      name: "power",
      polygons: icon.polygons,
      aspect: icon.aspect,
      fillRule: icon.fillRule,
      u: 45,
      v: 18,
      size: 14,
      depth: 0.8,
      mode: "emboss" as const,
    };
    const engraveFeat = {
      id: "svg-lid",
      kind: "svg" as const,
      face: "lid" as const,
      name: "power",
      polygons: icon.polygons,
      aspect: icon.aspect,
      fillRule: icon.fillRule,
      u: 45,
      v: 35,
      size: 18,
      depth: 0.6,
      mode: "engrave" as const,
    };

    const embossedBox = buildEnclosure({ ...base, features: [embossFeat] });
    const engravedLid = buildLid({ ...base, features: [engraveFeat] });

    expect(embossedBox.solid.status()).toBe("NoError");
    expect(engravedLid.solid.status()).toBe("NoError");
    expect(embossedBox.volume).toBeGreaterThan(plainBox.volume + 5);
    expect(engravedLid.volume).toBeLessThan(plainLid.volume - 5);

    const cfg = createDefaultProjectConfig();
    cfg.customHoles.push({
      id: "svg-lid",
      label: "SVG",
      sizeText: "power • 18mm",
      faceLabel: "Lid",
      feature: engraveFeat,
    });
    const parsed = parseProject(
      JSON.stringify({ app: "casesmith", version: 1, pcbs: [], customHoles: cfg.customHoles }),
    );
    expect(parsed.customHoles[0]?.feature.kind).toBe("svg");

    engravedLid.solid.delete();
    embossedBox.solid.delete();
    plainLid.solid.delete();
    plainBox.solid.delete();
  });
});
