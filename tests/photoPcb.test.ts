import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import {
  buildPcbFromPhoto,
  imagePointToCropUV,
  nextUniqueId,
  normalizeCrop,
  unrotateHolePoint,
} from "../src/cad/importers/photoPcb";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { buildEnclosureConfig, rotatePcbSpec90 } from "../src/cad/pcb/pcbLayout";

let manifoldApi: ManifoldToplevel;

describe("Calibrated Photo Breakout Import", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);
  it("converts an AHT20 photo (10.5x15.2 mm) + M3 hole click into a PcbSpec with a properly placed standoff", () => {
    const crop = normalizeCrop(0.05, 0.02, 0.72, 0.88);
    expect(crop.x).toBeCloseTo(0.05, 5);
    expect(crop.w).toBeCloseTo(0.67, 5);

    // Click outside crop -> null
    expect(imagePointToCropUV(0.9, 0.5, crop)).toBeNull();

    // Bottom-left click inside crop (u=0.2, v=0.72) -> PCB y = (1 - 0.72) * 15.2 ≈ 4.3 mm
    const uv = imagePointToCropUV(crop.x + 0.2 * crop.w, crop.y + 0.72 * crop.h, crop)!;
    expect(uv.u).toBeCloseTo(0.2, 4);
    expect(uv.v).toBeCloseTo(0.72, 4);

    const pcb = buildPcbFromPhoto({
      id: "aht20",
      name: "AHT20",
      width: 10.5,
      depth: 15.2,
      height: 4,
      holes: [{ u: uv.u, v: uv.v, diameter: 3.2 }],
      photoDataUrl: "data:image/jpeg;base64,/9j/test",
    });

    expect(pcb.width).toBe(10.5);
    expect(pcb.depth).toBe(15.2);
    expect(pcb.height).toBe(4);
    expect(pcb.holeInset).toBe(0);
    expect(pcb.photoDataUrl).toBe("data:image/jpeg;base64,/9j/test");
    expect(pcb.holes).toHaveLength(1);
    expect(pcb.holes![0]).toEqual({ x: 2.1, y: 4.3, diameter: 3.2 });

    // Generates exactly 1 standoff beneath the clicked hole
    const cfg = buildEnclosureConfig([pcb], "box", "col", "snap");
    const standoffs = cfg.model.features.filter((f) => f.kind === "standoff");
    expect(standoffs).toHaveLength(1);

    // 90° rotation preserves photoDataUrl and rotates the hole
    const rot = rotatePcbSpec90(pcb);
    expect(rot.photoDataUrl).toBe(pcb.photoDataUrl);
    expect(rot.width).toBe(15.2);
    expect(rot.depth).toBe(10.5);
    expect(rot.holes![0].x).toBeCloseTo(15.2 - 4.3, 1);
    expect(rot.holes![0].y).toBeCloseTo(2.1, 1);
  });

  it("rejects dimensions that are too small", () => {
    expect(() =>
      buildPcbFromPhoto({
        id: "bad",
        name: "Bad",
        width: 2,
        depth: 10,
        height: 4,
        holes: [],
        photoDataUrl: "",
      }),
    ).toThrow();
  });

  it("unrotates drilled 3D holes accurately for 0/90/180/270° (standoff <-> photo hole alignment)", () => {
    let pcb = buildPcbFromPhoto({
      id: "aht20",
      name: "AHT20",
      width: 10.5,
      depth: 15.2,
      height: 4,
      holes: [{ u: 0.2, v: 0.72, diameter: 3.4 }],
      photoDataUrl: "data:image/jpeg;base64,test",
    });
    const origHole = { ...pcb.holes![0] };
    expect(origHole.diameter).toBe(3.4);

    for (const deg of [0, 90, 180, 270]) {
      const h = pcb.holes![0];
      const local = unrotateHolePoint(h.x, h.y, 10.5, 15.2, deg);
      expect(local.x).toBeCloseTo(origHole.x, 1);
      expect(local.y).toBeCloseTo(origHole.y, 1);
      pcb = rotatePcbSpec90(pcb);
    }
  });

  it("always generates a collision-free unique ID after deletion/project reload", () => {
    const existing = ["eda_1", "photo_3", "photo_4"];
    const r1 = nextUniqueId("photo", existing, 2);
    expect(r1.id).toBe("photo_5");
    expect(r1.nextSeq).toBe(5);
    const r2 = nextUniqueId("photo", [...existing, r1.id], r1.nextSeq);
    expect(r2.id).toBe("photo_6");
  });

  it("auto-generates 4 L-shaped corner cradles (pcbCradles) for a holeless breakout", () => {
    const holeless = buildPcbFromPhoto({
      id: "tp4056",
      name: "TP4056",
      width: 26,
      depth: 17,
      height: 5,
      holes: [],
      photoDataUrl: "data:image/jpeg;base64,test",
    });
    const cfg = buildEnclosureConfig([holeless], "box", "col", "snap");
    expect(cfg.model.features.filter((f) => f.kind === "standoff")).toHaveLength(0);
    expect(cfg.model.pcbCradles).toHaveLength(1);

    const withoutCradle = buildEnclosure({ ...cfg.model, pcbCradles: undefined });
    const withCradle = buildEnclosure(cfg.model);
    expect(withCradle.volume).toBeGreaterThan(withoutCradle.volume + 100);

    // The PCB interior (above its bottom face z=7) remains completely clear (no cradle intrusion)
    const pl = cfg.placements[0];
    const rawProbe = manifoldApi.Manifold.cube([pl.width - 0.2, pl.depth - 0.2, 1.4], true);
    const pcbProbe = rawProbe.translate([pl.x + pl.width / 2, pl.y + pl.depth / 2, (pl.z ?? 7) + 0.1 + 0.7]);
    rawProbe.delete();
    const hit = withCradle.solid.intersect(pcbProbe);
    expect(hit.volume()).toBeLessThan(0.01);

    hit.delete();
    pcbProbe.delete();
    withoutCradle.solid.delete();
    withCradle.solid.delete();
  });
});
