import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as THREE from 'three';
import { KIND_SKYTREE, SKYTREE } from '../src/city-features.ts';
import { buildSkytreeDetails, buildSkytreeMast } from '../src/skytree-mast.ts';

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
  assertFlatWinding(geometry, 0);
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

test('combined details stay under budget and retain flat, wound metadata', () => {
  const mast = buildSkytreeMast(groundY, topY, seed);
  const geometry = buildSkytreeDetails(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const info = geometry.getAttribute('aInfo');
  const mastCount = mast.getAttribute('position').count;

  assert.ok(position.count / 3 > mastCount / 3 + 3000);
  assert.ok(position.count / 3 <= 4500);
  assert.ok(geometry.boundingBox);
  assert.ok(Math.abs(geometry.boundingBox.min.y - 353.84) < 1e-4);
  assert.ok(Math.abs(geometry.boundingBox.max.y - topY) < 1e-4);
  assert.equal(position.count, normal.count);
  assert.equal(position.count, info.count);

  for (let i = 0; i < position.count; i++) {
    assert.equal(info.getX(i), Math.fround(groundY));
    assert.equal(info.getY(i), Math.fround(topY - groundY));
    assert.equal(info.getZ(i), Math.fround(seed));
    assert.equal(info.getW(i), KIND_SKYTREE);
  }
  assertFlatWinding(geometry, mastCount);
});

test('observation eaves keep their surveyed radii, setback, and thickness', () => {
  const geometry = buildSkytreeDetails(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  for (const y of [354, 359, 364]) {
    const shell = 18.3 + (y - 351) * 0.451;
    for (const level of [y - 0.16, y + 0.16]) {
      const radii = [];
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(position.getY(i) - level) > 1e-4) continue;
        radii.push(radiusAt(position, i));
      }
      assert.ok(radii.length > 0);
      assert.ok(Math.abs(Math.min(...radii) - (shell - 0.7)) < 0.01);
      assert.ok(Math.abs(Math.max(...radii) - (shell + 0.85)) < 0.01);
    }
  }
});

test('spiral gallery rises around both radial walls and closes at its ends', () => {
  const geometry = buildSkytreeDetails(groundY, topY, seed);
  const start = 0.09;
  const end = 2 * Math.PI - 0.09;
  for (const radius of [10.7, 19.65]) {
    const lower = galleryBoundary(geometry, radius, false);
    const upper = galleryBoundary(geometry, radius, true);
    assert.equal(lower.length, 97);
    assert.equal(upper.length, 97);
    const finalLower = lower.at(-1);
    assert.ok(finalLower);
    assert.ok(Math.abs(lower[0].angle - start) < 0.001);
    assert.ok(Math.abs(finalLower.angle - end) < 0.001);
    for (let i = 1; i < lower.length; i++) {
      assert.ok(lower[i].angle > lower[i - 1].angle);
      assert.ok(lower[i].y > lower[i - 1].y);
      assert.ok(upper[i].y > upper[i - 1].y);
    }
    assert.ok(Math.abs(lower[0].y - (459 + (4.8 * start) / (2 * Math.PI) - 0.12)) < 0.01);
    assert.ok(Math.abs(finalLower.y - (459 + (4.8 * end) / (2 * Math.PI) - 0.12)) < 0.01);
    assert.ok(Math.abs(upper[0].y - lower[0].y - 2.37) < 0.01);
  }
  assertGalleryEndCap(geometry, start, -1);
  assertGalleryEndCap(geometry, end, 1);
});

test('service column backs the opening while staying inside the glass wall', () => {
  const geometry = buildSkytreeDetails(groundY, topY, seed);
  const position = geometry.getAttribute('position');
  for (const y of [458.8, 466.1]) {
    const radii = [];
    const angles = [];
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - y) > 1e-4) continue;
      const radius = radiusAt(position, i);
      if (radius < 10.6 || radius > 19.6) continue;
      radii.push(radius);
      let angle = angleAt(position, i);
      if (angle > Math.PI) angle -= 2 * Math.PI;
      angles.push(angle);
    }
    assert.ok(radii.length > 0);
    assert.ok(Math.abs(Math.min(...radii) - 10.7) < 0.01);
    assert.ok(Math.abs(Math.max(...radii) - 19.5) < 0.01);
    assert.ok(Math.abs(Math.min(...angles) + 0.092) < 0.001);
    assert.ok(Math.abs(Math.max(...angles) - 0.092) < 0.001);
  }
});

function assertFlatWinding(geometry: THREE.BufferGeometry, start: number): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  for (let i = start; i < position.count; i += 3) {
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
      assert.ok(Math.abs(faceNormal[0] - normal.getX(i + j)) < 1e-6);
      assert.ok(Math.abs(faceNormal[1] - normal.getY(i + j)) < 1e-6);
      assert.ok(Math.abs(faceNormal[2] - normal.getZ(i + j)) < 1e-6);
    }
  }
}

function radiusAt(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  index: number,
): number {
  return Math.hypot(
    position.getX(index) - (SKYTREE.x + 1.15),
    position.getZ(index) - (SKYTREE.z + 2),
  );
}

function angleAt(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  index: number,
): number {
  let angle = Math.atan2(
    position.getZ(index) - (SKYTREE.z + 2),
    position.getX(index) - (SKYTREE.x + 1.15),
  );
  if (angle < 0) angle += 2 * Math.PI;
  return angle;
}

function galleryBoundary(
  geometry: THREE.BufferGeometry,
  radius: number,
  upper: boolean,
): { angle: number; y: number }[] {
  const position = geometry.getAttribute('position');
  const samples = new Map<number, { angle: number; y: number }>();
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(radiusAt(position, i) - radius) > 0.015) continue;
    const angle = angleAt(position, i);
    const floor = 459 + (4.8 * angle) / (2 * Math.PI);
    const y = position.getY(i);
    const expected = floor + (upper ? 2.25 : -0.12);
    if (Math.abs(y - expected) > 0.01) continue;
    samples.set(Math.round(angle * 10000), { angle, y });
  }
  return [...samples.values()].sort((a, b) => a.angle - b.angle);
}

function assertGalleryEndCap(
  geometry: THREE.BufferGeometry,
  angle: number,
  direction: number,
): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const tangent = [-Math.sin(angle) * direction, 0, Math.cos(angle) * direction];
  let triangles = 0;
  for (let i = 0; i < position.count; i += 3) {
    const points = [i, i + 1, i + 2];
    if (
      !points.every((index) => {
        const radius = radiusAt(position, index);
        const delta = Math.atan2(
          Math.sin(angleAt(position, index) - angle),
          Math.cos(angleAt(position, index) - angle),
        );
        return Math.abs(delta) < 0.001 && radius >= 10.69 && radius <= 19.66;
      })
    ) {
      continue;
    }
    const dot =
      normal.getX(i) * tangent[0] + normal.getY(i) * tangent[1] + normal.getZ(i) * tangent[2];
    if (dot > 0.99) triangles++;
  }
  assert.ok(triangles >= 2);
}
