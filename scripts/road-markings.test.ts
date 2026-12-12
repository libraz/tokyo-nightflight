import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh, MeshBasicMaterial, ShaderMaterial } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import type { GroundData } from '../src/ground/data.ts';
import { prepareMotorways } from '../src/ground/road-grades.ts';
import { buildRoads, roadPoints } from '../src/ground/roads.ts';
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
