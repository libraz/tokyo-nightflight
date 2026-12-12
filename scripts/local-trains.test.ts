import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  Color,
  type DataTexture,
  type InstancedBufferGeometry,
  type Mesh,
  type ShaderMaterial,
} from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { CLASS_RAIL, type GroundData } from '../src/ground/data.ts';
import { localRun } from '../src/ground/local-runs.ts';
import { TIMING_STEPS } from '../src/ground/train-timing.ts';
import { buildTrains } from '../src/ground/trains.ts';

test('commuter trains share a clock with their lights at 21 mapped stops', () => {
  const data: GroundData = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  data.roads = data.roads.filter((r) => r[0] === CLASS_RAIL && localRun(r, data.scale));
  assert.equal(data.roads.length, 12);
  const group = buildTrains(data, {} as SharedUniforms);
  assert.equal(group.children.length, 2);
  const [glow, body] = group.children as Mesh<InstancedBufferGeometry, ShaderMaterial>[];
  const path = body.geometry.getAttribute('aPath');
  const cars = body.geometry.getAttribute('aCar');
  assert.equal(glow.geometry.getAttribute('aPath'), path);
  assert.equal(glow.geometry.getAttribute('aCar'), cars);
  const atlas: DataTexture = body.material.uniforms.uPaths.value;
  assert.equal(glow.material.uniforms.uPaths.value, atlas);
  const texels = atlas.image.data;
  assert.ok(texels);
  const livery = body.geometry.getAttribute('aLivery');
  assert.equal(body.material.uniforms.uLiveries, undefined);
  assert.equal(glow.material.defines.LIVERY_COLORS, undefined);
  const colors = body.material.defines.LIVERY_COLORS;
  assert.ok(typeof colors === 'string');
  const palette = Array.from(colors.matchAll(/vec3\(([^)]+)\)/g), ([, rgb]) =>
    rgb.split(',').map((value) => Math.fround(Number(value))),
  );
  assert.equal(body.material.defines.LIVERY_COUNT, palette.length);
  const stripes = new Set<number>();
  let car = 0;
  let stops = 0;
  for (const road of data.roads) {
    const service = localRun(road, data.scale);
    assert.ok(service);
    const cycle = -path.getW(car);
    const length = path.getZ(car);
    const speed = cars.getY(car);
    assert.ok(cycle > length && speed < 0);
    const tick = cycle / -speed / TIMING_STEPS;
    const first = path.getX(car) + path.getY(car) + 1;
    const holds = new Map<number, number>();
    for (let i = 1; i <= TIMING_STEPS; i++) {
      const index = 4 * (first + i);
      const distance = texels[index];
      assert.ok(distance >= texels[index - 4]);
      if (distance === texels[index - 4]) holds.set(distance, (holds.get(distance) ?? 0) + tick);
    }
    assert.equal(holds.size, service.stations.length);
    for (const [distance, seconds] of holds) {
      assert.ok(distance >= cycle - length && distance <= length);
      assert.ok(service.stations.some((s) => Math.abs(distance - (cycle - length) / 2 - s) < 0.01));
      assert.ok(seconds >= 16 - 2 * tick && seconds <= 16);
      stops++;
    }
    stripes.add(service.stripe);
    const expected = new Color(service.stripe).toArray().map(Math.fround);
    for (let i = car; i < car + service.cars; i++) {
      assert.deepEqual(palette[livery.getX(i)], expected);
    }
    car += service.cars;
  }
  assert.equal(car, body.geometry.instanceCount);
  assert.equal(palette.length, stripes.size);
  assert.equal(stops, 21);
});
