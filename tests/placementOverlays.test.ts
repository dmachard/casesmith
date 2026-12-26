import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/ui/dom", () => ({}));

import { rebuildGhostGroup } from "../src/ui/viewport/placementOverlays";
import type { PlacingItem } from "../src/ui/state";

function collectDisposables(group: THREE.Group): {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
} {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  for (const ch of group.children) {
    if ("geometry" in ch && ch.geometry instanceof THREE.BufferGeometry) geometries.push(ch.geometry);
    if ("material" in ch && ch.material instanceof THREE.Material) materials.push(ch.material);
  }
  return { geometries, materials };
}

describe("rebuildGhostGroup", () => {
  it("disposes previous geometries including LineLoop/LineSegments/Mesh and reuses shared materials", () => {
    const group = new THREE.Group();
    const rectItem: PlacingItem = { kind: "hole", label: "USB", width: 12, height: 6, shape: "rect" };
    const screenItem: PlacingItem = {
      kind: "screen-clamp",
      windowWidth: 20,
      windowHeight: 15,
      pcbWidth: 30,
      pcbHeight: 20,
      pcbThickness: 1.6,
      pocketDepth: 0.6,
      lipWidth: 2.5,
      screwCount: 4,
      screwSize: "M2.5",
      rotation: 0,
      width: 30,
      height: 20,
    };

    rebuildGhostGroup(group, rectItem);
    const first = collectDisposables(group);
    expect(first.geometries.length).toBeGreaterThanOrEqual(2);
    const geomSpies = first.geometries.map((g) => vi.spyOn(g, "dispose"));
    const matSpies = first.materials.map((m) => vi.spyOn(m, "dispose"));

    // Add a LineLoop (matching TTF text preview) and verify it is disposed on rebuild too
    const lineLoopGeom = new THREE.BufferGeometry();
    const lineLoopSpy = vi.spyOn(lineLoopGeom, "dispose");
    group.add(new THREE.LineLoop(lineLoopGeom, first.materials[0]));

    rebuildGhostGroup(group, rectItem);
    const second = collectDisposables(group);
    for (const spy of geomSpies) expect(spy).toHaveBeenCalledOnce();
    expect(lineLoopSpy).toHaveBeenCalledOnce();
    // Shared materials must be reused across rebuilds and never disposed
    for (const spy of matSpies) expect(spy).not.toHaveBeenCalled();
    expect(second.materials).toEqual(first.materials);

    // Switching to screen-clamp and back disposes window preview geometry and reuses materials
    rebuildGhostGroup(group, screenItem);
    const screenFirst = collectDisposables(group);
    const screenGeomSpies = screenFirst.geometries.map((g) => vi.spyOn(g, "dispose"));
    rebuildGhostGroup(group, screenItem);
    const screenSecond = collectDisposables(group);
    for (const spy of screenGeomSpies) expect(spy).toHaveBeenCalledOnce();
    expect(screenSecond.materials).toEqual(screenFirst.materials);
  });
});
