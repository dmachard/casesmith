import * as THREE from "three";
import {
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  resolveLidScrews,
} from "../../cad/enclosure/enclosureMetrics";
import { getScrewSpec, type EnclosureModel, type ScrewSize, type ScrewSpec } from "../../cad/enclosure/enclosureTypes";

export interface AssemblyScrewSpec {
  x: number;
  y: number;
  z: number;
  dir: 1 | -1;
  spec: ScrewSpec;
  size: ScrewSize;
  length: number;
  group: "lid" | "pcb";
}

function hasCornerOrClamshellScrews(model: EnclosureModel): boolean {
  return model.lidClosure === "screws" || (model.lidClosure === "clamshell" && Boolean(model.clamshellScrews));
}

function hasSlideLockScrew(model: EnclosureModel, excluded: Set<string>): boolean {
  return (
    model.lidClosure === "slide" &&
    getSlideStyle(model) === "inner" &&
    Boolean(model.slideLockScrew) &&
    !excluded.has("lid_lock")
  );
}

function collectLidScrews(model: EnclosureModel, lidT: number, excluded: Set<string>): AssemblyScrewSpec[] {
  if (hasCornerOrClamshellScrews(model)) {
    const size: ScrewSize = model.screwSize ?? "M3";
    const spec = getScrewSpec(size);
    const dir: 1 | -1 = model.screwsInverted ? -1 : 1;
    const z = model.screwsInverted ? 0 : model.height + (model.lidClosure === "clamshell" ? 0 : lidT);
    const length = Math.min(12, Math.max(5, model.screwsInverted ? model.floorThickness + 5 : lidT + 4));
    return resolveLidScrews(model).map(({ x, y }) => ({ x, y, z, dir, spec, size, length, group: "lid" as const }));
  }
  if (hasSlideLockScrew(model, excluded)) {
    const [lx, ly] = getSlideLockScrewPos(model);
    const size: ScrewSize = model.screwSize ?? "M3";
    return [
      {
        x: lx,
        y: ly,
        z: getSlideGrooveMetrics(model).grooveZ + 0.15 + lidT,
        dir: 1,
        spec: getScrewSpec(size),
        size,
        length: Math.min(10, Math.max(4, lidT + 3)),
        group: "lid",
      },
    ];
  }
  if (model.lidClosure === "swivel" && (model.swivelMode ?? "screw") === "screw") {
    const { px, py } = getSwivelMetrics(model);
    return [
      {
        x: px,
        y: py,
        z: model.height + lidT,
        dir: 1,
        spec: getScrewSpec("M3"),
        size: "M3",
        length: Math.min(10, Math.max(5, lidT + 4)),
        group: "lid",
      },
    ];
  }
  return [];
}

/** Collects world-space screw positions and sizes for assembly/exploded visualization. */
export function collectAssemblyScrews(
  model: EnclosureModel,
  lidThickness: number,
  includePcbScrews: boolean,
): AssemblyScrewSpec[] {
  const out = collectLidScrews(model, Math.max(1.2, lidThickness), new Set(model.excludedElementIds ?? []));
  if (includePcbScrews) {
    const floor = model.floorThickness ?? 2;
    const pcbSpec = getScrewSpec("M3");
    for (const f of model.features) {
      if (f.kind === "standoff") {
        out.push({
          x: f.x,
          y: f.y,
          z: floor + f.height + 1.6,
          dir: 1,
          spec: pcbSpec,
          size: "M3",
          length: 5,
          group: "pcb",
        });
      }
    }
  }
  return out;
}

/** Builds a low-poly 3D screw (socket head + shaft + cross slot) with its underside at Z = 0. */
export function makeScrewMesh(
  spec: ScrewSpec,
  length: number,
  dir: 1 | -1,
  mat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const headR = Math.max(1.5, spec.counterboreRadius * 0.85);
  const headH = Math.max(1.2, headR * 0.65);
  const shaftR = Math.max(0.8, spec.throughRadius * 0.85);

  const headGeom = new THREE.CylinderGeometry(headR, headR, headH, 16);
  headGeom.rotateX(Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeom, mat);
  headMesh.position.z = dir * (headH / 2);
  headMesh.castShadow = true;
  g.add(headMesh);
  const headEdges = new THREE.LineSegments(new THREE.EdgesGeometry(headGeom, 35), edgeMat);
  headEdges.position.z = headMesh.position.z;
  g.add(headEdges);

  const shaftGeom = new THREE.CylinderGeometry(shaftR, shaftR * 0.85, length, 12);
  shaftGeom.rotateX(Math.PI / 2);
  const shaftMesh = new THREE.Mesh(shaftGeom, mat);
  shaftMesh.position.z = -dir * (length / 2);
  shaftMesh.castShadow = true;
  g.add(shaftMesh);

  // Subtle cross-drive indicator on the head face so spin is visible during animation
  const slotR = headR * 0.55;
  const slotZ = dir * (headH + 0.05);
  const crossGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-slotR, 0, slotZ),
    new THREE.Vector3(slotR, 0, slotZ),
    new THREE.Vector3(0, -slotR, slotZ),
    new THREE.Vector3(0, slotR, slotZ),
  ]);
  g.add(new THREE.LineSegments(crossGeom, edgeMat));

  return g;
}

export interface AssemblyInsertSpec {
  x: number;
  y: number;
  zTop: number;
  boreR: number;
  height: number;
}

function collectLidInserts(model: EnclosureModel, maxColH: number, excluded: Set<string>): AssemblyInsertSpec[] {
  if (
    (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) &&
    !model.screwsInverted
  ) {
    const spec = getScrewSpec(model.screwSize ?? "M3", true);
    const h = Math.min(5.7, maxColH);
    return resolveLidScrews(model).map(({ x, y }) => ({
      x,
      y,
      zTop: model.height,
      boreR: spec.pilotRadius,
      height: h,
    }));
  }
  if (
    model.lidClosure === "slide" &&
    getSlideStyle(model) === "inner" &&
    model.slideLockScrew &&
    !excluded.has("lid_slide_lock")
  ) {
    const [lx, ly] = getSlideLockScrewPos(model);
    const spec = getScrewSpec(model.screwSize ?? "M3", true);
    return [
      {
        x: lx,
        y: ly,
        zTop: getSlideGrooveMetrics(model).grooveZ,
        boreR: spec.pilotRadius,
        height: Math.min(5.0, maxColH),
      },
    ];
  }
  if (model.lidClosure === "swivel" && (model.swivelMode ?? "screw") === "screw") {
    const { px, py } = getSwivelMetrics(model);
    const spec = getScrewSpec("M3", true);
    return [{ x: px, y: py, zTop: model.height, boreR: spec.pilotRadius, height: Math.min(5.0, maxColH) }];
  }
  return [];
}

/** Collects world-space brass heat-set insert positions for 3D viewport visualization. */
export function collectAssemblyInserts(model: EnclosureModel): AssemblyInsertSpec[] {
  if (!model.heatSetInserts || !model.hollow) return [];
  const floor = model.floorThickness ?? 2;
  const maxColH = Math.max(2, model.height - floor - 0.5);
  const out = collectLidInserts(model, maxColH, new Set(model.excludedElementIds ?? []));
  for (const f of model.features) {
    if (f.kind !== "standoff" || !(f.holeDiameter > 0) || f.height < 3) continue;
    const size = f.holeDiameter <= 2.3 ? "M2" : f.holeDiameter <= 3.4 ? "M3" : "M4";
    const spec = getScrewSpec(size, true);
    out.push({
      x: f.x,
      y: f.y,
      zTop: floor + f.height,
      boreR: spec.pilotRadius,
      height: Math.min(5.0, f.height - 0.8),
    });
  }
  return out;
}

/** Builds a decorative brass heat-set insert sleeve seated flush below Z = 0. */
export function makeBrassInsertMesh(
  boreR: number,
  height: number,
  brassMat: THREE.Material,
  darkMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const outerR = Math.max(0.8, boreR - 0.03);
  const innerR = outerR * 0.58;
  const sleeveGeom = new THREE.CylinderGeometry(outerR, outerR * 0.94, height, 20);
  sleeveGeom.rotateX(Math.PI / 2);
  const sleeve = new THREE.Mesh(sleeveGeom, brassMat);
  sleeve.position.z = -height / 2 - 0.25;
  sleeve.castShadow = true;
  g.add(sleeve);

  // Dark inner threaded bore cap so the insert reads as a hollow brass sleeve from above
  const holeGeom = new THREE.CylinderGeometry(innerR, innerR, 0.4, 16);
  holeGeom.rotateX(Math.PI / 2);
  const hole = new THREE.Mesh(holeGeom, darkMat);
  hole.position.z = -0.25;
  g.add(hole);
  return g;
}
