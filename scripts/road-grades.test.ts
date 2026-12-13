import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { GroundData } from '../src/ground/data.ts';
import { CLASS_MOTORWAY, CLASS_RAIL } from '../src/ground/data.ts';
import { prepareMotorways } from '../src/ground/road-grades.ts';
import {
  type Polyline,
  roadHalfWidth,
  roadLampSeed,
  roadLightDistance,
  roadPoints,
} from '../src/ground/roads.ts';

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

  // Four PLATEAU ramp decks continue beyond the last non-zero map layer.
  const rampFeet = new Map([
    ['2545.5,4754.5', 6.6],
    ['3265,4321', 6.5],
    ['2566.5,4786.5', 3.4],
    ['3244,4292', 4.9],
  ]);
  for (const road of motorway.filter((source) => source[1] === 0)) {
    const path = paths.get(road);
    assert.ok(path);
    const end = [0, path.xs.length - 1].find((i) => rampFeet.has(`${path.xs[i]},${path.zs[i]}`));
    if (end === undefined) {
      assert.ok(path.ys.every((height) => Math.abs(height - 0.3) < 0.001));
      continue;
    }
    const key = `${path.xs[end]},${path.zs[end]}`;
    assert.equal(path.ys[end], rampFeet.get(key));
    assert.equal(path.ys[path.ys.length - 1 - end], 0.3);
    assert.equal(path.direction, -1);
    rampFeet.delete(key);
  }

  assert.equal(rampFeet.size, 0);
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

test('Odaiba motorway branches meet the Rainbow Bridge decks with a continuous grade', () => {
  const shipped = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = [...prepareMotorways(shipped).values()];
  const indexAt = (path: Polyline, x: number, z: number) =>
    path.xs.findIndex((px, i) => px === x && path.zs[i] === z);
  for (const [x, z, endX, endZ, height] of [
    [1508, 4123, 2651.5, 4246, 29.5],
    [1511, 4112, 2573, 4115, 30.5],
  ]) {
    const main = paths.find((path) => {
      const i = indexAt(path, x, z);
      return i > 0 && i < path.xs.length - 1;
    });
    const branch = paths.find((p) => indexAt(p, x, z) >= 0 && indexAt(p, endX, endZ) >= 0);
    assert.ok(main && branch);
    const fork = indexAt(branch, x, z);
    const through = indexAt(main, x, z);
    assert.equal(branch.ys[fork], main.ys[through]);
    assert.ok(branch.direction);
    assert.equal(branch.direction, main.direction);
    assert.equal(roadLampSeed(branch), roadLampSeed(main));
    assert.ok(branch.lighting);
    const phase = branch.lighting.origin + branch.lighting.sign * branch.along[fork];
    assert.ok(Math.abs(phase - main.along[through]) < 0.001);
    const landings = paths.filter((p) => p !== branch && indexAt(p, endX, endZ) >= 0);
    assert.ok(landings.length);
    for (const path of [branch, ...landings]) {
      assert.ok(Math.abs(path.ys[indexAt(path, endX, endZ)] - height) < 0.001);
    }
    for (const [j, px] of branch.xs.entries()) {
      if (px >= 2250 && px < 2400) assert.ok(branch.ys[j] >= 32.5);
      if (px >= 2400 && px < 2535) assert.ok(branch.ys[j] >= 30.5);
    }
    assertMaxGrade(branch, 0.06);
  }
  const merge = paths.filter((p) => indexAt(p, 2677.5, 4263) >= 0);
  assert.equal(merge.length, 2);
  for (const path of merge) assert.equal(path.ys[indexAt(path, 2677.5, 4263)], 28);
});

test('Shibaura loop motorway lanes stay above the ramp and share their split profile', () => {
  const shipped = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareMotorways(shipped);
  const at = (path: Polyline, x: number, z: number) =>
    path.xs.findIndex((px, i) => px === x && path.zs[i] === z);
  const upper = [...paths.entries()].find(([road, path]) => {
    if (road[0] !== CLASS_MOTORWAY) return false;
    const i = at(path, 517, 3130);
    return i >= 0 && i < path.xs.length - 1;
  });
  assert.ok(upper);
  assert.ok(upper[1].ys[at(upper[1], 517, 3130)] >= 32);
  assert.ok(upper[1].ys[at(upper[1], 517, 3130)] <= 35);
  assertMaxGrade(upper[1], 0.06001);

  for (const [x, z, minY, maxY] of [
    [474, 2864.5, 26.3, 28],
    [528.5, 3126.5, 25, 28],
  ]) {
    const adjacent = [...paths.entries()].filter(
      ([road, path]) => road[0] === CLASS_MOTORWAY && at(path, x, z) >= 0,
    );
    assert.equal(adjacent.length, 2);
    const [first, second] = adjacent;
    const firstPath = first[1];
    const secondPath = second[1];
    const firstIndex = at(firstPath, x, z);
    const secondIndex = at(secondPath, x, z);
    assert.equal(firstPath.direction, -1);
    assert.equal(secondPath.direction, -1);
    assert.equal(roadHalfWidth(firstPath, first[0][0]), 5.2);
    assert.equal(roadHalfWidth(secondPath, second[0][0]), 5.2);
    assert.ok(Math.abs(firstPath.ys[firstIndex] - secondPath.ys[secondIndex]) < 0.02);
    assert.ok(firstPath.ys[firstIndex] >= minY && firstPath.ys[firstIndex] <= maxY);
    assert.ok(
      Math.abs(
        roadLightDistance(firstPath, firstIndex) - roadLightDistance(secondPath, secondIndex),
      ) < 0.001,
    );
    assert.equal(roadLampSeed(firstPath), roadLampSeed(secondPath));
    assertMaxGrade(firstPath, 0.06001);
    assertMaxGrade(secondPath, 0.06001);
  }
});

test('Yurikamome stays on the elevated guideway across the loop, main span and Odaiba', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const rails = data.roads
    .filter((road) => road[0] === CLASS_RAIL)
    .map((road) => roadPoints(road, 1 / data.scale))
    .filter((p) => p.xs.some((x, i) => (x === 520 || x === 524.5) && p.zs[i] === 3323.5));
  assert.equal(rails.length, 2);
  for (const path of rails) {
    assertMaxGrade(path, 0.06);
    // Each cross-section intersects both tracks. Limit the other coordinate
    // to distinguish the two levels of the loop and the distant return leg.
    for (const [axis, value, near, minY, maxY] of [
      ['z', 2850, 540, 11.8, 13],
      ['z', 3020, 518, 13, 15.8],
      ['z', 3323.5, 522, 19.5, 21.5],
      ['z', 3612.5, 526, 25, 26.6],
      ['x', 390, 3984, 27.6, 29.6],
      ['x', 390, 3715, 33, 35],
      ['x', 1009, 3930, 49, 50],
      ['x', 1509, 4118, 41, 42],
      ['x', 1900, 4016, 19, 22],
      ['x', 2350, 4720, 16.8, 18],
      ['x', 2294, 4760, 17, 18],
    ] as const) {
      const [along, across] = axis === 'x' ? [path.xs, path.zs] : [path.zs, path.xs];
      const i = along.findIndex((v, j) => {
        if (!j || v === along[j - 1]) return false;
        const t = (value - along[j - 1]) / (v - along[j - 1]);
        return (
          t >= 0 && t <= 1 && Math.abs(across[j - 1] + t * (across[j] - across[j - 1]) - near) < 20
        );
      });
      assert.ok(i > 0, `missing rail at ${axis}=${value}`);
      const t = (value - along[i - 1]) / (along[i] - along[i - 1]);
      const y = path.ys[i - 1] + t * (path.ys[i] - path.ys[i - 1]);
      assert.ok(y >= minY && y <= maxY, `${axis}=${value} y=${y}`);
    }
  }
});

test('the outer Shibaura loop road clears the lower turn', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const path = data.roads
    .filter((r) => r[0] === 2)
    .map((r) => roadPoints(r, 1 / data.scale))
    .find((p) => p.xs.some((x, i) => x === 536.5 && p.zs[i] === 3826.5));
  assert.ok(path);
  for (const [x, z, deck] of [
    [536.5, 3826.5, 15.8],
    [535.5, 3849, 16.4],
    [530, 3882.5, 17],
  ]) {
    const i = path.xs.findIndex((px, j) => px === x && path.zs[j] === z);
    assert.ok(path.ys[i] > deck && path.ys[i] < deck + 1.5);
  }
});
