import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getFeetMetrics,
  getSlideEntryWall,
  getSlideGrooveMetrics,
  getSlideStyle,
  getSwivelMetrics,
  isStackableActive,
  STACKABLE,
} from "../../cad/enclosure/enclosureMetrics";
import { getHingeMetrics } from "../../cad/enclosure/hingeMetrics";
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
  lidScreenFramesGroupObj: THREE.Group | null;
  lidGuidesGroupObj: THREE.Group | null;
  pcbGroupObj: THREE.Group | null;
  screwsGroupObj: THREE.Group | null;
  stackGhostGroupObj: THREE.Group | null;
  assemblyScrews: { mesh: THREE.Group; spec: AssemblyScrewSpec }[];
}

interface ScrewsDisplayOpts {
  f: number;
  liftPcb: boolean;
  hasVisiblePcb: boolean;
  lidLift: number;
  pcbLift: number;
  pcbF: number;
  screwF: number;
  stackTopOffset: number;
}

function updateScrewsDisplay(refs: LidDisplayRefs, opts: ScrewsDisplayOpts): void {
  const { f, liftPcb, hasVisiblePcb, lidLift, pcbLift, pcbF, screwF, stackTopOffset } = opts;
  const { screwsGroupObj, pcbGroupObj, assemblyScrews } = refs;
  if (!screwsGroupObj) return;
  const showScrews = state.showScrews && (liftPcb || f > 0.001);
  screwsGroupObj.visible = showScrews;
  if (!showScrews) return;
  const isSlide = state.model.lidClosure === "slide";
  const lidScrewLift = (isSlide ? 12 : liftPcb ? lidLift + 10 : lidLift + 8) * screwF;
  for (const { mesh, spec } of assemblyScrews) {
    if (spec.group === "pcb") {
      mesh.visible = state.showPcb && Boolean(pcbGroupObj);
      mesh.position.z = spec.z + pcbLift * pcbF + (hasVisiblePcb ? 10 * screwF : 0);
      mesh.rotation.z = screwF * Math.PI * 4;
    } else if (spec.group === "screen") {
      mesh.visible = state.showWallScreenFrames || state.showLidScreenFrames;
      mesh.position.set(spec.x, spec.y, spec.z);
      if (spec.rot) {
        mesh.rotation.order = "ZYX";
        mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
      }
    } else {
      mesh.visible = state.showLid;
      mesh.position.z = spec.z + spec.dir * lidScrewLift + stackTopOffset;
      mesh.rotation.z = spec.dir * screwF * Math.PI * 4;
    }
  }
}

function setMeshFade(mesh: THREE.Mesh | null | undefined, lidF: number): void {
  if (!(mesh?.material instanceof THREE.MeshStandardMaterial)) return;
  mesh.material.transparent = lidF > 0.01;
  mesh.material.opacity = lidF > 0.01 ? 1 - 0.28 * lidF : 1;
  mesh.material.needsUpdate = true;
}

function applySlideLidPose(
  lidGroupObj: THREE.Group,
  lidT: number,
  lidF: number,
  hasVisiblePcb: boolean,
): { x: number; y: number } {
  const entry = getSlideEntryWall(state.model);
  const slideSpan = entry === "left" || entry === "right" ? state.model.width : state.model.depth;
  const slideOut = (hasVisiblePcb ? Math.max(24, slideSpan + 8) : 24) * lidF;
  const isTopSlide = getSlideStyle(state.model) !== "inner";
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
  return {
    x: lidGroupObj.position.x,
    y: isTopSlide ? lidGroupObj.position.y - state.model.depth : lidGroupObj.position.y,
  };
}

function applyOpenLidPose(
  lidGroupObj: THREE.Group,
  lidT: number,
  lidLift: number,
  lidF: number,
  hasVisiblePcb: boolean,
): { x: number; y: number } {
  const slope = getConsoleSlopeMetrics(state.model);
  if (slope.angleDeg > 0.1) {
    const rad = (slope.angleDeg * Math.PI) / 180;
    lidGroupObj.rotation.x = Math.PI + rad;
    lidGroupObj.position.y = state.model.depth - lidT * Math.sin(rad);
    lidGroupObj.position.z = slope.backH + lidT * Math.cos(rad) + lidLift * lidF;
    return { x: 0, y: 0 };
  }
  if (state.model.lidClosure === "slide") return applySlideLidPose(lidGroupObj, lidT, lidF, hasVisiblePcb);
  if (state.model.lidClosure === "swivel") {
    const { socketX, socketY, px, py } = getSwivelMetrics(state.model);
    const theta = (hasVisiblePcb ? -Math.PI * 0.65 : -Math.PI / 4) * lidF;
    const { position, rotation } = getSwivelLidTransform(socketX, px, py, state.model.height + lidT, theta, socketY);
    lidGroupObj.rotation.set(rotation[0], rotation[1], rotation[2]);
    lidGroupObj.position.set(position[0], position[1], position[2]);
    return { x: 0, y: 0 };
  }
  if (state.model.lidClosure === "hinge") {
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
    return { x: 0, y: 0 };
  }
  if (state.model.lidClosure === "clamshell") {
    lidGroupObj.rotation.set(Math.PI, 0, 0);
    lidGroupObj.position.set(0, state.model.depth, state.model.height + lidLift * lidF);
    return { x: 0, y: 0 };
  }
  if (state.model.lidClosure === "thread") {
    const spin = lidF * Math.PI * 2;
    const cx = state.model.width / 2;
    const cy = state.model.depth / 2;
    lidGroupObj.rotation.set(Math.PI, 0, spin);
    lidGroupObj.position.set(
      cx - (cx * Math.cos(spin) - cy * Math.sin(spin)),
      cy + (cx * Math.sin(spin) + cy * Math.cos(spin)),
      state.model.height + lidT + lidLift * lidF,
    );
    return { x: 0, y: 0 };
  }
  lidGroupObj.rotation.set(Math.PI, 0, 0);
  lidGroupObj.position.set(0, state.model.depth, state.model.height + lidT + lidLift * lidF);
  return { x: 0, y: 0 };
}

function updateStackGhosts(stackGhostGroupObj: THREE.Group | null, stackPitchZ: number): void {
  if (!stackGhostGroupObj) return;
  for (const child of stackGhostGroupObj.children) {
    const k = Number(child.userData.stackIndex ?? 0);
    if (k > 0) child.position.z = k * stackPitchZ;
  }
}

function updateAccessoryLifts(
  refs: LidDisplayRefs,
  viewport: ThreeViewport,
  f: number,
  liftPcb: boolean,
  pcbLift: number,
  pcbF: number,
  lidT: number,
): void {
  if (refs.pcbGroupObj) refs.pcbGroupObj.position.z = pcbLift * pcbF;
  if (refs.buttonsGroupObj) refs.buttonsGroupObj.position.z = liftPcb ? 10 * f : 0;
  if (refs.lidScreenFramesGroupObj) refs.lidScreenFramesGroupObj.position.z = liftPcb ? 10 * f : 0;
  if (refs.lidLipGroupObj) refs.lidLipGroupObj.position.z = lidT + 2 + (liftPcb ? 10 * f : 0);
  const explodeF = liftPcb ? f : 0;
  if (refs.dinGroupObj) refs.dinGroupObj.position.z = -12 * explodeF;
  if (refs.feetGroupObj) {
    refs.feetGroupObj.position.z = -6 * explodeF;
    viewport.setGroundZ(
      -getFeetMetrics(state.model).footH - 6 * explodeF,
      state.model.width / 2,
      state.model.depth / 2,
    );
  } else {
    viewport.setGroundZ(0, state.model.width / 2, state.model.depth / 2);
  }
}

function applyFlatLidPose(lidGroupObj: THREE.Group, lidT: number): { x: number; y: number } {
  const isInnerSlide = state.model.lidClosure === "slide" && getSlideStyle(state.model) === "inner";
  const gapX = state.model.width + 16;
  if (isInnerSlide) {
    lidGroupObj.rotation.set(Math.PI, 0, 0);
    lidGroupObj.position.set(gapX, state.model.depth, lidT);
  } else {
    lidGroupObj.position.set(gapX, 0, 0);
  }
  return { x: gapX, y: 0 };
}

function updateLidGroupPose(
  refs: LidDisplayRefs,
  f: number,
  lidT: number,
  lidLift: number,
  lidF: number,
  hasVisiblePcb: boolean,
  stackTopOffset: number,
): { x: number; y: number } | null {
  const { lidGroupObj, lidMeshObj, lidLipGroupObj, lidGuidesGroupObj } = refs;
  if (!lidGroupObj) return null;
  lidGroupObj.visible = state.showLid;
  lidGroupObj.position.set(0, 0, 0);
  lidGroupObj.rotation.set(0, 0, 0);
  const isFlat = state.lidViewMode === "flat" && f <= 0.001;
  const lidVisualOffset = isFlat
    ? applyFlatLidPose(lidGroupObj, lidT)
    : applyOpenLidPose(lidGroupObj, lidT, lidLift, lidF, hasVisiblePcb);
  if (!isFlat && stackTopOffset > 0) lidGroupObj.position.z += stackTopOffset;
  setMeshFade(lidMeshObj, isFlat ? 0 : lidF);
  if (!isFlat) {
    setMeshFade(lidLipGroupObj?.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh | undefined, lidF);
  }
  if (lidGuidesGroupObj) lidGuidesGroupObj.visible = state.showLid && (isFlat || lidF > 0.5);
  return lidVisualOffset;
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
  const { pcbGroupObj, stackGhostGroupObj, assemblyScrews } = refs;
  const f = Math.max(0, Math.min(1, openFactor));
  const stackActive = isStackableActive(state.model) && state.stackPreviewCount > 0;
  const stackPitchZ = state.model.height - STACKABLE.stepHeightMm + 12 * f;
  const stackTopOffset = stackActive ? state.stackPreviewCount * stackPitchZ : 0;
  updateStackGhosts(stackGhostGroupObj, stackPitchZ);

  const hasVisiblePcb = liftPcb && state.showPcb && Boolean(pcbGroupObj);
  const hasLidScrews = assemblyScrews.some((s) => s.spec.group === "lid");
  const { lidF, pcbF, screwF } = getAssemblyAnimationFactors(f, state.model.lidClosure, hasVisiblePcb, hasLidScrews);
  const pcbLift = hasVisiblePcb ? state.model.height + 6 : 0;
  const lidLift = hasVisiblePcb ? state.model.height + 24 : 15;
  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
  updateAccessoryLifts(refs, viewport, f, liftPcb, pcbLift, pcbF, lidT);
  updateScrewsDisplay(refs, { f, liftPcb, hasVisiblePcb, lidLift, pcbLift, pcbF, screwF, stackTopOffset });
  const lidVisualOffset = updateLidGroupPose(refs, f, lidT, lidLift, lidF, hasVisiblePcb, stackTopOffset);
  if (lidVisualOffset === null) return null;
  onAfterSync();
  viewport.renderer.shadowMap.needsUpdate = true;
  viewport.invalidate();
  return lidVisualOffset;
}
