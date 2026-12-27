import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { hasLid } from "../src/cad/enclosure/enclosureMetrics";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import {
  buildLidScreenFramesPreview,
  buildScreenFramesExport,
  buildWallScreenFramesPreview,
} from "../src/cad/enclosure/screenClamp";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

let manifoldApi: ManifoldToplevel;

const SOAK_MODELS: readonly EnclosureModel[] = [
  {
    width: 68,
    depth: 68,
    height: 46,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 0,
    profileShape: "cylinder",
    hollow: true,
    lidClosure: "thread",
    wallFlutes: true,
    wallPattern: "diamond",
    lidFlutes: true,
    lidPattern: "rings",
    dividers: true,
    dividerDir: "both",
    dividerCount: 2,
    features: [],
  },
  {
    width: 80,
    depth: 60,
    height: 30,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 5,
    profileShape: "rounded",
    hollow: true,
    lidClosure: "hinge",
    wallFlutes: true,
    wallPattern: "voronoi",
    mountingTabs: true,
    features: [
      { id: "soak-port", kind: "wall-cutout", wall: "front", pos: 40, z: 14, width: 10, height: 4, shape: "slot" },
      { id: "soak-txt", kind: "text", face: "lid", text: "SOAK", u: 40, v: 30, fontSize: 6, depth: 0.6 },
    ],
  },
  {
    width: 76,
    depth: 58,
    height: 32,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 4,
    profileShape: "octagon",
    hollow: true,
    lidClosure: "snap",
    slopeAngleDeg: 18,
    wallFlutes: true,
    wallPattern: "hex",
    features: [
      { id: "soak-btn", kind: "lid-button", x: 20, y: 20, shape: "round", width: 5, height: 5, contactZ: 22 },
      { id: "soak-cut", kind: "lid-cutout", x: 50, y: 30, width: 14, height: 14, shape: "rect" },
    ],
  },
  {
    width: 80,
    depth: 56,
    height: 34,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 5,
    profileShape: "rounded",
    hollow: true,
    lidClosure: "clamshell",
    clamshellScrews: true,
    wallFlutes: true,
    wallPattern: "chevron",
    dividers: true,
    dividerDir: "vertical",
    dividerCount: 2,
    features: [],
  },
  {
    width: 84,
    depth: 84,
    height: 44,
    wallThickness: 2.4,
    floorThickness: 2.4,
    lidThickness: 2.4,
    cornerRadius: 0,
    profileShape: "cylinder",
    cylinderFlatSides: ["front", "right"],
    cylinderFlatDepth: 6,
    hollow: true,
    lidClosure: "snap",
    features: [
      {
        id: "soak-wall-screen",
        kind: "screen-clamp",
        face: "front",
        u: 42,
        v: 22,
        windowWidth: 24,
        windowHeight: 14,
        pcbWidth: 32,
        pcbHeight: 22,
        pcbThickness: 1.6,
        pocketDepth: 0.6,
        lipWidth: 2.5,
        screwCount: 4,
        screwSize: "M2.5",
      },
      {
        id: "soak-lid-screen",
        kind: "screen-clamp",
        face: "lid",
        u: 42,
        v: 42,
        windowWidth: 22,
        windowHeight: 12,
        pcbWidth: 30,
        pcbHeight: 20,
        pcbThickness: 1.6,
        pocketDepth: 0.6,
        lipWidth: 2.5,
        screwCount: 2,
        screwSize: "M2",
      },
      {
        id: "soak-sma",
        kind: "sma-bracket",
        face: "right",
        u: 42,
        v: 32,
        width: 13,
        depth: 13,
        thickness: 2.8,
        holeDiameter: 6.5,
        cableHoleDiameter: 4,
      },
    ],
  },
];

function runOnePass(): void {
  for (const model of SOAK_MODELS) {
    const box = buildEnclosure(model);
    try {
      expect(box.solid.status()).toBe("NoError");
      if (hasLid(model)) {
        const lid = buildLid(model);
        try {
          expect(lid.solid.status()).toBe("NoError");
        } finally {
          lid.solid.delete();
        }
      }
      for (const extra of [
        buildWallScreenFramesPreview(model),
        buildLidScreenFramesPreview(model),
        buildScreenFramesExport(model),
      ]) {
        if (!extra) continue;
        try {
          expect(extra.solid.status()).toBe("NoError");
        } finally {
          extra.solid.delete();
        }
      }
    } finally {
      box.solid.delete();
    }
  }
}

describe("Manifold WASM soak test", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("keeps WASM external memory bounded across 40 repeated heavy CSG cycles", () => {
    // Warm up Emscripten allocator & caches
    for (let i = 0; i < 4; i++) runOnePass();
    const afterWarmup = process.memoryUsage().external;

    for (let i = 0; i < 40; i++) runOnePass();
    const afterSoak = process.memoryUsage().external;

    const growthBytes = afterSoak - afterWarmup;
    // Emscripten linear memory grows in pages; no unbounded leak (< 16 MB across 160 heavy builds)
    expect(growthBytes).toBeLessThan(16 * 1024 * 1024);
  }, 30_000);
});
