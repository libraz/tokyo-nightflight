import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GroundData } from '../src/ground/data.ts';
import { ROAD_WIDTH } from '../src/ground/data.ts';
import { bakeOpenness, PAVEMENT, RAIL_OPEN, WATER_VALUE } from '../src/ground/openness.ts';

// 100 m square over 100 texels: 1 m per texel, scale 1 so data is in metres.
const BOUNDS = { x: 0, y: 0, z: 100, w: 100 };
const SIZE = 100;

function data(partial: Partial<GroundData>): GroundData {
  return {
    scale: 1,
    roads: [],
    platforms: { positions: [], indices: [] },
    water: { positions: [], indices: [] },
    ...partial,
  };
}

const at = (map: Uint8Array, x: number, z: number) => map[Math.floor(z) * SIZE + Math.floor(x)];

test('a ground-level road is painted with its width plus pavements, in half metres', () => {
  const map = bakeOpenness(data({ roads: [[2, 0, 0, 50, 100, 50]] }), BOUNDS, SIZE);
  assert.equal(at(map, 50, 50), (ROAD_WIDTH[2] + PAVEMENT) * 2);
  assert.equal(at(map, 50, 20), 0);
});

test('elevated roads are not painted', () => {
  const map = bakeOpenness(data({ roads: [[0, 1, 0, 50, 100, 50]] }), BOUNDS, SIZE);
  assert.ok(map.every((v) => v === 0));
});

test('railways are 16 m wide', () => {
  const map = bakeOpenness(data({ roads: [[4, 0, 0, 50, 100, 50]] }), BOUNDS, SIZE);
  assert.equal(at(map, 50, 50), RAIL_OPEN * 2);
  assert.equal(at(map, 50, 50 + 7), RAIL_OPEN * 2);
  assert.equal(at(map, 50, 50 + 9), 0);
});

test('water triangles are 255', () => {
  const map = bakeOpenness(
    data({ water: { positions: [10, 10, 90, 10, 10, 90], indices: [0, 1, 2] } }),
    BOUNDS,
    SIZE,
  );
  assert.equal(at(map, 20, 20), WATER_VALUE);
  assert.equal(at(map, 80, 80), 0);
});

test('overlaps keep the maximum', () => {
  const map = bakeOpenness(
    data({
      roads: [
        [3, 0, 0, 50, 100, 50],
        [1, 0, 50, 0, 50, 100],
      ],
    }),
    BOUNDS,
    SIZE,
  );
  assert.equal(at(map, 50, 50), (ROAD_WIDTH[1] + PAVEMENT) * 2);
  assert.equal(at(map, 10, 50), (ROAD_WIDTH[3] + PAVEMENT) * 2);
});

test('a band narrower than one texel still paints one texel', () => {
  const coarse = 10;
  const map = bakeOpenness(data({ roads: [[3, 0, 0, 55, 100, 55]] }), BOUNDS, coarse);
  const row = Array.from({ length: coarse }, (_, i) => map[5 * coarse + i]);
  assert.ok(row.every((v) => v > 0));
  assert.ok(map.some((v) => v > 0));
});

test('geometry outside the bounds writes nothing', () => {
  const map = bakeOpenness(
    data({
      roads: [[1, 0, -500, -500, -300, -400]],
      water: { positions: [200, 200, 300, 200, 200, 300], indices: [0, 1, 2] },
    }),
    BOUNDS,
    SIZE,
  );
  assert.ok(map.every((v) => v === 0));
});

test('row 0 is the minimum-z edge, like the street map', () => {
  const map = bakeOpenness(data({ roads: [[1, 0, 0, 2, 100, 2]] }), BOUNDS, SIZE);
  assert.ok(map[1 * SIZE + 50] > 0);
  assert.equal(map[98 * SIZE + 50], 0);
});
