import * as THREE from "three";
import { CadError } from "../../cad/errors";
import {
  analyzeEasyEdaObj,
  boundsInfoFromBox,
  computeObjOffset,
  extractObjFromZip,
  type ObjBoundsInfo,
} from "../../cad/importers/easyedaObj";
import type { SavedPcb3dSource } from "../../cad/project/project";

/** Disposes the geometry and materials owned by a cached EasyEDA PCB model. */
export function disposePcb3dModel(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Line) {
      geometries.add(o.geometry);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const material of mats) materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/**
 * Parses an EasyEDA OBJ/MTL 3D model, upgrades raw materials to PBR for readable contrast,
 * scales from 10 mil to mm, and aligns it to the local PCB origin.
 */
export async function buildPcb3dFromText(
  objText: string,
  mtlText: string | undefined,
  boardName: string,
  jsonOrigin?: { minX: number; maxY: number },
): Promise<{
  group: THREE.Group;
  info: ObjBoundsInfo;
  name: string;
  alignedToJson: boolean;
  source: SavedPcb3dSource;
}> {
  const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
  const objLoader = new OBJLoader();
  if (mtlText) {
    // EasyEDA appends non-standard `endmtl` lines that break Three.js MTLLoader
    const { MTLLoader } = await import("three/examples/jsm/loaders/MTLLoader.js");
    const cleanMtl = mtlText.replace(/^\s*endmtl\s*$/gm, "");
    const mtlLoader = new MTLLoader();
    const materials = mtlLoader.parse(cleanMtl, "");
    materials.preload();
    objLoader.setMaterials(materials);
  }

  const rawObj = objLoader.parse(objText);
  const upgradedMaterials = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let meshVertexCount = 0;

  const resolveUpgradedStyle = (m: THREE.Material, baseColor: THREE.Color) => {
    const srgb = { r: 0, g: 0, b: 0 };
    baseColor.getRGB(srgb, THREE.SRGBColorSpace);
    const isBoardSubstrate =
      m.name === "mtl1" ||
      (Math.abs(srgb.r - 0.62) < 0.1 && Math.abs(srgb.g - 0.62) < 0.1 && Math.abs(srgb.b - 0.36) < 0.1);
    const lum = 0.299 * srgb.r + 0.587 * srgb.g + 0.114 * srgb.b;
    if (isBoardSubstrate) baseColor.setHex(0x24724b);
    else if (lum < 0.28) baseColor.setHex(0x2a303a);
    const isNeutral = !isBoardSubstrate && Math.abs(srgb.r - srgb.b) < 0.08;
    const isSilverMetal = isNeutral && lum > 0.62 && lum <= 0.88;
    return {
      roughness: isBoardSubstrate ? 0.35 : isSilverMetal ? 0.32 : 0.45,
      metalness: isSilverMetal ? 0.28 : 0.05,
    };
  };

  const upgradeMaterial = (m: THREE.Material): THREE.MeshStandardMaterial => {
    const cached = upgradedMaterials.get(m);
    if (cached) return cached;
    const baseColor = "color" in m && m.color instanceof THREE.Color ? m.color.clone() : new THREE.Color(0xcccccc);
    const { roughness, metalness } = resolveUpgradedStyle(m, baseColor);
    const next = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness,
      metalness,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    upgradedMaterials.set(m, next);
    m.dispose();
    return next;
  };

  rawObj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const posAttr = child.geometry.getAttribute("position");
      if (posAttr && posAttr.itemSize >= 3) {
        const arr = posAttr.array;
        const stride = posAttr.itemSize;
        for (let i = 0; i < arr.length; i += stride) {
          const x = arr[i];
          const y = arr[i + 1];
          const z = arr[i + 2];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
        meshVertexCount += posAttr.count;
      }

      child.material = Array.isArray(child.material)
        ? child.material.map(upgradeMaterial)
        : upgradeMaterial(child.material);
      child.userData.shared3d = true;
    }
  });

  const info = meshVertexCount > 0 ? boundsInfoFromBox(minX, maxX, minY, maxY, minZ, maxZ) : analyzeEasyEdaObj(objText);

  rawObj.scale.setScalar(info.scale);
  const offset = computeObjOffset(info, jsonOrigin);
  rawObj.position.set(offset.x, offset.y, offset.z);
  const wrapper = new THREE.Group();
  wrapper.add(rawObj);
  return {
    group: wrapper,
    info,
    name: boardName,
    alignedToJson: offset.alignedToJson,
    source: { name: boardName, objText, mtlText, jsonOrigin },
  };
}

const MAX_OBJ_FILE_BYTES = 64 * 1024 * 1024;

/** Reads an uploaded `.obj` or `.zip` file and builds a scaled, origin-aligned Three.js PCB preview group. */
export async function parseAndBuildPcb3d(
  file: File,
  jsonOrigin?: { minX: number; maxY: number },
): Promise<{
  group: THREE.Group;
  info: ObjBoundsInfo;
  name: string;
  alignedToJson: boolean;
  source: SavedPcb3dSource;
}> {
  let objText: string;
  let mtlText: string | undefined;
  let boardName = file.name.replace(/\.(zip|obj)$/i, "");

  if (file.name.toLowerCase().endsWith(".zip")) {
    const extracted = await extractObjFromZip(await file.arrayBuffer());
    objText = extracted.objText;
    mtlText = extracted.mtlText;
    boardName = extracted.name;
  } else {
    if (file.size > MAX_OBJ_FILE_BYTES) {
      throw new CadError("ERR_ZIP_TOO_LARGE", "The 3D .obj file exceeds the supported size limit.");
    }
    objText = await file.text();
  }
  return buildPcb3dFromText(objText, mtlText, boardName, jsonOrigin);
}
