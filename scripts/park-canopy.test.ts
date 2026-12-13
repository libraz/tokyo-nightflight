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
