import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KIND_SKYTREE, SKYTREE } from '../src/city-features.ts';
import { buildSkytreeMast } from '../src/skytree-mast.ts';

const groundY = -3.553;
const topY = 631.56;
const seed = 0.42;

test('Skytree mast fits the surveyed gain-tower bounds and keeps feature metadata', () => {
  const geometry = buildSkytreeMast(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const info = geometry.getAttribute('aInfo');
  assert.ok(geometry.boundingBox);
  assert.equal(position.count, normal.count);
  assert.equal(position.count, info.count);
  assert.ok(geometry.boundingBox.min.x > SKYTREE.x - 7);
  assert.ok(geometry.boundingBox.max.x < SKYTREE.x + 9);
  assert.ok(geometry.boundingBox.min.z > SKYTREE.z - 6);
  assert.ok(geometry.boundingBox.max.z < SKYTREE.z + 10);
  assert.ok(Math.abs(geometry.boundingBox.min.y - 495.55) < 1e-4);
  assert.ok(Math.abs(geometry.boundingBox.max.y - topY) < 1e-4);
  assert.ok(position.count / 3 < 2200);
  for (let i = 0; i < position.count; i++) {
    assert.ok(Number.isFinite(position.getX(i)));
    assert.ok(Number.isFinite(position.getY(i)));
    assert.ok(Number.isFinite(position.getZ(i)));
    assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-5);
    assert.equal(info.getX(i), Math.fround(groundY));
    assert.equal(info.getY(i), Math.fround(topY - groundY));
    assert.equal(info.getZ(i), Math.fround(seed));
    assert.equal(info.getW(i), KIND_SKYTREE);
  }
});

test('mast triangle winding follows its flat normals', () => {
  const geometry = buildSkytreeMast(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < position.count; i += 3) {
    const a = [position.getX(i), position.getY(i), position.getZ(i)];
    const b = [position.getX(i + 1), position.getY(i + 1), position.getZ(i + 1)];
    const c = [position.getX(i + 2), position.getY(i + 2), position.getZ(i + 2)];
    const ab = b.map((value, axis) => value - a[axis]);
    const ac = c.map((value, axis) => value - a[axis]);
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const faceNormal = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    assert.ok(cross.reduce((sum, value, axis) => sum + value * faceNormal[axis], 0) > 1e-6);
    for (let j = 1; j < 3; j++) {
      assert.ok(Math.abs(normal.getX(i) - normal.getX(i + j)) < 1e-6);
      assert.ok(Math.abs(normal.getY(i) - normal.getY(i + j)) < 1e-6);
      assert.ok(Math.abs(normal.getZ(i) - normal.getZ(i + j)) < 1e-6);
    }
  }
});

test('the four broadcast arrays reach the surveyed 4.1 m radius', () => {
  const geometry = buildSkytreeMast(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  for (const module of [0, 1, 2, 3]) {
    const low = 550 + module * 10;
    const high = low + 10;
    let maxRadius = 0;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y < low || y > high) continue;
      const dx = position.getX(i) - (SKYTREE.x + 1.15);
      const dz = position.getZ(i) - (SKYTREE.z + 2);
      maxRadius = Math.max(maxRadius, Math.hypot(dx, dz));
    }
    assert.ok(maxRadius > 4.05 && maxRadius < 4.35);
  }
});

test('rejects invalid metadata and too-short gain towers', () => {
  assert.throws(() => buildSkytreeMast(Number.NaN, topY, seed), RangeError);
  assert.throws(() => buildSkytreeMast(groundY, 600, seed), RangeError);
});
