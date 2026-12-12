import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Line3, Vector3 } from 'three';
import { lanePoint, roadPoints } from '../src/ground/roads.ts';

test('both station fork lanes clear the landings and retain their shared endpoints', () => {
  // Ground data in half-metres, each branch ordered away from the scramble.
  const branches = [
    [-9314, 2775, -9314, 2812, -9320, 2838],
    [-9314, 2775, -9356, 2803, -9361, 2812, -9364, 2820, -9367, 2829],
  ];
  // The two kerb edges at the ends of the traced southern crosswalk.
  const kerbs = [
    new Vector3(-4679.26, 0.3, 1396.65),
    new Vector3(-4679.26, 0.3, 1404.22),
    new Vector3(-4655.88, 0.3, 1402.76),
    new Vector3(-4658.89, 0.3, 1409.26),
  ];
  for (const coords of branches) {
    const path = roadPoints([2, 0, ...coords], 0.5);
    assert.deepEqual([path.xs[0], path.zs[0]], [-4657, 1387.5]);
    assert.deepEqual(
      [path.xs.at(-1), path.zs.at(-1)],
      coords.slice(-2).map((x) => x / 2),
    );
    for (const offset of [-1.65, 1.65]) {
      let start = lanePoint(path, 0, offset, new Vector3());
      for (let i = 1; i < path.xs.length; i++) {
        const end = lanePoint(path, i, offset, new Vector3());
        const segment = new Line3(start, end);
        for (const kerb of kerbs) {
          const clearance = segment.closestPointToPoint(kerb, true, new Vector3()).distanceTo(kerb);
          assert.ok(clearance > 1.2, `vehicle flank clips landing at ${kerb.x}, ${kerb.z}`);
        }
        start = end;
      }
    }
    for (let i = 1; i < path.xs.length; i++) {
      const length = Math.hypot(path.xs[i] - path.xs[i - 1], path.zs[i] - path.zs[i - 1]);
      assert.ok(Math.abs(path.along[i] - path.along[i - 1] - length) < 1e-6);
    }
  }
});
