import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Tile, TilesRenderer } from '3d-tiles-renderer';
import * as THREE from 'three';
import { City } from '../src/city.ts';
import {
  BUILDING_PROFILES,
  KIND_REPLACED,
  PROFILE_MARUNOUCHI_STATION,
  PROFILE_STATION,
  PROFILE_STRIDE,
} from '../src/city-features.ts';
import { createUniforms } from '../src/environment.ts';
import { LANDMARK_GLSL } from '../src/landmark-lighting.ts';

test('only ordinary tiles use the reduced shader, with and without photo textures', (t) => {
  // Exercise the actual tile load hook without requesting tiles or painting ads.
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
  const uniforms = createUniforms();
  new City(new THREE.PerspectiveCamera(), uniforms, true);

  function load(ids: string[], map: THREE.Texture | null, source = sources[0]) {
    const scene = new THREE.Group();
    const geometry = new THREE.BoxGeometry();
    const count = geometry.attributes.position.count;
    geometry.setAttribute(
      '_batchid',
      new THREE.Uint16BufferAttribute(
        Array.from({ length: count }, (_, i) => i % ids.length),
        1,
      ),
    );
    Object.assign(scene, {
      batchTable: { count: ids.length, getData: (key: string) => (key === 'gml_id' ? ids : null) },
    });
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map }));
    scene.add(mesh);
    source.dispatchEvent({
      type: 'load-model',
      scene,
      tile: { engineData: {} } as unknown as Tile,
      url: 'local',
    });
    return mesh;
  }

  function loadMaterial(ids: string[], map: THREE.Texture | null, source = sources[0]) {
    return load(ids, map, source).material as unknown as THREE.ShaderMaterial;
  }

  const stadium = load(
    [
      'bldg_369e50ad-eaf1-4484-9d31-9802cc32ab5a',
      'bldg_8b2eb60e-e8c1-44d9-a5a5-ba0732763ae4',
      'bldg_9815233b-fdae-41c4-b7f3-2491724e8cff', // Tokyo Dome Hotel
      'bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8',
      'bldg_d840231c-8174-4086-9ca6-6417886b0fda',
    ],
    null,
  );
  const info = stadium.geometry.getAttribute('aInfo');
  assert.equal(info.getW(0), KIND_REPLACED);
  assert.equal(info.getW(1), KIND_REPLACED);
  assert.notEqual(info.getW(2), KIND_REPLACED);
  assert.equal(info.getW(3), KIND_REPLACED);
  assert.equal(info.getW(4), KIND_REPLACED);

  const profile = Object.keys(BUILDING_PROFILES)[0];
  const marunouchi = 'bldg_6af58cef-669e-4aca-bc01-355e870d1ad5';
  assert.equal(BUILDING_PROFILES[marunouchi], PROFILE_MARUNOUCHI_STATION);
  assert.equal(BUILDING_PROFILES['bldg_fbf728df-a130-4f36-88e4-7267715cbf34'], PROFILE_STATION);
  assert.notEqual(PROFILE_STATION, PROFILE_MARUNOUCHI_STATION);
  assert.ok(LANDMARK_GLSL.includes(`profile == ${PROFILE_MARUNOUCHI_STATION}.0`));
  // City Hall is the first special kind, even without an encoded profile.
  const cityHall = 'bldg_94caaf2f-dec2-41a7-8b0f-06ecd0fac6c7';
  for (const map of [null, new THREE.Texture()]) {
    const standard = loadMaterial(['ordinary'], map);
    const mixed = loadMaterial(['ordinary', profile], map);
    const stationMesh = load(['ordinary', marunouchi], map);
    const stationInfo = stationMesh.geometry.getAttribute('aInfo');
    assert.equal(Math.floor(stationInfo.getW(0) / PROFILE_STRIDE), 0);
    assert.equal(Math.floor(stationInfo.getW(1) / PROFILE_STRIDE), PROFILE_MARUNOUCHI_STATION);
    const station = stationMesh.material as unknown as THREE.ShaderMaterial;
    assert.ok('STANDARD_BUILDING' in standard.defines);
    assert.ok(!('STANDARD_BUILDING' in mixed.defines));
    assert.ok(!('STANDARD_BUILDING' in station.defines));
    assert.ok(!('STANDARD_BUILDING' in loadMaterial([cityHall], map).defines));
    for (const material of [standard, mixed, station]) {
      assert.equal('USE_PHOTO' in material.defines, !!map);
      assert.equal(material.uniforms.uLights, uniforms.uLights);
      if (map) assert.equal(material.uniforms.uMap.value, map);
    }
  }
  const bridge = loadMaterial(['bridge'], null, sources[sources.length - 1]);
  assert.ok(!('STANDARD_BUILDING' in bridge.defines));
});
