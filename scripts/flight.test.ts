import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { Flight } from '../src/flight.ts';

test('preview follows bends and wraps across the route seam without advancing the flight', () => {
  for (const start of [0.25, 0.65, 0.999]) {
    const flight = new Flight(start);
    const reference = new Flight(start);
    const camera = new PerspectiveCamera();
    const expected = new PerspectiveCamera();
    const preview = new PerspectiveCamera();
    flight.yawOffset = reference.yawOffset = 0.4;
    flight.pitchOffset = reference.pitchOffset = -0.1;
    flight.update(0.25, camera);
    flight.preview(preview);
    reference.update(5.25, expected);
    assert.ok(preview.position.distanceTo(expected.position) < 1e-6);
    assert.ok(preview.quaternion.angleTo(expected.quaternion) < 1e-6);
    expected.updateMatrixWorld();
    assert.ok(
      preview.matrixWorld.elements.every(
        (v, i) => Math.abs(v - expected.matrixWorld.elements[i]) < 1e-6,
      ),
    );

    const control = new Flight(start);
    control.yawOffset = flight.yawOffset;
    control.pitchOffset = flight.pitchOffset;
    control.update(0.25, expected);
    for (let i = 0; i < 10; i++) {
      flight.update(0.1, camera);
      control.update(0.1, expected);
      assert.deepEqual(camera.position, expected.position);
      assert.ok(camera.quaternion.equals(expected.quaternion));
      flight.preview(preview);
    }
  }
});

test('preview respects speed and caps the distance at 800 metres', () => {
  for (const speed of [20, 120, 400]) {
    const flight = new Flight();
    flight.adjustSpeed(speed / flight.speed);
    const camera = new PerspectiveCamera();
    const preview = new PerspectiveCamera();
    flight.preview(preview);
    flight.update(Math.min(5, 800 / speed), camera);
    assert.ok(preview.position.distanceTo(camera.position) < 1e-6);
  }
});
