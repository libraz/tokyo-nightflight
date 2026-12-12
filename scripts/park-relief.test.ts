import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { createPark } from '../src/park.ts';

const surface = { x: 100, z: -40, size: 10, step: 2, runs: [401] };
const key = '100,-40,10,2';

function plane(samples?: number[]) {
  const park = createPark({} as SharedUniforms, {
    trees: [],
    lamps: [],
    surfaces: [surface],
    relief: samples && { [key]: samples },
  });
  const mesh = park.children.find(
    (child) => child instanceof Mesh && child.geometry.hasAttribute('aRelief'),
  );
  assert.ok(mesh instanceof Mesh);
  return mesh;
}

test('relief runs east then south, from the outer edges of the park cells', () => {
  const samples = Array.from({ length: 9 }, (_, i) => 120 + i);
  const mesh = plane(samples);
  const { position, aRelief } = mesh.geometry.attributes;
  assert.equal(position.count, samples.length);
  samples.forEach((value, i) => {
    assert.equal(position.getX(i) + mesh.position.x, 99 + (i % 3) * 10);
    assert.equal(position.getZ(i) + mesh.position.z, -41 + Math.floor(i / 3) * 10);
    assert.ok(Math.abs(position.getY(i)) < 1e-6);
    assert.equal(aRelief.getX(i), value / 128);
  });
});

test('absent, truncated and out-of-range relief retain the original flat quad', () => {
  for (const data of [undefined, [128], Array(9).fill(255)]) {
    assert.deepEqual(Array.from(plane(data).geometry.attributes.aRelief.array), [1, 1, 1, 1]);
  }
});

test('every shipped park has a matching relief grid', () => {
  function data(name: string) {
    return JSON.parse(
      readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), 'utf8'),
    );
  }
  const { surfaces } = data('parks');
  const park = createPark({} as SharedUniforms, {
    trees: [],
    lamps: [],
    surfaces,
    relief: data('park-relief'),
  });
  const grids = park.children.filter(
    (child) => child instanceof Mesh && child.geometry.attributes.aRelief?.count > 4,
  );
  assert.ok(grids.length > 0);
  assert.equal(grids.length, surfaces.length);
});
