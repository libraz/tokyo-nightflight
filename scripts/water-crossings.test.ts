import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GroundData } from '../src/ground/data.ts';
import type { Polyline } from '../src/ground/roads.ts';
import { createWaterCrossings } from '../src/ground/water-crossings.ts';

function dataForWater(x0: number, z0: number, x1: number, z1: number): GroundData {
  const scale = 2;
  return {
    scale,
    roads: [],
    bridges: [],
    platforms: { positions: [], indices: [] },
    water: {
      positions: [
        x0 * scale,
        z0 * scale,
        x1 * scale,
        z0 * scale,
        x1 * scale,
        z1 * scale,
        x0 * scale,
        z1 * scale,
      ],
      indices: [0, 1, 2, 0, 2, 3],
    },
  };
}

function path(xs: number[], zs: number[], ys: number[]): Polyline {
  const along = [0];
  for (let i = 1; i < xs.length; i++)
    along.push(along[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  return { xs, zs, ys, along };
}

test('marks a long water crossing and its raised approaches', () => {
  const crossing = createWaterCrossings(dataForWater(3000, -1300, 3100, -1100));
  const result = crossing(
    path([2900, 3000, 3050, 3100, 3200], [-1200, -1200, -1200, -1200, -1200], [8, 8, 8, 8, 8]),
  );
  assert.deepEqual(Array.from(result ?? []), [1, 1, 1, 1]);
});

test('does not mark ground roads or crossings in a protected bridge area', () => {
  const crossing = createWaterCrossings(dataForWater(1700, -50, 1800, 50));
  const groundRoad = path([1650, 1850], [0, 0], [0.3, 0.3]);
  const protectedCrossing = path([1650, 1850], [0, 0], [8, 8]);
  assert.equal(crossing(groundRoad), undefined);
  assert.equal(crossing(protectedCrossing), undefined);
});

test('returns no flags when the water mesh has only degenerate triangles', () => {
  const data = dataForWater(3000, -1300, 3100, -1100);
  data.water.indices = [0, 0, 0];
  const crossing = createWaterCrossings(data);
  assert.equal(crossing(path([2900, 3200], [-1200, -1200], [8, 8])), undefined);
});

test('a descending landing reaches the street without extending onto the next ramp', () => {
  const crossing = createWaterCrossings(dataForWater(3000, -1300, 3100, -1100));
  const xs = [2860, 2890, 2940, 2980, 3000, 3100, 3120, 3160, 3210, 3240];
  const result = crossing(
    path(
      xs,
      xs.map(() => -1200),
      [2, 0.3, 4, 7, 8, 8, 7, 4, 0.3, 2],
    ),
  );
  assert.deepEqual(Array.from(result ?? []), [0, 1, 1, 1, 1, 1, 1, 1, 0]);
});
