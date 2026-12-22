import * as THREE from "three";
import { getLidScrewPositions, type EnclosureModel } from "../../cad/enclosure/enclosure";
import type { I18nKey } from "../i18n";
import {
  collectAssemblyInserts,
  collectAssemblyScrews,
  makeBrassInsertMesh,
  makeScrewMesh,
  type AssemblyScrewSpec,
} from "./sceneHelpers";

export function buildScrewGuidesGroup(model: EnclosureModel): THREE.Group | null {
  if (model.lidClosure !== "screws") return null;
  const lift = 15;
  const guidesGroup = new THREE.Group();
  const dashMat = new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 2, gapSize: 1.5 });
  for (const [sx, sy] of getLidScrewPositions(model)) {
    const lineGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(sx, sy, model.height),
      new THREE.Vector3(sx, sy, model.height + lift),
    ]);
    const line = new THREE.Line(lineGeom, dashMat);
    line.computeLineDistances();
    guidesGroup.add(line);
  }
  return guidesGroup;
}

export function buildAssemblyScrewsGroup(
  model: EnclosureModel,
  lidT: number,
  hasPlacements: boolean,
): { group: THREE.Group; items: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] } | null {
  const screwSpecs = collectAssemblyScrews(model, lidT, hasPlacements);
  if (screwSpecs.length === 0) return null;
  const sGroup = new THREE.Group();
  const items: { mesh: THREE.Group; spec: AssemblyScrewSpec }[] = [];
  const screwMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 });
  const screwEdgeMat = new THREE.LineBasicMaterial({ color: 0x334155 });
  for (const sp of screwSpecs) {
    const mesh = makeScrewMesh(sp.spec, sp.length, sp.dir, screwMat, screwEdgeMat);
    mesh.position.set(sp.x, sp.y, sp.z);
    sGroup.add(mesh);
    items.push({ mesh, spec: sp });
  }
  sGroup.visible = false;
  return { group: sGroup, items };
}

export function buildAssemblyInsertsGroup(model: EnclosureModel): THREE.Group | null {
  const insertSpecs = collectAssemblyInserts(model);
  if (insertSpecs.length === 0) return null;
  const iGroup = new THREE.Group();
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.78, roughness: 0.26 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  for (const ins of insertSpecs) {
    const mesh = makeBrassInsertMesh(ins.boreR, ins.height, brassMat, darkMat);
    mesh.position.set(ins.x, ins.y, ins.zTop);
    iGroup.add(mesh);
  }
  return iGroup;
}

export function renderPrintWarningsBanner(
  printWarningEl: HTMLElement,
  warnings: string[],
  model: EnclosureModel,
  t: (key: I18nKey) => string,
  onSplitLid: () => void,
): void {
  if (warnings.length === 0) {
    printWarningEl.style.display = "none";
    return;
  }
  printWarningEl.replaceChildren();
  for (let i = 0; i < warnings.length; i++) {
    const k = warnings[i]!;
    if (i > 0) printWarningEl.appendChild(document.createElement("br"));
    printWarningEl.appendChild(document.createTextNode(`⚠ ${t(`warn.${k}` as I18nKey)}`));
    if (k === "lidEmbossOverhang" && model.lidClosure === "snap") {
      const splitBtn = document.createElement("button");
      splitBtn.type = "button";
      splitBtn.className = "small";
      splitBtn.style.marginLeft = "8px";
      splitBtn.textContent = t("warn.splitLidAction");
      splitBtn.addEventListener("click", onSplitLid);
      printWarningEl.appendChild(splitBtn);
    }
  }
  printWarningEl.style.display = "block";
}
