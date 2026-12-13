import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SharedUniforms } from '../src/environment.ts';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import type { GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { roadHalfWidth } from '../src/ground/roads.ts';
import { buildTraffic } from '../src/ground/traffic.ts';

type XY = [number, number];

// Source markers run against the direction of travel in this extract.
const markers: [XY, XY, boolean][] = [
  [[3445.5, 4228], [9415, 2852], true],
  [[9415, 2785.5], [3445.5, 4130], true],
  [[5906, 2964], [8150, 2764], false],
  [[3482.5, 4204], [4337.5, 3635.5], false],
];

for (const reverse of [false, true]) {
  test(`bay arterials and ramps carry two lanes in one direction (reversed source: ${reverse})`, () => {
    const data = JSON.parse(
      readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
    ) as GroundData;
    const roads = markers.map(([a, b, split]) => {
      const road = data.roads.find(
        (r) =>
          r[0] === 1 &&
          [a, b].every(([x, z]) =>
            r.some(
              (v, i) =>
                (split || i === 2 || i === r.length - 2) &&
                i >= 2 &&
                i % 2 === 0 &&
                v === x * data.scale &&
                r[i + 1] === z * data.scale,
            ),
          ),
      );
      assert.ok(road, `missing arterial between ${a} and ${b}`);
      if (reverse) {
        const points = [];
        for (let i = road.length - 2; i >= 2; i -= 2) points.push(road[i], road[i + 1]);
        road.splice(2, road.length - 2, ...points);
      }
      return road;
    });
    const paths = prepareTransport(data, junctions(data));
    for (const [index, road] of roads.entries()) {
      const [a, b, split] = markers[index];
      const path = paths.get(road);
      assert.ok(path);
      assert.equal(path.sections?.length, split ? 2 : undefined);
      const directed = split ? path.sections?.find((p) => p.direction) : path;
      assert.ok(directed);
      assert.equal(directed.direction, reverse ? 1 : -1);
      assert.equal(roadHalfWidth(directed, 1), 5.2);
      assert.deepEqual([directed.xs[0], directed.zs[0]], reverse ? b : a);
      assert.deepEqual([directed.xs.at(-1), directed.zs.at(-1)], reverse ? a : b);
      const traffic = buildTraffic({ ...data, roads: [road] }, {} as SharedUniforms, paths);
      const street = traffic.geometry.getAttribute('aStreet');
      const offsets = new Set<number>();
      let twoWay = false;
      for (let i = 0; i < street.count; i++) {
        if (street.getZ(i) > 0) {
          twoWay = true;
          continue;
        }
        assert.equal(street.getZ(i), -520);
        offsets.add(street.getY(i));
      }
      assert.equal(twoWay, split);
      assert.deepEqual(offsets, new Set([-165, 165]));
    }
  });
}
