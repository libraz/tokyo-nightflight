import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ShaderMaterial } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import { CLASS_RAIL, type GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { type Polyline, roadHalfWidth, roadPoints, taperedHalfWidth } from '../src/ground/roads.ts';
import { buildTraffic } from '../src/ground/traffic.ts';

interface Point {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  along: number;
  distance: number;
}

function closest(path: Polyline, x: number, z: number): Point {
  let result: Point | undefined;
  for (let i = 1; i < path.xs.length; i++) {
    const dx = path.xs[i] - path.xs[i - 1];
    const dz = path.zs[i] - path.zs[i - 1];
    const length = Math.hypot(dx, dz);
    const t = Math.max(
      0,
      Math.min(1, ((x - path.xs[i - 1]) * dx + (z - path.zs[i - 1]) * dz) / (length * length)),
    );
    const px = path.xs[i - 1] + t * dx;
    const pz = path.zs[i - 1] + t * dz;
    const distance = Math.hypot(x - px, z - pz);
    if (!result || distance < result.distance) {
      result = {
        x: px,
        z: pz,
        y: path.ys[i - 1] + t * (path.ys[i] - path.ys[i - 1]),
        tx: dx / length,
        tz: dz / length,
        along: path.along[i - 1] + t * (path.along[i] - path.along[i - 1]),
        distance,
      };
    }
  }
  assert.ok(result, 'road records must have at least one segment');
  return result;
}

function pathAtEndpoints(
  data: GroundData,
  paths: Map<number[], Polyline>,
  cls: number,
  a: [number, number],
  b: [number, number],
): { road: number[]; path: Polyline } {
  const road = data.roads.find((candidate) => {
    if (candidate[0] !== cls) return false;
    const start = [candidate[2] / data.scale, candidate[3] / data.scale];
    const end = [
      candidate[candidate.length - 2] / data.scale,
      candidate[candidate.length - 1] / data.scale,
    ];
    const matches = (actual: number[], expected: number[]) =>
      Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 1;
    return (matches(start, a) && matches(end, b)) || (matches(start, b) && matches(end, a));
  });
  assert.ok(road, `missing class ${cls} road between ${a} and ${b}`);
  return { road, path: paths.get(road) ?? roadPoints(road, 1 / data.scale) };
}

function assertParallelClearance(
  label: string,
  road: number[],
  roadPath: Polyline,
  rails: Polyline[],
  box: [number, number, number, number],
  target: [number, number],
  minMatchedLength: number,
): void {
  const [minX, maxX, minZ, maxZ] = box;
  const targetPoint = closest(roadPath, target[0], target[1]);
  const nominal = roadHalfWidth(roadPath, road[0]);
  let matched = 0;
  for (let i = 1; i < roadPath.xs.length; i++) {
    const startWidth = taperedHalfWidth(roadPath, i - 1, nominal);
    const endWidth = taperedHalfWidth(roadPath, i, nominal);
    const dx = roadPath.xs[i] - roadPath.xs[i - 1];
    const dz = roadPath.zs[i] - roadPath.zs[i - 1];
    const length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(length / 10));
    for (let step = 0; step < steps; step++) {
      const t = (step + 0.5) / steps;
      const halfWidth = startWidth + t * (endWidth - startWidth);
      const x = roadPath.xs[i - 1] + t * dx;
      const z = roadPath.zs[i - 1] + t * dz;
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const along = roadPath.along[i - 1] + t * length;
      if (Math.abs(along - targetPoint.along) > 1300) continue;
      const y = roadPath.ys[i - 1] + t * (roadPath.ys[i] - roadPath.ys[i - 1]);
      const candidates = rails
        .map((rail) => closest(rail, x, z))
        .filter((point) => Math.abs(point.tx * (dx / length) + point.tz * (dz / length)) > 0.92)
        .sort((a, b) => a.distance - b.distance);
      const rail = candidates[0];
      if (!rail || rail.distance > 24) continue;
      matched += length / steps;
      assert.ok(
        rail.distance >= halfWidth + 2.2 || Math.abs(y - rail.y) >= 4.8,
        `${label} road/rail overlap at (${x.toFixed(1)}, ${z.toFixed(1)}) with ${Math.abs(y - rail.y).toFixed(1)} m vertical clearance and ${rail.distance.toFixed(1)} m centre spacing`,
      );
    }
  }
  assert.ok(
    matched >= minMatchedLength,
    `${label} only matched ${matched.toFixed(0)} m of parallel track`,
  );
}

test('Yurikamome and nearby roads keep separate decks along shared corridors', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  const rails = data.roads
    .filter((road) => road[0] === CLASS_RAIL)
    .map((road) => paths.get(road) ?? roadPoints(road, 1 / data.scale))
    .filter((path) =>
      path.xs.some(
        (x, i) => (Math.abs(x - 520) < 0.1 || Math.abs(x - 524.5) < 0.1) && path.zs[i] === 3323.5,
      ),
    );
  assert.equal(rails.length, 2);

  for (const rail of rails) {
    const guideway = rail.ys.filter((_y, i) => {
      const x = rail.xs[i];
      const z = rail.zs[i];
      return x >= 2100 && x <= 4050 && z >= 1800 && z <= 4900;
    });
    assert.ok(guideway.length > 40);
    assert.ok(Math.min(...guideway) > 6, 'the bay guideway should stay above the street network');
  }

  // The guideway passes under the expressway at Toyosu and over it
  // near Shimbashi. Check both tracks against both carriageways.
  for (const [x, z, above] of [
    [3356, 2664, false],
    [738, 1630, true],
  ] as const) {
    const motorways = data.roads
      .filter((r) => r[0] === 0)
      .map((r) => paths.get(r) ?? roadPoints(r, 1 / data.scale))
      .filter((p) => closest(p, x, z).distance < 15);
    assert.equal(motorways.length, 2);
    for (const rail of rails)
      for (const motorway of motorways) {
        const track = closest(rail, x, z);
        const street = closest(motorway, track.x, track.z);
        const crossing = closest(rail, street.x, street.z);
        assert.ok(crossing.distance < 5 && crossing.y > 6);
        assert.ok((above ? 1 : -1) * (crossing.y - street.y) > 6);
      }
  }

  const toyosuRoad = pathAtEndpoints(data, paths, 2, [3896.5, 6018], [4029.5, 1946]);
  for (const rail of rails) {
    assertParallelClearance(
      'Toyosu',
      toyosuRoad.road,
      toyosuRoad.path,
      [rail],
      [0, 5000, 0, 7000],
      [4000, 1964],
      900,
    );
  }

  const ariakeRoad = data.roads
    .filter((road) => road[0] === 2)
    .map((road) => ({ road, path: paths.get(road) ?? roadPoints(road, 1 / data.scale) }))
    .map((entry) => ({ ...entry, near: closest(entry.path, 3750, 4100) }))
    .filter(({ near }) => near.distance < 40)
    .sort((a, b) => a.near.distance - b.near.distance)[0];
  assert.ok(ariakeRoad, 'missing Ariake approach near (3750, 4100)');
  assertParallelClearance(
    'Ariake',
    ariakeRoad.road,
    ariakeRoad.path,
    rails,
    [3650, 3900, 4000, 4300],
    [3750, 4100],
    30,
  );

  const shibauraOdaiba = pathAtEndpoints(data, paths, 2, [2344, 4187], [2492, 4409.5]);
  assertParallelClearance(
    'Odaiba road 3768',
    shibauraOdaiba.road,
    shibauraOdaiba.path,
    rails,
    [2320, 2500, 4160, 4430],
    [2440, 4300],
    100,
  );
  const motorway = pathAtEndpoints(data, paths, 0, [2354, 4169.5], [2243.5, 4013]);
  assertParallelClearance(
    'Odaiba motorway 3783',
    motorway.road,
    motorway.path,
    rails,
    [2230, 2370, 3990, 4190],
    [2300, 4120],
    100,
  );
});

test('Waseda keeps both tram tracks clear of local one-way lanes and joins the terminal stub', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  const rail = pathAtEndpoints(data, paths, 4, [-1553.5, -8267.5], [-2910, -5895]).path;
  const tip = pathAtEndpoints(data, paths, 4, [-2973.5, -4416.5], [-3002.5, -4427]).path;
  assert.equal(closest(tip, -3002.5, -4427).y, closest(rail, -3002.5, -4427).y);
  for (const [a, b] of [
    [
      [-5666.5, -5203],
      [-651.5, -3382.5],
    ],
    [
      [-51, -2596.5],
      [-5663, -5208],
    ],
    [
      [-3683, 2551],
      [-1869, -8267.5],
    ],
    [
      [-1889.5, -8267.5],
      [-4207, -1821.5],
    ],
  ] as const) {
    const { path, road } = pathAtEndpoints(data, paths, 1, [...a], [...b]);
    assert.ok(path.sections);
    assert.equal(path.sections.length, 3);
    const [before, street, after] = path.sections;
    assert.equal(before.direction, undefined);
    assert.equal(after.direction, undefined);
    assert.equal(street.direction, -1);
    const traffic = buildTraffic({ ...data, roads: [road] }, {} as SharedUniforms, paths);
    const attrs = traffic.geometry.getAttribute('aStreet');
    const lanes = traffic.geometry.getAttribute('aPath');
    assert.ok(traffic.material instanceof ShaderMaterial);
    const samples = traffic.material.uniforms.uPaths.value.image.data;
    const tracks = new Set<number>();
    for (let i = 0; i < attrs.count; i++) {
      if (attrs.getZ(i) >= 0) continue;
      assert.equal(attrs.getY(i), 0);
      assert.equal(attrs.getZ(i), -310);
      const start = lanes.getX(i);
      tracks.add(start);
      assert.ok(Math.abs(samples[4 * start] - street.xs[street.xs.length - 1]) < 0.01);
      assert.ok(Math.abs(samples[4 * (start + lanes.getY(i))] - street.xs[0]) < 0.01);
    }
    assert.equal(tracks.size, 1);
    for (const key of ['xs', 'zs', 'ys'] as const) {
      assert.equal(before[key].at(-1), street[key][0]);
      assert.equal(street[key].at(-1), after[key][0]);
    }
    if (a[1] > 0 || a[1] === -8267.5) {
      assertParallelClearance(
        'Waseda river bridge',
        road,
        street,
        [rail],
        [-3700, -3480, -5110, -4730],
        [-3610, -4828],
        160,
      );
      continue;
    }
    assertParallelClearance(
      'Waseda',
      road,
      street,
      [rail],
      [-3590, -3000, -4700, -4400],
      [-3300, -4520],
      550,
    );
    if (a[0] === -51) {
      for (const [x, z] of [
        [-3641, -4688],
        [-3630, -4682],
      ]) {
        assert.ok(closest(rail, x, z).y - closest(street, x, z).y >= 6);
      }
    }
  }
});

test('local streets stay beside the tracks and retain their mapped travel directions', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  for (const [cls, a, b, r, s, length] of [
    [3, [-10054, 605.5], [-10482, 550.5], [-6824.5, -532], [-10482, 554.5], 370],
    [3, [-6441, 10725.5], [-7075.5, 9979], [-5408, 11539.5], [-7512, 9257.5], 800],
    [2, [-6555.5, 7348.5], [-5197.5, 7793], [-7641, 7851], [-6221.5, 7238.5], 300],
  ] as const) {
    const { road, path } = pathAtEndpoints(data, paths, cls, [...a], [...b]);
    const rail = pathAtEndpoints(data, paths, 4, [...r], [...s]).path;
    assert.equal(path.direction, undefined);
    assertParallelClearance(
      'local street',
      road,
      path,
      [rail],
      [-11000, -5000, 0, 11000],
      [...a],
      length,
    );
    const reversedRoad = [
      cls,
      0,
      ...Array.from({ length: (road.length - 2) / 2 }, (_, i) => road.slice(2 + 2 * i, 4 + 2 * i))
        .reverse()
        .flat(),
    ];
    const reversedData = { ...data, roads: data.roads.map((r) => (r === road ? reversedRoad : r)) };
    const reverse = paths.has(road)
      ? prepareTransport(reversedData, junctions(reversedData)).get(reversedRoad)
      : roadPoints(reversedRoad, 1 / data.scale);
    assert.ok(reverse);
    assert.equal(path.xs.length, reverse.xs.length);
    for (let i = 0; i < path.xs.length; i++) {
      const j = path.xs.length - 1 - i;
      assert.ok(Math.abs(path.xs[i] - reverse.xs[j]) < 1e-6);
      assert.ok(Math.abs(path.zs[i] - reverse.zs[j]) < 1e-6);
      assert.ok(
        Math.abs(
          taperedHalfWidth(path, i, roadHalfWidth(path, cls)) -
            taperedHalfWidth(reverse, j, roadHalfWidth(reverse, cls)),
        ) < 1e-5,
      );
    }
    if (cls === 2)
      assert.equal(taperedHalfWidth(path, path.xs.length - 1, roadHalfWidth(path, cls)), 7);
  }
});

test('the bay road and the western flyover stay clear of both parallel tracks', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  const rails = [
    pathAtEndpoints(data, paths, 4, [7528, 2776.5], [4159, 3778]).path,
    pathAtEndpoints(data, paths, 4, [4161.5, 3781.5], [7545, 2784]).path,
  ];
  const main = pathAtEndpoints(data, paths, 1, [1630, 5527], [9415, 2852]);
  const divided = main.path.sections?.find((p) => p.direction);
  assert.ok(divided);
  assertParallelClearance(
    'bay road',
    main.road,
    divided,
    rails,
    [4600, 7400, 2600, 3500],
    [6000, 2950],
    2100,
  );
  const ramp = pathAtEndpoints(data, paths, 1, [3482.5, 4204], [4337.5, 3635.5]);
  assertParallelClearance(
    'western flyover',
    ramp.road,
    ramp.path,
    rails,
    [4160, 4340, 3600, 3800],
    [4240, 3710],
    160,
  );
});

test('trackside kerbs clear the western junction and southern bend without moving road nodes', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  for (const [cls, a, b, r, s, box, length] of [
    [
      2,
      [-9631.5, 2379],
      [-9585.5, 3194.5],
      [-10046.5, 644.5],
      [-7501.5, 3093],
      [-9680, -9600, 2379, 2530],
      140,
    ],
    [
      3,
      [-8851, 7229],
      [-8536.5, 7317],
      [-10489, 6570.5],
      [-6222.5, 7233],
      [-8800, -8540, 7230, 7320],
      220,
    ],
  ] as const) {
    const { road, path } = pathAtEndpoints(data, paths, cls, [...a], [...b]);
    const rail = pathAtEndpoints(data, paths, 4, [...r], [...s]).path;
    const original = roadPoints(road, 1 / data.scale);
    assert.ok(path.halfWidths);
    assert.equal(path.halfWidths.length, path.xs.length);
    if (cls === 2) assert.equal(path.approaches?.length, 2 * path.xs.length);
    for (const [i, x] of original.xs.entries()) {
      const index = path.along.indexOf(original.along[i]);
      assert.equal(path.xs[index], x);
      assert.equal(path.zs[index], original.zs[i]);
    }
    assertParallelClearance('trackside street', road, path, [rail], [...box], [...a], length);
  }
});

test('rail approaches and the adjacent expressway leave room for the kerbs', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  for (const [cls, a, b, r, s, box, length] of [
    [
      2,
      [-7655, 8248],
      [-7502.5, 8707.5],
      [-8713, 11537],
      [-7643.5, 8566],
      [-7660, -7610, 8566, 8705],
      110,
    ],
    [
      2,
      [-2515, 4967],
      [-3258.5, 4245.5],
      [-2079, 5864.5],
      [-3219, 4499],
      [-3110, -2930, 4640, 4770],
      110,
    ],
    [
      0,
      [-2321, -1028.5],
      [-2896, -875],
      [-2804.5, -876.5],
      [-2262.5, -1081.5],
      [-2540, -2321, -1030, -900],
      170,
    ],
  ] as const) {
    const { road, path } = pathAtEndpoints(data, paths, cls, [...a], [...b]);
    const rail = pathAtEndpoints(data, paths, 4, [...r], [...s]).path;
    if (cls === 2) assert.ok(path.halfWidths);
    else assert.equal(path.direction, -1);
    assertParallelClearance('railway approach', road, path, [rail], [...box], [...a], length);
  }
});

test('the railway-side expressway has two lanes per direction and a single westbound exit', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  ) as GroundData;
  const paths = prepareTransport(data, junctions(data));
  for (const [a, b, main] of [
    [[-2897, -867.5], [-2316, -1021], true],
    [[-2321, -1028.5], [-2896, -875], true],
    [[-2882.5, -797], [-2711, -846.5], false],
    [[-2898.5, -767.5], [-2882.5, -797], false],
  ] as const) {
    const { road, path } = pathAtEndpoints(data, paths, 0, [...a], [...b]);
    assert.equal(path.direction, -1);
    assert.ok(path.compactDeck);
    const traffic = buildTraffic({ ...data, roads: [road] }, {} as SharedUniforms, paths);
    const street = traffic.geometry.getAttribute('aStreet');
    const offsets = new Set<number>();
    for (let i = 0; i < street.count; i++) {
      assert.equal(street.getZ(i), main ? -345 : -245);
      offsets.add(street.getY(i));
    }
    assert.deepEqual(offsets, new Set(main ? [-165, 165] : [0]));
  }
});
