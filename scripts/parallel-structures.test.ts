import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import { CLASS_RAIL, type GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { roadPoints } from '../src/ground/roads.ts';
import { buildViaducts } from '../src/ground/viaducts.ts';

test('generated guideway spans the street and stops at the existing deck', () => {
  const line = (y: number, z = 0) => ({
    xs: [0, 64, 128],
    zs: [z, z, z],
    ys: [y, y, y],
    along: [0, 64, 128],
  });
  const rail = { cls: CLASS_RAIL, path: { ...line(15), generatedDeck: (s: number) => s < 64 } };
  const road = { cls: 2, path: line(0.3) };
  const group = buildViaducts([rail], [rail, road], {} as SharedUniforms);
  const posts = group.children.find((c) => c.name.startsWith('Viaduct supports'));
  assert.ok(posts instanceof Mesh);
  assert.equal(posts.userData.pierCount, 4);
  const points = posts.geometry.getAttribute('position');
  const feet = new Set<string>();
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) > 1) continue;
    const x = points.getX(i),
      z = points.getZ(i);
    assert.ok(Math.abs(z) > 9);
    const station = x < 32 ? 16 : 48;
    assert.ok(Math.abs(x - station) < 2);
    feet.add(`${station}/${Math.sign(z)}`);
  }
  assert.equal(feet.size, 4);
  const blocked = buildViaducts(
    [rail],
    [rail, road, { cls: 2, path: line(0.3, 14) }],
    {} as SharedUniforms,
  );
  assert.ok(!blocked.children.some((c) => c.name.startsWith('Viaduct supports')));
});

test('both monorail tracks clear the 16.5 m expressway along the shared kilometre', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  let count = 0;
  for (const [road, path] of paths) {
    if (road[0] !== CLASS_RAIL) continue;
    const start = path.xs.findIndex((x, i) => (x === 6 || x === 9.5) && path.zs[i] === 5816);
    if (start < 0) continue;
    count++;
    for (let i = 0; i < path.xs.length; i++) {
      const z = path.zs[i];
      if (z >= 5816 && z <= 6960) assert.ok(path.ys[i] >= 22);
      if (i && z > 5450 && z < 7400)
        assert.ok(
          Math.abs(path.ys[i] - path.ys[i - 1]) <= 0.03601 * (path.along[i] - path.along[i - 1]),
        );
    }
  }
  assert.equal(count, 2);
});

test('tram reservation has a single one-way carriageway on either side in either record order', () => {
  for (const coords of [
    [
      [1851.5, -8267.5],
      [2582.5, -7855.5],
    ],
    [
      [2589.5, -7868.5],
      [1867.5, -8267.5],
    ],
  ]) {
    const forward = roadPoints([1, 0, ...coords.flat()], 1);
    const reverse = roadPoints([1, 0, ...coords.reverse().flat()], 1);
    assert.equal(forward.direction, -1);
    assert.equal(reverse.direction, 1);
    assert.equal(forward.halfWidth, 3.2);
    assert.deepEqual(forward.xs, reverse.xs.reverse());
    assert.deepEqual(forward.zs, reverse.zs.reverse());
  }
});

test('narrow deck edges taper at the shared vertex and keep the outside parapet at a fork', () => {
  const path = {
    xs: [0, 30, 60],
    zs: [0, 0, 0],
    ys: [6, 6, 6],
    along: [0, 30, 60],
    compactEdges: new Set([0, 1]),
    fork: { start: 0, end: 30, side: 1 },
  };
  const route = { cls: CLASS_RAIL, path };
  const group = buildViaducts([route], [route], {} as SharedUniforms);
  const deck = group.children.find((c) => c.name.startsWith('Viaduct deck'));
  assert.ok(deck instanceof Mesh);
  const verts = deck.geometry.getAttribute('position');
  const edge = (x: number, sign: number) => {
    let max = 0;
    for (let i = 0; i < verts.count; i++) {
      if (verts.getX(i) === x && verts.getZ(i) * sign > 0 && verts.getY(i) > 6)
        max = Math.max(max, Math.abs(verts.getZ(i)));
    }
    return max;
  };
  assert.equal(edge(0, 1), 0);
  assert.equal(edge(0, -1), 2.5);
  assert.equal(edge(30, 1), 2.5);
  assert.ok(Math.abs(edge(60, 1) - 2.95) < 0.001);
});
