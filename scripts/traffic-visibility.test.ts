import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Frustum, Group, PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { buildTraffic } from '../src/ground/traffic.ts';

const trafficData = {
  scale: 1,
  roads: [
    [0, 0, -1200, 500, 1200, 500],
    [0, 0, -1200, 2500, 1200, 2500],
  ],
  platforms: { positions: [], indices: [] },
  water: { positions: [], indices: [] },
};

function visibleCars(
  y: number,
  far = 1400,
  traffic = buildTraffic(trafficData, {} as SharedUniforms),
  x = 0,
) {
  const camera = new PerspectiveCamera(55, 1, 1, far);
  camera.position.set(x, y, 0);
  if (y < 0) camera.up.y = -1; // Match the reflected up vector in Water.
  camera.lookAt(x, 0, 500);
  camera.updateMatrixWorld();
  const renderer = {
    domElement: { height: 720 },
    getRenderTarget: () => null,
  } as unknown as WebGLRenderer;
  const scene = new Scene();
  const material = Array.isArray(traffic.material) ? traffic.material[0] : traffic.material;
  assert.ok(material);
  traffic.onBeforeRender(renderer, scene, camera, traffic.geometry, material, new Group());
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  const { start, count } = traffic.geometry.drawRange;
  return Array.from(index.array.slice(start, start + count));
}

test('long parallel traffic roads stay independently culled in the main and reflected views', () => {
  const main = visibleCars(1000);
  const reflected = visibleCars(-1000);

  assert.deepEqual(
    main,
    Array.from({ length: 200 }, (_, car) => car),
  );
  assert.deepEqual(reflected, main);
});

test('traffic reuses the index near the view edge and refreshes before cars enter', () => {
  const traffic = buildTraffic(trafficData, {} as SharedUniforms);
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  assert.equal(visibleCars(0, 2100, traffic).length, 200);
  assert.equal(visibleCars(0, 2510, traffic).length, 400);
  const version = index.version;
  assert.equal(visibleCars(0, 2450, traffic).length, 400);
  assert.equal(visibleCars(0, 2510, traffic).length, 400);
  assert.equal(index.version, version);
  assert.equal(visibleCars(0, 2100, traffic).length, 200);
  assert.equal(visibleCars(0, 100, traffic).length, 0);
});

test('changing the last traffic cell uploads only the appended cars', () => {
  const traffic = buildTraffic(trafficData, {} as SharedUniforms);
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  const first = visibleCars(0, 1400, traffic);
  assert.equal(first.length, 200);
  index.clearUpdateRanges(); // Simulate a completed WebGL upload.
  const both = visibleCars(0, 2600, traffic);
  assert.deepEqual(
    both,
    Array.from({ length: 400 }, (_, i) => i),
  );
  assert.deepEqual(index.updateRanges, [{ start: 200, count: 200 }]);
  index.clearUpdateRanges();
  const version = index.version;
  assert.deepEqual(visibleCars(0, 1400, traffic), first);
  assert.equal(index.version, version);
  assert.deepEqual(index.updateRanges, []);
});

test('prepending a road preserves pending writes and removing it reuses the suffix', () => {
  const data = { ...trafficData, roads: [...trafficData.roads].reverse() };
  const traffic = buildTraffic(data, {} as SharedUniforms);
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  const near = visibleCars(0, 1400, traffic);
  assert.deepEqual(
    near,
    Array.from({ length: 200 }, (_, i) => 200 + i),
  );
  assert.deepEqual(
    visibleCars(0, 2600, traffic),
    Array.from({ length: 400 }, (_, i) => i),
  );
  assert.deepEqual(index.updateRanges, [{ start: 0, count: 400 }]);
  index.clearUpdateRanges();
  const version = index.version;
  assert.deepEqual(visibleCars(0, 1400, traffic), near);
  assert.equal(traffic.geometry.drawRange.start, 200);
  assert.equal(index.version, version);
  assert.deepEqual(index.updateRanges, []);
  assert.equal(visibleCars(0, 2600, traffic).length, 400);
  assert.deepEqual(index.updateRanges, [{ start: 0, count: 200 }]);
});

test('removing a middle road shifts the shorter prefix and leaves the suffix in place', () => {
  const [near, far] = trafficData.roads;
  const traffic = buildTraffic(
    { ...trafficData, roads: [near, far, near, near] },
    {} as SharedUniforms,
  );
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  assert.equal(visibleCars(0, 2600, traffic).length, 800);
  index.clearUpdateRanges();
  assert.deepEqual(
    visibleCars(0, 1400, traffic),
    Array.from({ length: 600 }, (_, i) => (i < 200 ? i : i + 200)),
  );
  assert.equal(traffic.geometry.drawRange.start, 200);
  assert.deepEqual(index.updateRanges, [{ start: 200, count: 200 }]);
});

test('swapping equally sized roads updates only the middle of the visible index', () => {
  const traffic = buildTraffic(
    {
      ...trafficData,
      roads: [
        [0, 0, -1200, 2400, 1200, 2400],
        [0, 0, -3000, 500, -600, 500],
        [0, 0, 600, 500, 3000, 500],
        [0, 0, -1200, 2600, 1200, 2600],
      ],
    },
    {} as SharedUniforms,
  );
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  const west = visibleCars(0, 3000, traffic, -1800);
  assert.equal(west.length, 600);
  assert.equal(west[200], 200);
  index.clearUpdateRanges();
  const east = visibleCars(0, 3000, traffic, 1800);
  assert.deepEqual(
    east,
    Array.from({ length: 600 }, (_, i) => (i < 200 ? i : i + 200)),
  );
  assert.deepEqual(index.updateRanges, [
    { start: traffic.geometry.drawRange.start + 200, count: 200 },
  ]);
});

test('a second append before upload retains the pending prefix', () => {
  const traffic = buildTraffic(trafficData, {} as SharedUniforms);
  const index = traffic.geometry.getIndex();
  assert.ok(index);
  visibleCars(0, 1400, traffic);
  visibleCars(0, 2600, traffic);
  assert.deepEqual(index.updateRanges, [{ start: 0, count: 400 }]);
});

test('traffic skips cell scans only within the margin of the last index rebuild', (t) => {
  const traffic = buildTraffic(trafficData, {} as SharedUniforms);
  const checks = t.mock.method(Frustum.prototype, 'intersectsBox');
  assert.equal(visibleCars(0, 2100, traffic).length, 200);
  const initial = checks.mock.callCount();
  assert.ok(initial > 0);
  assert.equal(visibleCars(0, 2180, traffic).length, 200);
  assert.equal(checks.mock.callCount(), initial);

  // Each move fits the guard band alone. The cumulative displacement does not.
  for (const far of [2260, 2340, 2420]) {
    assert.equal(visibleCars(0, far, traffic).length, 200);
  }
  assert.ok(checks.mock.callCount() > initial);
  assert.equal(visibleCars(0, 2500, traffic).length, 400);
});

test('the water mirror reuses traffic cells until its view leaves the cached margin', (t) => {
  const traffic = buildTraffic(trafficData, {} as SharedUniforms);
  const checks = t.mock.method(Frustum.prototype, 'intersectsBox');
  const main = visibleCars(100, 1400, traffic);
  const initial = checks.mock.callCount();
  assert.ok(initial > 0);
  assert.deepEqual(visibleCars(-100, 1400, traffic), main);
  assert.equal(checks.mock.callCount(), initial);
  const wider = visibleCars(-100, 2700, traffic);
  assert.equal(wider.length, 400);
  const refreshed = checks.mock.callCount();
  assert.ok(refreshed > initial);
  assert.deepEqual(visibleCars(100, 2700, traffic), wider);
  assert.equal(checks.mock.callCount(), refreshed);
});
