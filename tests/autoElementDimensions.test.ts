import { describe, expect, it } from "vitest";
import type { BoxAutoElement } from "../src/cad/enclosure/enclosureTypes";
import {
  buildAutoElementBox3D,
  computeAutoElementMove,
  computeAutoElementSizeWithLocks,
  getBlockedAutoSizes,
  pickClosestAutoElement,
} from "../src/ui/viewport/autoElementDimensions";

const BOX = { width: 80, depth: 60, height: 35 };

describe("autoElementDimensions", () => {
  it("builds face-aligned 3D boxes for wall (xz/yz) and horizontal (xy/x/y) auto elements", () => {
    const frontVent: BoxAutoElement = {
      id: "vent_front",
      label: "Vent",
      faceLabel: "Front",
      sizeText: "30×10 mm",
      kind: "vent",
      box: { cx: 40, cy: 1.2, z0: 12, w: 30, d: 2.4, h: 10 },
    };
    const fBox = buildAutoElementBox3D(frontVent, "xz", BOX, { x: 0, y: 0 }, 38);
    expect(fBox.center.x).toBe(40);
    expect(fBox.center.y).toBe(0);
    expect(fBox.center.z).toBe(17);
    expect(fBox.normal.y).toBe(-1);
    expect(fBox.w).toBe(30);
    expect(fBox.h).toBe(10);

    const rightHandle: BoxAutoElement = {
      id: "__handle_right__",
      label: "Handle",
      faceLabel: "Right",
      sizeText: "24×8 mm",
      kind: "mount",
      box: { cx: 79, cy: 30, z0: 20, w: 4, d: 24, h: 8 },
    };
    const rBox = buildAutoElementBox3D(rightHandle, "yz", BOX, { x: 0, y: 0 }, 38);
    expect(rBox.center.x).toBe(80);
    expect(rBox.center.y).toBe(30);
    expect(rBox.center.z).toBe(24);
    expect(rBox.normal.x).toBe(1);
    expect(rBox.w).toBe(24);
    expect(rBox.h).toBe(8);

    const lidScrew: BoxAutoElement = {
      id: "lid_screw_0",
      label: "Screw",
      faceLabel: "Lid",
      sizeText: "Ø6 mm",
      kind: "screw",
      onLid: true,
      box: { cx: 10, cy: 12, z0: 35, w: 6, d: 6, h: 3 },
    };
    const lBox = buildAutoElementBox3D(lidScrew, "xy", BOX, { x: 100, y: 0 }, 42);
    expect(lBox.center.x).toBe(110);
    expect(lBox.center.y).toBe(12);
    expect(lBox.center.z).toBe(42);
    expect(lBox.normal.z).toBe(1);
    expect(lBox.onLid).toBe(true);
  });

  it("computes clamped moveAutoElement payloads for xz, yz, xy, x, and y axes", () => {
    const frontHandle: BoxAutoElement = {
      id: "__handle_front__",
      label: "Handle",
      faceLabel: "Front",
      sizeText: "20×8 mm",
      kind: "mount",
      box: { cx: 40, cy: 1.2, z0: 20, w: 20, d: 2.4, h: 8 },
    };
    expect(computeAutoElementMove(frontHandle, "xz", "minX", 10, BOX)).toEqual({
      __handle_front__: 20,
      __handle_front___z: 24,
    });
    expect(computeAutoElementMove(frontHandle, "xz", "maxZ", 5, BOX)).toEqual({
      __handle_front__: 40,
      __handle_front___z: 26,
    });
    // Clamped inside box bounds
    expect(computeAutoElementMove(frontHandle, "xz", "maxZ", 200, BOX)).toEqual({
      __handle_front__: 40,
      __handle_front___z: 4,
    });

    const rightVent: BoxAutoElement = {
      id: "vent_right",
      label: "Vent",
      faceLabel: "Right",
      sizeText: "20×10 mm",
      kind: "vent",
      box: { cx: 79, cy: 30, z0: 15, w: 2.4, d: 20, h: 10 },
    };
    expect(computeAutoElementMove(rightVent, "yz", "minY", 5, BOX)).toEqual({
      vent_right: 15,
      vent_right_z: 20,
    });

    const lidScrew: BoxAutoElement = {
      id: "lid_screw_0",
      label: "Screw",
      faceLabel: "Lid",
      sizeText: "Ø6 mm",
      kind: "screw",
      onLid: true,
      box: { cx: 20, cy: 20, z0: 35, w: 6, d: 6, h: 3 },
    };
    expect(computeAutoElementMove(lidScrew, "xy", "maxX", 10, BOX)).toEqual({
      lid_screw_0_x: 67,
      lid_screw_0_y: 20,
    });

    const ribX: BoxAutoElement = {
      id: "rib_floor_y_0",
      label: "Rib",
      faceLabel: "Floor",
      sizeText: "2×50 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2, w: 2, d: 50, h: 8 },
    };
    expect(computeAutoElementMove(ribX, "x", "minX", 12, BOX)).toEqual({ rib_floor_y_0: 13 });
    expect(computeAutoElementMove(ribX, "x", "minY", 12, BOX)).toBeNull();
  });

  it("picks the linked auto element closest to the camera position", () => {
    const backHandle: BoxAutoElement = {
      id: "__handles__",
      label: "Handle",
      faceLabel: "Back",
      sizeText: "20×8 mm",
      kind: "mount",
      box: { cx: 40, cy: 58.8, z0: 14, w: 20, d: 2.4, h: 8 },
    };
    const frontHandle: BoxAutoElement = {
      id: "__handles__",
      label: "Handle",
      faceLabel: "Front",
      sizeText: "20×8 mm",
      kind: "mount",
      box: { cx: 40, cy: 1.2, z0: 14, w: 20, d: 2.4, h: 8 },
    };
    // Camera in front of the box => must pick frontHandle even when backHandle is first in array
    expect(pickClosestAutoElement([backHandle, frontHandle], { x: 40, y: -120, z: 20 })).toBe(frontHandle);
    // Camera behind the box => must pick backHandle
    expect(pickClosestAutoElement([backHandle, frontHandle], { x: 40, y: 180, z: 20 })).toBe(backHandle);
  });

  it("reports which size badges are blocked (non-editable) per auto element", () => {
    const divider: BoxAutoElement = {
      id: "div_x_0",
      label: "Divider",
      faceLabel: "Floor",
      sizeText: "1.5×56.6 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2.4, w: 1.5, d: 56.6, h: 25 },
    };
    expect(getBlockedAutoSizes(divider, "x")).toEqual([]);

    const vent: BoxAutoElement = {
      id: "vent_front",
      label: "Vent",
      faceLabel: "Front",
      sizeText: "30×8 mm",
      kind: "vent",
      box: { cx: 40, cy: 1.2, z0: 15, w: 30, d: 2.4, h: 8 },
    };
    expect(getBlockedAutoSizes(vent, "xz")).toEqual(["width"]);

    const handle: BoxAutoElement = {
      id: "__handles__",
      label: "Handle",
      faceLabel: "Front",
      sizeText: "20×8 mm",
      kind: "mount",
      box: { cx: 40, cy: 1.2, z0: 14, w: 20, d: 2.4, h: 8 },
    };
    expect(getBlockedAutoSizes(handle, "xz")).toEqual([]);
  });

  it("caps handle resize to remaining space and anchors locked edges on auto elements", () => {
    const handle: BoxAutoElement = {
      id: "__handles__",
      label: "Handle",
      faceLabel: "Front",
      sizeText: "20×8 mm",
      kind: "mount",
      box: { cx: 40, cy: 1.2, z0: 17, w: 20, d: 2.4, h: 8 }, // top=25 (maxZ=10), bottom=17 (minZ=17)
    };
    // maxZ locked at 10 mm on height=35 => max handleHeight = min(25, 35-10) = 25,
    // resize height 8 -> 20 => new center z = 35 - 10 - 10 = 15
    const res = computeAutoElementSizeWithLocks(handle, "xz", "height", 20, BOX, ["maxZ"]);
    expect(res).toEqual({
      patch: { handleHeight: 20 },
      positions: { __handles__: 40, __handles___z: 15 },
    });

    // Both opposite Z edges locked => resizing height is blocked (null)
    expect(computeAutoElementSizeWithLocks(handle, "xz", "height", 20, BOX, ["minZ", "maxZ"])).toBeNull();

    // maxX locked at 30 mm on width=80 => remaining space = 50 mm, resize width 20 -> 70 caps to 50
    const resW = computeAutoElementSizeWithLocks(handle, "xz", "width", 70, BOX, ["maxX"]);
    expect(resW).toEqual({
      patch: { handleWidth: 50 },
      positions: { __handles__: 25, __handles___z: 21 },
    });
  });

  it("orients frontNotch handle dimensions on the vertical front/back wall instead of the horizontal floor plane", () => {
    const frontNotch: BoxAutoElement = {
      id: "__handles__",
      label: "Front notch pull",
      faceLabel: "Front",
      sizeText: "28×8",
      kind: "mount",
      box: { cx: 40, cy: 1.2, z0: 27, w: 28, d: 3.4, h: 8 },
    };
    const fBox = buildAutoElementBox3D(frontNotch, "x", BOX, { x: 0, y: 0 }, 35);
    expect(fBox.normal.y).toBe(-1);
    expect(fBox.normal.z).toBe(0);
    expect(fBox.w).toBe(28);
    expect(fBox.h).toBe(8);
    expect(fBox.center.y).toBe(0);
    expect(fBox.center.z).toBe(31);
  });

  it("resizes feet auto elements via feetDiameter clamped to [6, min(25, width, depth)]", () => {
    const foot: BoxAutoElement = {
      id: "__feet__",
      label: "Foot",
      faceLabel: "Floor",
      sizeText: "Ø10 mm",
      kind: "mount",
      box: { cx: 15, cy: 15, z0: -3, w: 10, d: 10, h: 3 },
    };
    expect(computeAutoElementSizeWithLocks(foot, "xy", "diameter", 14, BOX)).toEqual({
      patch: { feetDiameter: 14 },
    });
    expect(computeAutoElementSizeWithLocks(foot, "xy", "diameter", 50, BOX)).toEqual({
      patch: { feetDiameter: 25 },
    });
    expect(computeAutoElementSizeWithLocks(foot, "xy", "diameter", 2, BOX)).toEqual({
      patch: { feetDiameter: 6 },
    });
    expect(computeAutoElementSizeWithLocks(foot, "xy", "diameter", 14, BOX, ["minX", "maxX"])).toBeNull();
  });

  it("resizes wall vents, lid vents, lid screws, and ribs via ProjectConfig patches", () => {
    const wallVent: BoxAutoElement = {
      id: "vent_front",
      label: "Vent",
      faceLabel: "Front",
      sizeText: "30×8 mm",
      kind: "vent",
      box: { cx: 40, cy: 1.2, z0: 15, w: 30, d: 2.4, h: 8 },
    };
    expect(computeAutoElementSizeWithLocks(wallVent, "xz", "height", 14, BOX)).toEqual({
      patch: { wallVentHeight: 14 },
    });
    expect(computeAutoElementSizeWithLocks(wallVent, "xz", "height", 99, BOX)).toEqual({
      patch: { wallVentHeight: 35 },
    });
    expect(computeAutoElementSizeWithLocks(wallVent, "xz", "height", 1, BOX)).toEqual({
      patch: { wallVentHeight: 4 },
    });

    const lidVent: BoxAutoElement = {
      id: "vent_lid",
      label: "Lid vent",
      faceLabel: "Lid",
      sizeText: "30×20 mm",
      kind: "vent",
      onLid: true,
      box: { cx: 40, cy: 30, z0: 35, w: 30, d: 20, h: 3 },
    };
    expect(computeAutoElementSizeWithLocks(lidVent, "xy", "height", 26, BOX)).toEqual({
      patch: { lidVentLength: 26 },
    });

    const screw: BoxAutoElement = {
      id: "lid_screw_0",
      label: "Screw",
      faceLabel: "Lid",
      sizeText: "Ø6 mm",
      kind: "screw",
      onLid: true,
      box: { cx: 10, cy: 10, z0: 35, w: 6, d: 6, h: 3 },
    };
    expect(computeAutoElementSizeWithLocks(screw, "xy", "diameter", 2, BOX)).toEqual({ patch: { screwSize: "M2" } });
    expect(computeAutoElementSizeWithLocks(screw, "xy", "diameter", 2.5, BOX)).toEqual({
      patch: { screwSize: "M2.5" },
    });
    expect(computeAutoElementSizeWithLocks(screw, "xy", "diameter", 3, BOX)).toEqual({ patch: { screwSize: "M3" } });
    expect(computeAutoElementSizeWithLocks(screw, "xy", "diameter", 5, BOX)).toEqual({ patch: { screwSize: "M4" } });

    const ribX: BoxAutoElement = {
      id: "rib_floor_y_0",
      label: "Rib",
      faceLabel: "Floor",
      sizeText: "2×50 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2, w: 2, d: 50, h: 8 },
    };
    expect(computeAutoElementSizeWithLocks(ribX, "x", "width", 3.5, BOX)).toEqual({ patch: { ribWidth: 3.5 } });
    expect(computeAutoElementSizeWithLocks(ribX, "x", "width", 20, BOX)).toEqual({ patch: { ribWidth: 8 } });
    expect(computeAutoElementSizeWithLocks(ribX, "x", "width", 0.2, BOX)).toEqual({ patch: { ribWidth: 1 } });

    // Vertical wall rib on Left/Right wall (yz plane): L (width) is ribWidth, H (height) is fixed Z height
    const ribLeft: BoxAutoElement = {
      id: "rib_left_0",
      label: "Left rib",
      faceLabel: "Left",
      sizeText: "2×30.6 mm",
      kind: "rib",
      box: { cx: 3.4, cy: 30, z0: 2, w: 2, d: 2, h: 30.6 },
    };
    expect(getBlockedAutoSizes(ribLeft, "y")).toEqual([]);
    expect(computeAutoElementSizeWithLocks(ribLeft, "y", "width", 3.5, BOX)).toEqual({ patch: { ribWidth: 3.5 } });
    expect(computeAutoElementSizeWithLocks(ribLeft, "y", "height", 20, BOX)).toEqual({ patch: { ribHeight: 20 } });
  });

  it("orients ALL wall-mounted 1-axis auto elements (wall ribs and slide lock) on their vertical wall plane", () => {
    const wallRibLeft: BoxAutoElement = {
      id: "rib_left_0",
      label: "Left rib",
      faceLabel: "Left",
      sizeText: "2×28 mm",
      kind: "rib",
      box: { cx: 3.4, cy: 30, z0: 2.4, w: 2, d: 2, h: 28 },
    };
    const leftBox = buildAutoElementBox3D(wallRibLeft, "y", BOX, { x: 0, y: 0 }, 35);
    expect(leftBox.normal.x).toBe(-1);
    expect(leftBox.normal.z).toBe(0);
    expect(leftBox.center.x).toBe(0);
    expect(leftBox.h).toBe(28);

    const wallRibFront: BoxAutoElement = {
      id: "rib_front_0",
      label: "Front rib",
      faceLabel: "Front",
      sizeText: "2×28 mm",
      kind: "rib",
      box: { cx: 40, cy: 3.4, z0: 2.4, w: 2, d: 2, h: 28 },
    };
    const frontBox = buildAutoElementBox3D(wallRibFront, "x", BOX, { x: 0, y: 0 }, 35);
    expect(frontBox.normal.y).toBe(-1);
    expect(frontBox.normal.z).toBe(0);

    const slideLockBack: BoxAutoElement = {
      id: "lid_slide_lock",
      label: "Slide lock",
      faceLabel: "Back",
      sizeText: "10×4 mm",
      kind: "mount",
      box: { cx: 40, cy: 58.8, z0: 30, w: 10, d: 2.4, h: 4 },
    };
    const lockBox = buildAutoElementBox3D(slideLockBack, "x", BOX, { x: 0, y: 0 }, 35);
    expect(lockBox.normal.y).toBe(1);
    expect(lockBox.normal.z).toBe(0);
  });

  it("resizes dividers via dividerThickness (clamped 0.8..4) and real Z dividerHeight (clamped 3..height)", () => {
    const divider: BoxAutoElement = {
      id: "div_x_0",
      label: "Divider",
      faceLabel: "Floor",
      sizeText: "1.5×25 mm",
      kind: "rib",
      box: { cx: 30, cy: 30, z0: 2.4, w: 1.5, d: 56.6, h: 25 },
    };
    expect(computeAutoElementSizeWithLocks(divider, "x", "width", 2.5, BOX)).toEqual({
      patch: { dividerThickness: 2.5 },
    });
    expect(computeAutoElementSizeWithLocks(divider, "x", "width", 9, BOX)).toEqual({
      patch: { dividerThickness: 4 },
    });
    expect(computeAutoElementSizeWithLocks(divider, "x", "width", 0.2, BOX)).toEqual({
      patch: { dividerThickness: 0.8 },
    });
    // Real Z height edit maps to dividerHeight (clamped 3..box.height)
    expect(computeAutoElementSizeWithLocks(divider, "x", "height", 18, BOX)).toEqual({
      patch: { dividerHeight: 18 },
    });
    expect(computeAutoElementSizeWithLocks(divider, "x", "height", 1, BOX)).toEqual({
      patch: { dividerHeight: 3 },
    });
    expect(computeAutoElementSizeWithLocks(divider, "x", "height", 99, BOX)).toEqual({
      patch: { dividerHeight: 35 },
    });
  });
});
