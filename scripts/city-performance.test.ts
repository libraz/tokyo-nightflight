import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Tile, TilesRenderer } from '3d-tiles-renderer';
import * as THREE from 'three';
import { City, optimizeBuildingGeometry } from '../src/city.ts';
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
