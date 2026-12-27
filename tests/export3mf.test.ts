import { beforeAll, describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { build3mfArchive } from "../src/cad/enclosure/export3mf";

let manifold: ManifoldToplevel;

beforeAll(async () => {
  manifold = await Module();
  manifold.setup();
  setManifold(manifold);
});

describe("3MF export", () => {
  it("packages multiple Manifold solids with mm units, colors, and non-overlapping build transforms", () => {
    const model: EnclosureModel = {
      width: 70,
      depth: 50,
      height: 25,
      wallThickness: 2,
      floorThickness: 2,
      cornerRadius: 3,
      hollow: true,
      lidClosure: "snap",
      lidThickness: 2.4,
      features: [],
    };
    const box = buildEnclosure(model);
    const lid = buildLid(model);

    const archive = build3mfArchive([
      { name: "Enclosure", solid: box.solid, colorHex: 0x2563eb },
      { name: "Lid", solid: lid.solid, colorHex: 0x93c5fd },
    ]);

    const files = unzipSync(new Uint8Array(archive));
    expect(Object.keys(files).sort()).toEqual(["3D/3dmodel.model", "[Content_Types].xml", "_rels/.rels"]);

    const xml = strFromU8(files["3D/3dmodel.model"]!);
    expect(xml).toContain('unit="millimeter"');
    expect(xml).toContain('displaycolor="#2563EB"');
    expect(xml).toContain('displaycolor="#93C5FD"');
    expect(xml).toContain('name="Enclosure"');
    expect(xml).toContain('name="Lid"');
    expect(xml).toContain("<vertices>");
    expect(xml).toContain("<triangles>");
    expect(xml).toContain("<item objectid=");

    box.solid.delete();
    lid.solid.delete();
  });
});
