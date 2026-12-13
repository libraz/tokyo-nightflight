import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type BufferGeometry, Triangle } from 'three';
import { buildSunshineDetails } from '../src/sunshine.ts';
import { buildSunshinePrinceDetails } from '../src/sunshine-prince.ts';
import { buildSunshineRoofDetails } from '../src/sunshine-roof.ts';

function inspect(geometry: BufferGeometry) {
  const { position, normal, color, aNight } = geometry.attributes;
  for (const buffer of [position, normal, color, aNight]) {
    assert.equal(buffer.count, position.count);
    assert.ok(buffer.array.every(Number.isFinite));
  }
  const index = geometry.index;
  assert.ok(index && index.count > 0);
  const triangle = new Triangle();
  for (let i = 0; i < index.count; i += 3) {
    triangle.setFromAttributeAndIndices(
      position,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    );
    assert.ok(triangle.getArea() > 0, `collapsed triangle at ${i}`);
  }
  return Array.from({ length: position.count }, (_, i) => {
    const dx = position.getX(i) + 3061.42,
      dz = position.getZ(i) + 6369.97;
    return {
      x: 0.83125 * dx + 0.5559 * dz,
      z: 0.83125 * dz - 0.5559 * dx,
      y: position.getY(i),
      light: aNight.getX(i) + aNight.getY(i) + aNight.getZ(i),
    };
  });
}

test('Sunshine 60 has a lit upper deck on all four elevations and a raised crown', () => {
  const vertices = inspect(buildSunshineDetails());
  assert.ok(vertices.every((p) => Math.abs(p.x) < 40 && Math.abs(p.z) < 26 && p.y <= 264));
  const deck = vertices.filter((p) => p.y >= 217 && p.y <= 236 && p.light > 0.5);
  for (const side of [-1, 1]) {
    assert.ok(deck.some((p) => p.x * side > 34));
    assert.ok(deck.some((p) => p.z * side > 20));
  }
  assert.ok(vertices.some((p) => p.y > 240));
});

test('Prince Hotel rooms occupy the smaller tower on the shared Sunshine City datum', () => {
  const vertices = inspect(buildSunshinePrinceDetails());
  assert.ok(vertices.every((p) => p.x > 51 && p.x < 114 && p.z > -95 && p.z < -59 && p.y < 140));
  const rooms = vertices.filter((p) => p.y > 30 && p.y < 120);
  assert.ok(rooms.some((p) => p.light > 0.5) && rooms.some((p) => p.light < 0.25));
});

test('the marine garden leaves the centre of the elevated aquarium ring open', () => {
  const vertices = inspect(buildSunshineRoofDetails());
  assert.ok(vertices.every((p) => p.y >= 42 && p.y < 57));
  assert.ok(vertices.some((p) => Math.hypot(p.x - 168.1, p.z + 22.3) < 1 && p.y > 56));
  const radii = vertices
    .filter((p) => p.y >= 47 && p.z < -45)
    .map((p) => Math.hypot(p.x - 182.5, p.z + 50.9));
  assert.ok(radii.every((r) => r > 2));
  assert.ok(radii.some((r) => r < 2.2) && radii.some((r) => r > 4 && r < 4.2));
});
