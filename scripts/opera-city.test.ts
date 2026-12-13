import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { buildOperaDetails } from '../src/opera-city.ts';

test('Opera City mullions and restaurant piers follow the surveyed facade', () => {
  const geometry = buildOperaDetails();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const attributes = [
    position,
    geometry.getAttribute('normal'),
    geometry.getAttribute('color'),
    geometry.getAttribute('aNight'),
  ];
  const mullions = Array<boolean>(4).fill(false);
  const restaurant = Array.from({ length: 4 }, () => Array<boolean>(11).fill(false));

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 <= 2200);
  for (const attribute of attributes) {
    assert.equal(attribute.count, position.count);
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }

  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    assert.ok(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-10,
      `triangle ${i / 3} has nonzero area`,
    );

    // Require a single vertical face to span the full height. The
    // horizontal coping shares vertices with the tops of the mullions.
    const low = Math.min(a.y, b.y, c.y);
    const high = Math.max(a.y, b.y, c.y);
    const dx = a.x + 5895.91 + 0.00092 * (a.y - 239);
    const dz = a.z + 1210.79 + 0.00019 * (a.y - 239);
    const u = 0.6 * dx + 0.8 * dz;
    const v = -0.8 * dx + 0.6 * dz;
    if (
      Math.abs(u) > 20 &&
      Math.abs(v) > 20 &&
      Math.abs(low - 33) < 0.05 &&
      Math.abs(high - 228) <= 0.8
    ) {
      const quadrant = (u < 0 ? 2 : 0) + (v < 0 ? 1 : 0);
      mullions[quadrant] = true;
    }
    if (Math.abs(low - 218) > 0.01 || Math.abs(high - 227.5) > 0.01) continue;
    for (let face = 0; face < 4; face++) {
      const alongU = face < 2;
      const side = face % 2 === 0 ? -1 : 1;
      const along = alongU ? u : v;
      const perpendicular = alongU ? v : u;
      if (perpendicular * side < 29 || perpendicular * side > 31) continue;
      for (let pier = 0; pier < 11; pier++) {
        if (Math.abs(along - (-16.5 + pier * 3.3)) <= 0.4) restaurant[face][pier] = true;
      }
    }
  }

  assert.ok(mullions.every(Boolean), 'all four chamfer mullions span y=33 to near 228');
  assert.ok(
    restaurant.every((face) => face.every(Boolean)),
    'all main faces have eleven restaurant piers',
  );
});
