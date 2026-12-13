import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildComforiaDetails } from '../src/comforia.ts';

test('the pool glass flares out above the northwest wing and the balconies repeat below it', () => {
  const geometry = buildComforiaDetails();
  const { position, color, aNight, normal } = geometry.attributes;
  for (const attribute of [color, aNight, normal]) {
    assert.equal(attribute.count, position.count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  assert.ok(geometry.index);
  assert.ok(geometry.index.array.every((i) => i < position.count));
  const levels = new Set<number>();
  let lower = -Infinity;
  let upper = -Infinity;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    assert.ok(x > -4000 && x < -3920 && z > -2700 && z < -2610);
    assert.ok(y > 0 && y < 120);
    if (y < 103) levels.add(Math.round(y));
    if (aNight.getZ(i) < 0.1 || aNight.getZ(i) < aNight.getX(i) * 2) continue;
    assert.ok(y > 102 && z < -2655);
    // Signed distance along the outward normal of the 25.5 m PLATEAU wall.
    const offset = -0.962 * (x + 3983.34) - 0.273 * (z + 2666.88);
    if (y < 108) lower = Math.max(lower, offset);
    if (y > 111) upper = Math.max(upper, offset);
  }
  assert.ok(levels.size >= 28);
  assert.ok(Number.isFinite(lower) && upper > lower + 0.5);
});
