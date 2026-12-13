import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Tile, TilesRenderer } from '3d-tiles-renderer';
import * as THREE from 'three';
import { City } from '../src/city.ts';
import {
  BUILDING_PROFILES,
  COMFORIA_GML_ID,
  KIND_REPLACED,
  PROFILE_COMFORIA,
  PROFILE_FUJI,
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
  const uniforms = createUniforms();
  const city = new City(new THREE.PerspectiveCamera(), uniforms, true);

  function load(ids: string[], map: THREE.Texture | null, source = sources[0]) {
    const scene = new THREE.Group();
    // Each mock building needs at least one vertex carrying its batch ID.
    const geometry = new THREE.BoxGeometry(1, 1, 1, Math.max(1, Math.ceil((ids.length - 16) / 8)));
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
  const comforia = 'bldg_99d30e3c-f99d-4aea-8f99-5f33b5acf935';
  assert.equal(BUILDING_PROFILES[marunouchi], PROFILE_MARUNOUCHI_STATION);
  assert.equal(BUILDING_PROFILES[comforia], PROFILE_COMFORIA);
  assert.equal(BUILDING_PROFILES['bldg_fbf728df-a130-4f36-88e4-7267715cbf34'], PROFILE_STATION);
  assert.notEqual(PROFILE_STATION, PROFILE_MARUNOUCHI_STATION);
  assert.ok(LANDMARK_GLSL.includes(`profile == ${PROFILE_MARUNOUCHI_STATION}.0`));
  assert.ok(LANDMARK_GLSL.includes(`profile == ${PROFILE_COMFORIA}.0`));
  // City Hall is the first special kind, even without an encoded profile.
  const cityHall = 'bldg_94caaf2f-dec2-41a7-8b0f-06ecd0fac6c7';
  for (const map of [null, new THREE.Texture()]) {
    const standard = loadMaterial(['ordinary'], map);
    const mixedMesh = load(['ordinary', profile], map);
    const mixed = mixedMesh.material as unknown as THREE.ShaderMaterial;
    const fuji = load(['ordinary', 'bldg_fd1573b3-1981-4526-958f-b6e64f09f390'], map);
    const host = fuji.parent;
    assert.ok(host);
    const info = fuji.geometry.getAttribute('aInfo');
    assert.equal(Math.floor(info.getW(1) / PROFILE_STRIDE), PROFILE_FUJI);
    const tower = host.getObjectByName('Fuji TV sphere and skywalks');
    assert.ok(tower instanceof THREE.Mesh);
    assert.equal(tower.material.uniforms.uTime, uniforms.uTime);
    assert.equal(tower.material.uniforms.uLights, uniforms.uLights);
    let released = false;
    tower.geometry.addEventListener('dispose', () => {
      released = true;
    });
    sources[0].dispatchEvent({ type: 'dispose-model', scene: host, tile: {} as Tile });
    assert.ok(released);
    const stationMesh = load(['ordinary', marunouchi], map);
    const stationInfo = stationMesh.geometry.getAttribute('aInfo');
    assert.equal(Math.floor(stationInfo.getW(0) / PROFILE_STRIDE), 0);
    assert.equal(Math.floor(stationInfo.getW(1) / PROFILE_STRIDE), PROFILE_MARUNOUCHI_STATION);
    const comforiaMesh = load(['ordinary', comforia], map);
    const comforiaInfo = comforiaMesh.geometry.getAttribute('aInfo');
    assert.equal(Math.floor(comforiaInfo.getW(0) / PROFILE_STRIDE), 0);
    assert.equal(Math.floor(comforiaInfo.getW(1) / PROFILE_STRIDE), PROFILE_COMFORIA);
    const scene = comforiaMesh.parent;
    assert.ok(scene);
    const name = 'Comforia balconies and pool';
    const details = scene.getObjectByName(name);
    assert.ok(details instanceof THREE.Mesh);
    assert.equal(stationMesh.parent?.getObjectByName(name), undefined);
    assert.equal(details.material.uniforms.uLights, uniforms.uLights);
    let disposed = false;
    details.geometry.addEventListener('dispose', () => {
      disposed = true;
    });
    sources[0].dispatchEvent({ type: 'dispose-model', scene, tile: {} as Tile });
    assert.ok(disposed);
    const comforiaMaterial = comforiaMesh.material as unknown as THREE.ShaderMaterial;
    assert.ok(!('STANDARD_BUILDING' in comforiaMaterial.defines));
    const station = stationMesh.material as unknown as THREE.ShaderMaterial;
    assert.ok('STANDARD_BUILDING' in standard.defines);
    assert.ok(!('STANDARD_BUILDING' in mixed.defines));
    assert.ok(!('STANDARD_BUILDING' in station.defines));
    const hall = load([cityHall], map);
    const hallMaterial = hall.material as unknown as THREE.ShaderMaterial;
    assert.ok(!('STANDARD_BUILDING' in hallMaterial.defines));
    const hallHost = hall.parent;
    assert.ok(hallHost);
    assert.ok(hallHost.getObjectByName('City Hall twin crowns'));
    sources[0].dispatchEvent({ type: 'dispose-model', scene: hallHost, tile: {} as Tile });
    for (const material of [standard, mixed, station, comforiaMaterial, hallMaterial]) {
      assert.equal('USE_PHOTO' in material.defines, !!map);
      assert.equal(material.uniforms.uLights, uniforms.uLights);
      if (map) assert.equal(material.uniforms.uMap.value, map);
    }
    const mixedHost = mixedMesh.parent;
    assert.ok(mixedHost);
    sources[0].dispatchEvent({ type: 'dispose-model', scene: mixedHost, tile: {} as Tile });
  }
  const landmarks = [
    ['bldg_fd8bcf9b-b06e-4cee-80cf-ee3f44b58957', 'Akihabara Daibiru'],
    ['bldg_ea2ab14d-e1c6-4db3-978c-76e69ded14de', 'Hulic Akihabara Tower'],
    ['bldg_dff78476-eb77-419f-80f0-4ba67e1164e0', 'Sumitomo Akihabara Ekimae'],
    ['bldg_bdc49862-4c3e-4113-aa4f-4ea9ab077aa9', 'Yodobashi Akiba'],
    ['bldg_49919967-a7c6-4212-9306-46e29c130c25', 'UDX podium'],
    ['bldg_49919967-a7c6-4212-9306-46e29c130c25', 'UDX tower'],
    ['bldg_11c7b980-8011-40d4-84a5-49eb18123dd8', 'Central Road west'],
    ['bldg_12bda564-1343-4720-94a7-7ed6bc67b146', 'Central Road east'],
    ['bldg_7506fc9f-1045-4cdc-9f35-9de5a01de82d', 'Shinjuku Toho cinema'],
    ['bldg_aba50b67-9267-4c80-9004-08ebfc7682d8', 'SHIBUYA109 cylinder'],
    ['bldg_aba50b67-9267-4c80-9004-08ebfc7682d8', 'SHIBUYA109 wings'],
    ['bldg_d845c538-894a-406d-a278-827c29f044b2', 'Cross Shinjuku facade'],
    ['bldg_0ec83f8f-1b0b-45c2-82c9-f56cc5cbb396', 'Yunika facade'],
    ['bldg_d47d8aa9-e4f5-4599-9d9a-bc129a12d6a8', 'Magnet facade'],
    ['bldg_6abf2261-478c-437a-93f4-8ba23d7b1cad', 'Ekimae facade'],
    ['bldg_b1232a04-47c7-4211-a757-4035677f16bc', 'Keio Plaza hotel wings'],
    ['bldg_fb457a89-648c-4663-b889-1fd1e293ec53', 'Akiba arcade'],
    ['bldg_08078d96-8a5d-4129-8bec-75c35022e106', 'Akiba electronics'],
    ['bldg_684ae520-48d2-4754-b87e-ac4e9e6711f3', 'Sumitomo tower frames'],
    ['bldg_0f2d5765-a926-45c3-b8af-ce5037a9689a', 'Ichibangai gate'],
    ['bldg_942623fd-645b-43ae-9cb3-965976afc822', 'Pachinko hall'],
    ['bldg_1d2e11ef-d0ce-468c-8209-c59edf771308', 'Mitsui end frames'],
    ['bldg_36c39baf-8d4c-48ef-80e3-026660ac9619', 'Radio Kaikan frontage'],
    ['bldg_5f7ff4f3-a620-4fd0-a380-3ec46435cd27', 'QFRONT facade'],
    ['bldg_9ad5b600-360f-4627-8a89-fca39aad5576', 'Hikarie frames'],
    ['bldg_81cf4164-d885-4134-81f8-5356472517ee', 'Sompo headquarters ribs'],
    ['bldg_159ebc0b-e5cd-4de8-a027-e924ee337964', 'Tokyu Kabukicho Tower fins'],
    [cityHall, 'City Hall twin crowns'],
    ['bldg_d0967cf5-1f32-48d1-9dda-11320828a076', 'City Hall Two stepped piers'],
    ['bldg_cbaaabf3-1f12-48bf-98f2-b9f22c78404c', 'Opera City crown and mullions'],
    ['bldg_be0683a6-7068-4758-9ae8-ab73e7574a48', 'Nomura facade fins'],
    ['bldg_894e93d9-1141-4534-b03c-1953ef7696ac', 'Shinjuku Center piers'],
    ['bldg_545b3745-9753-45c1-b43f-728a24df165b', 'Park Tower facade'],
    ['bldg_545b3745-9753-45c1-b43f-728a24df165b', 'Shinjuku Park Tower roofs'],
    ['bldg_4e9cedb2-e1b8-48f6-9c04-b862aca365f1', 'Cocoon Tower lattice'],
    ['bldg_4e9cedb2-e1b8-48f6-9c04-b862aca365f1', 'Cocoon Hall panels'],
    ['bldg_7b006717-e9e6-4a94-8843-1f4ce13b2509', 'Shibuya Sky deck'],
  ] as const;
  const host = load([...new Set(landmarks.map(([id]) => id))], null).parent;
  assert.ok(host);
  assert.equal(host.getObjectByName('Comforia balconies and pool'), undefined);
  const lettering = host.getObjectByName('Shop lettering');
  assert.ok(lettering instanceof THREE.Mesh);
  assert.equal(lettering.material.uniforms.uLights, uniforms.uLights);
  const screens = host.getObjectByName('Video billboards');
  assert.ok(screens instanceof THREE.Mesh);
  assert.notEqual(lettering.material, screens.material);
  const nightHost = load(['bldg_5f7ff4f3-a620-4fd0-a380-3ec46435cd27'], null).parent;
  const nightScreens = nightHost?.getObjectByName('Video billboards');
  assert.ok(nightHost && nightScreens instanceof THREE.Mesh);
  assert.equal(nightScreens.material.uniforms.uAdAtlas, screens.material.uniforms.uAdAtlas);
  uniforms.uLights.value = 0;
  city.update();
  assert.equal(screens.material.visible, true, 'UDX video stays visible by day');
  assert.equal(nightScreens.material.visible, false);
  uniforms.uLights.value = 1;
  city.update();
  assert.equal(nightScreens.material.visible, true);
  sources[0].dispatchEvent({ type: 'dispose-model', scene: nightHost, tile: {} as Tile });
  assert.equal(load(['ordinary'], null).parent?.getObjectByName('Shop lettering'), undefined);
  let releases = 0;
  lettering.geometry.addEventListener('dispose', () => {
    releases++;
  });
  const meshes = landmarks.map(([, name]) => {
    const mesh = host.getObjectByName(name);
    assert.ok(mesh instanceof THREE.Mesh, name);
    mesh.geometry.addEventListener('dispose', () => {
      releases++;
    });
    return mesh;
  });
  assert.equal(new Set(meshes.map((mesh) => mesh.material)).size, 1);
  assert.equal(new Set(meshes.map((mesh) => mesh.geometry)).size, landmarks.length);
  sources[0].dispatchEvent({ type: 'dispose-model', scene: host, tile: {} as Tile });
  assert.equal(releases, landmarks.length + 1);

  const firstHost = load([COMFORIA_GML_ID], null).parent;
  const secondHost = load([COMFORIA_GML_ID], null).parent;
  assert.ok(firstHost && secondHost);
  const firstDetail = firstHost.getObjectByName('Comforia balconies and pool');
  const secondDetail = secondHost.getObjectByName('Comforia balconies and pool');
  assert.ok(firstDetail instanceof THREE.Mesh && secondDetail instanceof THREE.Mesh);
  assert.notEqual(firstDetail, secondDetail);
  assert.notEqual(firstDetail.matrix, secondDetail.matrix);
  assert.equal(firstDetail.geometry, secondDetail.geometry);
  const sharedGeometry = firstDetail.geometry;
  let sharedReleases = 0;
  sharedGeometry.addEventListener('dispose', () => {
    sharedReleases++;
  });
  sources[0].dispatchEvent({ type: 'dispose-model', scene: firstHost, tile: {} as Tile });
  assert.equal(sharedReleases, 0, 'one live LOD still uses the shared geometry');
  sources[0].dispatchEvent({ type: 'dispose-model', scene: secondHost, tile: {} as Tile });
  assert.equal(sharedReleases, 1, 'the last LOD releases the shared geometry once');

  const reloadedHost = load([COMFORIA_GML_ID], null).parent;
  assert.ok(reloadedHost);
  const reloadedDetail = reloadedHost.getObjectByName('Comforia balconies and pool');
  assert.ok(reloadedDetail instanceof THREE.Mesh);
  assert.notEqual(reloadedDetail.geometry, sharedGeometry, 'an evicted geometry is rebuilt');
  reloadedDetail.geometry.addEventListener('dispose', () => {
    sharedReleases++;
  });
  sources[0].dispatchEvent({ type: 'dispose-model', scene: reloadedHost, tile: {} as Tile });
  assert.equal(sharedReleases, 2, 'the rebuilt geometry is also released once');

  const bridge = loadMaterial(['bridge'], null, sources[sources.length - 1]);
  assert.ok(!('STANDARD_BUILDING' in bridge.defines));
});
