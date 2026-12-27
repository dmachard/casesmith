import { beforeAll, describe, expect, it } from "vitest";
import Module, { type Manifold, type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { hasLid } from "../src/cad/enclosure/enclosureMetrics";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import type {
  DividerDirection,
  EnclosureModel,
  LidClosure,
  ProfileShape,
  WallPattern,
} from "../src/cad/enclosure/enclosureTypes";
import { getAllowedLids } from "../src/cad/project/project";

let manifoldApi: ManifoldToplevel;

interface MatrixCase {
  label: string;
  model: EnclosureModel;
}

const SHAPES: readonly ProfileShape[] = ["rounded", "cylinder", "octagon"];

const WALL_PATTERNS: readonly (WallPattern | undefined)[] = [
  undefined,
  "flutes",
  "rings",
  "chevron",
  "diamond",
  "geo",
  "dots",
  "hex",
  "waves",
  "triangles",
  "grid",
  "weave",
  "scales",
  "voronoi",
];

const DIVIDER_CONFIGS: readonly {
  name: string;
  dividers: boolean;
  dividerDir?: DividerDirection;
  dividerCount?: number;
  dividerThickness?: number;
}[] = [
  { name: "none", dividers: false },
  { name: "v2", dividers: true, dividerDir: "vertical", dividerCount: 2, dividerThickness: 1.4 },
  { name: "h2", dividers: true, dividerDir: "horizontal", dividerCount: 2, dividerThickness: 1.4 },
  { name: "both2", dividers: true, dividerDir: "both", dividerCount: 2, dividerThickness: 1.4 },
];

const EXTREMES: readonly {
  name: string;
  width: number;
  depth: number;
  height: number;
  wallThickness: number;
  floorThickness: number;
  lidThickness: number;
  cornerRadius: number;
}[] = [
  {
    name: "nominal",
    width: 80,
    depth: 60,
    height: 32,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 5,
  },
  {
    name: "compact",
    width: 34,
    depth: 34,
    height: 20,
    wallThickness: 1.5,
    floorThickness: 1.5,
    lidThickness: 2.0,
    cornerRadius: 3,
  },
  {
    name: "tall-thin",
    width: 46,
    depth: 46,
    height: 84,
    wallThickness: 1.5,
    floorThickness: 1.5,
    lidThickness: 2.0,
    cornerRadius: 4,
  },
  {
    name: "wide-shallow",
    width: 140,
    depth: 96,
    height: 22,
    wallThickness: 2.8,
    floorThickness: 2.4,
    lidThickness: 2.8,
    cornerRadius: 8,
  },
];

function allowedLidsForShape(shape: ProfileShape): LidClosure[] {
  return getAllowedLids(shape === "cylinder" ? "round" : "box");
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function safeDelete(...solids: Array<Manifold | null | undefined>): void {
  for (const s of solids) {
    if (s) s.delete();
  }
}

function buildMatrixCases(): MatrixCase[] {
  const cases: MatrixCase[] = [];
  let idx = 0;

  // 1. Every valid shape × lidClosure pair, rotating patterns, dividers, extremes
  for (const shape of SHAPES) {
    for (const lid of allowedLidsForShape(shape)) {
      const pattern = WALL_PATTERNS[idx % WALL_PATTERNS.length];
      const div = DIVIDER_CONFIGS[idx % DIVIDER_CONFIGS.length];
      const ext = EXTREMES[idx % EXTREMES.length];
      cases.push({
        label: `pair[${idx}]: ${shape} × ${lid} × ${pattern ?? "plain"} × ${div.name} × ${ext.name}`,
        model: {
          width: ext.width,
          depth: ext.depth,
          height: ext.height,
          wallThickness: ext.wallThickness,
          floorThickness: ext.floorThickness,
          lidThickness: ext.lidThickness,
          cornerRadius: shape === "cylinder" ? 0 : ext.cornerRadius,
          profileShape: shape,
          hollow: true,
          lidClosure: lid,
          wallPattern: pattern,
          dividers: div.dividers,
          dividerDir: div.dividerDir,
          dividerCount: div.dividerCount,
          dividerThickness: div.dividerThickness,
          features: [],
        },
      });
      idx++;
    }
  }

  // 2. Every wallPattern covered explicitly
  for (let pIdx = 0; pIdx < WALL_PATTERNS.length; pIdx++) {
    const pattern = WALL_PATTERNS[pIdx];
    const shape = SHAPES[pIdx % SHAPES.length];
    const lids = allowedLidsForShape(shape);
    const lid = lids[pIdx % lids.length];
    const div = DIVIDER_CONFIGS[pIdx % DIVIDER_CONFIGS.length];
    const ext = EXTREMES[pIdx % EXTREMES.length];
    cases.push({
      label: `pattern[${pIdx}]: ${shape} × ${lid} × ${pattern ?? "plain"} × ${div.name} × ${ext.name}`,
      model: {
        width: ext.width,
        depth: ext.depth,
        height: ext.height,
        wallThickness: ext.wallThickness,
        floorThickness: ext.floorThickness,
        lidThickness: ext.lidThickness,
        cornerRadius: shape === "cylinder" ? 0 : ext.cornerRadius,
        profileShape: shape,
        hollow: true,
        lidClosure: lid,
        wallPattern: pattern,
        dividers: div.dividers,
        dividerDir: div.dividerDir,
        dividerCount: div.dividerCount,
        dividerThickness: div.dividerThickness,
        features: [],
      },
    });
  }

  // 3. Seeded fuzz cases (reproducible)
  const rand = makePrng(0xca5e5174);
  for (let f = 0; f < 16; f++) {
    const shape = SHAPES[Math.floor(rand() * SHAPES.length)];
    const lids = allowedLidsForShape(shape);
    const lid = lids[Math.floor(rand() * lids.length)];
    const pattern = WALL_PATTERNS[Math.floor(rand() * WALL_PATTERNS.length)];
    const div = DIVIDER_CONFIGS[Math.floor(rand() * DIVIDER_CONFIGS.length)];
    const width = Math.round(36 + rand() * 100);
    const depth = shape === "cylinder" ? width : Math.round(36 + rand() * 80);
    const height = Math.round(20 + rand() * 60);
    const wallThickness = Number((1.5 + rand() * 1.5).toFixed(1));
    const floorThickness = Number((1.5 + rand() * 1.5).toFixed(1));
    const lidThickness = Number((1.8 + rand() * 1.2).toFixed(1));
    const cornerRadius = shape === "cylinder" ? 0 : Math.min(8, Math.round(2 + rand() * 6));
    cases.push({
      label: `fuzz[${f}]: ${shape} × ${lid} × ${pattern ?? "plain"} × ${div.name} (${width}x${depth}x${height})`,
      model: {
        width,
        depth,
        height,
        wallThickness,
        floorThickness,
        lidThickness,
        cornerRadius,
        profileShape: shape,
        hollow: true,
        lidClosure: lid,
        wallPattern: pattern,
        dividers: div.dividers,
        dividerDir: div.dividerDir,
        dividerCount: div.dividerCount,
        dividerThickness: div.dividerThickness,
        features: [],
      },
    });
  }

  return cases;
}

const MATRIX_CASES = buildMatrixCases();

describe("Enclosure combinatorial & fuzz matrix", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it.each(MATRIX_CASES)(
    "$label",
    ({ model }) => {
      const box = buildEnclosure(model);
      let lidRes: ReturnType<typeof buildLid> | null = null;
      let flipped: Manifold | null = null;
      let closed: Manifold | null = null;
      let colClosed: Manifold | null = null;
      let openPose: Manifold | null = null;
      let colOpen: Manifold | null = null;

      try {
        // 1. Manifold validity & positive volume
        expect(box.solid.status()).toBe("NoError");
        expect(box.solid.isEmpty()).toBe(false);
        expect(box.volume).toBeGreaterThan(0);

        // 2. Bounding box within expected envelope (accounting for intentional hinge/swivel protrusions)
        const bb = box.solid.boundingBox();
        const tol = 0.25;
        const lidT = model.lidThickness ?? 2.4;
        const hingeYExtra = model.lidClosure === "hinge" ? 6.0 : 0;
        const zExtra = model.lidClosure === "swivel" ? 2.5 : model.lidClosure === "hinge" ? lidT + 2.0 : 0.6;
        expect(bb.min[0]).toBeGreaterThanOrEqual(-tol);
        expect(bb.max[0]).toBeLessThanOrEqual(model.width + tol);
        expect(bb.min[1]).toBeGreaterThanOrEqual(-tol);
        expect(bb.max[1]).toBeLessThanOrEqual(model.depth + hingeYExtra + tol);
        expect(bb.min[2]).toBeGreaterThanOrEqual(-tol);
        expect(bb.max[2]).toBeLessThanOrEqual(model.height + zExtra + tol);

        if (hasLid(model)) {
          lidRes = buildLid(model);
          expect(lidRes.solid.status()).toBe("NoError");
          expect(lidRes.solid.isEmpty()).toBe(false);
          expect(lidRes.volume).toBeGreaterThan(0);

          const lbb = lidRes.solid.boundingBox();
          const lidHingeYMin = model.lidClosure === "hinge" ? -6.0 : 0;
          const lidHingeYMax = model.lidClosure === "hinge" ? model.depth + 3.2 : model.depth;
          const lidMaxZ = model.lidClosure === "clamshell" ? model.height : lidT + 14.0;
          expect(lbb.min[0]).toBeGreaterThanOrEqual(-tol);
          expect(lbb.max[0]).toBeLessThanOrEqual(model.width + tol);
          expect(lbb.min[1]).toBeGreaterThanOrEqual(lidHingeYMin - tol);
          expect(lbb.max[1]).toBeLessThanOrEqual(lidHingeYMax + tol);
          expect(lbb.min[2]).toBeGreaterThanOrEqual(-tol);
          expect(lbb.max[2]).toBeLessThanOrEqual(lidMaxZ + tol);

          // 3. Zero collision in closed pose
          flipped = lidRes.solid.rotate([180, 0, 0]);
          closed = flipped.translate([0, model.depth, model.height + lidT]);
          colClosed = box.solid.intersect(closed);
          expect(colClosed.volume()).toBeLessThan(0.01);

          // 3b. Zero collision in open pose for articulated / sliding lids
          if (model.lidClosure === "hinge") {
            const pivotY = model.depth + 2.8;
            const pivotZ = model.height + lidT / 2;
            openPose = closed.translate([0, -pivotY, -pivotZ]).rotate([90, 0, 0]).translate([0, pivotY, pivotZ]);
            colOpen = box.solid.intersect(openPose);
            expect(colOpen.volume()).toBeLessThan(0.01);
          } else if (model.lidClosure === "swivel") {
            const px = 4.9;
            const py = model.depth - 4.9;
            openPose = closed.translate([-px, -py, 0]).rotate([0, 0, -45]).translate([px, py, 0]);
            colOpen = box.solid.intersect(openPose);
            expect(colOpen.volume()).toBeLessThan(0.01);
          } else if (model.lidClosure === "slide") {
            const slideDist = Math.min(model.width, model.depth) * 0.4;
            const dx = model.width >= model.depth ? slideDist : 0;
            const dy = model.width >= model.depth ? 0 : slideDist;
            openPose = closed.translate([dx, dy, 0]);
            colOpen = box.solid.intersect(openPose);
            expect(colOpen.volume()).toBeLessThan(0.01);
          }
        }
      } finally {
        safeDelete(colOpen, openPose, colClosed, closed, flipped, lidRes?.solid, box.solid);
      }
    },
    30_000,
  );
});
