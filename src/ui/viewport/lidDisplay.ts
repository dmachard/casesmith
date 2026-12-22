import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getHingeMetrics,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideStyle,
  getSwivelMetrics,
} from "../../cad/enclosure/enclosure";
import { isStackableActive, STACKABLE } from "../../cad/enclosure/enclosureMetrics";
import { state } from "../state";
import {
  getAssemblyAnimationFactors,
  getHingeLidTransform,
  getSwivelLidTransform,
  type AssemblyScrewSpec,
} from "./sceneHelpers";
import type { ThreeViewport } from "./threeViewport";

export interface LidDisplayRefs {
  lidGroupObj: THREE.Group | null;
  lidMeshObj: THREE.Mesh | null;
  lidLipGroupObj: THREE.Group | null;
  dinGroupObj: THREE.Group | null;
  feetGroupObj: THREE.Group | null;
  buttonsGroupObj: THREE.Group | null;
  lidGuidesGroupObj: THREE.Group | null;
  pcbGroupObj: THREE.Group | null;
  screwsGroupObj: THREE.Group | null;
  stackGhostGroupObj: THREE.Group | null;
  assemblyScrews: { mesh: THREE.Group; spec: AssemblyScrewSpec }[];
}

/**
 * Updates lid, PCB, screw, DIN, feet, and stack-ghost transforms for a given `openFactor` (0..1).
 * Returns the current lid visual XY offset (or `null` if no lid group exists).
 */
export function applyLidDisplay(
  refs: LidDisplayRefs,
  viewport: ThreeViewport,
  openFactor: number,
  liftPcb: boolean,
  onAfterSync: () => void,
): { x: number; y: number } | null {
  const {
    lidGroupObj,
    lidMeshObj,
    lidLipGroupObj,
    dinGroupObj,
    feetGroupObj,
    buttonsGroupObj,
    lidGuidesGroupObj,
    pcbGroupObj,
    screwsGroupObj,
    stackGhostGroupObj,
    assemblyScrews,
  } = refs;

  const f = Math.max(0, Math.min(1, openFactor));
  const stackActive = isStackableActive(state.model) && state.stackPreviewCount > 0;
  const stackPitchZ = state.model.height - STACKABLE.stepHeightMm + 12 * f;
  const stackTopOffset = stackActive ? state.stackPreviewCount * stackPitchZ : 0;
  if (stackGhostGroupObj) {
    for (const child of stackGhostGroupObj.children) {
      const k = Number(child.userData.stackIndex ?? 0);
      if (k > 0) child.position.z = k * stackPitchZ;
    }
  }
  const hasVisiblePcb = liftPcb && state.showPcb && Boolean(pcbGroupObj);
  const hasLidScrews = assemblyScrews.some((s) => s.spec.group === "lid");
  const { lidF, pcbF, screwF } = getAssemblyAnimationFactors(f, state.model.lidClosure, hasVisiblePcb, hasLidScrews);
  const pcbLift = hasVisiblePcb ? state.model.height + 6 : 0;
  const lidLift = hasVisiblePcb ? state.model.height + 24 : 15;
  if (pcbGroupObj) pcbGroupObj.position.z = pcbLift * pcbF;
  if (buttonsGroupObj) buttonsGroupObj.position.z = liftPcb ? 10 * f : 0;
  if (lidLipGroupObj) {
    const lidT = state.model.lidThickness ?? state.doc.lidThickness;
    // lidLipGroupObj is a child of lidGroupObj, which already receives stackTopOffset
    lidLipGroupObj.position.z = lidT + 2 + (liftPcb ? 10 * f : 0);
  }
  const explodeF = liftPcb ? f : 0;
  if (dinGroupObj) dinGroupObj.position.z = -12 * explodeF;
  if (feetGroupObj) {
    feetGroupObj.position.z = -6 * explodeF;
    viewport.setGroundZ(
      -getFeetMetrics(state.model).footH - 6 * explodeF,
      state.model.width / 2,
      state.model.depth / 2,
    );
  } else {
    viewport.setGroundZ(0, state.model.width / 2, state.model.depth / 2);
  }
  if (screwsGroupObj) {
    const showScrews = liftPcb || f > 0.001;
    screwsGroupObj.visible = showScrews;
    if (showScrews) {
      const isSlide = state.model.lidClosure === "slide";
      const lidScrewLift = (isSlide ? 12 : liftPcb ? lidLift + 10 : lidLift + 8) * screwF;
      for (const { mesh, spec } of assemblyScrews) {
        if (spec.group === "pcb") {
          mesh.visible = state.showPcb && Boolean(pcbGroupObj);
          // Only lift PCB screws when the PCB itself actually lifts out (not on sliding-lid open)
          mesh.position.z = spec.z + pcbLift * pcbF + (hasVisiblePcb ? 10 * screwF : 0);
          mesh.rotation.z = screwF * Math.PI * 4;
        } else {
          mesh.visible = state.showLid;
          mesh.position.z = spec.z + spec.dir * lidScrewLift + stackTopOffset;
          mesh.rotation.z = spec.dir * screwF * Math.PI * 4;
        }
      }
    }
  }
  if (!lidGroupObj) return null;

  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
  lidGroupObj.visible = state.showLid;
  lidGroupObj.position.set(0, 0, 0);
  lidGroupObj.rotation.set(0, 0, 0);
  let lidVisualOffset = { x: 0, y: 0 };

  if (state.lidViewMode === "flat" && f <= 0.001) {
    const isInnerSlide = state.model.lidClosure === "slide" && getSlideStyle(state.model) === "inner";
    const gapX = state.model.width + 16;
    if (isInnerSlide) {
      lidGroupObj.rotation.set(Math.PI, 0, 0);
      lidGroupObj.position.set(gapX, state.model.depth, lidT);
    } else {
      lidGroupObj.rotation.set(0, 0, 0);
      lidGroupObj.position.set(gapX, 0, 0);
    }
    lidVisualOffset = { x: gapX, y: 0 };
    if (lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
      lidMeshObj.material.transparent = false;
      lidMeshObj.material.opacity = 1;
      lidMeshObj.material.needsUpdate = true;
    }
    if (lidGuidesGroupObj) lidGuidesGroupObj.visible = state.showLid;
    onAfterSync();
    viewport.renderer.shadowMap.needsUpdate = true;
    viewport.invalidate();
    return lidVisualOffset;
  }

  const slope = getConsoleSlopeMetrics(state.model);
  if (slope.angleDeg > 0.1) {
    const rad = (slope.angleDeg * Math.PI) / 180;
    lidGroupObj.rotation.x = Math.PI + rad;
    lidGroupObj.position.y = state.model.depth - lidT * Math.sin(rad);
    lidGroupObj.position.z = slope.backH + lidT * Math.cos(rad) + lidLift * lidF;
  } else if (state.model.lidClosure === "slide") {
    const entry = getSlideEntryWall(state.model);
    const slideSpan = entry === "left" || entry === "right" ? state.model.width : state.model.depth;
    const slideOut = (hasVisiblePcb ? Math.max(24, slideSpan + 8) : 24) * lidF;
    const slideStyle = getSlideStyle(state.model);
    const isTopSlide = slideStyle !== "inner";
    if (isTopSlide) {
      lidGroupObj.rotation.x = Math.PI;
      lidGroupObj.position.y = state.model.depth;
      lidGroupObj.position.z = state.model.height + lidT;
    } else {
      lidGroupObj.position.z = getSlideGrooveMetrics(state.model).grooveZ + 0.15;
    }
    if (entry === "right") lidGroupObj.position.x = slideOut;
    else if (entry === "left") lidGroupObj.position.x = -slideOut;
    else if (entry === "back") lidGroupObj.position.y += slideOut;
    else lidGroupObj.position.y -= slideOut;
    lidVisualOffset = {
      x: lidGroupObj.position.x,
      y: isTopSlide ? lidGroupObj.position.y - state.model.depth : lidGroupObj.position.y,
    };
  } else if (state.model.lidClosure === "swivel") {
    const { socketX, socketY, px, py } = getSwivelMetrics(state.model);
    const theta = (hasVisiblePcb ? -Math.PI * 0.65 : -Math.PI / 4) * lidF;
    const { position, rotation } = getSwivelLidTransform(socketX, px, py, state.model.height + lidT, theta, socketY);
    lidGroupObj.rotation.set(rotation[0], rotation[1], rotation[2]);
    lidGroupObj.position.set(position[0], position[1], position[2]);
  } else if (state.model.lidClosure === "hinge") {
    const { yOffset, pivotZ } = getHingeMetrics(state.model);
    const angle = (hasVisiblePcb ? Math.PI * 0.6 : Math.PI / 4) * lidF;
    const { position, rotation } = getHingeLidTransform(
      state.model.depth,
      state.model.height,
      lidT,
      yOffset,
      pivotZ,
      angle,
    );
    lidGroupObj.rotation.set(rotation[0], rotation[1], rotation[2]);
    lidGroupObj.position.set(position[0], position[1], position[2]);
  } else if (state.model.lidClosure === "clamshell") {
    lidGroupObj.rotation.set(Math.PI, 0, 0);
    lidGroupObj.position.set(0, state.model.depth, state.model.height + lidLift * lidF);
  } else if (state.model.lidClosure === "thread") {
    const spin = lidF * Math.PI * 2;
    const cx = state.model.width / 2;
    const cy = state.model.depth / 2;
    const posX = cx - (cx * Math.cos(spin) - cy * Math.sin(spin));
    const posY = cy + (cx * Math.sin(spin) + cy * Math.cos(spin));
    lidGroupObj.rotation.set(Math.PI, 0, spin);
    lidGroupObj.position.set(posX, posY, state.model.height + lidT + lidLift * lidF);
  } else {
    lidGroupObj.rotation.set(Math.PI, 0, 0);
    lidGroupObj.position.set(0, state.model.depth, state.model.height + lidT + lidLift * lidF);
  }
  if (stackTopOffset > 0) {
    lidGroupObj.position.z += stackTopOffset;
  }
  if (lidMeshObj?.material instanceof THREE.MeshStandardMaterial) {
    lidMeshObj.material.transparent = lidF > 0.01;
    lidMeshObj.material.opacity = lidF > 0.01 ? 1 - 0.28 * lidF : 1;
    lidMeshObj.material.needsUpdate = true;
  }
  const lidLipMesh = lidLipGroupObj?.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh | undefined;
  if (lidLipMesh?.material instanceof THREE.MeshStandardMaterial) {
    lidLipMesh.material.transparent = lidF > 0.01;
    lidLipMesh.material.opacity = lidF > 0.01 ? 1 - 0.28 * lidF : 1;
    lidLipMesh.material.needsUpdate = true;
  }
  if (lidGuidesGroupObj) lidGuidesGroupObj.visible = state.showLid && lidF > 0.5;
  onAfterSync();
  viewport.renderer.shadowMap.needsUpdate = true;
  viewport.invalidate();
  return lidVisualOffset;
}
