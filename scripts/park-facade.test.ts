import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { buildParkFacade } from '../src/park-facade.ts';

test('park facade triangular frames retain their eight surveyed apex points', () => {
  const geometry = buildParkFacade();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const attributes = [
    position,
    geometry.getAttribute('normal'),
    geometry.getAttribute('color'),
    geometry.getAttribute('aNight'),
  ];
  const targets = [
    [17, 0, 214.7],
    [-16.55, 0, 214.7],
    [4.26, -38.2, 193.5],
    [-29.52, -38.2, 193.5],
    [-8.54, -76.75, 171.5],
    [-42.19, -76.75, 171.5],
    [0.2, 17, 214.7],
    [-25.4, -93.52, 171.5],
  ] as const;

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 < 4500);
  for (const attribute of attributes) {
    assert.equal(attribute.count, position.count);
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }

  const usedVertices = new Set<number>();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    a.fromBufferAttribute(position, ids[0]);
    b.fromBufferAttribute(position, ids[1]);
    c.fromBufferAttribute(position, ids[2]);
    assert.ok(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-10,
      `triangle ${i / 3} has nonzero area`,
    );
    for (const id of ids) usedVertices.add(id);
  }

  const local = (i: number) => {
    const h = position.getY(i);
    const dx = position.getX(i) + 5524.3 + 0.00085 * h;
    const dz = position.getZ(i) + 1463.4 + 0.000305 * h;
    return [0.981 * dx - 0.194 * dz, 0.194 * dx + 0.981 * dz, h];
  };
  const actual = [...usedVertices].map(local);
  for (const [x, z, h] of targets) {
    assert.ok(
      actual.some((point) => Math.hypot(point[0] - x, point[1] - z, point[2] - h) <= 0.75),
      `frame apex (${x}, ${z}, ${h}) is used by a triangle`,
    );
  }
});
