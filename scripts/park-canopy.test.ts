import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { createPark } from '../src/park.ts';

test('park crowns index repeated positions and keep each face normal on its last vertex', () => {
  const park = createPark({} as SharedUniforms, { trees: [], lamps: [] });
  const crown = park.getObjectByName('Diet garden trees');
  assert.ok(crown instanceof THREE.InstancedMesh);

  const source = new THREE.IcosahedronGeometry(1, 0);
  const geometry = crown.geometry;
  const sourcePosition = source.getAttribute('position');
  const sourceNormal = source.getAttribute('normal');
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const index = geometry.index;

  assert.ok(index);
  assert.equal(sourcePosition.count, 60);
  assert.equal(position.count, 20);
  assert.equal(index.count, sourcePosition.count);

  const read = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => [
    attribute.getX(i),
    attribute.getY(i),
    attribute.getZ(i),
  ];
  for (let i = 0; i < index.count; i++) {
    assert.deepEqual(read(position, index.getX(i)), read(sourcePosition, i));
    // All corners must have the original face normal when read from the last index.
    const last = i - (i % 3) + 2;
    assert.deepEqual(read(normal, index.getX(last)), read(sourceNormal, i));
  }
});

test('upright trunks and unlit poles use compact instances with cell-local bounds', () => {
  const park = createPark({} as SharedUniforms, {
    trees: [-4900, 60, -4920, 70],
    lamps: [-4907, 65],
  });
  const mesh = park.children.find(
    (child) => child instanceof THREE.Mesh && child.geometry.hasAttribute('aStem'),
  );
  assert.ok(mesh instanceof THREE.Mesh);
  const geometry = mesh.geometry;
  assert.ok(geometry instanceof THREE.InstancedBufferGeometry);
  const stems = geometry.getAttribute('aStem');
  assert.equal(stems.count, 3);
  assert.equal(geometry.instanceCount, stems.count);
  assert.equal(stems.array.byteLength, 3 * 16);
  const bounds = geometry.boundingBox;
  const sphere = geometry.boundingSphere;
  assert.ok(bounds && sphere);
  assert.ok(!sphere.containsPoint(new THREE.Vector3()));
  for (const [i, x, z] of [
    [0, -4900, 60],
    [1, -4920, 70],
    [2, -4907, 65],
  ]) {
    assert.equal(stems.getX(i), x);
    assert.equal(stems.getZ(i), z);
    assert.equal(stems.getW(i), i === 2 ? 1 : 0);
    const height = stems.getY(i);
    if (i === 2) assert.equal(height, Math.fround(3.6));
    else assert.ok(height > 3.6);
    for (const y of [0, height]) {
      const edge = new THREE.Vector3(x + 0.31, y, z);
      assert.ok(bounds.containsPoint(edge));
      assert.ok(sphere.containsPoint(edge));
    }
  }
});

test('park cells reject views above and below the trees even when the sphere overlaps', () => {
  const park = createPark({} as SharedUniforms, { trees: [10, 100, 890, 100], lamps: [] });
  park.updateMatrixWorld(true);
  const trees = park.children
    .filter((mesh) => mesh instanceof THREE.Mesh && !mesh.material.transparent)
    .slice(0, 2);
  assert.equal(trees.length, 2);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 400);
  for (const y of [100, -100, 5]) {
    camera.position.set(10, y, 200);
    camera.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const mesh of trees) {
      assert.ok(view.intersectsObject(mesh));
      assert.equal(mesh.intersectsFrustum(view), y === 5);
    }
  }
});
