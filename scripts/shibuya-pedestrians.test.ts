import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import {
  buildShibuyaPedestrians,
  type CrossingCorners,
} from '../src/ground/shibuya-pedestrians.ts';

const crossing: CrossingCorners = [
  [-4667, 1383.5],
  [-4667, 1391.5],
  [-4647, 1391.5],
  [-4647, 1383.5],
];

function makeCrowd() {
  const uniforms = { uTime: { value: 0 } } as SharedUniforms;
  const mesh = buildShibuyaPedestrians([crossing], uniforms);
  const camera = new THREE.PerspectiveCamera(55, 1, 1, 2000);
  camera.position.set(-4657, 110, 1387.5);
  camera.lookAt(-4657, 0, 1387.5);
  camera.updateMatrixWorld();
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const update = (seconds: number) => {
    uniforms.uTime.value = seconds;
    mesh.onBeforeRender(
      {} as THREE.WebGLRenderer,
      new THREE.Scene(),
      camera,
      mesh.geometry,
      material,
      new THREE.Group(),
    );
    const matrix = new THREE.Matrix4();
    const positions = [] as [number, number][];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      positions.push([matrix.elements[12], matrix.elements[14]]);
    }
    return positions;
  };
  return { mesh, camera, update };
}

test('Shibuya crowd uses a deterministic single instanced draw within the mapped junction', () => {
  const { mesh, update } = makeCrowd();
  assert.equal(mesh.isInstancedMesh, true);
  assert.equal(mesh.count, 36);
  assert.ok(mesh.instanceColor);
  assert.deepEqual(update(0), update(0));
  assert.equal(mesh.boundingSphere?.center.x, -4657);
  assert.equal(mesh.boundingSphere?.center.z, 1387.5);
});

test('pedestrians wait, cross in the walk window, and queue at the opposite curb for the next cycle', () => {
  const { mesh, update } = makeCrowd();
  const queued = update(20);
  const starting = update(36);
  assert.deepEqual(queued, starting);

  const walking = update(49);
  assert.ok(walking.some(([x, z], i) => Math.hypot(x - starting[i][0], z - starting[i][1]) > 5));
  assert.ok(walking.every(([x, z]) => Math.abs(x + 4657) < 25 && Math.abs(z - 1387.5) < 15));

  const oppositeQueue = update(89);
  const nextCycleQueue = update(90);
  assert.equal(oppositeQueue.length, 36);
  assert.ok(
    oppositeQueue.every(
      ([x, z], i) => Math.hypot(x - nextCycleQueue[i][0], z - nextCycleQueue[i][1]) < 0.01,
    ),
  );

  const farCamera = new THREE.PerspectiveCamera();
  farCamera.position.set(0, 1500, 0);
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  mesh.onBeforeRender(
    {} as THREE.WebGLRenderer,
    new THREE.Scene(),
    farCamera,
    mesh.geometry,
    material,
    new THREE.Group(),
  );
  assert.equal(mesh.count, 0);
  update(90);
  assert.equal(mesh.count, 36);
});
