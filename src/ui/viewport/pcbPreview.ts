import * as THREE from "three";
import { getPcbThickness } from "../../cad/pcb/pcbLayout";
import { clonePcbSpec } from "../../cad/project/project";
import { state } from "../state";
import { makePcbGroup, makePhotoPcbGroup, resolvePreviewPcbHoles } from "./sceneHelpers";

/**
 * Builds the 3D PCB preview group for all active placements and populates `pcbVisualGroups`.
 */
function applyInnerRotation(innerClone: THREE.Object3D, origW: number, origD: number, rotDeg: number): void {
  if (rotDeg === 90) {
    innerClone.rotation.z = Math.PI / 2;
    innerClone.position.x += origD;
  } else if (rotDeg === 180) {
    innerClone.rotation.z = Math.PI;
    innerClone.position.x += origW;
    innerClone.position.y += origD;
  } else if (rotDeg === 270) {
    innerClone.rotation.z = -Math.PI / 2;
    innerClone.position.y += origW;
  }
}

function addPcbSelectionHighlight(
  perPcbGroup: THREE.Group,
  pl: (typeof state.activePlacements)[number],
  zBase: number,
  hMm: number,
  mode: "hover" | "selected" | "moving",
): void {
  const pad = 0.8;
  const bx = pl.width;
  const by = pl.vertical ? hMm : pl.depth;
  const bz = pl.vertical ? pl.depth : hMm;
  const cx = pl.x + pl.width / 2;
  const cy = pl.vertical ? (pl.flipped ? pl.y + by / 2 : pl.y - by / 2) : pl.y + pl.depth / 2;
  const cz = pl.vertical ? zBase + pl.depth / 2 : zBase + bz / 2;
  const fill = mode === "moving" ? 0x22c55e : mode === "selected" ? 0xf97316 : 0x3b82f6;
  const wire = mode === "moving" ? 0x4ade80 : mode === "selected" ? 0xfacc15 : 0x60a5fa;
  const hlGeom = new THREE.BoxGeometry(bx + pad, by + pad, bz + pad);
  const hlMesh = new THREE.Mesh(
    hlGeom,
    new THREE.MeshBasicMaterial({
      color: fill,
      transparent: true,
      opacity: mode === "hover" ? 0.22 : 0.28,
      depthWrite: false,
    }),
  );
  hlMesh.position.set(cx, cy, cz);
  hlMesh.renderOrder = 9;
  const hlWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(hlGeom),
    new THREE.LineBasicMaterial({ color: wire, depthTest: false }),
  );
  hlWire.position.set(cx, cy, cz);
  hlWire.renderOrder = 10;
  perPcbGroup.add(hlMesh, hlWire);
}

interface LazyPcbMaterials {
  get: () => { pcbMat: THREE.MeshStandardMaterial; edgeMat: THREE.LineBasicMaterial };
}

function buildPcbInnerGroup(
  pl: (typeof state.activePlacements)[number],
  spec: (typeof state.doc.pcbs)[number] | undefined,
  rotDeg: number,
  origW: number,
  origD: number,
  materials: LazyPcbMaterials,
): THREE.Group {
  const mesh3d = state.loadedPcb3dMap.get(pl.pcbId);
  let innerClone: THREE.Group;
  if (mesh3d) {
    innerClone = mesh3d.group.clone(true);
  } else {
    const { pcbMat, edgeMat } = materials.get();
    innerClone = spec?.photoDataUrl
      ? makePhotoPcbGroup(clonePcbSpec(spec), origW, origD, rotDeg, pcbMat, edgeMat)
      : makePcbGroup({
          name: spec?.name ?? pl.name,
          holes: resolvePreviewPcbHoles(spec, pl.width, pl.depth),
          origW,
          origD,
          rotDeg,
          pcbMat,
          edgeMat,
          ports: spec?.ports ?? [],
        });
  }
  if (mesh3d && !mesh3d.alignedToJson) {
    innerClone.position.set((origW - mesh3d.info.widthMm) / 2, (origD - mesh3d.info.depthMm) / 2, 0);
  }
  if (mesh3d && spec?.flippedFace) {
    innerClone.scale.x = -1;
    innerClone.position.x = origW - innerClone.position.x;
  }
  applyInnerRotation(innerClone, origW, origD, rotDeg);
  return innerClone;
}

function placePcbRotWrapper(
  pl: (typeof state.activePlacements)[number],
  innerClone: THREE.Group,
  zBase: number,
): THREE.Group {
  const rotWrapper = new THREE.Group();
  rotWrapper.add(innerClone);
  if (pl.vertical) {
    rotWrapper.rotation.x = pl.flipped ? -Math.PI / 2 : Math.PI / 2;
    rotWrapper.position.set(pl.x, pl.y, pl.flipped ? zBase + pl.depth : zBase);
  } else {
    rotWrapper.position.set(pl.x, pl.y, zBase);
  }
  return rotWrapper;
}

function resolvePcbHighlightMode(pcbId: string): "hover" | "selected" | "moving" | null {
  if (state.tool.mode === "movingPcb" && state.tool.pcbId === pcbId) return "moving";
  if (state.selectedPcbId === pcbId) return "selected";
  if (state.hoveredPcbId === pcbId) return "hover";
  return null;
}

/** Builds a Three.js preview group for all active PCB placements (3D model, photo, or extruded slab + highlight). */
export function buildPcbPreviewGroup(pcbVisualGroups: Map<string, THREE.Group>): THREE.Group | null {
  pcbVisualGroups.clear();
  if (state.activePlacements.length === 0) return null;

  const pcbRoot = new THREE.Group();
  pcbRoot.visible = state.showPcb;
  const firstStandoff = state.model.features.find((f) => f.kind === "standoff");
  const standoffH = firstStandoff && firstStandoff.kind === "standoff" ? firstStandoff.height : 4;
  const pcbZ = (state.model.hollow ? state.model.floorThickness : state.model.height) + standoffH;
  let sharedMats: { pcbMat: THREE.MeshStandardMaterial; edgeMat: THREE.LineBasicMaterial } | null = null;
  const materials: LazyPcbMaterials = {
    get: () => {
      if (!sharedMats) {
        sharedMats = {
          pcbMat: new THREE.MeshStandardMaterial({ color: 0x24724b, roughness: 0.45, metalness: 0.1 }),
          edgeMat: new THREE.LineBasicMaterial({ color: 0x0d3d2a }),
        };
      }
      return sharedMats;
    },
  };

  for (const pl of state.activePlacements) {
    const perPcbGroup = new THREE.Group();
    pcbVisualGroups.set(pl.pcbId, perPcbGroup);
    pcbRoot.add(perPcbGroup);

    const zBase = pl.z ?? pcbZ;
    const spec = state.doc.pcbs.find((p) => p.id === pl.pcbId);
    const rotDeg = (((spec?.rotationDeg ?? 0) % 360) + 360) % 360;
    const swapped = rotDeg === 90 || rotDeg === 270;
    const innerClone = buildPcbInnerGroup(
      pl,
      spec,
      rotDeg,
      swapped ? pl.depth : pl.width,
      swapped ? pl.width : pl.depth,
      materials,
    );
    perPcbGroup.add(placePcbRotWrapper(pl, innerClone, zBase));

    const highlightMode = resolvePcbHighlightMode(pl.pcbId);
    if (highlightMode) {
      addPcbSelectionHighlight(
        perPcbGroup,
        pl,
        zBase,
        Math.max(getPcbThickness(spec), spec?.height ?? 4),
        highlightMode,
      );
    }
  }
  return pcbRoot;
}
