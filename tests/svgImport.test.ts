import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { CadError } from "../src/cad/errors";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { setManifold, getApi } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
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

  it("engraves and embosses an SVG icon on a cylindrical wall (both curved and flat side)", () => {
    const icon = parseSvgPaths(SVG_ICON_LIBRARY[0].svg);
    const cyl: EnclosureModel = {
      width: 80,
      depth: 80,
      height: 36,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 40,
      profileShape: "cylinder",
      lidClosure: "snap",
      features: [],
    };
    const plainCyl = buildEnclosure(cyl);
    const engravedCyl = buildEnclosure({
      ...cyl,
      features: [
        {
          id: "svg-cyl-front",
          kind: "svg",
          face: "front",
          name: "power",
          polygons: icon.polygons,
          aspect: icon.aspect,
          fillRule: icon.fillRule,
          u: 24,
          v: 18,
          size: 12,
          depth: 0.6,
          mode: "engrave",
        },
      ],
    });
    expect(engravedCyl.solid.status()).toBe("NoError");
    expect(engravedCyl.volume).toBeLessThan(plainCyl.volume - 2);

    // Off-center icon on curved cylinder wall (u = 22, du = -18 mm) must engrave both left & right halves
    const rectSvg = parseSvgPaths(`<svg viewBox="0 0 20 10"><rect x="0" y="0" width="20" height="10"/></svg>`);
    const offCenterEngrave = buildEnclosure({
      ...cyl,
      features: [
        {
          id: "svg-cyl-offcenter",
          kind: "svg",
          face: "front",
          name: "bar",
          polygons: rectSvg.polygons,
          aspect: rectSvg.aspect,
          fillRule: rectSvg.fillRule,
          u: 22,
          v: 18,
          size: 16,
          depth: 0.6,
          mode: "engrave",
        },
      ],
    });
    expect(offCenterEngrave.solid.status()).toBe("NoError");
    // Volume removed for 16×8×0.6 mm rect should be close to ~76 mm³ (both sides cut, not clipped on one side)
    expect(plainCyl.volume - offCenterEngrave.volume).toBeGreaterThan(50);
    // Probe both left (x = 16) and right (x = 28) ends just inside the cylinder surface
    const { Manifold } = getApi();
    for (const px of [16, 28]) {
      const du = px - 40;
      const ySurf = 40 - Math.sqrt(40 * 40 - du * du);
      const probe = Manifold.cube([0.6, 0.3, 1], true).translate([px, ySurf + 0.15, 18]);
      const hit = offCenterEngrave.solid.intersect(probe);
      expect(hit.volume()).toBeLessThan(0.01);
      hit.delete();
      probe.delete();
    }
    offCenterEngrave.solid.delete();

    const flatCylModel: EnclosureModel = { ...cyl, cylinderFlatSides: ["front"], cylinderFlatDepth: 5 };
    const plainFlat = buildEnclosure(flatCylModel);
    const embossedFlat = buildEnclosure({
      ...flatCylModel,
      features: [
        {
          id: "svg-flat-front",
          kind: "svg",
          face: "front",
          name: "power",
          polygons: icon.polygons,
          aspect: icon.aspect,
          fillRule: icon.fillRule,
          u: 40,
          v: 18,
          size: 12,
          depth: 0.8,
          mode: "emboss",
        },
      ],
    });
    expect(embossedFlat.solid.status()).toBe("NoError");
    expect(embossedFlat.volume).toBeGreaterThan(plainFlat.volume + 5);

    embossedFlat.solid.delete();
    plainFlat.solid.delete();
    engravedCyl.solid.delete();
    plainCyl.solid.delete();
  });

  it("clips oversized wall SVG embosses so they never overhang past wall corners into thin air", () => {
    const icon = SVG_ICON_LIBRARY.find((i) => i.id === "star")!;
    const parsed = parseSvgPaths(icon.svg);
    const box = buildEnclosure({
      width: 30,
      depth: 30,
      height: 25,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      cornerRadius: 2,
      lidClosure: "open",
      features: [
        {
          id: "svg-oversized",
          kind: "svg",
          face: "left",
          name: "star",
          polygons: parsed.polygons,
          aspect: parsed.aspect,
          fillRule: parsed.fillRule,
          u: 5,
          v: 12,
          size: 80,
          depth: 1.5,
          mode: "emboss",
        },
      ],
    });
    expect(box.solid.status()).toBe("NoError");
    const bb = box.solid.boundingBox();
    expect(bb.min[1]).toBeGreaterThanOrEqual(0);
    expect(bb.max[1]).toBeLessThanOrEqual(30);
    expect(bb.min[2]).toBeGreaterThanOrEqual(0);
    expect(bb.max[2]).toBeLessThanOrEqual(25);
    box.solid.delete();
  });

  it("adds stencil bridges for SVG cutouts with inner islands so no floating pieces are produced", () => {
    const icon = SVG_ICON_LIBRARY.find((i) => i.id === "warning")!;
    const parsed = parseSvgPaths(icon.svg);
    const box = buildEnclosure({
      width: 40,
      depth: 40,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      cornerRadius: 2,
      lidClosure: "open",
      features: [
        {
          id: "svg-info-cutout",
          kind: "svg",
          face: "front",
          name: "info",
          polygons: parsed.polygons,
          aspect: parsed.aspect,
          fillRule: parsed.fillRule,
          u: 20,
          v: 15,
          size: 16,
          depth: 2,
          mode: "cutout",
        },
      ],
    });
    expect(box.solid.status()).toBe("NoError");
    const parts = box.solid.decompose();
    try {
      expect(parts).toHaveLength(1);
    } finally {
      for (const p of parts) p.delete();
      box.solid.delete();
    }
  });

  it("applies nested <g> and shape transform attributes (including negative-Y matrix flips)", () => {
    // Mirrors PDF-to-Inkscape exports (e.g. LoRa Alliance logo):
    // - A group translates the whole graphic
    // - An upright stem/cap shape is authored in Y-up space and flipped with scaleY < 0
    // - A second shape is positioned far to the right via translateX
    const svg = `<svg viewBox="0 0 100 40" xmlns="http://www.w3.org/2000/svg">
      <g transform="translate(-10, -20)">
        <path
          id="cap"
          d="M 0,0 L 10,0 L 10,10 L 0,10 Z M 0,10 L 5,20 L 10,10 Z"
          transform="matrix(2, 0, 0, -2, 10, 60)"
        />
        <rect
          id="right"
          x="0" y="0" width="10" height="10"
          transform="translate(90, 40) scale(2, 2)"
        />
      </g>
    </svg>`;
    const res = parseSvgPaths(svg);
    expect(res.polygons.length).toBeGreaterThanOrEqual(3);

    // Overall width spans [0..100], height spans [0..40] => aspect ~ 2.5
    expect(res.aspect).toBeCloseTo(2.5, 2);

    // The triangle cap (apex at local y=20) after matrix(2,0,0,-2,10,60) has SVG y = 60 - 40 = 20 (top!)
    // Since parseSvgPaths outputs math Y-up (top = positive y), the apex must sit at the TOP (+y), not bottom.
    const capPoly = res.polygons.find((poly) => poly.length === 3);
    expect(capPoly).toBeDefined();
    const ys = capPoly!.map((p) => p[1]);
    // Apex is the single vertex with max y, base has two vertices at lower y
    const maxY = Math.max(...ys);
    const minY = Math.min(...ys);
    const apexCount = ys.filter((y) => Math.abs(y - maxY) < 1e-3).length;
    expect(apexCount).toBe(1);
    expect(maxY).toBeGreaterThan(minY);
  });

  it("rejects oversized SVG inputs, excessive <g> nesting, and excessive vertex counts with CadError", () => {
    const huge = `<svg viewBox="0 0 10 10">${" ".repeat(5 * 1024 * 1024 + 1)}</svg>`;
    expect(() => parseSvgPaths(huge)).toThrow(/too large/i);

    const deepOpen = "<g>".repeat(80);
    const deepClose = "</g>".repeat(80);
    expect(() => parseSvgPaths(`<svg>${deepOpen}<rect width="10" height="10"/>${deepClose}</svg>`)).toThrow(/nest/i);

    // 1,200 circles * 24 vertices = 28,800 points (> 25,000 cap)
    const manyCircles = `<circle cx="5" cy="5" r="4"/>`.repeat(1200);
    expect(() => parseSvgPaths(`<svg>${manyCircles}</svg>`)).toThrow(/complex|point/i);
  });
});
