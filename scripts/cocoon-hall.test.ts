import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Triangle, Vector3 } from 'three';
import { buildCocoonHall } from '../src/cocoon-hall.ts';

test('Cocoon Hall shell follows its surveyed ellipsoid and keeps light near the base', () => {
  const geometry = buildCocoonHall();
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const normal = geometry.getAttribute('normal');
  const night = geometry.getAttribute('aNight');
  const index = geometry.getIndex();
  const radius = (point: Vector3) =>
    Math.hypot((point.x + 4947.32) / 16.8, (point.y - 14.09) / 17.13, (point.z + 2177.51) / 23.42);

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 < 5000);
  assert.equal(color.count, position.count);
  assert.equal(normal.count, position.count);
  assert.equal(night.count, position.count);

  let minY = Infinity;
  let maxY = -Infinity;
  let warmLowGlazing = false;
  let strongGlowAbove = false;
  for (const attribute of [position, color, normal, night]) {
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }
  for (let i = 0; i < position.count; i++) {
    const point = new Vector3().fromBufferAttribute(position, i);
    const normalizedRadius = radius(point);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
    assert.ok(
      normalizedRadius >= 0.997 && normalizedRadius <= 1.043,
      `vertex ${i} follows the surveyed shell`,
    );
    const red = night.getX(i);
    const green = night.getY(i);
    const blue = night.getZ(i);
    if (point.y < 12 && red > 0.1 && green > 0.04 && red > green && green > blue)
      warmLowGlazing = true;
    if (point.y > 14 && Math.max(red, green, blue) > 0.1) strongGlowAbove = true;
  }
  assert.ok(minY >= -0.001);
  assert.ok(maxY >= 31.3 && maxY <= 31.85);
  assert.ok(warmLowGlazing, 'warm lit glazing exists below 12 m');
  assert.equal(strongGlowAbove, false, 'strong glow stays below 14 m');

  const origin = new Vector3();
  const nearest = new Vector3();
  const middle = new Vector3(-4947.32, 14.09, -2177.51);
  const radii = new Vector3(16.8, 17.13, 23.42);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const face = new Triangle(a, b, c);
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    assert.ok(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-10,
      `triangle ${i / 3} has nonzero area`,
    );
    // Scale the survey to a unit sphere and test the entire face, including the recessed glass.
    for (const point of [a, b, c]) point.sub(middle).divide(radii);
    face.closestPointToPoint(origin, nearest);
    assert.ok(nearest.length() > 1, `triangle ${i / 3} clears the original hall`);
  }
});
