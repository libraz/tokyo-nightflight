import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { createPark } from '../src/park.ts';

const uniforms = { uNightSky: { value: 1 }, uLights: { value: 1 } } as SharedUniforms;

function lightCounts(lamps: number[]) {
  const park = createPark(uniforms, { trees: [344, -399], lamps });
  let pools = 0;
  let bulbs = 0;
  park.traverse((object) => {
    if (object instanceof THREE.InstancedMesh && object.material.transparent) pools += object.count;
    if (object instanceof THREE.Points) {
      bulbs += object.geometry.getAttribute('position').count;
    }
  });
  return { pools, bulbs };
}

function dietCrowns(lamp: [number, number]) {
  const park = createPark(uniforms, { trees: [344, -399], lamps: lamp });
  const crowns = park.getObjectByName('Diet garden trees');
  assert.ok(crowns instanceof THREE.InstancedMesh);
  return {
    matrices: Array.from(crowns.instanceMatrix.array),
    colors: Array.from(crowns.instanceColor?.array ?? []),
  };
}

test('zero power path lamps do not allocate additive pools or bulbs', () => {
  const baseline = lightCounts([]);
  const dark = lightCounts([362, -111]);
  const lit = lightCounts([344, -399]);

  assert.deepEqual(dark, baseline, 'a lamp outside every lit path contributes no draw instances');
  assert.deepEqual(
    { pools: lit.pools - baseline.pools, bulbs: lit.bulbs - baseline.bulbs },
    { pools: 1, bulbs: 1 },
    'one lit lamp contributes one pool instance and one bulb',
  );
});

test('lamp power does not change the seeded crowns of later park cells', () => {
  assert.deepEqual(dietCrowns([362, -111]), dietCrowns([344, -399]));
});
