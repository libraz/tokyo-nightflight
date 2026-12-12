import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Points } from 'three';
import { cullUnlitBeacons } from '../src/visibility.ts';

function batch(phases: number[]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(new Float32Array(3 * phases.length), 3),
  );
  geometry.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  const points = new Points(geometry);
  const time = { value: 0 };
  const lights = { value: 1 };
  cullUnlitBeacons(points, time, lights);
  const view = new Frustum().setFromProjectionMatrix(new Matrix4());
  return (seconds: number, intensity = 1, x = 0) => {
    time.value = seconds;
    lights.value = intensity;
    points.position.x = x;
    points.updateMatrixWorld();
    return points.intersectsFrustum(view);
  };
}

test('a beacon batch stays visible until the last roof switches off', () => {
  const visible = batch([0, 0, 0.25, 0.25]);
  assert.ok(visible(0.75));
  assert.equal(visible(1.25), false);
  assert.ok(visible(1.75));
  assert.equal(visible(3.25), false);
  assert.equal(visible(1.75, 0), false);
});

test('steady beacons respect daylight and the camera frustum', () => {
  const visible = batch([0.25, -1]);
  assert.ok(visible(1.25, 0.01));
  assert.equal(visible(1.25, 0), false);
  assert.equal(visible(1.25, 1, 10), false);
});

test('CPU culling never drops a nonzero GPU pulse at a float32 boundary', () => {
  for (const phase of [0, 0.1, 0.75, 0.99999998]) {
    const visible = batch([phase]);
    for (const start of [0, 1, 2, 86400, 65537]) {
      for (const epsilon of [-0.0001, -1e-8, 0, 1e-8, 0.0001]) {
        const time = start - 2 * phase + epsilon;
        const value = Math.fround(Math.fround(time) * 0.5 + Math.fround(phase));
        const cycle = value - Math.floor(value);
        if (cycle > 0 && cycle < 0.5) assert.ok(visible(time));
      }
    }
  }
});
