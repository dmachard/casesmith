import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { disposePcb3dModel, disposeSceneObject } from "../src/ui/sceneHelpers";

describe("3D PCB model disposal", () => {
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
});
