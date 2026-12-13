import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFujiDetails } from '../src/fuji-tv.ts';

test('the Fuji observation sphere has two complete hemispheres and outward normals', () => {
  const geometry = buildFujiDetails();
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const day = geometry.getAttribute('color');
  const night = geometry.getAttribute('aNight');
  assert.equal(position.count, night.count);
  assert.equal(position.count, day.count);
  assert.ok(geometry.index);
  assert.ok(geometry.boundingSphere);
  const octants = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    if (day.getX(i) || day.getY(i) || day.getZ(i)) continue;
    const x = position.getX(i) - 2052.6;
    const y = position.getY(i) - 107.5;
    const z = position.getZ(i) - 4993.45;
    assert.ok(Math.abs(Math.hypot(x, y, z) - 16) < 0.001);
    assert.ok(x * normal.getX(i) + y * normal.getY(i) + z * normal.getZ(i) > 15.999);
    if (Math.min(Math.abs(x), Math.abs(y), Math.abs(z)) > 4)
      octants.add((x > 0 ? 1 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 4 : 0));
  }
  assert.equal(octants.size, 8);
});

test('each pair of glazed skywalks reaches both wings and the shaft glass clears the columns', () => {
  const geometry = buildFujiDetails();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  assert.ok(index);
  const levels = new Map<string, number[]>();
  const shafts = new Set<string>();
  const glazing = new Set<string>();
  for (let i = 0; i < position.count; i++) {
    const dx = position.getX(i) - 2052.6;
    const dz = position.getZ(i) - 4993.45;
    const u = Math.sqrt(1 - 0.553 ** 2);
    const x = dx * u - dz * 0.553;
    const z = dx * 0.553 + dz * u;
    const y = position.getY(i);
    for (const depth of [-4, 18]) {
      const distance = Math.abs(z - depth);
      for (const floor of [61, 77, 93]) {
        if (Math.abs(y - floor) > 0.001 || Math.abs(distance - 2.5) > 0.001) continue;
        const key = [depth, floor].join('/');
        const ends = levels.get(key) ?? [];
        ends.push(x);
        levels.set(key, ends);
      }
      for (const run of [-40, 0]) {
        if (Math.abs(y - 32) < 0.001 && Math.abs(Math.abs(x - run) - 2.5) < 0.001 && distance < 5) {
          assert.ok(distance > 3.25);
          glazing.add([run, depth, Math.sign(z - depth)].join('/'));
        }
        if (Math.abs(y - 31.8) < 0.001 && Math.abs(x - run) < 5 && distance < 5) {
          assert.ok(Math.abs(distance - 3.25) < 0.001);
          shafts.add([run, depth].join('/'));
        }
      }
    }
  }
  assert.equal(shafts.size, 4);
  assert.equal(glazing.size, 8);
  assert.equal(levels.size, 6);
  for (const ends of levels.values()) {
    assert.ok(Math.min(...ends) < -67.99);
    assert.ok(Math.max(...ends) > 27.99);
  }
});
