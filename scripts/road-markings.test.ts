import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh, MeshBasicMaterial, Points, ShaderMaterial, Vector3 } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { CLASS_MOTORWAY, type GroundData } from '../src/ground/data.ts';
import { prepareMotorways } from '../src/ground/road-grades.ts';
import {
  buildRoads,
  lanePoint,
  type Polyline,
  roadHalfWidth,
  roadLampSeed,
  roadLightDistance,
  roadPoints,
} from '../src/ground/roads.ts';
import { buildTraffic } from '../src/ground/traffic.ts';

test('both triangles keep the right junction limits across a bend and chunk seam', () => {
  const empty = { positions: [], indices: [] };
  const group = buildRoads(
    {
      scale: 1,
      roads: [
        [2, 0, 2450, 100, 2490, 100, 2490, 100, 2520, 100, 2520, 150],
        [1, 0, 2490, 30, 2490, 100, 2490, 160],
        [3, 0, 2510, 150, 2520, 150, 2570, 150],
      ],
      platforms: empty,
      water: empty,
    },
    {} as SharedUniforms,
  );
  const limits: number[][] = [];
  for (const mesh of group.children) {
    if (!(mesh instanceof Mesh)) continue;
    const { aRoad, aJunction } = mesh.geometry.attributes;
    const indices = mesh.geometry.index;
    for (let i = 2; i < indices.count; i += 3) {
      const last = indices.getX(i);
      if (aRoad.getZ(last) !== 2) continue;
      limits.push([aRoad.getX(last), aJunction.getX(last), aJunction.getY(last)]);
    }
  }
  assert.deepEqual(limits, [
    [40, -7, 27],
    [40, -7, 27],
    [70, 53, 112.5],
    [70, 53, 112.5],
    [120, 53, 112.5],
    [120, 53, 112.5],
  ]);
});

test('oppositely recorded motorway ramps share lamp phase, kerb and depth at the seam', () => {
  const empty = { positions: [], indices: [] };
  const data = {
    scale: 1,
    roads: [
      [0, 0, 100, 100, 400, 100],
      [0, 1, 900, 100, 400, 100],
    ],
    platforms: empty,
    water: empty,
  };
  const paths = prepareMotorways(data);
  const uniforms = {} as SharedUniforms;
  const group = buildRoads(data, uniforms, paths);
  const meshes = group.children.filter((o) => o instanceof Mesh);
  assert.equal(meshes.length, 2);
  for (const mesh of meshes) {
    const { position, aRoad, aLampSeed } = mesh.geometry.attributes;
    const seams = [];
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) === 400 && position.getZ(i) > 100) {
        seams.push([position.getY(i), aRoad.getX(i), aRoad.getY(i), aLampSeed.getX(i)]);
      }
    }
    assert.equal(seams.length, 2);
    assert.deepEqual(seams[0], seams[1]);
  }
  const traffic = buildTraffic(data, uniforms, paths);
  const { aPath, aStreet } = traffic.geometry.attributes;
  assert.ok(traffic.material instanceof ShaderMaterial);
  const samples = traffic.material.uniforms.uPaths.value.image.data;
  for (let i = 0; i < aPath.count; i++) {
    const start = 4 * aPath.getX(i);
    const end = start + 4 * aPath.getY(i);
    const sign = Math.sign(samples[end + 3] - samples[start + 3]);
    const direction = Math.sign(samples[end] - samples[start]);
    assert.equal(sign, direction);
    assert.equal(aStreet.getX(i), meshes[0].geometry.attributes.aLampSeed.getX(0));
    assert.equal(aStreet.getY(i), Math.round((samples[start + 2] - 100) * 100));
  }
});

test('Shibuya has a single set of five mapped crossings only at the shared junction', () => {
  const empty = { positions: [], indices: [] };
  const data = {
    scale: 2,
    roads: [
      [2, 0, -9400, 2775, -9314, 2775, -9200, 2775],
      [2, 0, -9314, 2700, -9314, 2775, -9314, 2850],
    ],
    platforms: empty,
    water: empty,
  };
  const uniforms = {} as SharedUniforms;
  const name = 'Shibuya Scramble Crossing';
  const streets = buildRoads(data, uniforms);
  const matches = streets.children.filter((child) => child.name === name);
  assert.equal(matches.length, 1);
  const crossing = matches[0];
  assert.ok(crossing instanceof Mesh);
  const { aSurface, position } = crossing.geometry.attributes;
  const stripes = Array.from({ length: position.count }, (_, i) => i).filter(
    (i) => aSurface.getX(i) === 1,
  );
  assert.equal(stripes.length, 20);
  assert.ok(
    stripes.every(
      (i) => Math.abs(position.getX(i) + 4657) < 38 && Math.abs(position.getZ(i) - 1387.5) < 30,
    ),
  );
  assert.equal(
    buildRoads({ ...data, roads: data.roads.slice(0, 1) }, uniforms).getObjectByName(name),
    undefined,
  );
});

function roadMaterials(data: GroundData, uniforms: SharedUniforms) {
  return buildRoads(data, uniforms).children.flatMap((mesh) =>
    mesh instanceof Mesh &&
    mesh.geometry.hasAttribute('aRoad') &&
    mesh.material instanceof ShaderMaterial
      ? [mesh.material]
      : [],
  );
}

test('only road ribbons reaching the scramble use its marking shader', () => {
  const empty = { positions: [], indices: [] };
  const uniforms = {} as SharedUniforms;
  const data = {
    scale: 2,
    roads: [
      [2, 0, -9400, 2775, -9314, 2775, -9200, 2775],
      [2, 0, -9314, 2700, -9314, 2775, -9314, 2850],
      // The midpoint falls in another chunk, but the ribbon reaches the forecourt.
      [2, 0, -11000, 2810, -9390, 2810],
      [2, 0, 10, 100, 200, 100],
      [2, 0, 6000, 100, 6100, 100],
    ],
    platforms: empty,
    water: empty,
  };
  const materials = roadMaterials(data, uniforms);
  assert.deepEqual(
    materials.map((m) => !!m.defines.SHIBUYA_CROSSING),
    [true, true, false, false],
  );
  assert.equal(materials[0], materials[1]);
  assert.equal(materials[2], materials[3]);
  for (const m of materials) assert.equal(m.uniforms, uniforms);
});

test('opaque beds cover the raised Rainbow Bridge lower decks and stop at their ramps', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const uniforms = {} as SharedUniforms;
  const motorways = prepareMotorways(data);
  const lowerRoads = data.roads.filter((road) => {
    if (road[0] !== 2 || road[1] !== 0) return false;
    return roadPoints(road, 1 / data.scale).direction !== undefined;
  });
  assert.equal(lowerRoads.length, 2);

  const opaqueBeds = buildRoads(data, uniforms, motorways).children.filter(
    (child) => child instanceof Mesh && child.material instanceof MeshBasicMaterial,
  );
  const centers = opaqueBeds.flatMap((mesh) => {
    assert.ok(mesh instanceof Mesh);
    const { position, aRoad } = mesh.geometry.attributes;
    const entries = [];
    for (let i = 0; i < position.count; i += 2) {
      if (aRoad.getZ(i) !== 2) continue;
      entries.push({
        along: aRoad.getX(i),
        x: (position.getX(i) + position.getX(i + 1)) / 2,
        y: (position.getY(i) + position.getY(i + 1)) / 2,
        z: (position.getZ(i) + position.getZ(i + 1)) / 2,
      });
    }
    return entries;
  });

  for (const road of lowerRoads) {
    const path = roadPoints(road, 1 / data.scale);
    const covered = new Set<number>();
    for (let segment = 0; segment + 1 < path.ys.length; segment++) {
      if (Math.max(path.ys[segment], path.ys[segment + 1]) <= 0.31) continue;
      covered.add(segment);
      covered.add(segment + 1);
    }
    assert.ok(covered.size > 0);
    for (const point of covered) {
      assert.ok(
        centers.some(
          (center) =>
            Math.abs(center.along - path.along[point]) < 0.02 &&
            Math.abs(center.x - path.xs[point]) < 0.02 &&
            Math.abs(center.y - path.ys[point]) < 0.02 &&
            Math.abs(center.z - path.zs[point]) < 0.02,
        ),
        `opaque bed is missing raised roadway point ${point}`,
      );
    }

    const flatTails = path.ys
      .map((height, point) => ({ height, point }))
      .filter(({ height, point }) => height <= 0.31 && !covered.has(point));
    for (const { point } of flatTails) {
      assert.ok(
        !centers.some(
          (center) =>
            Math.abs(center.along - path.along[point]) < 0.02 &&
            Math.abs(center.x - path.xs[point]) < 0.02 &&
            Math.abs(center.z - path.zs[point]) < 0.02,
        ),
        `opaque bed extends into flat roadway tail at point ${point}`,
      );
    }
  }
});

test('bridge lighting follows the full road bounds, including the loop and long approaches', () => {
  const empty = { positions: [], indices: [] };
  const data = {
    scale: 1,
    roads: [
      [2, 0, 10, 100, 200, 100],
      [2, 0, 3200, 100, 3300, 100],
      [2, 0, 390, 3700, 390, 3950],
      // Its midpoint is in the next chunk but its first end reaches the bridge.
      [2, 0, 1400, 4080, 4400, 4080],
      // The loop's light also reaches the west side of the chunk boundary.
      [2, 0, -20, 3850, -10, 3850],
    ],
    platforms: empty,
    water: empty,
  };
  const uniforms = {} as SharedUniforms;
  const materials = roadMaterials(data, uniforms);
  assert.deepEqual(
    materials.map((m) => 'NO_BRIDGE_LIGHTS' in m.defines),
    [true, true, false, false, false],
  );
  assert.equal(materials[0], materials[1]);
  assert.equal(materials[2], materials[3]);
  assert.equal(materials[2], materials[4]);
  for (const m of materials) assert.equal(m.uniforms, uniforms);
});

test('both Odaiba approaches carry streetlights above their pavement light pools', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareMotorways(data);
  const roads = data.roads.filter((road) => paths.get(road)?.direction);
  const group = buildRoads({ ...data, roads }, {} as SharedUniforms, paths);
  const bulbs: Vector3[] = [];
  group.traverse((object) => {
    if (!(object instanceof Points)) return;
    const position = object.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      bulbs.push(new Vector3().fromBufferAttribute(position, i));
    }
  });
  const rampLights = bulbs.filter((p) => p.x > 2650 && p.z > 4250);
  assert.ok(rampLights.length > 40);
  for (const [i, light] of rampLights.entries()) {
    for (const other of rampLights.slice(i + 1)) {
      assert.ok(light.distanceTo(other) > 9, 'overlapping ramps should share one row of lamps');
    }
  }
  const divided = [...paths.values()].filter((path) => path.direction);
  const indexAt = (path: Polyline, x: number, z: number) =>
    path.xs.findIndex((px, i) => px === x && path.zs[i] === z);
  const pathBetween = (start: [number, number], end: [number, number]) =>
    divided.find((path) => indexAt(path, ...start) >= 0 && indexAt(path, ...end) >= 0);
  const surveyedPairs: [[number, number], [number, number]][] = [
    [
      [1508, 4123],
      [2651.5, 4246],
    ],
    [
      [2573, 4115],
      [1511, 4112],
    ],
    [
      [2651.5, 4246],
      [2545.5, 4754.5],
    ],
    [
      [2651.5, 4246],
      [3265, 4321],
    ],
    [
      [2566.5, 4786.5],
      [2573, 4115],
    ],
    [
      [3244, 4292],
      [2677.5, 4263],
    ],
  ];
  const sixDecks = surveyedPairs.map(([start, end]) => {
    const path = pathBetween(start, end);
    assert.ok(path, `missing divided interchange path from ${start} to ${end}`);
    assert.equal(path.direction, -1);
    assert.equal(roadHalfWidth(path, CLASS_MOTORWAY), 5.2);
    return path;
  });
  assert.equal(new Set(sixDecks).size, 6);

  const assertSharedLightingPhase = (x: number, z: number, expectedPaths: number) => {
    const connected = sixDecks.filter((path) => indexAt(path, x, z) >= 0);
    assert.equal(connected.length, expectedPaths, `unexpected divided paths at ${x}, ${z}`);
    const phase = roadLightDistance(connected[0], indexAt(connected[0], x, z));
    const seed = roadLampSeed(connected[0]);
    for (const path of connected.slice(1)) {
      assert.ok(
        Math.abs(roadLightDistance(path, indexAt(path, x, z)) - phase) < 0.001,
        `lamp phase diverges at ${x}, ${z}`,
      );
      assert.equal(roadLampSeed(path), seed, `lamp seed diverges at ${x}, ${z}`);
    }
  };
  assertSharedLightingPhase(2651.5, 4246, 3);
  assertSharedLightingPhase(2573, 4115, 2);
  assertSharedLightingPhase(2677.5, 4263, 2);

  const branches = [
    pathBetween([1508, 4123], [2651.5, 4246]),
    pathBetween([2573, 4115], [1511, 4112]),
  ];
  assert.ok(branches.every((path): path is Polyline => path !== undefined));
  for (const path of branches) {
    assert.ok(path.direction);
    let count = 0;
    for (let i = 1; i < path.xs.length; i++) {
      const a = roadLightDistance(path, i - 1);
      const b = roadLightDistance(path, i);
      // The pavement shader places each lamp halfway into a 38 m interval.
      const first = Math.ceil(Math.min(a, b) / 38 - 0.5);
      for (let s = (first + 0.5) * 38; s < Math.max(a, b); s += 38) {
        const offset = -4.5 * path.direction;
        const expected = lanePoint(path, i - 1, offset, new Vector3());
        expected.lerp(lanePoint(path, i, offset, new Vector3()), (s - a) / (b - a));
        if (expected.x < 1780) continue;
        expected.y += 7;
        assert.ok(
          bulbs.some((p) => p.distanceTo(expected) < 0.01),
          `missing lamp at ${expected.x}`,
        );
        count++;
      }
    }
    assert.ok(count > 20, `only verified ${count} lamps on branch`);
  }
});

test('Shibaura streetlights follow both outer kerbs without poles inside the auxiliary lane', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareMotorways(data);
  const roads = data.roads.filter((road) => paths.get(road)?.direction);
  const group = buildRoads({ ...data, roads }, {} as SharedUniforms, paths);
  const west: number[] = [];
  const east: number[] = [];
  group.traverse((object) => {
    if (!(object instanceof Points)) return;
    const p = object.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      if (z < 3000 || z > 3165 || x < 495 || x > 545) continue;
      assert.ok(x < 507 || x > 525, 'pole inside the shared pavement');
      (x < 507 ? west : east).push(z);
    }
  });
  for (const row of [west, east]) {
    assert.ok(row.length >= 4);
    row.sort((a, b) => a - b);
    for (let i = 1; i < row.length; i++) assert.ok(Math.abs(row[i] - row[i - 1] - 38) < 1);
  }
});
