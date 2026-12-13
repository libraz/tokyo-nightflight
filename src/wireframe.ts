import type * as THREE from 'three';

type WireframeMaterial = THREE.Material & { wireframe?: boolean };

/** Draws visible meshes as wireframes for one render, then restores their materials. */
export function withWireframe(scene: THREE.Scene, render: () => void): void {
  const originals = new Map<WireframeMaterial, boolean | undefined>();

  function enable(material: WireframeMaterial): void {
    // Shared materials are already enabled after the first mesh.
    if (material.wireframe) return;
    originals.set(material, material.wireframe);
    material.wireframe = true;
  }

  try {
    scene.traverseVisible((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;

      if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) enable(material);
      } else {
        enable(mesh.material);
      }
    });
    render();
  } finally {
    for (const [material, wireframe] of originals) {
      if (wireframe === undefined) delete material.wireframe;
      else material.wireframe = wireframe;
    }
  }
}
