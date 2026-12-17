import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Tile, TilesRenderer } from '3d-tiles-renderer';
import * as THREE from 'three';
import { City, DECORATION_LABEL, optimizeBuildingGeometry } from '../src/city.ts';
import { createUniforms } from '../src/environment.ts';

interface UpdateOnChangeHooks {
  doTilesNeedUpdate(): boolean;
  preprocessNode(tile: Tile): void;
}

test('small city indices become 16 bit and unused attributes are removed', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(12, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(8, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(8, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(12, 3));
  geometry.setAttribute('tangent', new THREE.Float32BufferAttribute(16, 4));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 2, 3, 0]), 1));

  optimizeBuildingGeometry(geometry, true);

  assert.ok(geometry.index?.array instanceof Uint16Array);
  assert.deepEqual(Array.from(geometry.index?.array ?? []), [0, 1, 2, 2, 3, 0]);
  assert.ok(geometry.hasAttribute('uv'));
  for (const name of ['color', 'uv1', 'tangent']) assert.ok(!geometry.hasAttribute(name));

  optimizeBuildingGeometry(geometry, false);
  assert.ok(!geometry.hasAttribute('uv'));
});

test('city indices reserve 0xffff for primitive restart', () => {
  for (const count of [65_535, 65_536]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, count - 1, 2]), 1));

    optimizeBuildingGeometry(geometry, false);

    assert.ok(geometry.index);
    assert.equal(geometry.index.getX(1), count - 1);
    assert.equal(geometry.index.array.BYTES_PER_ELEMENT, count === 65_535 ? 2 : 4);
  }
});

test('static building normals use normalized 16 bit storage', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(9, 3));
  const source = new Float32Array([0, 0, 1, 0.6, -0.8, 0, 0, 0, 0]);
  const normal = new THREE.BufferAttribute(source, 3);
  normal.setUsage(THREE.StaticDrawUsage);
  geometry.setAttribute('normal', normal);

  optimizeBuildingGeometry(geometry, false);

  const packed = geometry.getAttribute('normal');
  assert.ok(packed instanceof THREE.BufferAttribute);
  assert.ok(packed.array instanceof Int16Array);
  assert.equal(packed.normalized, true);
  assert.equal(packed.count, 3);
  assert.equal(packed.usage, THREE.StaticDrawUsage);
  assert.deepEqual(Array.from(packed.array), [0, 0, 32767, 19660, -26214, 0, 0, 0, 0]);
  assert.equal(packed.getZ(0), 1);
  assert.equal(packed.getX(2), 0);
  optimizeBuildingGeometry(geometry, false);
  assert.equal(geometry.getAttribute('normal'), packed, 'packing is idempotent');
});

test('building normals with unsupported layouts or values keep their source attribute', () => {
  const attributes: THREE.BufferAttribute[] = [];
  const outOfRange = new THREE.BufferAttribute(new Float32Array([0, 0, 1.01]), 3);
  const nonFinite = new THREE.BufferAttribute(new Float32Array([0, Number.NaN, 1]), 3);
  const dynamic = new THREE.BufferAttribute(new Float32Array([0, 0, 1]), 3);
  dynamic.setUsage(THREE.DynamicDrawUsage);
  const wrongItemSize = new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0]), 4);
  const wrongCount = new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 0]), 3);
  attributes.push(outOfRange, nonFinite, dynamic, wrongItemSize, wrongCount);

  for (const normal of attributes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(3, 3));
    geometry.setAttribute('normal', normal);
    optimizeBuildingGeometry(geometry, false);
    assert.equal(geometry.getAttribute('normal'), normal);
  }

  const interleaved = new THREE.InterleavedBufferAttribute(
    new THREE.InterleavedBuffer(new Float32Array([0, 0, 0, 0, 0, 1]), 6),
    3,
    3,
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(3, 3));
  geometry.setAttribute('normal', interleaved);
  optimizeBuildingGeometry(geometry, false);
  assert.equal(geometry.getAttribute('normal'), interleaved);
});

test('city tile traversal skips unchanged views and responds to camera and loader changes', (t) => {
  const tilesets: TilesRenderer[] = [];
  t.mock.method(TilesRenderer.prototype, 'update', function (this: TilesRenderer) {
    tilesets.push(this);
  });
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });

  const camera = new THREE.PerspectiveCamera();
  new City(camera, createUniforms(), true);
  assert.ok(tilesets.length > 0);

  for (const [index, tiles] of tilesets.entries()) {
    const plugin = tiles.getPluginByName('UPDATE_ON_CHANGE_PLUGIN') as UpdateOnChangeHooks | null;
    assert.ok(plugin);
    assert.equal(plugin.doTilesNeedUpdate(), true);
    assert.equal(plugin.doTilesNeedUpdate(), false);

    camera.position.set(index + 1, 20, 80);
    camera.lookAt(index + 1, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    assert.equal(plugin.doTilesNeedUpdate(), true);
    assert.equal(plugin.doTilesNeedUpdate(), false);

    tiles.dispatchEvent({
      type: 'load-error',
      tile: {} as Tile,
      error: new Error('unavailable'),
      url: 'local',
    });
    assert.equal(plugin.doTilesNeedUpdate(), true);
    assert.equal(plugin.doTilesNeedUpdate(), false);

    tiles.dispatchEvent({ type: 'needs-update' });
    assert.equal(plugin.doTilesNeedUpdate(), true);
    assert.equal(plugin.doTilesNeedUpdate(), false);

    plugin.preprocessNode({} as Tile);
    assert.equal(plugin.doTilesNeedUpdate(), true);
  }
});

test('city registers one route preview camera per tileset and removes it on transition', (t) => {
  t.mock.method(TilesRenderer.prototype, 'update', () => {});
  const setCamera = t.mock.method(TilesRenderer.prototype, 'setCamera');
  const deleteCamera = t.mock.method(TilesRenderer.prototype, 'deleteCamera');
  const setResolution = t.mock.method(TilesRenderer.prototype, 'setResolution');
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });

  const mainCamera = new THREE.PerspectiveCamera();
  const city = new City(mainCamera, createUniforms(), true);
  city.setAspect(mainCamera);
  const tilesets = new Set(setCamera.mock.calls.map(({ this: tiles }) => tiles as TilesRenderer));
  assert.ok(tilesets.size > 0);

  const firstPreview = new THREE.PerspectiveCamera();
  const initialAdds = setCamera.mock.callCount();
  city.update(firstPreview);
  assert.equal(setCamera.mock.callCount(), initialAdds + tilesets.size);
  assert.ok([...tilesets].every((tiles) => tiles.cameras.includes(firstPreview)));
  assert.equal(
    setResolution.mock.calls.filter(({ arguments: [camera] }) => camera === firstPreview).length,
    tilesets.size,
  );
  city.update(firstPreview);
  assert.equal(setCamera.mock.callCount(), initialAdds + tilesets.size);

  mainCamera.aspect = 0.5;
  firstPreview.aspect = 0.5;
  city.setAspect(mainCamera);
  assert.ok(
    setResolution.mock.calls.some(({ arguments: args }) => {
      const [camera, width, height] = args as unknown as [THREE.Camera, number, number];
      return camera === firstPreview && width === 450 && height === 900;
    }),
  );

  const secondPreview = new THREE.PerspectiveCamera();
  city.update(secondPreview);
  assert.ok([...tilesets].every((tiles) => !tiles.cameras.includes(firstPreview)));
  assert.ok([...tilesets].every((tiles) => tiles.cameras.includes(secondPreview)));
  assert.equal(deleteCamera.mock.callCount(), tilesets.size);

  city.update(null);
  assert.ok([...tilesets].every((tiles) => !tiles.cameras.includes(secondPreview)));
  const finalRemoveCount = deleteCamera.mock.callCount();
  city.update(null);
  assert.equal(deleteCamera.mock.callCount(), finalRemoveCount);
});

test('night preview throttles stable traversal and wakes for motion, resize, and tile events', (t) => {
  const updates = new Map<TilesRenderer, number>();
  t.mock.method(TilesRenderer.prototype, 'update', function (this: TilesRenderer) {
    updates.set(this, (updates.get(this) ?? 0) + 1);
  });
  const setCamera = t.mock.method(TilesRenderer.prototype, 'setCamera');
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });

  const uniforms = createUniforms();
  uniforms.uLights.value = 1;
  uniforms.uNightSky.value = 1;
  uniforms.uDaylight.value = 0;
  const camera = new THREE.PerspectiveCamera();
  const city = new City(camera, uniforms, true);
  const tilesets = [
    ...new Set(setCamera.mock.calls.map(({ this: tiles }) => tiles as TilesRenderer)),
  ];
  for (const tiles of tilesets) updates.set(tiles, 0);
  const groupCount = (group: number) =>
    tilesets
      .filter((_, index) => index % 3 === group)
      .reduce((sum, tiles) => sum + (updates.get(tiles) ?? 0), 0);

  const preview = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld();
  preview.updateMatrixWorld();
  for (let i = 0; i < 3; i++) {
    city.update(preview);
    uniforms.uTime.value += 1 / 60;
  }
  const initial = [0, 1, 2].map(groupCount);
  for (let i = 0; i < 3; i++) {
    city.update(preview);
    uniforms.uTime.value += 1 / 60;
  }
  assert.deepEqual([0, 1, 2].map(groupCount), initial, 'stable groups wait for movement or 100 ms');

  for (let i = 0; i < 6; i++) {
    city.update(preview);
    uniforms.uTime.value += 1 / 60;
  }
  assert.ok([0, 1, 2].every((group) => groupCount(group) > initial[group]));

  const beforeMove = groupCount(0);
  camera.position.x += 7;
  camera.updateMatrixWorld();
  city.update(preview);
  assert.ok(groupCount(0) > beforeMove, 'camera movement wakes its current group');
  uniforms.uTime.value += 1 / 60;

  const beforePan = groupCount(1);
  preview.rotation.y += THREE.MathUtils.degToRad(0.5);
  preview.updateMatrixWorld();
  city.update(preview);
  assert.ok(groupCount(1) > beforePan, 'preview turns wake its current group');
  uniforms.uTime.value += 1 / 60;

  const beforeLoader = groupCount(2);
  const loaderGroup = tilesets.findIndex((_, index) => index % 3 === 2);
  tilesets[loaderGroup].dispatchEvent({ type: 'needs-update' });
  city.update(preview);
  assert.ok(groupCount(2) > beforeLoader, 'tile events wake a skipped group');
  uniforms.uTime.value += 1 / 60;

  const beforeResize = [0, 1, 2].map(groupCount);
  camera.aspect = preview.aspect = 1.5;
  city.setAspect(camera);
  for (let i = 0; i < 3; i++) {
    city.update(preview);
    uniforms.uTime.value += 1 / 60;
  }
  assert.ok([0, 1, 2].every((group) => groupCount(group) > beforeResize[group]));

  const beforePause = groupCount(0);
  city.update(null);
  assert.ok(groupCount(0) > beforePause, 'pause removes the preview and restores full cadence');

  uniforms.uLights.value = 0;
  uniforms.uNightSky.value = 0;
  uniforms.uDaylight.value = 1;
  const beforeDay = groupCount(1);
  city.update(preview);
  assert.ok(groupCount(1) > beforeDay, 'daylight keeps the existing full cadence');
});

test('stable night loader events update one tileset and preserve full-visit timing', (t) => {
  const updates = new Map<TilesRenderer, number>();
  let reenter: TilesRenderer | undefined;
  t.mock.method(TilesRenderer.prototype, 'update', function (this: TilesRenderer) {
    updates.set(this, (updates.get(this) ?? 0) + 1);
    if (this === reenter) {
      reenter = undefined;
      this.dispatchEvent({ type: 'needs-update' });
    }
  });
  const setCamera = t.mock.method(TilesRenderer.prototype, 'setCamera');
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'document'));

  const uniforms = createUniforms();
  uniforms.uLights.value = 1;
  uniforms.uNightSky.value = 1;
  const camera = new THREE.PerspectiveCamera();
  const city = new City(camera, uniforms, true);
  const tilesets = [
    ...new Set(setCamera.mock.calls.map(({ this: tiles }) => tiles as TilesRenderer)),
  ];
  for (const tiles of tilesets) updates.set(tiles, 0);
  const preview = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld();
  preview.updateMatrixWorld();
  const step = () => {
    city.update(preview);
    uniforms.uTime.value += 0.01;
  };

  // Establish a recent full selection for every group, then confirm one quiet round.
  for (let i = 0; i < 6; i++) step();
  const target = tilesets.find((_, index) => index % 3 === 1);
  assert.ok(target);
  const peers = tilesets.filter(
    (_, index) => index % 3 === 1 && index !== tilesets.indexOf(target),
  );
  const targetBefore = updates.get(target) ?? 0;
  const peersBefore = peers.map((tiles) => updates.get(tiles) ?? 0);

  reenter = target;
  target.dispatchEvent({ type: 'needs-update' });
  step(); // group 0
  step(); // group 1 refreshes the target, whose synchronous event requeues it
  assert.equal((updates.get(target) ?? 0) - targetBefore, 1);
  assert.deepEqual(
    peers.map((tiles) => updates.get(tiles) ?? 0),
    peersBefore,
  );

  step(); // group 2
  step(); // group 0
  step(); // group 1 consumes the reentrant event on this target alone
  assert.equal((updates.get(target) ?? 0) - targetBefore, 2);
  assert.deepEqual(
    peers.map((tiles) => updates.get(tiles) ?? 0),
    peersBefore,
  );

  step(); // group 2
  step(); // group 0
  step(); // group 1's original full-visit deadline has expired
  assert.equal((updates.get(target) ?? 0) - targetBefore, 3);
  assert.deepEqual(
    peers.map((tiles, index) => (updates.get(tiles) ?? 0) - peersBefore[index]),
    peers.map(() => 1),
    "loader-only visits do not postpone the group's full traversal",
  );
});

test('mesh bounds follow shared building heights and retain bridge elevations', (t) => {
  const sources: TilesRenderer[] = [];
  t.mock.method(TilesRenderer.prototype, 'update', function (this: TilesRenderer) {
    sources.push(this);
  });
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  new City(new THREE.PerspectiveCamera(), createUniforms(), false);

  function load(source: TilesRenderer) {
    const scene = new THREE.Group();
    // Cancel the tileset's ECEF transform so the fixture uses local metres.
    source.group.matrix.clone().invert().decompose(scene.position, scene.quaternion, scene.scale);
    Object.assign(scene, {
      batchTable: { count: 1, getData: (key: string) => (key === 'gml_id' ? ['shared'] : null) },
    });
    const meshes = [100, 130].map((y) => {
      const geometry = new THREE.BoxGeometry(10, 10, 10);
      geometry.setAttribute(
        '_batchid',
        new THREE.Uint16BufferAttribute(geometry.attributes.position.count, 1),
      );
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
      mesh.position.set(20, y, -30);
      scene.add(mesh);
      return mesh;
    });
    source.dispatchEvent({
      type: 'load-model',
      scene,
      tile: { engineData: {} } as unknown as Tile,
      url: 'local',
    });
    return meshes;
  }
  function view(x: number, y: number) {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 60);
    camera.position.set(x, y, 0);
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }
  for (const mesh of load(sources[0])) {
    const info = mesh.geometry.getAttribute('aInfo');
    assert.equal(info.getX(0), 95);
    assert.equal(info.getY(0), 40);
    assert.ok(mesh.intersectsFrustum(view(20, 0)));
    assert.ok(mesh.intersectsFrustum(view(20, 40)));
    assert.ok(!mesh.intersectsFrustum(view(20, 100)));
    assert.ok(!mesh.intersectsFrustum(view(30, 20)));
  }
  const [lower, upper] = load(sources[sources.length - 1]);
  assert.ok(lower.intersectsFrustum(view(20, 100)));
  assert.ok(upper.intersectsFrustum(view(20, 130)));
  assert.ok(!upper.intersectsFrustum(view(20, 100)));
  assert.ok(!lower.intersectsFrustum(view(20, 0)));
});

test('a tile draws its same-material meshes as one mesh in the same world positions', (t) => {
  const sources: TilesRenderer[] = [];
  t.mock.method(TilesRenderer.prototype, 'update', function (this: TilesRenderer) {
    if (!sources.includes(this)) sources.push(this);
  });
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  const city = new City(new THREE.PerspectiveCamera(), createUniforms(), true);
  city.update(null);
  const [source] = sources;

  function box(): THREE.BufferGeometry {
    // glTF primitives carry no draw groups.
    const geometry = new THREE.BoxGeometry(2, 2, 2);
    geometry.clearGroups();
    const count = geometry.attributes.position.count;
    geometry.setAttribute('_batchid', new THREE.Uint16BufferAttribute(new Array(count).fill(0), 1));
    return geometry;
  }
  function load(map: THREE.Texture | null) {
    const scene = new THREE.Group();
    // Place the tile at the city origin, as real tiles sit within a few kilometres of it.
    source.group.updateMatrix();
    scene.applyMatrix4(source.group.matrix.clone().invert());
    Object.assign(scene, {
      batchTable: { count: 1, getData: (key: string) => (key === 'gml_id' ? ['ordinary'] : null) },
    });
    const shared = box();
    const placements = [
      [box(), new THREE.Vector3(10, 0, 0)],
      [shared, new THREE.Vector3(0, 0, 30)],
      [shared, new THREE.Vector3(-50, 0, 0)],
    ] as const;
    const originals: THREE.BufferGeometry[] = [];
    for (const [geometry, offset] of placements) {
      const node = new THREE.Group();
      node.position.copy(offset);
      node.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map })));
      scene.add(node);
      originals.push(geometry);
    }
    const tile = { engineData: {} } as unknown as Tile;
    const before = arrayBytes(scene);
    source.dispatchEvent({ type: 'load-model', scene, tile, url: 'local' });
    // The tile cache counts what decoration added or removed against the tile.
    assert.notEqual(arrayBytes(scene), before);
    assert.equal(
      source.resourceTracker.getBytes(tile, DECORATION_LABEL),
      arrayBytes(scene) - before,
    );
    source.group.add(scene);
    const meshes: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return { scene, tile, meshes, originals };
  }
  function arrayBytes(root: THREE.Object3D): number {
    const arrays = new Set<ArrayBufferView>();
    root.traverse((object) => {
      const geometry = (object as THREE.Mesh).geometry;
      if (!geometry) return;
      if (geometry.index) arrays.add(geometry.index.array);
      for (const attribute of Object.values(geometry.attributes)) {
        arrays.add((attribute as THREE.BufferAttribute).array);
      }
    });
    return [...arrays].reduce((sum, array) => sum + array.byteLength, 0);
  }
  function worldBox(meshes: THREE.Mesh[]): THREE.Box3 {
    const bounds = new THREE.Box3();
    for (const mesh of meshes) {
      // The tileset group does not push its matrix down to tiles on its own.
      mesh.updateWorldMatrix(true, false);
      bounds.expandByObject(mesh);
    }
    return bounds;
  }

  // Photo materials are per mesh, so a photo tile keeps its meshes and sets the expected extent.
  const photo = load(new THREE.Texture());
  assert.equal(photo.meshes.length, 3);
  const expected = worldBox(photo.meshes);

  const plain = load(null);
  assert.equal(plain.meshes.length, 1);
  const [merged] = plain.meshes;
  assert.equal(merged.geometry.getAttribute('position').count, 3 * 24);
  const actual = worldBox(plain.meshes);
  for (const [a, b] of [
    [actual.min, expected.min],
    [actual.max, expected.max],
  ]) {
    assert.ok(a.distanceTo(b) < 1e-3, `${a.toArray()} vs ${b.toArray()}`);
  }
  // The loader still holds the originals; they keep no arrays alive.
  for (const geometry of plain.originals) {
    assert.deepEqual(Object.keys(geometry.attributes), []);
    assert.equal(geometry.index, null);
  }
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-1e5, 1e5, 1e5, -1e5, -1e5, 1e5),
  );
  assert.ok(merged.intersectsFrustum?.(frustum));

  let released = false;
  merged.geometry.addEventListener('dispose', () => {
    released = true;
  });
  source.dispatchEvent({ type: 'dispose-model', scene: plain.scene, tile: plain.tile });
  assert.ok(released);
  source.resourceTracker.releaseAll(plain.tile);
  assert.equal(source.resourceTracker.getBytes(plain.tile), 0);
});
