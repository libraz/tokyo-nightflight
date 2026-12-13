import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Box3,
  BufferAttribute,
  Frustum,
  type InstancedBufferGeometry,
  Matrix4,
  type Mesh,
  PerspectiveCamera,
  Vector3,
} from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { CLASS_RAIL } from '../src/ground/data.ts';
import { buildTrains } from '../src/ground/trains.ts';

test('train bodies, window light and headlight strips follow the same visible routes', (t) => {
  const lights = { value: 1 };
  const empty = { positions: [], indices: [] };
  const group = buildTrains(
    {
      scale: 1,
      roads: [-3000, 3000].map((x) => [CLASS_RAIL, 0, x, -600, x, 600]),
      water: empty,
      platforms: empty,
    },
    { uLights: lights } as SharedUniforms,
  );
  const [glow, body] = group.children as Mesh<InstancedBufferGeometry>[];
  const camera = new PerspectiveCamera(55, 1, 1, 2000);
  const frustum = new Frustum();
  function view(x: number, y = 300) {
    camera.position.set(x, y, 900);
    camera.up.y = y < 0 ? -1 : 1;
    camera.lookAt(x, 0, 0);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }
  const paths = body.geometry.attributes.aPath;
  const cars = body.geometry.attributes.aCar;
  const colors = body.geometry.attributes.aLivery;
  const beams = glow.geometry.attributes.aBeam;
  const total = body.geometry.instanceCount;
  const left = paths.getX(0);
  const right = paths.getX(total - 1);
  const firstRight = Array.from({ length: total }, (_, i) => paths.getX(i)).indexOf(right);
  const rightColor = colors.getX(firstRight);
  const rightSpeed = cars.getY(firstRight);
  view(3000);
  assert.ok(glow.intersectsFrustum(frustum));
  assert.ok(body.intersectsFrustum(frustum));
  const count = total - firstRight;
  assert.equal(body.geometry.instanceCount, count);
  assert.equal(glow.geometry.instanceCount, count + 3);
  assert.equal(colors.getX(0), rightColor);
  assert.equal(cars.getY(0), rightSpeed);
  for (let i = 0; i < count + 3; i++) {
    assert.equal(paths.getX(i), right);
    assert.equal(beams.getX(i), i < count ? 0 : 5 + (i - count) * 10);
  }
  assert.ok(paths instanceof BufferAttribute);
  const version = paths.version;
  const checks = t.mock.method(Frustum.prototype, 'intersectsBox');
  view(3000, -300);
  assert.ok(body.intersectsFrustum(frustum));
  assert.equal(paths.version, version);
  assert.equal(checks.mock.callCount(), 0);

  view(0);
  assert.equal(body.intersectsFrustum(frustum), false);
  assert.equal(glow.intersectsFrustum(frustum), false);
  lights.value = 0;
  view(-3000);
  assert.equal(glow.intersectsFrustum(frustum), false);
  assert.ok(body.intersectsFrustum(frustum));
  assert.equal(body.geometry.instanceCount, firstRight);
  assert.equal(paths.getX(0), left);
  lights.value = 1;
  assert.ok(glow.intersectsFrustum(frustum));
  assert.equal(beams.getX(firstRight), 5);
});

test('a cached view covers small moves and refreshes when the far plane reaches a train', () => {
  const empty = { positions: [], indices: [] };
  const group = buildTrains(
    { scale: 1, roads: [[CLASS_RAIL, 0, -600, -1400, 600, -1400]], water: empty, platforms: empty },
    { uLights: { value: 1 } } as SharedUniforms,
  );
  const body = group.children[1];
  const camera = new PerspectiveCamera(55, 1, 1, 1000);
  const frustum = new Frustum();
  function visible(far: number) {
    camera.far = far;
    camera.updateProjectionMatrix();
    frustum.setFromProjectionMatrix(camera.projectionMatrix);
    return body.intersectsFrustum(frustum);
  }
  assert.equal(visible(1000), false);
  assert.equal(visible(1050), false);
  assert.equal(visible(1450), true);
  assert.equal(visible(1000), false);
});

test('long bent tracks reject empty corners and keep their arms visible in mirrored views', (t) => {
  const empty = { positions: [], indices: [] };
  const group = buildTrains(
    {
      scale: 1,
      roads: [[CLASS_RAIL, 0, -2000, 0, 0, 0, 0, 2000]],
      water: empty,
      platforms: empty,
    },
    { uLights: { value: 1 } } as SharedUniforms,
  );
  const [glow, body] = group.children as Mesh<InstancedBufferGeometry>[];
  const fullBodyCount = body.geometry.instanceCount;
  const fullGlowCount = glow.geometry.instanceCount;
  assert.ok(fullBodyCount > 0);
  assert.ok(fullGlowCount > fullBodyCount);

  const camera = new PerspectiveCamera(55, 1, 1, 2000);
  const view = (x: number, z: number, y = 300) => {
    camera.position.set(x, y, z);
    camera.up.set(0, 0, -1);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    return new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  };

  // The route bounds include this corner, 1 km from either arm of the track.
  const emptyCorner = view(-1000, 1000);
  assert.ok(
    emptyCorner.intersectsBox(new Box3(new Vector3(-2000, -100, 0), new Vector3(0, 100, 2000))),
  );
  const checks = t.mock.method(Frustum.prototype, 'intersectsBox');
  assert.equal(body.intersectsFrustum(emptyCorner), false);
  assert.equal(glow.intersectsFrustum(emptyCorner), false);
  assert.equal(body.geometry.instanceCount, 0);
  assert.equal(glow.geometry.instanceCount, 0);

  const westArm = view(-1000, 0);
  assert.ok(body.intersectsFrustum(westArm));
  assert.ok(glow.intersectsFrustum(westArm));
  assert.equal(body.geometry.instanceCount, fullBodyCount);
  assert.equal(glow.geometry.instanceCount, fullGlowCount);

  // The reflected camera reaches the same arm and can reuse the cached rows.
  const checksBeforeMirror = checks.mock.callCount();
  const reflectedWestArm = view(-1000, 0, -300);
  assert.ok(body.intersectsFrustum(reflectedWestArm));
  assert.ok(glow.intersectsFrustum(reflectedWestArm));
  assert.equal(checks.mock.callCount(), checksBeforeMirror);

  const bend = view(0, 0);
  assert.ok(body.intersectsFrustum(bend));
  assert.ok(glow.intersectsFrustum(bend));
  assert.equal(body.geometry.instanceCount, fullBodyCount);
  assert.equal(glow.geometry.instanceCount, fullGlowCount);

  const southArm = view(0, 1000);
  assert.ok(body.intersectsFrustum(southArm));
  assert.ok(glow.intersectsFrustum(southArm));
  assert.equal(body.geometry.instanceCount, fullBodyCount);
  assert.equal(glow.geometry.instanceCount, fullGlowCount);
});

test('a trailing route moves headlight rows without re-uploading unchanged train bodies', () => {
  const empty = { positions: [], indices: [] };
  const group = buildTrains(
    {
      scale: 1,
      roads: [-3000, 3000].map((x) => [CLASS_RAIL, 0, x, -600, x, 600]),
      water: empty,
      platforms: empty,
    },
    { uLights: { value: 1 } } as SharedUniforms,
  );
  const [glow, body] = group.children as Mesh<InstancedBufferGeometry>[];
  const { aPath, aCar, aLivery } = body.geometry.attributes;
  const { aBeam } = glow.geometry.attributes;
  for (const attr of [aLivery, aBeam]) {
    assert.ok(attr.array instanceof Uint8Array);
    assert.equal(attr.itemSize, 1);
    assert.equal(attr.normalized, false);
  }
  assert.ok(aPath.array instanceof Float32Array);
  assert.ok(aCar.array instanceof Float32Array);
  const rows = [aPath, aCar, aLivery, aBeam].map((a) => {
    assert.ok(a instanceof BufferAttribute);
    return a;
  });
  const original = rows.map((a) => a.array.slice());
  const view = (left: number, right: number) =>
    new Frustum().setFromProjectionMatrix(
      new Matrix4().makeOrthographic(left, right, 500, -500, -1000, 1000),
    );
  const west = view(-4000, -2000);
  const both = view(-4000, 4000);
  const east = view(2000, 4000);
  assert.ok(body.intersectsFrustum(west));
  const prefix = body.geometry.instanceCount;
  assert.ok(prefix > 0 && prefix < aLivery.count);
  assert.equal(aBeam.getX(prefix), 5);
  assert.deepEqual(rows[2].updateRanges, []);
  for (const a of rows) a.clearUpdateRanges();

  assert.ok(glow.intersectsFrustum(both));
  for (const [i, a] of rows.entries()) {
    const start = prefix * a.itemSize;
    assert.deepEqual(a.updateRanges, [{ start, count: a.array.length - start }]);
    assert.deepEqual(a.array, original[i]);
    a.clearUpdateRanges();
  }

  // Switch views twice before the renderer consumes the first update.
  assert.ok(body.intersectsFrustum(east));
  assert.ok(body.intersectsFrustum(both));
  for (const [i, a] of rows.entries()) {
    assert.deepEqual(a.array, original[i]);
    if (a !== aBeam) assert.deepEqual(a.updateRanges, [{ start: 0, count: a.array.length }]);
  }
});
