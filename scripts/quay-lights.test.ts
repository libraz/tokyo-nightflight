import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Points } from 'three';
import { cullLightRows } from '../src/visibility.ts';

function lamps(rows: number[], blockSize = 128) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      rows.flatMap((z) => [0, 0, z]),
      3,
    ),
  );
  const points = new Points(geometry);
  const lights = { value: 1 };
  cullLightRows(points, lights, blockSize);
  const view = new Frustum();
  return (z: number, intensity = 1, offset = 0) => {
    points.position.z = offset;
    points.updateMatrixWorld();
    lights.value = intensity;
    view.setFromProjectionMatrix(new Matrix4().makeTranslation(0, 0, -z));
    return points.intersectsFrustum(view) ? { ...geometry.drawRange } : null;
  };
}

test('quay lamps keep one contiguous range per view, including a partial last block', () => {
  const draw = lamps([...Array(128).fill(-20), ...Array(128).fill(0), 20, 20, 20]);
  assert.deepEqual(draw(0), { start: 128, count: 128 });
  assert.deepEqual(draw(20), { start: 256, count: 3 });
  assert.equal(draw(20, 0), null);
  assert.equal(draw(40), null);
  assert.deepEqual(draw(-20, 0.1), { start: 0, count: 128 });
  assert.deepEqual(draw(0), { start: 128, count: 128 });
});

test('boundary lamps and the gap between visible blocks remain in the draw', () => {
  const draw = lamps([1, ...Array(255).fill(30), -1]);
  assert.deepEqual(draw(0), { start: 0, count: 257 });
  assert.equal(lamps([])(0), null);
});

test('distant lights restore the full range for transformed groups and resume trimming', () => {
  const draw = lamps([...Array(512).fill(-20), ...Array(512).fill(0), 20], 512);
  assert.deepEqual(draw(0), { start: 512, count: 512 });
  assert.deepEqual(draw(0, 1, 20), { start: 0, count: 1025 });
  assert.equal(draw(0, 0, 20), null);
  assert.deepEqual(draw(20), { start: 1024, count: 1 });
});

test('invalid light block sizes cannot stall the setup loop', () => {
  for (const size of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => lamps([0], size), RangeError);
  }
});
