import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { buildPcb3dFromText, disposePcb3dModel } from "../src/ui/viewport/pcb3dLoader";
import {
  collectAssemblyInserts,
  collectAssemblyScrews,
  computeFitCameraPose,
  demoOpenFactorAt,
  disposeSceneObject,
  getAssemblyAnimationFactors,
  getHingeLidTransform,
  getSwivelLidTransform,
  makeBrassInsertMesh,
  makePcbGroup,
  makePhotoPcbGroup,
  makeScrewMesh,
  meshDataToThreeGroup,
  resolvePreviewPcbHoles,
} from "../src/ui/viewport/sceneHelpers";

describe("3D PCB model disposal", () => {
  it("builds non-indexed BufferGeometry in meshDataToThreeGroup without an identity index buffer", () => {
    const group = meshDataToThreeGroup(
      {
        vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      },
      0x4a6fa5,
    );
    const mesh = group.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!;
    expect(mesh.geometry.index).toBeNull();
    expect(mesh.geometry.getAttribute("position").count).toBe(3);
    disposeSceneObject(group);
  });
  it("cuts imported mounting holes into the fallback PCB preview", () => {
    const board = makePcbGroup({
      name: "AHT20",
      holes: [{ x: 5, y: 5, diameter: 4 }],
      origW: 20,
      origD: 20,
      rotDeg: 0,
      pcbMat: new THREE.MeshStandardMaterial(),
      edgeMat: new THREE.LineBasicMaterial(),
    });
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

  it("renders 3D connector blocks on the board edges when ports are provided", () => {
    const board = makePcbGroup({
      name: "Pi Zero",
      holes: [],
      origW: 65,
      origD: 30,
      rotDeg: 0,
      pcbMat: new THREE.MeshStandardMaterial(),
      edgeMat: new THREE.LineBasicMaterial(),
      ports: [
        { wall: "front", pos: 12.4, label: "Mini-HDMI", width: 12, height: 4.5, centerAbovePcb: 2.5, shape: "slot" },
        { wall: "left", pos: 15, label: "USB", width: 9, height: 4.5, centerAbovePcb: 2.5, shape: "slot" },
      ],
    });
    const portMeshes = board.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.name === "pcb-port");
    expect(portMeshes).toHaveLength(2);
    expect(portMeshes[0]!.position.x).toBeCloseTo(12.4, 1);
    expect(portMeshes[1]!.position.y).toBeCloseTo(15, 1);
    disposeSceneObject(board);
  });

  it("unrotates port previews into the unrotated board frame when rotDeg is non-zero", () => {
    // Original board 22.5 x 18 with USB-C on left (pos 5), rotated 90 deg -> front (pos 13)
    const board = makePcbGroup({
      name: "ESP32-C3",
      holes: [],
      origW: 22.5,
      origD: 18,
      rotDeg: 90,
      pcbMat: new THREE.MeshStandardMaterial(),
      edgeMat: new THREE.LineBasicMaterial(),
      ports: [{ wall: "front", pos: 13, label: "USB-C", width: 9, height: 3.5, centerAbovePcb: 1.8, shape: "slot" }],
    });
    const portMesh = board.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.name === "pcb-port")!;
    expect(portMesh).toBeDefined();
    // In unrotated frame (22.5 x 18), port must be back on left edge (x near 0, y = 5)
    expect(portMesh.position.x).toBeLessThan(5);
    expect(portMesh.position.y).toBeCloseTo(5, 1);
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
    expect(getAssemblyAnimationFactors(0.5, "snap", true)).toEqual({ lidF: 0.5, pcbF: 0.5, screwF: 1 });
    expect(getAssemblyAnimationFactors(0.5, "slide", false)).toEqual({ lidF: 0.5, pcbF: 0.5, screwF: 1 });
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

  it("collects lid, slide-lock, swivel, and PCB standoff screws and builds 3D screw meshes", () => {
    const screwed = collectAssemblyScrews(
      {
        width: 80,
        depth: 60,
        height: 30,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        lidClosure: "screws",
        screwCount: 4,
        screwSize: "M3",
        features: [{ id: "st1", kind: "standoff", x: 12, y: 12, outerDiameter: 6, holeDiameter: 2.8, height: 6 }],
      },
      2.4,
      true,
    );
    expect(screwed.filter((s) => s.group === "lid")).toHaveLength(4);
    expect(screwed.filter((s) => s.group === "pcb")).toHaveLength(1);
    expect(screwed.find((s) => s.group === "lid")!.dir).toBe(1);

    const inverted = collectAssemblyScrews(
      {
        width: 80,
        depth: 60,
        height: 30,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        lidClosure: "screws",
        screwsInverted: true,
        excludedElementIds: ["lid_screw_0"],
        features: [],
      },
      2.4,
      false,
    );
    expect(inverted.filter((s) => s.group === "lid")).toHaveLength(3);
    expect(inverted[0]!.dir).toBe(-1);
    expect(inverted[0]!.z).toBe(0);
    expect(inverted[0]!.length).toBe(7);

    const mat = new THREE.MeshStandardMaterial();
    const edgeMat = new THREE.LineBasicMaterial();
    const meshGroup = makeScrewMesh(screwed[0]!.spec, screwed[0]!.length, screwed[0]!.dir, mat, edgeMat);
    expect(meshGroup.children.length).toBeGreaterThanOrEqual(2);
    disposeSceneObject(meshGroup);
    mat.dispose();
    edgeMat.dispose();

    const slideScrews = collectAssemblyScrews(
      {
        width: 80,
        depth: 60,
        height: 30,
        hollow: true,
        wallThickness: 2,
        floorThickness: 2,
        lidClosure: "slide",
        lidThickness: 2.4,
        slideLockScrew: true,
        features: [],
      },
      2.4,
      false,
    );
    expect(slideScrews).toHaveLength(1);
    // Seated on top of the sliding lid (grooveZ + 0.15 + lidT), not buried inside it
    expect(slideScrews[0]!.z).toBeCloseTo(30 - 1.2 - 2.7 + 0.15 + 2.4, 2);

    // Lid must be 100% closed (lidF === 0) whenever screws are moving (screwF < 1),
    // and screws must be 100% lifted (screwF === 1) whenever lid is moving (lidF > 0)
    for (const closure of ["screws", "slide", "swivel"] as const) {
      for (const f of [0.05, 0.15, 0.24, 0.26, 0.5, 0.85, 1]) {
        const res = getAssemblyAnimationFactors(f, closure, true, true);
        if (res.screwF < 1) {
          expect(res.lidF).toBe(0);
          expect(res.pcbF).toBe(0);
        }
        if (res.lidF > 0) {
          expect(res.screwF).toBe(1);
        }
      }
    }
  });

  it("collectAssemblyInserts and makeBrassInsertMesh build brass inserts for lid columns and PCB standoffs", () => {
    const baseModel = {
      width: 80,
      depth: 60,
      height: 30,
      hollow: true,
      wallThickness: 2,
      floorThickness: 2,
      lidClosure: "screws" as const,
      screwSize: "M3" as const,
      features: [{ id: "st1", kind: "standoff" as const, x: 40, y: 30, outerDiameter: 6, holeDiameter: 3, height: 8 }],
    };
    expect(collectAssemblyInserts(baseModel)).toEqual([]);
    const inserts = collectAssemblyInserts({ ...baseModel, heatSetInserts: true });
    expect(inserts).toHaveLength(5);
    expect(inserts[0]!.boreR).toBeCloseTo(2.0, 2);
    expect(inserts[0]!.zTop).toBe(30);
    expect(inserts[4]!.zTop).toBe(10);

    const mat = new THREE.MeshStandardMaterial({ color: 0xd4a017 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
    const mesh = makeBrassInsertMesh(2.0, 5.0, mat, darkMat);
    expect(mesh.children.length).toBeGreaterThanOrEqual(2);
  });

  it("upgrades EasyEDA OBJ board substrate material (mtl1) to PCB green (0x24724b)", async () => {
    const objText = "usemtl mtl1\nv 0 0 0\nv 10 0 0\nv 10 10 0\nf 1 2 3\n";
    const mtlText = "newmtl mtl1\nKd 0.62 0.62 0.36\n";
    const built = await buildPcb3dFromText(objText, mtlText, "TestBoard");
    let foundHex: number | null = null;
    built.group.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
        foundHex = child.material.color.getHex();
      }
    });
    expect(foundHex).toBe(0x24724b);
    disposePcb3dModel(built.group);
  });
});
