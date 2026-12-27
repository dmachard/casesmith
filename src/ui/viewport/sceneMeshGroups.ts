import * as THREE from "three";
import { getFeetMetrics, isStackableActive } from "../../cad/enclosure/enclosureMetrics";
import type { CadBuildResult } from "./cadWorkerClient";
import { buildAssemblyInsertsGroup, buildAssemblyScrewsGroup } from "./sceneHardware";
import { disposeSceneObject, meshDataToThreeGroup, type AssemblyScrewSpec } from "./sceneHelpers";
import type { ThreeViewport } from "./threeViewport";
import { state } from "../state";

export type SceneGroupKey =
  | "box"
  | "lid"
  | "lidLip"
  | "din"
  | "feet"
  | "buttons"
  | "lidScreenFrames"
  | "wallScreenFrames"
  | "lidGuides"
  | "pcb"
  | "screws"
  | "inserts"
  | "stackGhost";

/** Removes the translucent stack-preview ghost group and disposes only its material (preserving shared box geometry). */
export function disposeStackPreviewGroup(groups: Map<SceneGroupKey, THREE.Group>): void {
  const prevGhost = groups.get("stackGhost");
  if (!prevGhost) return;
  prevGhost.parent?.remove(prevGhost);
  const materials = new Set<THREE.Material>();
  prevGhost.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) materials.add(o.material);
  });
  for (const mat of materials) mat.dispose();
  groups.delete("stackGhost");
}

/** Disposes and removes the previous stack-preview ghost group, rebuilding translucent clones when stackable preview is active. */
export function updateStackPreviewGroup(
  groups: Map<SceneGroupKey, THREE.Group>,
  sceneGroup: THREE.Group | null,
  boxMeshObj: THREE.Mesh | null,
): void {
  disposeStackPreviewGroup(groups);
  if (!sceneGroup || !boxMeshObj || !isStackableActive(state.model) || state.stackPreviewCount <= 0) return;

  const grp = new THREE.Group();
  const ghostMat = new THREE.MeshStandardMaterial({
    color: state.doc.boxColor,
    transparent: true,
    opacity: 0.3,
    roughness: 0.55,
    metalness: 0.05,
    depthWrite: false,
  });
  for (let k = 1; k <= state.stackPreviewCount; k++) {
    const boxClone = new THREE.Mesh(boxMeshObj.geometry, ghostMat);
    boxClone.userData.stackIndex = k;
    boxClone.userData.shared3d = true;
    grp.add(boxClone);
  }
  sceneGroup.add(grp);
  groups.set("stackGhost", grp);
}

/** Updates material colors on box, lid, split lid lip, and stack preview ghosts in place. */
export function applySceneColors(
  groups: Map<SceneGroupKey, THREE.Group>,
  boxMeshObj: THREE.Mesh | null,
  lidMeshObj: THREE.Mesh | null,
  boxColor: number,
  lidColor: number,
): void {
  if (boxMeshObj?.material instanceof THREE.MeshStandardMaterial) boxMeshObj.material.color.setHex(boxColor);
  if (lidMeshObj?.material instanceof THREE.MeshStandardMaterial) lidMeshObj.material.color.setHex(lidColor);
  for (const [key, hex] of [
    ["lidLip", lidColor],
    ["stackGhost", boxColor],
  ] as const) {
    groups.get(key)?.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) o.material.color.setHex(hex);
    });
  }
}

/** Disposes and removes the previous PCB preview group from `sceneGroup` if present. */
export function detachPcbPreviewGroup(groups: Map<SceneGroupKey, THREE.Group>, sceneGroup: THREE.Group): void {
  const prevPcb = groups.get("pcb");
  if (!prevPcb) return;
  sceneGroup.remove(prevPcb);
  disposeSceneObject(prevPcb);
  groups.delete("pcb");
}

/** Attaches optional snap-in feet meshes to `root` and updates the viewport ground plane height. */
export function attachFeetGroup(
  groups: Map<SceneGroupKey, THREE.Group>,
  root: THREE.Group,
  viewport: ThreeViewport,
  feetMeshData: CadBuildResult["feet"],
): void {
  if (feetMeshData) {
    const feetGroup = meshDataToThreeGroup(feetMeshData, 0x334155, 1);
    feetGroup.visible = state.showFeet;
    if (state.lidExploded) feetGroup.position.z = -6;
    groups.set("feet", feetGroup);
    root.add(feetGroup);
    viewport.setGroundZ(
      -getFeetMetrics(state.model).footH - (state.lidExploded ? 6 : 0),
      state.model.width / 2,
      state.model.depth / 2,
    );
  } else {
    viewport.setGroundZ(0, state.model.width / 2, state.model.depth / 2);
  }
}

/** Attaches assembly screws, heat-set inserts, and wall screen-clamp frames to `root`, returning tracked screw specs. */
export function attachHardwareGroups(
  groups: Map<SceneGroupKey, THREE.Group>,
  root: THREE.Group,
  screenFrames: CadBuildResult["screenFrames"],
): { mesh: THREE.Group; spec: AssemblyScrewSpec }[] {
  let assemblyScrews: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] = [];
  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
  const screwsRes = buildAssemblyScrewsGroup(state.model, lidT, state.activePlacements.length > 0);
  if (screwsRes) {
    groups.set("screws", screwsRes.group);
    assemblyScrews = screwsRes.items;
    root.add(screwsRes.group);
  }
  const insertsGroup = buildAssemblyInsertsGroup(state.model);
  if (insertsGroup) {
    insertsGroup.visible = state.showInserts;
    groups.set("inserts", insertsGroup);
    root.add(insertsGroup);
  }
  if (screenFrames) {
    const wallFrames = meshDataToThreeGroup(screenFrames, 0x334155, 1);
    wallFrames.visible = state.showWallScreenFrames;
    groups.set("wallScreenFrames", wallFrames);
    root.add(wallFrames);
  }
  return assemblyScrews;
}
