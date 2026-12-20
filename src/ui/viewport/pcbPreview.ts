import * as THREE from "three";
import { clonePcbSpec } from "../../cad/project/project";
import { state } from "../state";
import { makePcbGroup, makePhotoPcbGroup, resolvePreviewPcbHoles } from "./sceneHelpers";

/**
 * Builds the 3D PCB preview group for all active placements and populates `pcbVisualGroups`.
 * Returns `null` when there are no active placements.
 */
export function buildPcbPreviewGroup(pcbVisualGroups: Map<string, THREE.Group>): THREE.Group | null {
  pcbVisualGroups.clear();
  if (state.activePlacements.length === 0) return null;

  const pcbRoot = new THREE.Group();
  pcbRoot.visible = state.showPcb;
  const firstStandoff = state.model.features.find((f) => f.kind === "standoff");
  const standoffH = firstStandoff && firstStandoff.kind === "standoff" ? firstStandoff.height : 4;
  const pcbZ = (state.model.hollow ? state.model.floorThickness : state.model.height) + standoffH;
  const pcbThick = 1.6;
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x24724b, roughness: 0.45, metalness: 0.1 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x0d3d2a });

  for (const pl of state.activePlacements) {
    const perPcbGroup = new THREE.Group();
    pcbVisualGroups.set(pl.pcbId, perPcbGroup);
    pcbRoot.add(perPcbGroup);

    const zBase = pl.z ?? pcbZ;
    const spec = state.doc.pcbs.find((p) => p.id === pl.pcbId);
    const rotDeg = (((spec?.rotationDeg ?? 0) % 360) + 360) % 360;
    const mesh3d = state.loadedPcb3dMap.get(pl.pcbId);
    const origW = rotDeg === 90 || rotDeg === 270 ? pl.depth : pl.width;
    const origD = rotDeg === 90 || rotDeg === 270 ? pl.width : pl.depth;
    const innerClone = mesh3d
      ? mesh3d.group.clone(true)
      : spec?.photoDataUrl
        ? makePhotoPcbGroup(clonePcbSpec(spec), origW, origD, rotDeg, pcbMat, edgeMat)
        : makePcbGroup(
            spec?.name ?? pl.name,
            resolvePreviewPcbHoles(spec, pl.width, pl.depth),
            origW,
            origD,
            rotDeg,
            pcbMat,
            edgeMat,
            spec?.ports ?? [],
          );
    const rotWrapper = new THREE.Group();
    if (mesh3d && !mesh3d.alignedToJson) {
      innerClone.position.set((origW - mesh3d.info.widthMm) / 2, (origD - mesh3d.info.depthMm) / 2, 0);
    }
    if (mesh3d && spec?.flippedFace) {
      innerClone.scale.x = -1;
      innerClone.position.x = origW - innerClone.position.x;
    }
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
    rotWrapper.add(innerClone);

    if (pl.vertical) {
      if (pl.flipped) {
        rotWrapper.rotation.x = -Math.PI / 2;
        rotWrapper.position.set(pl.x, pl.y, zBase + pl.depth);
      } else {
        rotWrapper.rotation.x = Math.PI / 2;
        rotWrapper.position.set(pl.x, pl.y, zBase);
      }
    } else {
      rotWrapper.position.set(pl.x, pl.y, zBase);
    }
    perPcbGroup.add(rotWrapper);

    if (state.selectedPcbId && pl.pcbId === state.selectedPcbId) {
      const pad = 0.8;
      const hMm = Math.max(pcbThick, spec?.height ?? 4);
      let bx: number, by: number, bz: number, cx: number, cy: number, cz: number;
      if (pl.vertical) {
        bx = pl.width;
        by = hMm;
        bz = pl.depth;
        cx = pl.x + pl.width / 2;
        cy = pl.flipped ? pl.y + by / 2 : pl.y - by / 2;
        cz = zBase + pl.depth / 2;
      } else {
        bx = pl.width;
        by = pl.depth;
        bz = hMm;
        cx = pl.x + pl.width / 2;
        cy = pl.y + pl.depth / 2;
        cz = zBase + bz / 2;
      }
      const isMoveTarget = state.tool.mode === "movingPcb" && state.tool.pcbId === pl.pcbId;
      const hlFillColor = isMoveTarget ? 0x22c55e : 0xf97316;
      const hlEdgeColor = isMoveTarget ? 0x4ade80 : 0xfacc15;
      const hlGeom = new THREE.BoxGeometry(bx + pad, by + pad, bz + pad);
      const hlMesh = new THREE.Mesh(
        hlGeom,
        new THREE.MeshBasicMaterial({ color: hlFillColor, transparent: true, opacity: 0.28, depthWrite: false }),
      );
      hlMesh.position.set(cx, cy, cz);
      hlMesh.renderOrder = 9;
      perPcbGroup.add(hlMesh);

      const hlWire = new THREE.LineSegments(
        new THREE.EdgesGeometry(hlGeom),
        new THREE.LineBasicMaterial({ color: hlEdgeColor, depthTest: false }),
      );
      hlWire.position.set(cx, cy, cz);
      hlWire.renderOrder = 10;
      perPcbGroup.add(hlWire);
    }
  }
  return pcbRoot;
}
