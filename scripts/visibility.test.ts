import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Frustum,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Points,
  ShaderMaterial,
} from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { buildRoads } from '../src/ground/roads.ts';
import { createPark } from '../src/park.ts';
import { MAIN_VIEW_LAYER, withinSymmetricFrustumMargin } from '../src/visibility.ts';

function view(y: number) {
  const camera = new PerspectiveCamera(55, 1, 1, 1000);
  camera.position.set(0, y, 100);
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
}

test('park lights and ground shading fade independently and only bulbs reflect', () => {
  const u = { uNightSky: { value: 1 }, uLights: { value: 1 } } as SharedUniforms;
  const park = createPark(u, {
    trees: [1, 1],
    lamps: [-20, 2], // Outside the unlit part of Hibiya Park.
    surfaces: [{ x: 0, z: 0, size: 2, step: 2, runs: [17] }],
  });
  park.updateMatrixWorld();
  const surface = park.children.find(
    (o) =>
      o instanceof Mesh && o.material instanceof ShaderMaterial && o.material.uniforms.uParkRelief,
  );
  const pool = park.children.find((o) => o instanceof InstancedMesh && o.material.transparent);
  const bulbs = park.children.find((o) => o instanceof Points);
  assert.ok(surface && pool && bulbs);
  const mirror = new PerspectiveCamera();
  const main = new PerspectiveCamera();
  main.layers.enable(MAIN_VIEW_LAYER);
  const frustum = view(10);
  for (const object of [surface, pool, bulbs]) {
    assert.ok(object.layers.test(main.layers));
    assert.equal(object.layers.test(mirror.layers), object === bulbs);
  }
  u.uNightSky.value = 0;
  u.uLights.value = 0.2;
  assert.equal(surface.intersectsFrustum(frustum), false);
  assert.ok(pool.intersectsFrustum(frustum) && bulbs.intersectsFrustum(frustum));
  u.uLights.value = 0;
  assert.equal(pool.intersectsFrustum(frustum), false);
  assert.equal(bulbs.intersectsFrustum(frustum), false);
  u.uLights.value = u.uNightSky.value = 1;
  assert.ok(surface.intersectsFrustum(frustum) && bulbs.intersectsFrustum(frustum));
  assert.equal(bulbs.intersectsFrustum(view(200)), false);
});

test('road bounds reject a flat ribbon below the view and follow its world transform', () => {
  const empty = { positions: [], indices: [] };
  const roads = buildRoads(
    { scale: 1, roads: [[3, 0, -500, 0, 500, 0]], platforms: empty, water: empty },
    {} as SharedUniforms,
  );
  const ribbon = roads.children.find((child) => child instanceof Mesh);
  assert.ok(ribbon);
  const frustum = view(200);
  assert.ok(frustum.intersectsObject(ribbon));
  assert.equal(ribbon.intersectsFrustum(frustum), false);
  assert.ok(ribbon.intersectsFrustum(view(10)));
  roads.position.y = 200;
  roads.updateMatrixWorld();
  assert.ok(ribbon.intersectsFrustum(frustum));
});

test('road and deck ranges keep whole segments across cameras and restore transformed draws', () => {
  const empty = { positions: [], indices: [] };
  // A single path crosses two 128-segment blocks and ends with one more segment.
  const path = [0, 1];
  for (let i = 0; i <= 257; i++) path.push(20 + i * 8, 100);
  const roads = buildRoads(
    { scale: 1, roads: [path], platforms: empty, water: empty },
    {} as SharedUniforms,
  );
  const meshes = roads.children.filter((o) => o instanceof Mesh);
  assert.equal(meshes.length, 2);
  function check(x: number, start: number, count: number) {
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4()
        .makeOrthographic(x - 3, x + 3, 100, -100, 1, 500)
        .multiply(new Matrix4().makeTranslation(0, 0, -200)),
    );
    for (const mesh of meshes) {
      assert.ok(mesh.intersectsFrustum(frustum));
      assert.deepEqual(mesh.geometry.drawRange, { start: start * 6, count: count * 6 });
    }
  }
  check(24, 0, 128);
  check(2074, 256, 1);
  check(1044, 0, 256);
  check(1600, 128, 128);
  roads.position.x = 100;
  roads.updateMatrixWorld();
  check(124, 0, 257);
  roads.position.x = 0;
  roads.updateMatrixWorld();
  check(24, 0, 128);
});

test('a reflected view must match all planes together and stay strictly inside the margin', () => {
  const previous = view(100);
  const reflected = previous.clone();
  for (let i = 0; i < 6; i++) {
    const plane = reflected.planes[i];
    plane.copy(previous.planes[i < 2 ? 1 - i : i]);
    plane.normal.y *= -1;
  }
  assert.ok(withinSymmetricFrustumMargin(reflected, previous, 1000, 96));
  const mixed = reflected.clone();
  mixed.planes[0].copy(previous.planes[0]);
  assert.equal(withinSymmetricFrustumMargin(mixed, previous, 1000, 96), false);
  reflected.planes[5].constant += 96;
  assert.equal(withinSymmetricFrustumMargin(reflected, previous, 1000, 96), false);
});
