import { describe, it, expect, beforeAll, vi } from "vitest";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { manifoldToBinaryStl, manifoldToMeshData, setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { textFeatureFromSurfaceHit } from "../src/cad/enclosure/enclosureMetrics";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";
import { buildEnclosureConfig, type PcbSpec } from "../src/cad/pcb/pcbLayout";

describe("Manifold 3D Engine (parity & performance)", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  }, 30_000);

  it("builds an exact hollow 80x50x25 mm enclosure (19592 mm³) + valid binary STL", () => {
    const model: EnclosureModel = {
      width: 80,
      depth: 50,
      height: 25,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      features: [],
    };
    const res = buildEnclosure(model);
    expect(res.volume).toBeCloseTo(19592, 0);

    const getMeshSpy = vi.spyOn(res.solid, "getMesh");
    const mesh = manifoldToMeshData(res.solid);
    expect(getMeshSpy).toHaveBeenCalledTimes(1);
    const triCount = mesh.vertices.length / 9;
    expect(triCount).toBeGreaterThan(10);
    expect(mesh.normals.length).toBe(mesh.vertices.length);

    getMeshSpy.mockClear();
    const stl = manifoldToBinaryStl(res.solid);
    expect(getMeshSpy).toHaveBeenCalledTimes(1);
    expect(stl.byteLength).toBe(84 + triCount * 50);
    res.solid.delete();
  });

  it("in sliding mode, the lid slides with zero 3D collision and engraves multiline text quickly", () => {
    const pcbs: PcbSpec[] = [
      {
        id: "pwr",
        name: "Power",
        width: 90,
        depth: 40,
        height: 19,
        holeInset: 0,
        holes: [
          { x: 4, y: 4, diameter: 3 },
          { x: 86, y: 4, diameter: 3 },
          { x: 4, y: 36, diameter: 3 },
          { x: 86, y: 36, diameter: 3 },
        ],
        ports: [
          { wall: "left", pos: 10, label: "USB", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" },
          { wall: "front", pos: 20, label: "JST", width: 9, height: 6, centerAbovePcb: 2.5, shape: "rect" },
        ],
      },
      {
        id: "esp",
        name: "ESP",
        width: 54,
        depth: 35,
        height: 12,
        holeInset: 0,
        holes: [
          { x: 3, y: 3, diameter: 3 },
          { x: 51, y: 3, diameter: 3 },
        ],
        ports: [{ wall: "back", pos: 20, label: "USB", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot" }],
      },
      { id: "sgp", name: "SGP30", width: 12, depth: 15, height: 4, holeInset: 0, holes: [] },
    ];
    const cfg = buildEnclosureConfig(pcbs, "box", "col", "slide");
    const m: EnclosureModel = { ...cfg.model, ventilation: "both" };
    const tWall = textFeatureFromSurfaceHit({
      id: "t1",
      text: "USB\nCHARGE",
      fontSize: 5,
      hit: { x: 45, y: 0, z: 16, nx: 0, ny: -1, nz: 0, onLid: false },
      model: m,
      rotation: 0,
      align: "center",
    }).feature;
    const tLid = textFeatureFromSurfaceHit({
      id: "t2",
      text: "STATION\nMETEO V2",
      fontSize: 6,
      hit: { x: 48, y: 42, z: m.height, nx: 0, ny: 0, nz: 1, onLid: true },
      model: m,
      rotation: 0,
      align: "center",
    }).feature;

    const mWithText: EnclosureModel = { ...m, features: [...m.features, tWall, tLid] };
    const plainBox = buildEnclosure(mWithText, { skipText: true });
    const plainLid = buildLid(mWithText, undefined, { skipText: true });
    const t0 = performance.now();
    const box = buildEnclosure(mWithText);
    const lid = buildLid(mWithText);
    const elapsedMs = performance.now() - t0;

    // Multiline text is actually engraved in 3D (reduced volume)
    expect(box.volume).toBeLessThan(plainBox.volume - 1);
    expect(lid.volume).toBeLessThan(plainLid.volume - 1);
    // Keep the full-text geometry build within a reasonable CI runtime budget.
    expect(elapsedMs).toBeLessThan(1_000);

    // 3D collision check for closed sliding lid: 0.00 mm³
    const grooveZ = m.height - 1.2 - 2.7;
    const closed = lid.solid.translate([0, 0, grooveZ + 0.15]);
    const inter = box.solid.intersect(closed);
    expect(inter.volume()).toBeLessThan(0.01);

    inter.delete();
    closed.delete();
    box.solid.delete();
    lid.solid.delete();
    plainBox.solid.delete();
    plainLid.solid.delete();
  });
});
