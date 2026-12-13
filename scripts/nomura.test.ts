import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { buildNomuraDetails } from '../src/nomura.ts';

test('Nomura detail geometry keeps its vents and long-side fins on the surveyed heights', () => {
  const geometry = buildNomuraDetails();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const attributes = [
    position,
    geometry.getAttribute('normal'),
    geometry.getAttribute('color'),
    geometry.getAttribute('aNight'),
  ];

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 < 2500);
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
  }

  const vents = new Set<number>();
  const fins = [new Set<number>(), new Set<number>()];
  // Transform vertical edges back to the footprint. Horizontal coping at
  // the same elevation must not count as a full-height fin.
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    ids.sort((j, k) => position.getY(j) - position.getY(k));
    const bottom = position.getY(ids[0]);
    const top = position.getY(ids[2]);
    if (top - bottom < 180) continue;
    const dx = position.getX(ids[2]) + 5126.308 + 0.0008 * top;
    const dz = position.getZ(ids[2]) + 2331.805 + 0.00034 * top;
    const x = 0.9433 * dx + 0.3331 * dz;
    const z = -0.3331 * dx + 0.9433 * dz;
    if (Math.abs(x) < 5 && Math.abs(z) > 28.8) {
      assert.ok(Math.abs(top - 189) < 0.01);
      vents.add(Math.sign(z));
    }
    if (Math.abs(x) > 17 && Math.abs(z) < 26) {
      assert.ok(Math.abs(top - 211.9) < 0.01);
      const bay = Math.round(((z + 25.6) * 24) / 51.2);
      assert.ok(Math.abs(z - (-25.6 + (bay * 51.2) / 24)) < 0.2);
      fins[x > 0 ? 1 : 0].add(bay);
    }
  }
  assert.equal(vents.size, 2);
  assert.deepEqual(
    fins.map((side) => side.size),
    [25, 25],
  );
});
