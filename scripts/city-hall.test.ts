import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { buildCityHallDetails } from '../src/city-hall.ts';

test('City Hall twin towers retain their tall frame edges and four quadrant piers', () => {
  const geometry = buildCityHallDetails();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const attributes = [
    position,
    geometry.getAttribute('normal'),
    geometry.getAttribute('color'),
    geometry.getAttribute('aNight'),
  ];
  const centers = [-29.5, 34.5];
  const tallEdges = [false, false];
  const piers = Array.from({ length: 2 }, () => Array<boolean>(4).fill(false));

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 < 2600);
  for (const attribute of attributes) {
    assert.equal(attribute.count, position.count);
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }

  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const local = (point: Vector3) => {
    const dx = point.x + 5457 + 0.00085 * point.y;
    const dz = point.z + 1946 + 0.000305 * point.y;
    return { u: 0.981 * dx - 0.196 * dz, v: 0.196 * dx + 0.981 * dz };
  };
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    assert.ok(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-10,
      `triangle ${i / 3} has nonzero area`,
    );

    const points = [a, b, c];
    const minY = Math.min(a.y, b.y, c.y);
    const maxY = Math.max(a.y, b.y, c.y);
    if (Math.abs(minY - 214.8) <= 0.05 && Math.abs(maxY - 243.1) <= 0.05) {
      const centerV = points.reduce((sum, point) => sum + local(point).v, 0) / 3;
      tallEdges[centerV < 2 ? 0 : 1] = true;
    }
    if (maxY - minY < 15) continue;
    for (const point of points) {
      const { u, v } = local(point);
      const tower = v < 2 ? 0 : 1;
      if (Math.abs(u) <= 6 || Math.abs(v - centers[tower]) <= 6) continue;
      const quadrant = (u > 0 ? 1 : 0) + (v > centers[tower] ? 2 : 0);
      piers[tower][quadrant] = true;
    }
  }

  assert.deepEqual(
    tallEdges,
    [true, true],
    'both towers have a triangle spanning the tall frame edge',
  );
  assert.ok(
    piers.every((tower) => tower.every(Boolean)),
    'each tower has piers in all four quadrants',
  );
});
