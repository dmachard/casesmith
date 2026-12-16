import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  computeFitCameraPose,
  demoOpenFactorAt,
  disposePcb3dModel,
  disposeSceneObject,
  getAssemblyAnimationFactors,
  getHingeLidTransform,
  getSwivelLidTransform,
  makePcbGroup,
  makePhotoPcbGroup,
  resolvePreviewPcbHoles,
} from "../src/ui/viewport/sceneHelpers";

describe("3D PCB model disposal", () => {
  it("cuts imported mounting holes into the fallback PCB preview", () => {
    const board = makePcbGroup(
      "AHT20",
      [{ x: 5, y: 5, diameter: 4 }],
      20,
      20,
      0,
      new THREE.MeshStandardMaterial(),
      new THREE.LineBasicMaterial(),
    );
    board.updateMatrixWorld(true);
    const mesh = board.children.find((child): child is THREE.Mesh => child instanceof THREE.Mesh);
    if (!mesh) throw new Error("PCB preview did not create its board mesh.");
    expect(board.children.find((child) => child.name === "pcb-name-label")).toBeDefined();

    const raycaster = new THREE.Raycaster();
    raycaster.set(new THREE.Vector3(5, 5, 3), new THREE.Vector3(0, 0, -1));
    expect(raycaster.intersectObject(mesh)).toHaveLength(0);

    raycaster.set(new THREE.Vector3(10, 10, 3), new THREE.Vector3(0, 0, -1));
    expect(raycaster.intersectObject(mesh).length).toBeGreaterThan(0);
    disposeSceneObject(board);
  });

  it("disposes shared cached geometry and materials once without disposing them during scene cleanup", () => {
    const root = new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.MeshStandardMaterial();
    const firstMesh = new THREE.Mesh(geometry, material);
    const secondMesh = new THREE.Mesh(geometry, material);
    firstMesh.userData.shared3d = true;
    secondMesh.userData.shared3d = true;
    root.add(firstMesh, secondMesh);
    const disposeGeometry = vi.spyOn(geometry, "dispose");
    const disposeMaterial = vi.spyOn(material, "dispose");

    disposeSceneObject(root);

    expect(disposeGeometry).not.toHaveBeenCalled();
    expect(disposeMaterial).not.toHaveBeenCalled();

    disposePcb3dModel(root);

    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
  });

  it("keeps a shared photo texture until its last scene user is disposed, then evicts it", () => {
    const photoDataUrl = "data:image/jpeg;base64,photo-texture-cache-eviction";
    const texture = new THREE.Texture<HTMLImageElement>();
    const loadTexture = vi.spyOn(THREE.TextureLoader.prototype, "load").mockReturnValue(texture);
    const disposeTexture = vi.spyOn(texture, "dispose");
    const spec = {
      id: "photo",
      name: "Photo",
      width: 10,
      depth: 10,
      height: 2,
      holeInset: 0,
      holes: [],
      photoDataUrl,
    };
    const makeGroup = () =>
      makePhotoPcbGroup(spec, 10, 10, 0, new THREE.MeshStandardMaterial(), new THREE.LineBasicMaterial());
    const firstGroup = makeGroup();
    const secondGroup = makeGroup();

    expect(loadTexture).toHaveBeenCalledTimes(1);

    disposeSceneObject(firstGroup);
    expect(disposeTexture).not.toHaveBeenCalled();

    disposeSceneObject(secondGroup);
    expect(disposeTexture).toHaveBeenCalledTimes(1);

    const replacementTexture = new THREE.Texture<HTMLImageElement>();
    const disposeReplacementTexture = vi.spyOn(replacementTexture, "dispose");
    loadTexture.mockReturnValue(replacementTexture);
    const replacementGroup = makeGroup();

    expect(loadTexture).toHaveBeenCalledTimes(2);
    disposeSceneObject(replacementGroup);
    expect(disposeReplacementTexture).toHaveBeenCalledTimes(1);
    loadTexture.mockRestore();
  });

  it("keeps the swivel lid socket pinned on the box pivot pin at any angle", () => {
    const inset = 6.2;
    const width = 80;
    const depth = 60;
    const px = inset;
    const py = depth - inset;
    const z = 32;

    for (const theta of [0, -Math.PI / 4, -Math.PI / 2]) {
      const { position, rotation } = getSwivelLidTransform(inset, px, py, z, theta);
      const group = new THREE.Group();
      group.rotation.set(rotation[0], rotation[1], rotation[2]);
      group.position.set(position[0], position[1], position[2]);
      group.updateMatrixWorld(true);

      const worldSocket = group.localToWorld(new THREE.Vector3(inset, inset, 0));
      expect(worldSocket.x).toBeCloseTo(px, 5);
      expect(worldSocket.y).toBeCloseTo(py, 5);
      expect(worldSocket.z).toBeCloseTo(z, 5);

      if (theta === 0) {
        const worldOpposite = group.localToWorld(new THREE.Vector3(width, depth, 0));
        expect(worldOpposite.x).toBeCloseTo(width, 5);
        expect(worldOpposite.y).toBeCloseTo(0, 5);
      }
    }
  });

  it("pivots the hinge lid around its rear pin axis and swings the front edge upward at 45 deg", () => {
    const depth = 60;
    const height = 28;
    const lidT = 2.4;
    const yOffset = 2.8;
    const pivotZ = 1.2;

    for (const angle of [0, Math.PI / 4]) {
      const { position, rotation } = getHingeLidTransform(depth, height, lidT, yOffset, pivotZ, angle);
      const group = new THREE.Group();
      group.rotation.set(rotation[0], rotation[1], rotation[2]);
      group.position.set(position[0], position[1], position[2]);
      group.updateMatrixWorld(true);

      const worldPivot = group.localToWorld(new THREE.Vector3(0, -yOffset, pivotZ));
      expect(worldPivot.y).toBeCloseTo(depth + yOffset, 5);
      expect(worldPivot.z).toBeCloseTo(height + lidT - pivotZ, 5);

      const frontEdge = group.localToWorld(new THREE.Vector3(0, depth, 0));
      if (angle === 0) {
        expect(frontEdge.y).toBeCloseTo(0, 5);
        expect(frontEdge.z).toBeCloseTo(height + lidT, 5);
      } else {
        expect(frontEdge.z).toBeGreaterThan(height + lidT + 30);
      }
    }
  });
});

describe("assembly animation staging and timing", () => {
  it("slides the lid completely out before lifting PCBs in slide mode", () => {
    const early = getAssemblyAnimationFactors(0.25, "slide", true);
    expect(early.lidF).toBeGreaterThan(0.5);
    expect(early.pcbF).toBe(0);

    const cleared = getAssemblyAnimationFactors(0.45, "slide", true);
    expect(cleared.lidF).toBe(1);
    expect(cleared.pcbF).toBe(0);

    const late = getAssemblyAnimationFactors(0.75, "slide", true);
    expect(late.lidF).toBe(1);
    expect(late.pcbF).toBeGreaterThan(0.5);

    const full = getAssemblyAnimationFactors(1, "slide", true);
    expect(full.lidF).toBe(1);
    expect(full.pcbF).toBe(1);
  });

  it("keeps vertical-lift closures synchronized with PCB lift", () => {
    expect(getAssemblyAnimationFactors(0.5, "snap", true)).toEqual({ lidF: 0.5, pcbF: 0.5 });
    expect(getAssemblyAnimationFactors(0.5, "slide", false)).toEqual({ lidF: 0.5, pcbF: 0.5 });
  });

  it("uses a slower 4.8s open/hold/close cycle", () => {
    expect(demoOpenFactorAt(0)).toBe(0);
    expect(demoOpenFactorAt(1600)).toBeCloseTo(1, 5);
    expect(demoOpenFactorAt(2000)).toBe(1);
    expect(demoOpenFactorAt(4000)).toBeCloseTo(0, 5);
    expect(demoOpenFactorAt(4500)).toBe(0);
  });

  it("computes tighter camera framing proportional to enclosure dimensions", () => {
    const small = computeFitCameraPose(80, 60, 35, 40, 1.6);
    expect(small.target).toEqual([40, 30, 17.5]);
    const smallDist = Math.hypot(
      small.position[0] - small.target[0],
      small.position[1] - small.target[1],
      small.position[2] - small.target[2],
    );
    expect(smallDist).toBeGreaterThan(120);
    expect(smallDist).toBeLessThan(215);

    const large = computeFitCameraPose(200, 150, 80, 40, 1.6);
    const largeDist = Math.hypot(
      large.position[0] - large.target[0],
      large.position[1] - large.target[1],
      large.position[2] - large.target[2],
    );
    expect(largeDist).toBeGreaterThan(smallDist * 1.8);
  });

  it("synthesizes corner mounting holes from holeInset when explicit holes are absent", () => {
    expect(resolvePreviewPcbHoles({ holeInset: 2.5 }, 52, 28)).toEqual([
      { x: 2.5, y: 2.5, diameter: 2.8 },
      { x: 49.5, y: 2.5, diameter: 2.8 },
      { x: 2.5, y: 25.5, diameter: 2.8 },
      { x: 49.5, y: 25.5, diameter: 2.8 },
    ]);
    const explicit = [{ x: 10, y: 10, diameter: 3.2 }];
    expect(resolvePreviewPcbHoles({ holeInset: 2.5, holes: explicit }, 52, 28)).toBe(explicit);
    expect(resolvePreviewPcbHoles({ holeInset: 0 }, 52, 28)).toEqual([]);
  });
});
