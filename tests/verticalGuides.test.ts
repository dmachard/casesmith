import { beforeAll, describe, expect, it } from "vitest";
import Module from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import type { EnclosureFeature, EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

type Guide = NonNullable<EnclosureModel["verticalGuides"]>[number];

const usbLeft: EnclosureFeature = {
  id: "usb_left",
  kind: "wall-cutout",
  wall: "left",
  pos: 12,
  z: 20,
  width: 5.2,
  height: 11.5,
  shape: "slot",
};
const usbFront: EnclosureFeature = { ...usbLeft, id: "usb_front", wall: "front", pos: 30 };

function model(overrides: Partial<EnclosureModel>, guides: Guide[]): EnclosureModel {
  return {
    width: 98,
    depth: 30,
    height: 50,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    cornerRadius: 3,
    lidClosure: "tower",
    verticalGuides: guides,
    features: [],
    ...overrides,
  };
}

// Each case drives a distinct branch of addVerticalGuides (short/long wall gap, upper tier, cutout clash,
// PCB support, cylinder, rejected geometry). Snapshot = regression net for refactors of the guide geometry.
const CASES: Record<string, EnclosureModel> = {
  nearWalls: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  farFromWalls: model({}, [{ axis: "x", slotCenter: 10, spanStart: 25, spanEnd: 70, zEnd: 46 }]),
  farOneSide: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 70, zEnd: 46 }]),
  axisY: model({ width: 40, depth: 98 }, [{ axis: "y", slotCenter: 20, spanStart: 25, spanEnd: 70, zEnd: 46 }]),
  axisYNear: model({ width: 40, depth: 98 }, [{ axis: "y", slotCenter: 20, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  upperTierNear: model({ height: 70 }, [
    { axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zStart: 30, zEnd: 66 },
  ]),
  upperTierFar: model({ height: 70 }, [
    { axis: "x", slotCenter: 10, spanStart: 25, spanEnd: 70, zStart: 30, zEnd: 66 },
  ]),
  pcbSupport: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46, pcbBottomZ: 20 }]),
  pcbSupportFar: model({}, [{ axis: "x", slotCenter: 10, spanStart: 25, spanEnd: 70, zEnd: 46, pcbBottomZ: 20 }]),
  pcbSupportTooLow: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46, pcbBottomZ: 2.3 }]),
  portOnRail: model({ features: [usbLeft] }, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  portNearRail: model({ features: [{ ...usbLeft, pos: 15 }] }, [
    { axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 },
  ]),
  portOnBackStop: model({ features: [{ ...usbLeft, pos: 10, z: 8, height: 4 }] }, [
    { axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 },
  ]),
  portOtherWall: model({ features: [usbFront] }, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  tooShortRail: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 4.9 }]),
  ceilingClamp: model({}, [{ axis: "x", slotCenter: 10, spanStart: 4, spanEnd: 94, zEnd: 80 }]),
  ribInsideWall: model({}, [{ axis: "x", slotCenter: 1.5, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  ribBeyondWall: model({}, [{ axis: "x", slotCenter: 29, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  oneRibRejected: model({}, [{ axis: "x", slotCenter: 4.8, spanStart: 4, spanEnd: 94, zEnd: 46 }]),
  tinySpan: model({}, [{ axis: "x", slotCenter: 10, spanStart: 2.6, spanEnd: 3.2, zEnd: 46 }]),
  twoGuides: model({ width: 158, depth: 34 }, [
    { axis: "x", slotCenter: 16.2, spanStart: 4, spanEnd: 58, zEnd: 42 },
    { axis: "x", slotCenter: 5.8, spanStart: 64, spanEnd: 154, zEnd: 46 },
  ]),
  cylinderNear: model({ width: 60, depth: 60, profileShape: "cylinder", cornerRadius: 30 }, [
    { axis: "y", slotCenter: 30, spanStart: 8, spanEnd: 52, zEnd: 46 },
  ]),
  cylinderFar: model({ width: 80, depth: 80, profileShape: "cylinder", cornerRadius: 40 }, [
    { axis: "y", slotCenter: 40, spanStart: 25, spanEnd: 55, zEnd: 46 },
  ]),
  cylinderOffCenter: model({ width: 60, depth: 60, profileShape: "cylinder", cornerRadius: 30 }, [
    { axis: "y", slotCenter: 50, spanStart: 8, spanEnd: 52, zEnd: 46 },
  ]),
  cylinderSupport: model({ width: 60, depth: 60, profileShape: "cylinder", cornerRadius: 30 }, [
    { axis: "y", slotCenter: 30, spanStart: 8, spanEnd: 52, zEnd: 46, pcbBottomZ: 20 },
  ]),
};

describe("addVerticalGuides geometry regression net", () => {
  beforeAll(async () => {
    const api = await Module();
    api.setup();
    setManifold(api);
  }, 30_000);

  it("keeps every guide scenario geometrically identical", () => {
    const report: Record<string, { volume: number; area: number; tris: number }> = {};
    for (const [name, m] of Object.entries(CASES)) {
      const res = buildEnclosure(m);
      report[name] = {
        volume: Math.round(res.volume * 1000) / 1000,
        area: Math.round(res.solid.surfaceArea() * 1000) / 1000,
        tris: res.solid.numTri(),
      };
      res.solid.delete();
    }
    expect(report).toMatchSnapshot();
  });

  it("scenarios actually exercise the guides (volume grows vs. no guides)", () => {
    const bare = buildEnclosure(model({}, []));
    const withGuides = buildEnclosure(CASES.nearWalls);
    expect(withGuides.volume).toBeGreaterThan(bare.volume + 50);
    bare.solid.delete();
    withGuides.solid.delete();
  });
});
