import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildComforiaDetails } from '../src/comforia.ts';

test('the pool glass flares out above the southwest wing and the balconies repeat below it', () => {
  const geometry = buildComforiaDetails();
  const { position, color, aNight, normal } = geometry.attributes;
  for (const attribute of [color, aNight, normal]) {
    assert.equal(attribute.count, position.count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  assert.ok(geometry.index);
  assert.ok(geometry.index.array.every((i) => i < position.count));
  const levels = new Set<number>();
  const lower = { west: Infinity, south: -Infinity };
  const upper = { west: Infinity, south: -Infinity };
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    assert.ok(x > -4000 && x < -3920 && z > -2700 && z < -2610);
    assert.ok(y > 0 && y < 120);
    if (y < 103) levels.add(Math.round(y));
    if (aNight.getZ(i) < 0.1 || aNight.getZ(i) < aNight.getX(i) * 2) continue;
    // City +Z is south. No blue light should remain on the north roof.
    assert.ok(y > 102 && z > -2655 && x < -3975);
    const edge = y < 108 ? lower : upper;
    edge.west = Math.min(edge.west, x);
    edge.south = Math.max(edge.south, z);
  }
  assert.ok(levels.size >= 28);
  // Both ends of the glazing reach the facade and flare out towards the roof.
  assert.ok(lower.west < -3988 && upper.west < lower.west - 0.5);
  assert.ok(lower.south > -2622 && upper.south > lower.south + 0.5);
});
