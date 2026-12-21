import * as THREE from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import {
  analyzeEasyEdaObj,
  boundsInfoFromBox,
  computeObjOffset,
  extractObjFromZip,
  type ObjBoundsInfo,
} from "../../cad/importers/easyedaObj";
import type { PcbHole, PcbPort } from "../../cad/importers/pcbImport";
import type { PcbSpec } from "../../cad/pcb/pcbLayout";
import { unrotateHolePoint } from "../../cad/importers/photoPcb";
import type { SavedPcb3dSource } from "../../cad/project/project";
import { layoutStrokeText, measureStrokeText } from "../../cad/enclosure/strokeFont";
import {
  getScrewSpec,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  getSlideStyle,
  getSwivelMetrics,
  resolveLidScrews,
  type EnclosureModel,
  type ScrewSpec,
} from "../../cad/enclosure/enclosureTypes";
import type { I18nKey } from "../i18n";

/** Common connector and hardware cutout presets (dimensions in mm, including clearance). */
export const CUTOUT_PRESETS: {
  labelKey: I18nKey;
  label: string;
  width: number;
  height: number;
  shape: "round" | "rect" | "slot";
}[] = [
  { labelKey: "preset.usbc", label: "USB-C", width: 11.5, height: 5.2, shape: "slot" },
  { labelKey: "preset.microusb", label: "Micro-USB", width: 9.5, height: 4.5, shape: "slot" },
  { labelKey: "preset.usba", label: "USB-A", width: 14.5, height: 7.0, shape: "rect" },
  { labelKey: "preset.sma", label: "SMA Antenna", width: 6.5, height: 6.5, shape: "round" },
  { labelKey: "preset.dc55", label: "DC Jack 5.5", width: 8.2, height: 8.2, shape: "round" },
  { labelKey: "preset.led5", label: "5 mm LED", width: 5.2, height: 5.2, shape: "round" },
  { labelKey: "preset.btn12", label: "12 mm Button", width: 12.2, height: 12.2, shape: "round" },
  { labelKey: "preset.switch", label: "Toggle Switch", width: 13.2, height: 8.8, shape: "rect" },
  { labelKey: "preset.oled096", label: '0.96" OLED', width: 26.0, height: 14.5, shape: "rect" },
  { labelKey: "preset.rj45", label: "RJ45 Ethernet", width: 16.5, height: 14.0, shape: "rect" },
];

/** Appends a hover-revealed action button bar (move, edit, delete) to a sidebar list row. */
export function attachRowHoverActions(
  row: HTMLElement,
  actions: { icon: string; title: string; del?: boolean; onClick: () => void }[],
): void {
  if (actions.length === 0) return;
  const bar = document.createElement("div");
  bar.className = "row-hover-actions";
  for (const act of actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = act.del ? "row-hover-btn del" : "row-hover-btn";
    btn.title = act.title;
    btn.textContent = act.icon;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      act.onClick();
    });
    bar.appendChild(btn);
  }
  row.appendChild(bar);
}

/** Triggers a browser file download for `blob` under `filename` and revokes the temporary object URL. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Wraps flat CAD mesh buffers in a Three.js Group with shaded faces and sharp crease edges. */
export function meshDataToThreeGroup(
  meshData: { vertices: ArrayLike<number>; normals: ArrayLike<number>; triangles: number[] | Uint32Array },
  color: number,
  opacity = 1,
): THREE.Group {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(meshData.vertices, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(meshData.normals, 3));
  geom.setIndex(
    Array.isArray(meshData.triangles) ? meshData.triangles : new THREE.Uint32BufferAttribute(meshData.triangles, 1),
  );

  const g = new THREE.Group();
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.06,
      roughness: 0.56,
      transparent: opacity < 1,
      opacity,
    }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  g.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geom, 28),
      new THREE.LineBasicMaterial({ color: 0x090c10, transparent: true, opacity: 0.25 }),
    ),
  );
  return g;
}

const photoTextureCache = new Map<string, { texture: THREE.Texture; users: number }>();
const photoTextureMaterials = new WeakMap<THREE.Material, string>();
const photoTextureLoader = new THREE.TextureLoader();

/** Returns explicit PCB mounting holes or synthesizes 4 corner holes from `holeInset` to match generated standoffs. */
export function resolvePreviewPcbHoles(
  spec: { holes?: readonly PcbHole[]; holeInset?: number } | undefined,
  width: number,
  depth: number,
): readonly PcbHole[] {
  if (spec?.holes && spec.holes.length > 0) return spec.holes;
  const inset = spec?.holeInset ?? 0;
  if (inset <= 0 || width < inset * 2 + 4 || depth < inset * 2 + 4) return [];
  return [
    { x: inset, y: inset, diameter: 2.8 },
    { x: width - inset, y: inset, diameter: 2.8 },
    { x: inset, y: depth - inset, diameter: 2.8 },
    { x: width - inset, y: depth - inset, diameter: 2.8 },
  ];
}

function makePcbSlabGroup(
  holes: readonly PcbHole[],
  origW: number,
  origD: number,
  rotDeg: number,
  pcbMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
): { group: THREE.Group; shape: THREE.Shape; thickness: number } {
  const g = new THREE.Group();
  const pcbThick = 1.6;

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(origW, 0);
  shape.lineTo(origW, origD);
  shape.lineTo(0, origD);
  shape.closePath();

  for (const h of holes) {
    const { x: hx, y: hy } = unrotateHolePoint(h.x, h.y, origW, origD, rotDeg);
    const maxR = Math.min(hx - 0.15, origW - hx - 0.15, hy - 0.15, origD - hy - 0.15);
    const rad = Math.min(h.diameter / 2, maxR);
    if (rad >= 0.4) {
      const holePath = new THREE.Path();
      holePath.absarc(hx, hy, rad, 0, Math.PI * 2, true);
      shape.holes.push(holePath);
    }
  }

  const slabGeom = new THREE.ExtrudeGeometry(shape, { depth: pcbThick, bevelEnabled: false, curveSegments: 24 });
  const slab = new THREE.Mesh(slabGeom, pcbMat);
  g.add(slab);
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(slabGeom, 28), edgeMat));

  return { group: g, shape, thickness: pcbThick };
}

function unrotatePort(port: PcbPort, origW: number, origD: number, rotDeg: number): PcbPort {
  const steps = ((Math.round(rotDeg / 90) % 4) + 4) % 4;
  if (steps === 0) return port;
  let curW = steps % 2 === 1 ? origD : origW;
  let curD = steps % 2 === 1 ? origW : origD;
  let wall = port.wall;
  let pos = port.pos;
  for (let i = 0; i < steps; i++) {
    if (wall === "right") {
      wall = "front";
    } else if (wall === "back") {
      wall = "right";
      pos = curW - pos;
    } else if (wall === "left") {
      wall = "back";
    } else {
      wall = "left";
      pos = curW - pos;
    }
    const prevW = curW;
    curW = curD;
    curD = prevW;
  }
  return { ...port, wall, pos };
}

/** Builds an extruded PCB preview with mounting holes. */
export function makePcbGroup(
  name: string,
  holes: readonly PcbHole[],
  origW: number,
  origD: number,
  rotDeg: number,
  pcbMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
  ports: readonly PcbPort[] = [],
): THREE.Group {
  const { group, thickness } = makePcbSlabGroup(holes, origW, origD, rotDeg, pcbMat, edgeMat);
  if (ports.length > 0) {
    const portMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.35, metalness: 0.65 });
    for (const rawPort of ports) {
      const port = unrotatePort(rawPort, origW, origD, rotDeg);
      const portDepth = port.shape === "rect" ? 13 : 6;
      const sx = port.wall === "front" || port.wall === "back" ? port.width : portDepth;
      const sy = port.wall === "front" || port.wall === "back" ? portDepth : port.width;
      const portGeo = new THREE.BoxGeometry(sx, sy, port.height);
      const portMesh = new THREE.Mesh(portGeo, portMat);
      portMesh.name = "pcb-port";
      const zBottom = Math.max(thickness, thickness + port.centerAbovePcb - port.height / 2);
      const px =
        port.wall === "left" ? portDepth / 2 - 1 : port.wall === "right" ? origW - portDepth / 2 + 1 : port.pos;
      const py =
        port.wall === "front" ? portDepth / 2 - 1 : port.wall === "back" ? origD - portDepth / 2 + 1 : port.pos;
      portMesh.position.set(px, py, zBottom + port.height / 2);
      group.add(portMesh);
    }
  }
  const label = name.replace(/[_-]+/g, " ").trim();
  if (!label) return group;

  const maxWidth = origW - 4;
  const maxHeight = origD - 4;
  const baseFontSize = Math.min(2.4, origW * 0.14, origD * 0.14);
  const lines: string[] = [];
  let currentLine = "";
  for (const word of label.split(/\s+/)) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (currentLine && measureStrokeText(candidate, baseFontSize).width > maxWidth) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = candidate;
    }
  }
  if (currentLine) lines.push(currentLine);

  const text = lines.join("\n");
  const unitSize = measureStrokeText(text, 1);
  const fontSize = Math.min(baseFontSize, maxWidth / unitSize.width, maxHeight / unitSize.height);
  if (fontSize < 0.8) return group;

  const layout = layoutStrokeText(text, fontSize);
  if (layout.segments.length === 0) return group;
  const positions: number[] = [];
  for (const [x1, y1, x2, y2] of layout.segments) positions.push(x1, y1, 0, x2, y2, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const pcbLabel = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: 0xe8f0e8, toneMapped: false }),
  );
  pcbLabel.name = "pcb-name-label";
  pcbLabel.position.set(origW / 2, origD / 2, thickness + 0.03);
  group.add(pcbLabel);
  return group;
}

/** Builds an extruded PCB slab with mounting holes and a UV-mapped top photo plane. */
export function makePhotoPcbGroup(
  spec: PcbSpec,
  origW: number,
  origD: number,
  rotDeg: number,
  pcbMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
): THREE.Group {
  const holes = resolvePreviewPcbHoles(
    spec,
    rotDeg === 90 || rotDeg === 270 ? origD : origW,
    rotDeg === 90 || rotDeg === 270 ? origW : origD,
  );
  const { group: g, shape, thickness: pcbThick } = makePcbSlabGroup(holes, origW, origD, rotDeg, pcbMat, edgeMat);
  const photoDataUrl = spec.photoDataUrl!;
  let cachedTexture = photoTextureCache.get(photoDataUrl);
  if (!cachedTexture) {
    const texture = photoTextureLoader.load(photoDataUrl);
    texture.colorSpace = THREE.SRGBColorSpace;
    cachedTexture = { texture, users: 0 };
    photoTextureCache.set(photoDataUrl, cachedTexture);
  }
  cachedTexture.users++;
  const topGeom = new THREE.ShapeGeometry(shape, 24);
  const posAttr = topGeom.attributes.position;
  const uvAttr = topGeom.attributes.uv;
  const mirrorU = Boolean(spec.flippedFace);
  for (let i = 0; i < posAttr.count; i++) {
    const u = posAttr.getX(i) / origW;
    uvAttr.setXY(i, mirrorU ? 1 - u : u, posAttr.getY(i) / origD);
  }
  uvAttr.needsUpdate = true;

  // Lift photo plane slightly above the 1.6 mm slab to prevent z-fighting
  const photoMaterial = new THREE.MeshBasicMaterial({ map: cachedTexture.texture });
  photoTextureMaterials.set(photoMaterial, photoDataUrl);
  const topPlane = new THREE.Mesh(topGeom, photoMaterial);
  topPlane.position.set(0, 0, pcbThick + 0.04);
  g.add(topPlane);
  return g;
}

/** Disposes geometries/materials under `root`, skipping cached PCB 3D models (`shared3d`). */
export function disposeSceneObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o.userData?.shared3d) return;
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Line) {
      o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        const photoDataUrl = photoTextureMaterials.get(m);
        if (photoDataUrl) {
          photoTextureMaterials.delete(m);
          const cachedTexture = photoTextureCache.get(photoDataUrl);
          if (cachedTexture && --cachedTexture.users === 0) {
            photoTextureCache.delete(photoDataUrl);
            cachedTexture.texture.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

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
export function buildPcb3dFromText(
  objText: string,
  mtlText: string | undefined,
  boardName: string,
  jsonOrigin?: { minX: number; maxY: number },
): { group: THREE.Group; info: ObjBoundsInfo; name: string; alignedToJson: boolean; source: SavedPcb3dSource } {
  const objLoader = new OBJLoader();
  if (mtlText) {
    // EasyEDA appends non-standard `endmtl` lines that break Three.js MTLLoader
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

  const upgradeMaterial = (m: THREE.Material): THREE.MeshStandardMaterial => {
    const cached = upgradedMaterials.get(m);
    if (cached) return cached;

    const baseColor = "color" in m && m.color instanceof THREE.Color ? m.color.clone() : new THREE.Color(0xcccccc);
    const srgb = { r: 0, g: 0, b: 0 };
    baseColor.getRGB(srgb, THREE.SRGBColorSpace);
    const isBoardSubstrate =
      m.name === "mtl1" ||
      (Math.abs(srgb.r - 0.62) < 0.1 && Math.abs(srgb.g - 0.62) < 0.1 && Math.abs(srgb.b - 0.36) < 0.1);
    if (isBoardSubstrate) baseColor.setHex(0x143e73);

    const lum = 0.299 * srgb.r + 0.587 * srgb.g + 0.114 * srgb.b;
    if (!isBoardSubstrate && lum < 0.28) baseColor.setHex(0x2a303a);

    const isWhitePlastic = !isBoardSubstrate && lum > 0.88 && Math.abs(srgb.r - srgb.b) < 0.08;
    const isSilverMetal = !isBoardSubstrate && !isWhitePlastic && lum > 0.62 && Math.abs(srgb.r - srgb.b) < 0.08;
    const next = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: isBoardSubstrate ? 0.35 : isSilverMetal ? 0.32 : 0.45,
      metalness: isSilverMetal ? 0.28 : 0.05,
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
    objText = await file.text();
  }
  return buildPcb3dFromText(objText, mtlText, boardName, jsonOrigin);
}

/**
 * Compute world position and XYZ Euler rotation for a swivel lid so that its
 * local pivot socket `(inset, inset, 0)` stays centered on `(px, py, z)`.
 */
export function getSwivelLidTransform(
  socketX: number,
  px: number,
  py: number,
  z: number,
  theta: number,
  socketY = socketX,
): { position: [number, number, number]; rotation: [number, number, number] } {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    rotation: [Math.PI, 0, theta],
    position: [px - (socketX * c - socketY * s), py + (socketX * s + socketY * c), z],
  };
}

/**
 * Compute world position and XYZ Euler rotation for a hinged lid so that its
 * rear pin axis `(0, -yOffset, pivotZ)` stays pinned to `(0, depth + yOffset, height + lidT - pivotZ)`
 * while swinging open by `angleRad` (0 = closed, Math.PI / 4 = 45 deg open).
 */
export function getHingeLidTransform(
  depth: number,
  height: number,
  lidT: number,
  yOffset: number,
  pivotZ: number,
  angleRad: number,
): { position: [number, number, number]; rotation: [number, number, number] } {
  const rx = Math.PI - angleRad;
  const c = Math.cos(rx);
  const s = Math.sin(rx);
  return {
    rotation: [rx, 0, 0],
    position: [0, depth + yOffset - (-yOffset * c - pivotZ * s), height + lidT - pivotZ - (-yOffset * s + pivotZ * c)],
  };
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** Returns the normalized open factor `[0, 1]` for the assembly demo animation over a 4.8s cycle. */
export function demoOpenFactorAt(elapsedMs: number): number {
  const cycle = elapsedMs % 4800;
  if (cycle < 1600) return easeInOutQuad(cycle / 1600);
  if (cycle < 2400) return 1;
  if (cycle < 4000) return easeInOutQuad(1 - (cycle - 2400) / 1600);
  return 0;
}

/**
 * Splits assembly open progress into lid and PCB factors so sliding/swinging lids
 * clear the enclosure before internal PCBs lift upward.
 */
export function getAssemblyAnimationFactors(
  openFactor: number,
  lidClosure: string | undefined,
  hasVisiblePcb: boolean,
  hasLidScrews = false,
): { lidF: number; pcbF: number; screwF: number } {
  const f = Math.max(0, Math.min(1, openFactor));
  const screwF = Math.min(1, f / 0.25);
  const restF = hasLidScrews ? Math.max(0, (f - 0.25) / 0.75) : f;
  if (!hasVisiblePcb) return { lidF: restF, pcbF: restF, screwF };
  if (lidClosure === "slide") {
    return {
      lidF: Math.min(1, restF / 0.45),
      pcbF: Math.max(0, (restF - 0.45) / 0.55),
      screwF,
    };
  }
  if (lidClosure === "swivel" || lidClosure === "hinge") {
    return {
      lidF: Math.min(1, restF / 0.5),
      pcbF: Math.max(0, (restF - 0.35) / 0.65),
      screwF,
    };
  }
  return { lidF: restF, pcbF: restF, screwF };
}

/**
 * Computes a tight isometric camera position and orbit target around the enclosure
 * so the box fills ~60–65% of the viewport regardless of its dimensions.
 */
export function computeFitCameraPose(
  width: number,
  depth: number,
  height: number,
  fovDeg: number,
  aspect: number,
): { position: [number, number, number]; target: [number, number, number] } {
  const target: [number, number, number] = [width / 2, depth / 2, height / 2];
  const radius = Math.hypot(width, depth, height + 18) / 2;
  const halfFov = (fovDeg * Math.PI) / 360;
  const hHalfFov = Math.atan(Math.tan(halfFov) * Math.max(0.5, aspect));
  const minHalfFov = Math.min(halfFov, hHalfFov);
  const dist = (radius / Math.sin(minHalfFov)) * 1.12;
  const dx = 1.15;
  const dy = -1.05;
  const dz = 0.92;
  const len = Math.hypot(dx, dy, dz);
  return {
    target,
    position: [target[0] + (dx / len) * dist, target[1] + (dy / len) * dist, target[2] + (dz / len) * dist],
  };
}

export interface AssemblyScrewSpec {
  x: number;
  y: number;
  z: number;
  dir: 1 | -1;
  spec: ScrewSpec;
  length: number;
  group: "lid" | "pcb";
}

/** Collects world-space screw positions and sizes for assembly/exploded visualization. */
export function collectAssemblyScrews(
  model: EnclosureModel,
  lidThickness: number,
  includePcbScrews: boolean,
): AssemblyScrewSpec[] {
  const out: AssemblyScrewSpec[] = [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const lidT = Math.max(1.2, lidThickness);

  if (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) {
    const spec = getScrewSpec(model.screwSize ?? "M3");
    const dir: 1 | -1 = model.screwsInverted ? -1 : 1;
    const z = model.screwsInverted ? 0 : model.height + (model.lidClosure === "clamshell" ? 0 : lidT);
    const length = model.screwsInverted
      ? Math.min(12, Math.max(5, model.floorThickness + 5))
      : Math.min(12, Math.max(5, lidT + 4));
    for (const { x, y } of resolveLidScrews(model)) {
      out.push({ x, y, z, dir, spec, length, group: "lid" });
    }
  } else if (model.lidClosure === "slide" && getSlideStyle(model) === "inner" && model.slideLockScrew) {
    if (!excluded.has("lid_lock")) {
      const [lx, ly] = getSlideLockScrewPos(model);
      const groove = getSlideGrooveMetrics(model);
      const spec = getScrewSpec(model.screwSize ?? "M3");
      out.push({
        x: lx,
        y: ly,
        z: groove.grooveZ + 0.15 + lidT,
        dir: 1,
        spec,
        length: Math.min(10, Math.max(4, lidT + 3)),
        group: "lid",
      });
    }
  } else if (model.lidClosure === "swivel" && (model.swivelMode ?? "screw") === "screw") {
    const { px, py } = getSwivelMetrics(model);
    const spec = getScrewSpec("M3");
    out.push({
      x: px,
      y: py,
      z: model.height + lidT,
      dir: 1,
      spec,
      length: Math.min(10, Math.max(5, lidT + 4)),
      group: "lid",
    });
  }

  if (includePcbScrews) {
    const floor = model.floorThickness ?? 2;
    const pcbSpec = getScrewSpec("M3");
    for (const f of model.features) {
      if (f.kind !== "standoff") continue;
      out.push({
        x: f.x,
        y: f.y,
        z: floor + f.height + 1.6,
        dir: 1,
        spec: pcbSpec,
        length: 5,
        group: "pcb",
      });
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

/** Collects world-space brass heat-set insert positions for 3D viewport visualization. */
export function collectAssemblyInserts(model: EnclosureModel): AssemblyInsertSpec[] {
  if (!model.heatSetInserts || !model.hollow) return [];
  const out: AssemblyInsertSpec[] = [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const floor = model.floorThickness ?? 2;
  const maxColH = Math.max(2, model.height - floor - 0.5);

  if (
    (model.lidClosure === "screws" || (model.lidClosure === "clamshell" && model.clamshellScrews)) &&
    !model.screwsInverted
  ) {
    const spec = getScrewSpec(model.screwSize ?? "M3", true);
    const h = Math.min(5.7, maxColH);
    for (const { x, y } of resolveLidScrews(model)) {
      out.push({ x, y, zTop: model.height, boreR: spec.pilotRadius, height: h });
    }
  } else if (model.lidClosure === "slide" && getSlideStyle(model) === "inner" && model.slideLockScrew) {
    if (!excluded.has("lid_slide_lock")) {
      const [lx, ly] = getSlideLockScrewPos(model);
      const groove = getSlideGrooveMetrics(model);
      const spec = getScrewSpec(model.screwSize ?? "M3", true);
      out.push({ x: lx, y: ly, zTop: groove.grooveZ, boreR: spec.pilotRadius, height: Math.min(5.0, maxColH) });
    }
  } else if (model.lidClosure === "swivel" && (model.swivelMode ?? "screw") === "screw") {
    const { px, py } = getSwivelMetrics(model);
    const spec = getScrewSpec("M3", true);
    out.push({ x: px, y: py, zTop: model.height, boreR: spec.pilotRadius, height: Math.min(5.0, maxColH) });
  }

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
