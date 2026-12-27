import * as THREE from "three";
import type { PcbHole, PcbPort } from "../../cad/importers/pcbImport";
import { DEFAULT_PCB_THICKNESS_MM, type PcbSpec } from "../../cad/pcb/pcbLayout";
import { unrotateHolePoint } from "../../cad/importers/photoPcb";
import { layoutStrokeText, measureStrokeText } from "../../cad/enclosure/strokeFont";
export {
  collectAssemblyInserts,
  collectAssemblyScrews,
  makeBrassInsertMesh,
  makeScrewMesh,
  type AssemblyScrewSpec,
} from "./assemblyHardware";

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
  const pcbThick = DEFAULT_PCB_THICKNESS_MM;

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

function addPcbPorts(
  group: THREE.Group,
  ports: readonly PcbPort[],
  origW: number,
  origD: number,
  rotDeg: number,
  thickness: number,
): void {
  if (ports.length === 0) return;
  const portMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.35, metalness: 0.65 });
  for (const rawPort of ports) {
    const port = unrotatePort(rawPort, origW, origD, rotDeg);
    const portDepth = port.shape === "rect" ? 13 : 6;
    const isFrontBack = port.wall === "front" || port.wall === "back";
    const portGeo = new THREE.BoxGeometry(
      isFrontBack ? port.width : portDepth,
      isFrontBack ? portDepth : port.width,
      port.height,
    );
    const portMesh = new THREE.Mesh(portGeo, portMat);
    portMesh.name = "pcb-port";
    const zBottom = Math.max(thickness, thickness + port.centerAbovePcb - port.height / 2);
    const px = port.wall === "left" ? portDepth / 2 - 1 : port.wall === "right" ? origW - portDepth / 2 + 1 : port.pos;
    const py = port.wall === "front" ? portDepth / 2 - 1 : port.wall === "back" ? origD - portDepth / 2 + 1 : port.pos;
    portMesh.position.set(px, py, zBottom + port.height / 2);
    group.add(portMesh);
  }
}

export interface PcbGroupOpts {
  name: string;
  holes: readonly PcbHole[];
  origW: number;
  origD: number;
  rotDeg: number;
  pcbMat: THREE.Material;
  edgeMat: THREE.LineBasicMaterial;
  ports?: readonly PcbPort[];
}

/** Builds an extruded PCB preview with mounting holes. */
export function makePcbGroup({
  name,
  holes,
  origW,
  origD,
  rotDeg,
  pcbMat,
  edgeMat,
  ports = [],
}: PcbGroupOpts): THREE.Group {
  const { group, thickness } = makePcbSlabGroup(holes, origW, origD, rotDeg, pcbMat, edgeMat);
  addPcbPorts(group, ports, origW, origD, rotDeg, thickness);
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

/**
 * Compute world position and XYZ Euler rotation for a swivel lid so that its
 * local pivot socket `(inset, inset, 0)` stays centered on `(px, py, z)`.
 */
export {
  getSwivelLidTransform,
  getHingeLidTransform,
  demoOpenFactorAt,
  getAssemblyAnimationFactors,
  computeFitCameraPose,
} from "./sceneAnimation";
