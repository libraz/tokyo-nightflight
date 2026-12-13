import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { buildCityHallTwoDetails } from '../src/city-hall-two.ts';

test('City Hall No. 2 facade piers span the six surveyed face heights', () => {
  const geometry = buildCityHallTwoDetails();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const attributes = [
    position,
    geometry.getAttribute('normal'),
    geometry.getAttribute('color'),
    geometry.getAttribute('aNight'),
  ];
  const west = [96.1, 117.21, 136.71];
  const east = [97.02, 117.24, 136.75];
  const spans = Array.from({ length: 2 }, () =>
    Array.from({ length: 3 }, () => ({ min: Infinity, max: -Infinity })),
  );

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
    const dx = point.x + 5424 + 0.00085 * point.y;
    const dz = point.z + 1773 + 0.00028 * point.y;
    return { east: 0.981 * dx - 0.196 * dz, south: 0.196 * dx + 0.981 * dz };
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
    const coords = points.map(local);
    const faceEast = (coords[0].east + coords[1].east + coords[2].east) / 3;
    const faceSouth = (coords[0].south + coords[1].south + coords[2].south) / 3;
    const side = faceEast < -23 ? 0 : faceEast > 23 ? 1 : -1;
    if (side < 0) continue;
    const band = faceSouth < -16 ? 0 : faceSouth < 9 ? 1 : 2;
    const minY = Math.min(a.y, b.y, c.y);
    const maxY = Math.max(a.y, b.y, c.y);
    if (maxY - minY <= 60) continue;
    spans[side][band].min = Math.min(spans[side][band].min, minY);
    spans[side][band].max = Math.max(spans[side][band].max, maxY);
  }

  for (let side = 0; side < 2; side++) {
    const expected = side === 0 ? west : east;
    for (let band = 0; band < 3; band++) {
      assert.ok(
        Math.abs(spans[side][band].min - 10) <= 0.1,
        `side ${side}, band ${band} starts at y=10`,
      );
      assert.ok(
        Math.abs(spans[side][band].max - expected[band]) <= 0.1,
        `side ${side}, band ${band} reaches its surveyed top`,
      );
    }
  }
});
