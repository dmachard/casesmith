import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildHingePinExport, buildLid } from "../../src/cad/enclosure/enclosureLid";
import { getHingeMetrics, getHingePositions } from "../../src/cad/enclosure/hingeMetrics";
import { setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { type EnclosureModel } from "../../src/cad/enclosure/enclosureTypes";
import { createDefaultProjectConfig, serializeProjectConfig } from "../../src/cad/project/project";
import { patchBoxConfig, ProjectStore } from "../../src/cad/project/projectStore";
import { parseProject } from "../../src/cad/project/projectCodec";

let manifoldApi: ManifoldToplevel;

function baseClipModel(overrides: Partial<EnclosureModel> = {}): EnclosureModel {
  return {
    width: 90,
    depth: 60,
    height: 30,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    lidThickness: 2.4,
    cornerRadius: 4,
    profileShape: "rounded",
    lidClosure: "hinge",
    hingeStyle: "clip",
    hingeCount: 2,
    hingeLatch: false,
    features: [],
    ...overrides,
  };
}

function openHingeLid(lid: ReturnType<typeof buildLid>["solid"], model: EnclosureModel, angleDeg: number) {
  const { yOffset, pivotZ } = getHingeMetrics(model);
  const lidT = model.lidThickness ?? 2.4;
  const py = model.depth + yOffset;
  const pz = model.height + pivotZ;
  const closed = lid.rotate([180, 0, 0]).translate([0, model.depth, model.height + lidT]);
  const toOrigin = closed.translate([0, -py, -pz]);
  const rotated = toOrigin.rotate([-angleDeg, 0, 0]);
  const opened = rotated.translate([0, py, pz]);
  closed.delete();
  toOrigin.delete();
  rotated.delete();
  return opened;
}

describe("C-clip snap-bar hinge (hingeStyle: 'clip') and front snap-latch (hingeLatch)", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("builds C-clip box cradle and lid integral bar with zero collision closed (0°) and open (90°)", () => {
    const model = baseClipModel({ hingeCount: 2 });
    const box = buildEnclosure(model);
    const lid = buildLid(model);
    const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
    const open90 = openHingeLid(lid.solid, model, 90);
    const hitClosed = box.solid.intersect(closedLid);
    const hit90 = box.solid.intersect(open90);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(lid.solid.status()).toBe("NoError");
      expect(hitClosed.volume()).toBeLessThan(0.01);
      expect(hit90.volume()).toBeLessThan(0.01);
      expect(buildHingePinExport(model)).toBeNull();
    } finally {
      hit90.delete();
      hitClosed.delete();
      open90.delete();
      closedLid.delete();
      lid.solid.delete();
      box.solid.delete();
    }
  });

  it("leaves an open outward (+Y) snap slot along the box C-cradle bore", () => {
    const model = baseClipModel({ hingeCount: 1 });
    const { yOffset, pivotZ, barrelR } = getHingeMetrics(model);
    const box = buildEnclosure(model);
    const [{ cx, barrelSpan }] = getHingePositions(model);
    // Thin probe passing through the +Y mouth of the C-cradle must hit empty air
    const probe = manifoldApi.Manifold.cube([barrelSpan - 2, barrelR, 0.8], true).translate([
      cx,
      model.depth + yOffset + barrelR * 0.65,
      model.height + pivotZ,
    ]);
    const hit = box.solid.intersect(probe);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(hit.volume()).toBeLessThan(0.01);
    } finally {
      hit.delete();
      probe.delete();
      box.solid.delete();
    }
  });

  it("builds front snap-latch (hingeLatch: true) with zero collision closed (0°) and open (90°)", () => {
    for (const style of ["snap", "pin", "clip"] as const) {
      const model = baseClipModel({ hingeStyle: style, hingeLatch: true, hingeCount: 2 });
      const box = buildEnclosure(model);
      const lid = buildLid(model);
      const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
      const open90 = openHingeLid(lid.solid, model, 90);
      const hitClosed = box.solid.intersect(closedLid);
      const hit90 = box.solid.intersect(open90);
      try {
        expect(box.solid.status()).toBe("NoError");
        expect(lid.solid.status()).toBe("NoError");
        expect(hitClosed.volume()).toBeLessThan(0.01);
        expect(hit90.volume()).toBeLessThan(0.01);
        // Verify the tab latch has a closed solid bottom crossbar below the catch window
        const { latchTopOffsetZ, latchCatchH, latchCatchD, latchTabT, latchCatchW } = getHingeMetrics(model);
        const crossBarZ = model.height - (latchTopOffsetZ + latchCatchH + latchCatchD + 1.4);
        const barProbe = manifoldApi.Manifold.cube([latchCatchW - 1, latchTabT, 1.0], true).translate([
          model.width / 2,
          -(0.35 + latchTabT / 2),
          crossBarZ,
        ]);
        const hitBar = closedLid.intersect(barProbe);
        try {
          expect(hitBar.volume()).toBeGreaterThan(5);
        } finally {
          hitBar.delete();
          barProbe.delete();
        }
      } finally {
        hit90.delete();
        hitClosed.delete();
        open90.delete();
        closedLid.delete();
        lid.solid.delete();
        box.solid.delete();
      }
    }
  });

  it("supports undo/redo and JSON round-trip for hingeStyle: 'clip' and hingeLatch", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Enable hinge", { lidStyle: "hinge" }));
    store.dispatch(patchBoxConfig("Clip hinge + latch", { hingeStyle: "clip", hingeLatch: true }));

    expect(store.getSnapshot().hingeStyle).toBe("clip");
    expect(store.getSnapshot().hingeLatch).toBe(true);

    const json = serializeProjectConfig(store.getSnapshot());
    const parsed = parseProject(json);
    expect(parsed.hingeStyle).toBe("clip");
    expect(parsed.hingeLatch).toBe(true);

    store.undo();
    expect(store.getSnapshot().hingeStyle).toBe("snap");
    expect(store.getSnapshot().hingeLatch).toBe(false);

    store.redo();
    expect(store.getSnapshot().hingeStyle).toBe("clip");
    expect(store.getSnapshot().hingeLatch).toBe(true);
  });

  it("builds pocket + tongue front latch (hingeLatchStyle: 'pocket') with hollow box socket and zero collision", () => {
    for (const style of ["snap", "pin", "clip"] as const) {
      const model = baseClipModel({
        hingeStyle: style,
        hingeLatch: true,
        hingeLatchStyle: "pocket",
        hingeCount: 2,
      });
      const box = buildEnclosure(model);
      const lid = buildLid(model);
      const closedLid = lid.solid.rotate([180, 0, 0]).translate([0, model.depth, model.height + 2.4]);
      const open90 = openHingeLid(lid.solid, model, 90);
      const hitClosed = box.solid.intersect(closedLid);
      const hit90 = box.solid.intersect(open90);
      // Verify the box pocket actually has a hollow cavity on top
      const { latchPocketW, latchPocketD, latchTopOffsetZ } = getHingeMetrics(model);
      const probe = manifoldApi.Manifold.cube([latchPocketW - 4.0, latchPocketD - 2.4, 2.5], true).translate([
        model.width / 2,
        -(latchPocketD - 1.6) / 2 - 0.1,
        model.height - latchTopOffsetZ - 1.5,
      ]);
      const hitProbe = box.solid.intersect(probe);
      try {
        expect(box.solid.status()).toBe("NoError");
        expect(lid.solid.status()).toBe("NoError");
        // Ensure lid latch tongue is solidly attached (no floating disconnected island)
        const lidParts = lid.solid.decompose();
        try {
          expect(lidParts.length).toBe(1);
        } finally {
          for (const p of lidParts) p.delete();
        }
        expect(hitClosed.volume()).toBeLessThan(0.01);
        expect(hit90.volume()).toBeLessThan(0.01);
        expect(hitProbe.volume()).toBeLessThan(0.01);
      } finally {
        hitProbe.delete();
        probe.delete();
        hit90.delete();
        hitClosed.delete();
        open90.delete();
        closedLid.delete();
        lid.solid.delete();
        box.solid.delete();
      }
    }
  });

  it("supports undo/redo and JSON round-trip for hingeLatchStyle", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Enable hinge latch", { lidStyle: "hinge", hingeLatch: true }));
    store.dispatch(patchBoxConfig("Pocket latch style", { hingeLatchStyle: "pocket" }));

    expect(store.getSnapshot().hingeLatchStyle).toBe("pocket");
    const json = serializeProjectConfig(store.getSnapshot());
    const parsed = parseProject(json);
    expect(parsed.hingeLatchStyle).toBe("pocket");

    store.undo();
    expect(store.getSnapshot().hingeLatchStyle).toBe("tab");

    store.redo();
    expect(store.getSnapshot().hingeLatchStyle).toBe("pocket");
  });

  it("supports hingeLatchEdge ('square' | 'rounded' | 'chamfer') with undo/redo and valid geometry", () => {
    const store = new ProjectStore(createDefaultProjectConfig());
    store.dispatch(patchBoxConfig("Enable hinge latch", { lidStyle: "hinge", hingeLatch: true }));
    expect(store.getSnapshot().hingeLatchEdge).toBe("rounded");

    store.dispatch(patchBoxConfig("Chamfer latch edges", { hingeLatchEdge: "chamfer" }));
    expect(store.getSnapshot().hingeLatchEdge).toBe("chamfer");

    const json = serializeProjectConfig(store.getSnapshot());
    expect(parseProject(json).hingeLatchEdge).toBe("chamfer");

    store.undo();
    expect(store.getSnapshot().hingeLatchEdge).toBe("rounded");
    store.redo();
    expect(store.getSnapshot().hingeLatchEdge).toBe("chamfer");

    for (const edge of ["square", "rounded", "chamfer"] as const) {
      const lid = buildLid(baseClipModel({ hingeLatch: true, hingeLatchStyle: "tab", hingeLatchEdge: edge }));
      const parts = lid.solid.decompose();
      try {
        expect(lid.solid.status()).toBe("NoError");
        expect(parts.length).toBe(1);
      } finally {
        for (const p of parts) p.delete();
        lid.solid.delete();
      }
    }
  });

  it("never leaves a floating front latch catch when handleStyle is 'frontNotch'", () => {
    const model = baseClipModel({
      hingeLatch: true,
      hingeLatchStyle: "tab",
      handles: true,
      handleStyle: "frontNotch",
    });
    const box = buildEnclosure(model);
    const parts = box.solid.decompose();
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(parts.length).toBe(1);
    } finally {
      for (const p of parts) p.delete();
      box.solid.delete();
    }
  });
});
