import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { makeTextCutters } from "../src/cad/enclosure/faceCutters";
import {
  buildTtfTextPolygons,
  ensureTtfFontLoaded,
  isTtfFontLoaded,
  measureTextBox,
  measureTtfText,
  onTtfFontError,
  registerTtfFont,
  setTtfFontLoader,
} from "../src/cad/enclosure/ttfFont";
import { measureStrokeText } from "../src/cad/enclosure/strokeFont";
import { parseProject } from "../src/cad/project/projectCodec";

let manifold: ManifoldToplevel;

beforeAll(async () => {
  manifold = await Module();
  manifold.setup();
  setManifold(manifold);
});

describe("TrueType font support (opentype.js)", () => {
  it("parses TTF fonts, measures text, and builds valid Manifold text solids", async () => {
    const orbitronBuf = fs.readFileSync(path.resolve("public/fonts/orbitron.ttf"));
    const ab = orbitronBuf.buffer.slice(orbitronBuf.byteOffset, orbitronBuf.byteOffset + orbitronBuf.byteLength);
    await registerTtfFont("orbitron", ab);

    expect(isTtfFontLoaded("orbitron")).toBe(true);
    const dims = measureTtfText("Morgane", 10, "orbitron");
    expect(dims).not.toBeNull();
    expect(dims!.width).toBeGreaterThan(20);
    expect(dims!.height).toBeGreaterThan(5);

    const polys = buildTtfTextPolygons("Morgane", 10, "center", "orbitron");
    expect(polys).not.toBeNull();
    expect(polys!.length).toBeGreaterThan(0);

    const model: EnclosureModel = {
      width: 100,
      depth: 70,
      height: 30,
      wallThickness: 2,
      floorThickness: 2,
      hollow: true,
      lidClosure: "hinge",
      features: [],
    };
    const solids = makeTextCutters(
      {
        id: "t1",
        kind: "text",
        face: "lid",
        text: "Morgane",
        u: 50,
        v: 35,
        fontSize: 10,
        depth: 0.6,
        mode: "emboss",
        font: "orbitron",
      },
      model,
      { lidThickness: 2.4, mirrorLidY: true },
    );
    expect(solids.length).toBeGreaterThan(0);
    let totalVol = 0;
    for (const s of solids) {
      expect(s.status()).toBe("NoError");
      totalVol += s.volume();
      s.delete();
    }
    expect(totalVol).toBeGreaterThan(5);

    const pacificoBuf = fs.readFileSync(path.resolve("public/fonts/pacifico.ttf"));
    await registerTtfFont(
      "pacifico",
      pacificoBuf.buffer.slice(pacificoBuf.byteOffset, pacificoBuf.byteOffset + pacificoBuf.byteLength),
    );
    const scriptSolids = makeTextCutters(
      {
        id: "t2",
        kind: "text",
        face: "lid",
        text: "Morgane",
        u: 50,
        v: 35,
        fontSize: 10,
        depth: 0.6,
        mode: "emboss",
        font: "pacifico",
      },
      model,
      { lidThickness: 2.4, mirrorLidY: true },
    );
    expect(scriptSolids.length).toBeGreaterThan(0);
    for (const s of scriptSolids) {
      expect(s.status()).toBe("NoError");
      expect(s.volume()).toBeGreaterThan(1);
      s.delete();
    }
  });

  it("round-trips TTF font names through parseProject", async () => {
    const caveatBuf = fs.readFileSync(path.resolve("public/fonts/caveat.ttf"));
    await registerTtfFont(
      "caveat",
      caveatBuf.buffer.slice(caveatBuf.byteOffset, caveatBuf.byteOffset + caveatBuf.byteLength),
    );
    const caveatBox = measureTextBox("Morgane", 10, "caveat");
    const legacyBox = measureStrokeText("Morgane", 10);
    expect(caveatBox.width).toBeLessThan(legacyBox.width);

    const raw = JSON.stringify({
      app: "casesmith",
      version: 1,
      pcbs: [],
      customHoles: [
        {
          id: "t1",
          label: "TEXT",
          sizeText: "30×10",
          faceLabel: "Lid",
          feature: {
            id: "t1",
            kind: "text",
            face: "lid",
            text: "Test",
            u: 40,
            v: 30,
            fontSize: 8,
            depth: 0.6,
            mode: "emboss",
            font: "orbitron",
          },
        },
      ],
    });
    const parsed = parseProject(raw);
    expect(parsed.customHoles[0]?.feature).toMatchObject({ kind: "text", font: "orbitron" });
  });

  it("loads fonts via injected TtfFontLoader and stays pure without one", async () => {
    setTtfFontLoader(null);
    expect(await ensureTtfFontLoaded("inter")).toBe(false);
    expect(isTtfFontLoaded("inter")).toBe(false);

    const interBuf = fs.readFileSync(path.resolve("public/fonts/inter.ttf"));
    const ab = interBuf.buffer.slice(interBuf.byteOffset, interBuf.byteOffset + interBuf.byteLength);
    let calls = 0;
    const requestedFiles: string[] = [];
    setTtfFontLoader(async (_fontId, fileName) => {
      calls++;
      requestedFiles.push(fileName);
      return fileName === "inter.ttf" ? ab : null;
    });

    try {
      const [ok1, ok2] = await Promise.all([ensureTtfFontLoaded("inter"), ensureTtfFontLoaded("inter")]);
      expect(ok1).toBe(true);
      expect(ok2).toBe(true);
      expect(calls).toBe(1);
      expect(requestedFiles).toEqual(["inter.ttf"]);
      expect(isTtfFontLoaded("inter")).toBe(true);

      expect(await ensureTtfFontLoaded("jetbrains-mono")).toBe(false);
      expect(isTtfFontLoaded("jetbrains-mono")).toBe(false);
    } finally {
      setTtfFontLoader(null);
    }
  });

  it("notifies onTtfFontError when the font loader fails or returns null", async () => {
    const errors: [string, unknown][] = [];
    onTtfFontError((fontId, reason) => errors.push([fontId, reason]));
    setTtfFontLoader(async (fontId) => {
      if (fontId === "jetbrains-mono") throw new Error("network offline");
      return null;
    });
    try {
      expect(await ensureTtfFontLoaded("jetbrains-mono")).toBe(false);
      expect(await ensureTtfFontLoaded("allerta-stencil")).toBe(false);
      expect(errors).toHaveLength(2);
      expect(errors[0]?.[0]).toBe("jetbrains-mono");
      expect(errors[0]?.[1]).toBeInstanceOf(Error);
      expect(errors[1]?.[0]).toBe("allerta-stencil");
    } finally {
      onTtfFontError(null);
      setTtfFontLoader(null);
    }
  });
});
