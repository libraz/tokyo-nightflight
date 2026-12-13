import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import type { GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { roadHalfWidth, roadPoints, taperedHalfWidth } from '../src/ground/roads.ts';

const empty = { positions: [], indices: [] };

function fit(roads: number[][], withBridges = false) {
  const data: GroundData = {
    scale: 1,
    roads,
    bridges: withBridges ? [[3, 1, 1000, 1000, 1100, 1000]] : undefined,
    platforms: empty,
    water: empty,
  };
  const source = structuredClone(data.roads);
  const paths = prepareTransport(data, junctions(data));
  assert.deepEqual(data.roads, source, 'fitting must leave source coordinates untouched');
  return { roads: data.roads, paths };
}

function widthAt(path: ReturnType<typeof roadPoints>, cls: number, x: number) {
  const nominal = roadHalfWidth(path, cls);
  for (let i = 1; i < path.xs.length; i++) {
    const dx = path.xs[i] - path.xs[i - 1];
    if (
      dx === 0 ||
      x < Math.min(path.xs[i - 1], path.xs[i]) ||
      x > Math.max(path.xs[i - 1], path.xs[i])
    )
      continue;
    const t = (x - path.xs[i - 1]) / dx;
    return (
      taperedHalfWidth(path, i - 1, nominal) * (1 - t) + taperedHalfWidth(path, i, nominal) * t
    );
  }
  throw new Error(`street does not include x=${x}`);
}

test('long parallel streets narrow beside track, including sparse and reversed records', () => {
  for (const cls of [2, 3]) {
    for (const reverse of [false, true]) {
      for (const withBridges of [false, true]) {
        const road = [cls, 0, -200, cls === 3 ? 5 : 7, 300, cls === 3 ? 5 : 7];
        const rail = [4, 0, 0, 0, 100, 0];
        const turn = (route: number[]) => {
          const points = [];
          for (let i = 2; i < route.length; i += 2) points.push([route[i], route[i + 1]]);
          return [route[0], route[1], ...points.reverse().flat()];
        };
        const source = [reverse ? turn(road) : road, reverse ? turn(rail) : rail];
        const { roads, paths } = fit(source, withBridges);
        const pavement = paths.get(roads[0]) ?? roadPoints(roads[0], 1);
        const nominal = roadHalfWidth(pavement, cls);
        const clearanceLimit = cls === 3 ? 2.7 : 4.7;
        assert.ok(
          widthAt(pavement, cls, 50) <= clearanceLimit,
          `class ${cls} reverse ${reverse} width ${widthAt(pavement, cls, 50)}`,
        );
        assert.ok(widthAt(pavement, cls, 50) >= (cls === 2 ? 3.9 : 1.9));
        assert.ok(Math.abs(widthAt(pavement, cls, -200) - nominal) < 0.05);
        assert.ok(Math.abs(widthAt(pavement, cls, 300) - nominal) < 0.05);
        assert.ok(pavement.ys.every((height) => height === 0.3));
      }
    }
  }
});

test('short runs, perpendicular crossings and an elevated railway keep full width', () => {
  const nominal = roadHalfWidth(roadPoints([3, 0, 0, 5, 30, 5], 1), 3);
  const cases = [
    [
      [3, 0, 0, 5, 30, 5],
      [4, 0, 0, 0, 30, 0],
    ],
    [
      [3, 0, 50, -40, 50, 40],
      [4, 0, 0, 0, 100, 0],
    ],
    [
      [3, 0, -200, 5, 300, 5],
      [4, 1, 0, 0, 100, 0],
    ],
  ];
  for (const roads of cases) {
    const { roads: source, paths } = fit(roads);
    const street = paths.get(source[0]) ?? roadPoints(source[0], 1);
    assert.ok(street.ys.every((height) => height === 0.3));
    assert.ok(street.xs.every((_, i) => taperedHalfWidth(street, i, nominal) === nominal));
  }
});
