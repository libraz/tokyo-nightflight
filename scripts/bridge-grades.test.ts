import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import { CLASS_RAIL, type GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { ROAD_Y, roadPoints } from '../src/ground/roads.ts';

test('reversed spans keep their layer, approaches and junction distances on a continuous route', () => {
  const road = [1, 0, -500, 0, -100, 0, 0, 0, 100, 0, 500, 0];
  const empty = { positions: [], indices: [] };
  const data: GroundData = {
    scale: 1,
    roads: [road, [2, 0, -100, -50, -100, 50], [4, 0, 50, -100, 50, 100]],
    bridges: [[1, 1, 100, 0, 0, 0]],
    platforms: empty,
    water: empty,
  };
  const nodes = new Map([[road, new Map([[1, 8]])]]);
  const paths = prepareTransport(data, nodes);
  const p = paths.get(road);
  assert.ok(p?.approaches);
  assert.equal(paths.size, 1);
  assert.equal(p.ys[p.xs.indexOf(-100)], ROAD_Y);
  assert.equal(p.ys[p.xs.indexOf(0)], 6.8);
  assert.equal(p.ys.at(-1), ROAD_Y);
  assert.equal(p.along.at(-1), 1000);
  assert.equal(p.approaches.length, p.xs.length * 2);
  assert.equal(p.approaches[2 * p.xs.indexOf(0)], 408);
});

test('mapped station crossings preserve both directions of grade separation', () => {
  const data: GroundData = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const paths = prepareTransport(data, junctions(data));
  const sites = [
    ['Shinjuku', -4703, -2416, 1],
    ['Tokyo', 1478, -1360, 1],
    ['Shibuya', -4462, 1440, 1],
    ['Akihabara north', 1698, -2745, 1],
    ['Akihabara', 1766, -2627, 1],
    ['Shinagawa', -1212, 5249, -1],
    ['Shinagawa JR cut', -1204.77, 5255.18, -1],
    ['Shinagawa south', -1243.41, 5440.23, -1],
    ['Keikyu 1A', -1162.75, 5291.59, 0],
    ['Keikyu 1B', -1168.5, 5286, 0],
    ['Keikyu 1C', -1159.65, 5302.36, 0],
    ['Keikyu 1D', -1165, 5297.5, 0],
    ['Keikyu 2A', -1156.86, 5384.79, 0],
    ['Keikyu 2B', -1160.29, 5376.61, 0],
    ['Ueno', 2401, -4875, -1],
  ] as const;
  const samples = sites.map(() => [
    { distance: 1, y: NaN },
    { distance: 1, y: NaN },
  ]);
  for (const road of data.roads) {
    if (!road[0]) continue;
    const p = paths.get(road) ?? roadPoints(road, 1 / data.scale);
    const { xs, ys, zs, along } = p;
    for (let i = 1; i < xs.length; i++) {
      const length = along[i] - along[i - 1];
      if (paths.has(road))
        assert.ok(
          Math.abs(ys[i] - ys[i - 1]) <= length * (road[0] >= CLASS_RAIL ? 0.036 : 0.09) + 1e-6,
        );
      for (let k = 0; k < sites.length; k++) {
        const [, x, z] = sites[k];
        const dx = xs[i] - xs[i - 1],
          dz = zs[i] - zs[i - 1];
        const t = ((x - xs[i - 1]) * dx + (z - zs[i - 1]) * dz) / (length * length);
        if (t < 0 || t > 1) continue;
        const distance = Math.hypot(x - xs[i - 1] - t * dx, z - zs[i - 1] - t * dz);
        const sample = samples[k][Number(road[0] >= CLASS_RAIL)];
        if (distance < sample.distance) {
          sample.distance = distance;
          sample.y = ys[i - 1] + t * (ys[i] - ys[i - 1]);
        }
      }
    }
  }
  for (const [k, [name, , , direction]] of sites.entries()) {
    const [street, rail] = samples[k];
    if (direction === 0) {
      assert.ok(
        Math.abs(rail.y - street.y) < 0.02 && rail.y > ROAD_Y,
        `${name} road ${street.y} rail ${rail.y}`,
      );
      continue;
    }
    assert.ok((rail.y - street.y) * direction >= 5.5, `${name} road ${street.y} rail ${rail.y}`);
  }
});

test('Kachidoki Bridge deck and approaches follow the mapped elevation in both directions', () => {
  const data: GroundData = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const paths = prepareTransport(data, junctions(data));
  for (const [nx, nz, sx, sz] of [
    [2002.5, 979.5, 2150.5, 1176.5],
    [1996.5, 983, 2144, 1181.5],
  ]) {
    const path = [...paths.values()].find((p) => p.xs.some((x, i) => x === nx && p.zs[i] === nz));
    assert.ok(path);
    const north = path.xs.findIndex((x, i) => x === nx && path.zs[i] === nz);
    const south = path.xs.findIndex((x, i) => x === sx && path.zs[i] === sz);
    assert.ok(south >= 0);
    const start = Math.min(north, south);
    const end = Math.max(north, south);
    for (let i = start; i <= end; i++) assert.equal(path.ys[i], 8.35);
    for (const [edge, direction] of [
      [start, -1],
      [end, 1],
    ]) {
      const landing = path.along.findIndex((s) => {
        const distance = direction * (s - path.along[edge]);
        return distance >= 95 && distance <= 125;
      });
      assert.ok(landing >= 0);
      assert.ok(Math.abs(path.ys[landing] - ROAD_Y) < 0.01);
    }
  }
});

test('an elevated turn continues onto a side street and a second short link', () => {
  const bridge = [2, 0, -150, 0, 0, 0, 150, 0];
  const branch = [3, 0, 0, 0, 0, 20];
  const continuation = [3, 0, 0, 20, 0, 140];
  const empty = { positions: [], indices: [] };
  const data: GroundData = {
    scale: 1,
    roads: [continuation, branch, bridge],
    bridges: [[2, 1, -150, 0, 0, 0, 150, 0]],
    platforms: empty,
    water: empty,
  };
  const paths = prepareTransport(data, junctions(data));
  const start = paths.get(branch),
    end = paths.get(continuation);
  assert.ok(start && end);
  assert.equal(start.ys[0], 6.8);
  assert.equal(start.ys.at(-1), end.ys[0]);
  assert.equal(end.ys.at(-1), ROAD_Y);
});

test('a river bridge returns to street level before an elevated railway', () => {
  const street = [1, 0, -200, 0, -50, 0, 0, 0, 200, 0];
  const rail = [4, 0, 30, -100, 30, 100];
  const empty = { positions: [], indices: [] };
  const data: GroundData = {
    scale: 1,
    roads: [street, rail],
    bridges: [
      [1, 1, -50, 0, 0, 0],
      [4, 1, 30, -100, 30, 100],
    ],
    platforms: empty,
    water: empty,
  };
  const path = prepareTransport(data, junctions(data)).get(street);
  assert.ok(path);
  assert.ok(path.ys[path.xs.indexOf(0)] > ROAD_Y);
  assert.ok(path.ys.every((y, i) => path.xs[i] < 30 || y === ROAD_Y));
});
