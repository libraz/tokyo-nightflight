import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { GroundData } from '../src/ground/data.ts';
import { CLASS_MOTORWAY } from '../src/ground/data.ts';
import { prepareMotorways } from '../src/ground/road-grades.ts';
import { type Polyline, roadHalfWidth, roadLampSeed, roadPoints } from '../src/ground/roads.ts';

function data(roads: number[][]): GroundData {
  return {
    scale: 1,
    roads,
    platforms: { positions: [], indices: [] },
    water: { positions: [], indices: [] },
  };
}

function endpointY(path: Polyline, end: 0 | 1) {
  return path.ys[end === 0 ? 0 : path.ys.length - 1];
}

function assertMaxGrade(
  path: { xs: number[]; ys: number[]; zs: number[] },
  maxGrade: number,
): void {
  for (let i = 1; i < path.xs.length; i++) {
    const run = Math.hypot(path.xs[i] - path.xs[i - 1], path.zs[i] - path.zs[i - 1]);
    assert.ok(run > 0);
    assert.ok(Math.abs(path.ys[i] - path.ys[i - 1]) / run <= maxGrade);
  }
}

test('exact motorway continuations share a smooth grade and edge heading', () => {
  const ground = data([
    [CLASS_MOTORWAY, 0, -500, 0, 0, 0],
    [CLASS_MOTORWAY, 1, 0, 0, 500, 0],
  ]);
  const paths = prepareMotorways(ground);
  const [levelRoad, elevatedRoad] = ground.roads;
  const level = paths.get(levelRoad);
  const elevated = paths.get(elevatedRoad);
  assert.ok(level && elevated);
  assert.equal(endpointY(level, 1), 0.3);
  assert.ok(Math.abs(endpointY(level, 1) - endpointY(elevated, 0)) < 0.001);
  assert.ok(level.ys.every((height) => Math.abs(height - 0.3) < 0.001));
  assert.ok(elevated.xs.length > 10, 'sparse source segment receives intermediate ramp samples');
  const elevatedEnd = elevated.ys.at(-1);
  assert.ok(elevatedEnd !== undefined);
  assert.ok(Math.abs(elevatedEnd - 9.5) < 0.001);
  assertMaxGrade(elevated, 0.061);
  assert.ok(level.endHeading);
  assert.ok(elevated.startHeading);
  assert.ok(Math.abs(level.endHeading[0] - 1) < 0.001);
  assert.ok(Math.abs(level.endHeading[1]) < 0.001);
  assert.ok(Math.abs(elevated.startHeading[0] - 1) < 0.001);
  assert.ok(Math.abs(elevated.startHeading[1]) < 0.001);
});

test('short elevated ways continue their ramp through a compatible same-level way', () => {
  const ground = data([
    [CLASS_MOTORWAY, 0, -600, 0, 0, 0],
    [CLASS_MOTORWAY, 1, 0, 0, 10, 0],
    [CLASS_MOTORWAY, 1, 10, 0, 600, 0],
  ]);
  const paths = prepareMotorways(ground);
  const [, short, continuation] = ground.roads.map((road) => paths.get(road));
  assert.ok(short && continuation);
  assert.ok(Math.abs(endpointY(short, 0) - 0.3) < 0.001);
  assert.ok(Math.abs(endpointY(short, 1) - endpointY(continuation, 0)) < 0.001);
  assert.ok(endpointY(continuation, 0) < 9.5);
  assert.ok(Math.abs(endpointY(continuation, 1) - 9.5) < 0.001);
  assertMaxGrade(short, 0.061);
  assertMaxGrade(continuation, 0.061);
});

test('connected motorway records share continuous light spacing in either direction', () => {
  const ground = data([
    [CLASS_MOTORWAY, 0, 0, 0, 100, 0],
    [CLASS_MOTORWAY, 0, 200, 0, 100, 0],
  ]);
  const paths = prepareMotorways(ground);
  const first = paths.get(ground.roads[0]);
  const second = paths.get(ground.roads[1]);
  assert.ok(first && second);
  const firstLight = first.lighting;
  const secondLight = second.lighting;
  assert.ok(firstLight && secondLight);
  assert.equal(firstLight.seed, secondLight.seed);
  assert.ok(firstLight.seed > 0);
  assert.equal(firstLight.seed, roadLampSeed(first));
  assert.notEqual(firstLight.sign, secondLight.sign);

  const firstLength = first.along.at(-1);
  const secondLength = second.along.at(-1);
  assert.ok(firstLength !== undefined && secondLength !== undefined);
  const firstEnd = firstLight.origin + firstLight.sign * firstLength;
  const secondEnd = secondLight.origin + secondLight.sign * secondLength;
  assert.ok(Math.abs(firstEnd - secondEnd) < 0.001);
  for (const path of [first, second]) {
    const profile = path.lighting;
    assert.ok(profile);
    for (const along of path.along) assert.ok(profile.origin + profile.sign * along >= -0.001);
  }

  const disconnected = prepareMotorways(
    data([
      [CLASS_MOTORWAY, 0, 0, 50, 100, 50],
      [CLASS_MOTORWAY, 0, 200, 50, 300, 50],
    ]),
  );
  for (const path of disconnected.values()) assert.equal(path.lighting, undefined);
});

test('branching and grade-separated motorway crossings remain disconnected', () => {
  const branch = data([
    [CLASS_MOTORWAY, 0, -100, 0, 0, 0],
    [CLASS_MOTORWAY, 1, 0, 0, 100, 0],
    [CLASS_MOTORWAY, 0, 0, 0, 0, 100],
  ]);
  const branchPaths = prepareMotorways(branch);
  const elevatedBranch = branchPaths.get(branch.roads[1]);
  assert.ok(elevatedBranch);
  assert.ok(elevatedBranch.ys.every((height) => Math.abs(height - 9.5) < 0.001));
  assert.equal(elevatedBranch.startHeading, undefined);

  const crossing = data([
    [CLASS_MOTORWAY, 0, -100, 0, 100, 0],
    [CLASS_MOTORWAY, 1, 0, -100, 0, 100],
  ]);
  const crossingPaths = prepareMotorways(crossing);
  const overpass = crossingPaths.get(crossing.roads[1]);
  assert.ok(overpass);
  assert.ok(overpass.ys.every((height) => Math.abs(height - 9.5) < 0.001));
  assert.equal(overpass.startHeading, undefined);
  assert.equal(overpass.endHeading, undefined);

  const turn = data([
    [CLASS_MOTORWAY, 0, -100, 0, 0, 0],
    [CLASS_MOTORWAY, 1, 0, 0, 0, 100],
  ]);
  const turnPaths = prepareMotorways(turn);
  const turningRoad = turnPaths.get(turn.roads[1]);
  assert.ok(turningRoad);
  assert.ok(turningRoad.ys.every((height) => Math.abs(height - 9.5) < 0.001));
  assert.equal(turningRoad.startHeading, undefined);

  const nearMiss = data([
    [CLASS_MOTORWAY, 0, -100, 0, 0, 0],
    [CLASS_MOTORWAY, 1, 0.01, 0, 100, 0],
  ]);
  const nearMissPaths = prepareMotorways(nearMiss);
  const nearMissRoad = nearMissPaths.get(nearMiss.roads[1]);
  assert.ok(nearMissRoad);
  assert.ok(nearMissRoad.ys.every((height) => Math.abs(height - 9.5) < 0.001));
  assert.equal(nearMissRoad.startHeading, undefined);
});

test('the Tokyo network shares all clear cross-level motorway endpoints', () => {
  const shipped = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareMotorways(shipped);
  const motorway = shipped.roads.filter((road) => road[0] === CLASS_MOTORWAY && road.length >= 6);
  assert.equal(paths.size, motorway.length);

  const ends = new Map<string, { road: number[]; end: 0 | 1 }[]>();
  for (const road of motorway) {
    const count = (road.length - 2) / 2;
    for (const end of [0, 1] as const) {
      const offset = end === 0 ? 2 : 2 + (count - 1) * 2;
      const key = `${road[offset]},${road[offset + 1]}`;
      const entries = ends.get(key) ?? [];
      entries.push({ road, end });
      ends.set(key, entries);
    }
  }

  let transitions = 0;
  for (const entries of ends.values()) {
    if (entries.length !== 2 || entries[0].road[1] === entries[1].road[1]) continue;
    const [a, b] = entries;
    const pathA = paths.get(a.road);
    const pathB = paths.get(b.road);
    assert.ok(pathA && pathB);
    const originalA = roadPoints(a.road, 1 / shipped.scale);
    const originalB = roadPoints(b.road, 1 / shipped.scale);
    const heading = (path: typeof originalA, end: 0 | 1): [number, number] => {
      const i = end === 0 ? 0 : path.xs.length - 1;
      const j = end === 0 ? 1 : i - 1;
      const dx = end === 0 ? path.xs[j] - path.xs[i] : path.xs[i] - path.xs[j];
      const dz = end === 0 ? path.zs[j] - path.zs[i] : path.zs[i] - path.zs[j];
      const length = Math.hypot(dx, dz);
      return [dx / length, dz / length];
    };
    const ha = heading(originalA, a.end);
    const hb = heading(originalB, b.end);
    const outwardA = a.end === 0 ? [-ha[0], -ha[1]] : ha;
    const outwardB = b.end === 0 ? [-hb[0], -hb[1]] : hb;
    if (-(outwardA[0] * outwardB[0] + outwardA[1] * outwardB[1]) <= 0.6) continue;
    transitions++;
    assert.ok(Math.abs(endpointY(pathA, a.end) - endpointY(pathB, b.end)) < 0.05);
    const halfA =
      (a.end === 0 ? pathA.startHalfWidth : pathA.endHalfWidth) ??
      roadHalfWidth(pathA, CLASS_MOTORWAY);
    const halfB =
      (b.end === 0 ? pathB.startHalfWidth : pathB.endHalfWidth) ??
      roadHalfWidth(pathB, CLASS_MOTORWAY);
    assert.equal(halfA, halfB);
    const commonA = a.end === 0 ? pathA.startHeading : pathA.endHeading;
    const commonB = b.end === 0 ? pathB.startHeading : pathB.endHeading;
    assert.ok(commonA && commonB, 'both roadway edges use a common tangent');
    assert.ok(Math.abs(commonA[0] * commonB[0] + commonA[1] * commonB[1]) > 0.999);
  }
  assert.equal(transitions, 377);
  for (const path of paths.values()) assertMaxGrade(path, 0.06001);

  for (const road of motorway.filter((source) => source[1] === 0)) {
    const path = paths.get(road);
    assert.ok(path);
    assert.ok(path.ys.every((height) => Math.abs(height - 0.3) < 0.001));
  }

  let dividedPaths = 0;
  for (const road of motorway) {
    const original = roadPoints(road, 1 / shipped.scale);
    if (!original.direction) continue;
    dividedPaths++;
    const path = paths.get(road);
    assert.ok(path);
    assert.equal(path.lighting, undefined);
  }
  assert.ok(dividedPaths > 0);
});

test('fitted Rainbow Bridge profiles remain intact', () => {
  const shipped = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareMotorways(shipped);
  let profiles = 0;
  for (const road of shipped.roads.filter((source) => source[0] === CLASS_MOTORWAY)) {
    const original = roadPoints(road, 1 / shipped.scale);
    if (
      original.ys.every(
        (height) => Math.abs(height - (road[1] > 0 ? 6 + 3.5 * road[1] : 0.3)) < 0.02,
      )
    )
      continue;
    const corrected = paths.get(road);
    assert.ok(corrected);
    assert.deepEqual(corrected.ys, original.ys);
    profiles++;
  }
  assert.ok(profiles >= 2);
});

test('both lower carriageways clear the Rainbow Bridge pavement and Odaiba approach', () => {
  const data: GroundData = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const lower = data.roads
    .filter((road) => road[0] === 2 && road[1] === 0)
    .map((road) => roadPoints(road, 1 / data.scale))
    .filter((path) => path.direction);
  assert.equal(lower.length, 2);
  for (const { xs, zs, ys, along } of lower) {
    const mid = xs.indexOf(1009);
    const north = zs[mid] < 3930;
    // Distance from the centre towards Odaiba and surveyed PLATEAU heights.
    for (const [span, southY, northY] of [
      [-300, 48.9, 46.5],
      [-125, 51.3, 47.8],
      [0, 50.8, 46.9],
      [150, 49.6, 45.7],
      [300, 47.9, 44.9],
      [425, 44.5, 44.7],
      [475, 43.3, 43.2],
      [550, 41.4, 39.6],
      [575, 40, 39.4],
      [600, 37.8, 37],
    ]) {
      const distance = along[mid] + (north ? -span : span);
      const i = along.findIndex((s) => s >= distance);
      const t = (distance - along[i - 1]) / (along[i] - along[i - 1]);
      const clearance = ys[i - 1] + t * (ys[i] - ys[i - 1]) - (north ? northY : southY);
      assert.ok(
        clearance > 0 && clearance < 1.5,
        `north=${north} span=${span} clearance=${clearance}`,
      );
    }
  }
});
