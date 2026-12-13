import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildAkibaArcade } from '../src/akiba-arcade.ts';
import { buildAkibaElectronics } from '../src/akiba-electronics.ts';
import { ARCADE_HOST_ID, ELECTRONICS_HOST_ID } from '../src/akiba-fronts.ts';
import { buildAkibaHulicDetails } from '../src/akiba-hulic.ts';
import { buildAkibaSumitomoDetails } from '../src/akiba-sumitomo.ts';
import { CENTRAL_EAST_ID, CENTRAL_WEST_ID, east, west } from '../src/central-road.ts';
import { buildCentralEast } from '../src/central-road-east.ts';
import { buildCentralWest } from '../src/central-road-west.ts';
import { buildCocoonDetails } from '../src/cocoon-tower.ts';
import { buildCrossDetails } from '../src/cross-shinjuku.ts';
import { buildDaibiruDetails } from '../src/daibiru.ts';
import { buildEkimaeDetails } from '../src/ekimae.ts';
import { buildGinzaPlaceDetails, GINZA_PLACE_ID } from '../src/ginza-place.ts';
import { buildGinzaSixDetails, GINZA_SIX_ID } from '../src/ginza-six.ts';
import {
  buildMatsuyaDetails,
  buildMitsukoshiDetails,
  MATSUYA_ID,
  MITSUKOSHI_ID,
} from '../src/ginza-stores.ts';
import { buildHikarieDetails } from '../src/hikarie.ts';
import { buildIchibanGate, GATE_HOST_ID, gatePoint } from '../src/ichiban-gate.ts';
import { buildKabukichoDetails } from '../src/kabukicho-tower.ts';
import { buildMagnetDetails } from '../src/magnet.ts';
import { neonSites } from '../src/neon-sites.ts';
import { buildPachinkoDetails, PACHINKO_HOST_ID } from '../src/pachinko.ts';
import { buildQfrontDetails, QFRONT_GML_ID } from '../src/qfront.ts';
import { buildRadioKaikanDetails, RADIO_GML_ID } from '../src/radio-kaikan.ts';
import { EKIMAE_ID, ekimaePoint, MAGNET_ID, magnetPoint } from '../src/shibuya-fronts.ts';
import { buildShibuyaSkyDetails } from '../src/shibuya-sky.ts';
import { RADIUS, SHIBUYA109_ID, towerPoint } from '../src/shibuya109.ts';
import { build109Cylinder } from '../src/shibuya109-cylinder.ts';
import { build109Wings } from '../src/shibuya109-wings.ts';
import { CROSS_ID, cross, YUNIKA_ID, yunika } from '../src/shinjuku-fronts.ts';
import { buildParkTowerDetails } from '../src/shinjuku-park-tower.ts';
import { buildTohoDetails } from '../src/shinjuku-toho.ts';
import { buildShopSigns } from '../src/shop-signs.ts';
import { buildSompoDetails } from '../src/sompo.ts';
import { TOHO_GML_ID, tohoPoint } from '../src/toho-fronts.ts';
import { UDX_ID, UDX_SCREEN, udxSouth } from '../src/udx.ts';
import { buildUdxPodium } from '../src/udx-podium.ts';
import { buildUdxTower } from '../src/udx-tower.ts';
import { buildWakoDetails, WAKO_ID } from '../src/wako.ts';
import { YODOBASHI_ID, yodoSigns } from '../src/yodobashi.ts';
import { buildYodobashiDetails } from '../src/yodobashi-exterior.ts';
import { buildYunikaDetails } from '../src/yunika.ts';

function checkDetail(geometry: THREE.BufferGeometry) {
  const { position, color, normal, aNight } = geometry.attributes;
  for (const attr of [position, color, normal, aNight]) {
    assert.equal(attr.count, position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  const index = geometry.getIndex();
  assert.ok(index && index.count > 0 && index.count % 3 === 0);
  const face = new THREE.Triangle();
  for (let i = 0; i < index.count; i += 3) {
    face.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
    assert.ok(face.getArea() > 0, `collapsed face at index ${i}`);
  }
  assert.ok(geometry.boundingSphere);
  return position;
}

test('Kabukicho fins follow both the setback and the hotel crown', () => {
  const position = checkDetail(buildKabukichoDetails());
  let lower = 0;
  let higher = 0;
  const peaks = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    assert.ok(Math.abs(x + 4653) < 60 && Math.abs(z + 2651) < 65);
    if (y >= 90 && y < 110) lower++;
    if (y >= 205 && y < 225) higher++;
    if (y > 214.5) peaks.add(Math.round(y * 10));
  }
  assert.ok(lower > 0 && higher > 0);
  assert.ok(peaks.size >= 3, 'the tips should break up the flat roofline');
});

test('Park Tower has three separate roof crests descending to the north', () => {
  const position = checkDetail(buildParkTowerDetails());
  const tops = [0, 0, 0];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + 5524.3,
      z = position.getZ(i) + 1463.4;
    const north = -(x * 0.207 + z * 0.978);
    const block = Math.round(north / 38.4);
    assert.ok(block >= 0 && block <= 2);
    tops[block] = Math.max(tops[block], position.getY(i));
  }
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(tops[i] - (238.9 - i * 22)) < 10, `crest ${i} at ${tops[i]}m`);
  }
});

test('Cocoon lattice narrows toward the crown and stays off the eastern annex', () => {
  const position = checkDetail(buildCocoonDetails());
  let bodyRadius = 0;
  let crownRadius = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const radius = Math.hypot(position.getX(i) + 4982.5, position.getZ(i) + 2175);
    assert.ok(radius < 31 && y >= 0 && y < 213);
    if (y > 65 && y < 105) bodyRadius = Math.max(bodyRadius, radius);
    if (y > 190) crownRadius = Math.max(crownRadius, radius);
  }
  assert.ok(bodyRadius > 24);
  assert.ok(crownRadius > 10 && crownRadius < 18);
});

test('Shibuya Sky markings clear the raised pad and rails follow the lower deck', () => {
  const position = checkDetail(buildShibuyaSkyDetails());
  let centre = 0;
  let perimeter = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const radius = Math.hypot(position.getX(i) + 4503.5, position.getZ(i) - 1509.5);
    assert.ok(radius < 46 && y >= 224 && y < 232);
    if (radius < 9) centre = Math.max(centre, y);
    if (radius > 27) perimeter = Math.max(perimeter, y);
  }
  assert.ok(centre > 229.1 && centre < 230);
  assert.ok(perimeter > 228 && perimeter < 229);
});

test('Sompo piers stay on the window grid through both flared faces', () => {
  const position = checkDetail(buildSompoDetails());
  const base = new Set<number>(),
    shaft = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + 5057.7,
      z = position.getZ(i) + 2296.6;
    const across = x * 0.943 + z * 0.333,
      run = -x * 0.333 + z * 0.943;
    const y = position.getY(i);
    assert.ok(Math.abs(run) < 30 && Math.abs(across) < 30);
    if (y > 3 && y < 75) continue;
    if (Math.abs(run) > 26) continue;
    const column = Math.round(run / 3.2);
    assert.ok(Math.abs(run - column * 3.2) < 0.3);
    assert.ok(y <= 3 ? Math.abs(across) > 26 : Math.abs(across) < 17);
    (y <= 3 ? base : shaft).add(column + Math.sign(across) * 20);
  }
  assert.equal(base.size, 34);
  assert.deepEqual(base, shaft);
});

test('Hikarie steps back above the theatre and keeps the station foyer open', () => {
  const geometry = buildHikarieDetails();
  const position = checkDetail(geometry);
  let station = Infinity,
    office = Infinity;
  const foyer = new THREE.Box3(
    new THREE.Vector3(-4446, 55, 1430),
    new THREE.Vector3(-4423, 60, 1479),
  );
  let mullions = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i);
    if (y < 70) station = Math.min(station, x);
    if (y > 110) office = Math.min(office, x);
  }
  assert.ok(station < -4442 && station > -4446);
  assert.ok(office > -4437 && office < -4435);
  const triangle = new THREE.Triangle();
  const index = geometry.getIndex();
  assert.ok(index);
  for (let i = 0; i < index.count; i += 3) {
    triangle.setFromAttributeAndIndices(
      position,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    );
    if (foyer.intersectsTriangle(triangle)) {
      const { a, b, c } = triangle;
      const span = Math.max(a.z, b.z, c.z) - Math.min(a.z, b.z, c.z);
      assert.ok(span < 3, 'a panel covers the lobby windows');
      if (span < 0.4) mullions++;
    }
  }
  assert.ok(mullions > 0);
});

test('Shop signs face the street and leave the animated Q’s EYE panels clear', () => {
  assert.equal(buildShopSigns(new Map([['gml:other', {}]])), null);
  for (const [id, signCount, normalZ] of [
    [RADIO_GML_ID, 5, -1],
    [QFRONT_GML_ID, 2, 1],
  ] as const) {
    const signs = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(signs);
    const { position, uv } = signs.attributes;
    assert.equal(position.count, signCount * 4);
    assert.ok(uv.array.every((x) => x >= 0 && x <= 1));
    signs.computeVertexNormals();
    for (let i = 0; i < position.count; i += 4) {
      assert.ok(signs.attributes.normal.getZ(i) * normalZ > 0.98);
      assert.ok(uv.getX(i) < uv.getX(i + 2) && uv.getY(i) < uv.getY(i + 1));
      if (id === QFRONT_GML_ID) assert.ok(position.getY(i) > 36.62 || position.getY(i + 1) < 19);
    }
  }
  checkDetail(buildRadioKaikanDetails());
  checkDetail(buildQfrontDetails());
});

test('Ichibangai arch clears the road and reads from both directions', () => {
  const geometry = buildIchibanGate();
  const position = checkDetail(geometry);
  const [cx, , cz] = gatePoint(0, 0, 0);
  const lane = new THREE.Box3(
    new THREE.Vector3(cx - 3.6, 0, cz - 0.9),
    new THREE.Vector3(cx + 3.6, 5, cz + 0.9),
  );
  const face = new THREE.Triangle();
  const index = geometry.getIndex();
  assert.ok(index);
  for (let i = 0; i < index.count; i += 3) {
    face.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
    assert.ok(!lane.intersectsTriangle(face), 'gate blocks the entrance');
  }
  const signs = buildShopSigns(new Map([[`gml:${GATE_HOST_ID}`, {}]]));
  assert.ok(signs);
  signs.computeVertexNormals();
  const { normal, uv } = signs.attributes;
  assert.ok(normal.getZ(0) > 0.95 && normal.getZ(4) < -0.95);
  for (let i = 0; i < 4; i++) {
    assert.equal(uv.getX(i), uv.getX(i + 4));
    assert.equal(uv.getY(i), uv.getY(i + 4));
  }
});

test('Pachinko signs face southwest and all trim stays below the corner setback', () => {
  const position = checkDetail(buildPachinkoDetails());
  for (let i = 0; i < position.count; i++) assert.ok(position.getY(i) < 32.15);
  const signs = buildShopSigns(new Map([[`gml:${PACHINKO_HOST_ID}`, {}]]));
  assert.ok(signs);
  signs.computeVertexNormals();
  const { normal, position: letters } = signs.attributes;
  assert.equal(letters.count, 8);
  for (let i = 0; i < letters.count; i++) {
    assert.ok(normal.getX(i) < -0.75 && normal.getZ(i) > 0.6);
    const depth = -(letters.getX(i) + 4643.6) * 0.7796 + (letters.getZ(i) + 2438.95) * 0.6263;
    assert.ok(depth > 0.85 && depth < 1.05);
  }
});

test('Chuo-dori shops face each other without overlapping generic neon', () => {
  for (const [id, build, outward] of [
    [ARCADE_HOST_ID, buildAkibaArcade, 1],
    [ELECTRONICS_HOST_ID, buildAkibaElectronics, -1],
  ] as const) {
    checkDetail(build());
    assert.ok(!neonSites.some((site) => site.building === id));
    const signs = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(signs);
    signs.computeVertexNormals();
    const { position, uv, normal } = signs.attributes;
    assert.equal(position.count, 12);
    for (let i = 0; i < position.count; i += 4) {
      assert.ok(normal.getX(i) * outward > 0.99);
      assert.ok(uv.getX(i) < uv.getX(i + 2));
      assert.ok(uv.getY(i) > 0 && uv.getY(i) < uv.getY(i + 1));
      assert.ok(uv.getY(i + 1) < 1);
    }
  }
});

test('Facades and lettering leave the flat animated screens visible', () => {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const [id, build, at, count, halfWidth, bottom, top, depth] of [
    [MAGNET_ID, buildMagnetDetails, magnetPoint, 5, 4.32, 19, 23.8, 0],
    [EKIMAE_ID, buildEkimaeDetails, ekimaePoint, 4, 10.8, 32.9, 49.22, 0],
    [UDX_ID, buildUdxPodium, udxSouth, 2, 5.95, 11.8, 18.71, UDX_SCREEN.depth],
  ] as const) {
    const details = build();
    checkDetail(details);
    const lettering = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(lettering);
    assert.equal(lettering.attributes.position.count, count * 4);
    assert.ok(lettering.attributes.uv.array.every((t) => t > 0 && t < 1));
    const meshes = [details, lettering].map((g) => new THREE.Mesh(g, material));
    for (const x of [-halfWidth + 0.02, 0, halfWidth - 0.02]) {
      for (const y of [bottom + 0.02, (bottom + top) / 2, top - 0.02]) {
        const origin = new THREE.Vector3(...at(x, y, depth + 3));
        const direction = new THREE.Vector3(...at(x, y, depth)).sub(origin).normalize();
        const ray = new THREE.Raycaster(origin, direction, 0, 3.001);
        assert.equal(ray.intersectObjects(meshes).length, 0, `${id} blocks screen at ${x}, ${y}`);
      }
    }
  }
});

test('Shinjuku trim clears each video segment and curved lettering has continuous UVs', () => {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const [id, build, front, width, bottom, top] of [
    [CROSS_ID, buildCrossDetails, cross, 18.96, 13.65, 21.81],
    [YUNIKA_ID, buildYunikaDetails, yunika, 3 * 13.12, 21, 28.36],
  ] as const) {
    const detail = build();
    checkDetail(detail);
    const lettering = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(lettering);
    const meshes = [detail, lettering].map((g) => new THREE.Mesh(g, material));
    const inset = (front.length - width) / 2;
    front.spans(inset, front.length - inset, (l, r) => {
      for (const s of [l + 0.01, (l + r) / 2, r - 0.01]) {
        for (const y of [bottom + 0.01, (bottom + top) / 2, top - 0.01]) {
          const origin = new THREE.Vector3(...front.at(s, y, 2));
          const dir = new THREE.Vector3(...front.at(s, y, 0)).sub(origin);
          const ray = new THREE.Raycaster(origin, dir.clone().normalize(), 0, dir.length() + 0.001);
          assert.equal(ray.intersectObjects(meshes).length, 0, `${id} covers screen at ${s}, ${y}`);
        }
      }
    });
    const { position, uv } = lettering.attributes;
    let joins = 0;
    for (let i = 0; i < position.count; i += 4) {
      assert.ok(uv.getX(i) < uv.getX(i + 2));
      if (i === 0 || position.getY(i) !== position.getY(i - 2)) continue;
      const previous = new THREE.Vector3().fromBufferAttribute(position, i - 2);
      if (previous.distanceTo(new THREE.Vector3().fromBufferAttribute(position, i)) > 0.001)
        continue;
      assert.equal(uv.getX(i), uv.getX(i - 2));
      joins++;
    }
    if (id === YUNIKA_ID) assert.ok(joins >= 13);
  }
});

test('SHIBUYA109 wraps the surveyed drum and keeps the raised logo facing the crossing', () => {
  const drum = build109Cylinder();
  const position = checkDetail(drum);
  checkDetail(build109Wings());
  assert.ok(!neonSites.some((site) => site.building === SHIBUYA109_ID));
  const signs = buildShopSigns(new Map([[`gml:${SHIBUYA109_ID}`, {}]]));
  assert.ok(signs);
  assert.equal(signs.attributes.position.count, 8);
  const center = new THREE.Vector3(...towerPoint(0, 38, -RADIUS));
  const shell = new THREE.Mesh(drum, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  // Sample the original 15 vertices and the intervening chords above the wings.
  for (let i = 0; i < 30; i++) {
    const angle = (i * Math.PI) / 15;
    const ray = new THREE.Raycaster(center, new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
    const hits = ray.intersectObject(shell);
    assert.ok(
      hits.some((hit) => hit.distance > 5.81 && hit.distance < 6.1),
      `missing shell at ${angle}`,
    );
  }
  let letters = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - center.x,
      z = position.getZ(i) - center.z;
    const y = position.getY(i);
    if (y > 43 && y < 49 && Math.hypot(x, z) > RADIUS + 0.4) {
      assert.ok(x > 4 && Math.abs(z) < 4.5);
      letters++;
    }
  }
  assert.ok(letters > 100);
});

test('Shinjuku Toho has a terrace sculpture above the south parapet and two street fronts', () => {
  const geometry = buildTohoDetails();
  const position = checkDetail(geometry);
  const shell = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const [ox, , oz] = tohoPoint(0, 0, 0);
  const [ex, , ez] = tohoPoint(1, 0, 0);
  let crest = 0;
  const floors = new Set<number>();
  let terrace = false;
  let wingTop = 0;
  for (let i = 0; i < position.count; i++) {
    const dx = position.getX(i) - ox,
      dz = position.getZ(i) - oz;
    const x = dx * (ex - ox) + dz * (ez - oz),
      d = dz * (ex - ox) - dx * (ez - oz);
    const y = position.getY(i);
    assert.ok(x > -4.6 && x < 49 && d > -80 && d < 2.5, 'detail outside the podium');
    if (x > 22 && x < 30 && d > -9 && d < 1) crest = Math.max(crest, y);
    if (d < -30 && d > -65 && y > 55 && x > 31 && x < 35) floors.add(Math.floor(y / 4));
    if (d < -22 && d > -56 && x > 24 && x < 26) wingTop = Math.max(wingTop, y);
    if (d < -3 && d > -16 && x > 15 && x < 19 && y > 44 && y < 45) terrace = true;
  }
  assert.ok(crest > 51 && crest < 55, `terrace crest at ${crest}m`);
  assert.ok(floors.size >= 17, 'guest rooms cover the west elevation');
  assert.ok(
    Math.abs(wingTop - 122) < 0.5,
    'the projecting west wing stops beneath the upper floors',
  );
  assert.ok(terrace, 'paving and trim sit above the exposed roof deck');
  const signs = buildShopSigns(new Map([[`gml:${TOHO_GML_ID}`, {}]]));
  assert.ok(signs);
  signs.computeVertexNormals();
  const { normal, uv } = signs.attributes;
  assert.ok(uv.array.every((v) => v > 0 && v < 1));
  let south = 0,
    west = 0;
  for (let i = 0; i < normal.count; i += 4) {
    const outward = new THREE.Vector3().fromBufferAttribute(normal, i);
    const center = new THREE.Vector3()
      .fromBufferAttribute(signs.attributes.position, i)
      .lerp(new THREE.Vector3().fromBufferAttribute(signs.attributes.position, i + 3), 0.5);
    const sightline = new THREE.Raycaster(center, outward, 0.001, 2);
    assert.equal(sightline.intersectObject(shell).length, 0, `occluded cinema sign ${i / 4}`);
    if (normal.getZ(i) > 0.8) south++;
    if (normal.getX(i) < -0.9) west++;
  }
  assert.equal(south, 6);
  assert.equal(west, 2);
});

test('Central Road signs follow both corner walls and the projecting sign reads both ways', () => {
  for (const [id, build, front, maxHeight] of [
    [CENTRAL_EAST_ID, buildCentralEast, east, 43.7],
    [CENTRAL_WEST_ID, buildCentralWest, west, 33.8],
  ] as const) {
    assert.ok(!neonSites.some((site) => site.building === id));
    const pos = checkDetail(build());
    for (let i = 0; i < pos.count; i++)
      assert.ok(pos.getY(i) <= maxHeight, `${id} exceeds roof at ${pos.getY(i)}`);
    const signs = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(signs);
    signs.computeVertexNormals();
    const { position, uv, normal } = signs.attributes;
    assert.ok(uv.array.every((v) => v > 0 && v < 1));
    if (front === west) {
      assert.equal(position.count, 32);
      const a = new THREE.Vector3().fromBufferAttribute(normal, 24);
      const b = new THREE.Vector3().fromBufferAttribute(normal, 28);
      assert.ok(a.z > 0.9 && a.dot(b) < -0.999);
    } else {
      // One roof print spans the two long walls and all three short corner facets.
      assert.ok(normal.getX(0) < -0.9 && normal.getZ(16) > 0.9);
      for (let i = 4; i <= 16; i += 4) {
        assert.equal(uv.getX(i - 2), uv.getX(i));
        assert.equal(position.getX(i - 2), position.getX(i));
        assert.equal(position.getZ(i - 2), position.getZ(i));
      }
    }
  }
});

test('Sumitomo Akihabara lobby columns reach the pavement on all four sides', () => {
  const { position } = buildAkibaSumitomoDetails().attributes;
  const feet = new THREE.Box3();
  for (let i = 0; i < position.count; i += 4) {
    if (position.getY(i) > 0.05 || Math.abs(position.getY(i + 2) - 21.55) > 0.01) continue;
    feet.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i));
  }
  const span = feet.getSize(new THREE.Vector3());
  assert.ok(span.x > 24 && span.z > 58);
});

test('Akihabara office floors have mostly dark panes and varied room lighting', () => {
  for (const build of [
    buildDaibiruDetails,
    buildAkibaHulicDetails,
    buildAkibaSumitomoDetails,
    buildUdxTower,
  ]) {
    const { position, aNight } = build().attributes;
    let panes = 0;
    let dark = 0;
    const warm = new Set<number>();
    const cool = new Set<number>();
    // Sample full-height window quads between the retail floors and crown.
    for (let i = 0; i < position.count; i += 4) {
      const bottom = position.getY(i);
      const height = position.getY(i + 2) - bottom;
      if (bottom < 32 || bottom > 94 || height < 2 || height > 4) continue;
      panes++;
      const red = aNight.getX(i);
      const blue = aNight.getZ(i);
      if (Math.max(red, blue) < 0.02) dark++;
      else (red > blue ? warm : cool).add(Math.round(aNight.getY(i) * 100));
    }
    assert.ok(dark > panes * 0.5 && dark < panes * 0.85, build.name);
    assert.ok(warm.size >= 4 && cool.size >= 4, build.name);
  }
});

test('Akihabara towers stay on their blocks and follow the stepped roof heights', () => {
  // The host shader removes survey ground elevation before rendering.
  for (const [build, x0, x1, z0, z1, crown, limit] of [
    [buildDaibiruDetails, 1794, 1852, -3050, -2983, 135, 149],
    [buildAkibaHulicDetails, 1967, 2015, -3178, -3077, 126, 149],
    [buildAkibaSumitomoDetails, 2039, 2076, -3151, -3082, 103, 116],
  ] as const) {
    const geometry = build();
    checkDetail(geometry);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    assert.ok(
      box && box.min.x > x0 && box.max.x < x1 && box.min.z > z0 && box.max.z < z1,
      build.name,
    );
    assert.ok(
      box.min.y >= 0 && box.min.y < 10 && box.max.y >= crown && box.max.y < limit,
      build.name,
    );
    assert.ok(box.max.z - box.min.z > z1 - z0 - 10, build.name);
  }
});

test('Akihabara roof cladding projects past the surveyed west walls', () => {
  for (const [build, y, x, z, slope] of [
    [buildDaibiruDetails, 147, 1798.66, -3013.88, -2.98 / 33.77],
    [buildAkibaSumitomoDetails, 111, 2041.81, -3087.59, -5.38 / 60.29],
  ] as const) {
    const pos = build().attributes.position;
    let exposed = 0;
    for (let i = 0; i < pos.count; i++) {
      const wallX = x + (pos.getZ(i) - z) * slope;
      if (pos.getY(i) > y && pos.getX(i) < wallX - 0.2) exposed++;
    }
    assert.ok(exposed > 10, build.name);
  }
});

test('UDX office facade spans the long block and clears the station podium', () => {
  const pos = checkDetail(buildUdxTower());
  const bounds = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  assert.ok(bounds.min.y >= 23.5 && bounds.max.y > 104 && bounds.max.y < 107);
  assert.ok(bounds.min.z < -3218 && bounds.max.z > -3082);
});

test('Ginza details stay on their individual blocks and reach the upper landmarks', () => {
  for (const [build, x0, x1, z0, z1, roof] of [
    [buildGinzaSixDetails, 1020, 1165, 199, 339, 56],
    [buildWakoDetails, 1156, 1204, 15, 60, 38],
    [buildGinzaPlaceDetails, 1157, 1204, 110, 148, 54],
    [buildMitsukoshiDetails, 1204, 1311, 28, 153, 29],
    [buildMatsuyaDetails, 1269, 1385, -96, 32, 28],
  ] as const) {
    const geometry = build();
    checkDetail(geometry);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    assert.ok(
      box && box.min.x > x0 && box.max.x < x1 && box.min.z > z0 && box.max.z < z1,
      build.name,
    );
    assert.ok(box.min.y >= 0 && box.min.y < 10 && box.max.y >= roof, build.name);
    assert.ok(
      geometry.attributes.aNight.array.some((v) => v > 0.2),
      build.name,
    );
  }
});

test('Chuo-dori lettering faces northwest and follows the host tile', () => {
  for (const [id, panels] of [
    [GINZA_SIX_ID, 1],
    [MITSUKOSHI_ID, 2],
    [MATSUYA_ID, 1],
  ] as const) {
    const signs = buildShopSigns(new Map([[`gml:${id}`, {}]]));
    assert.ok(signs);
    signs.computeVertexNormals();
    const { normal, uv } = signs.attributes;
    assert.equal(normal.count, panels * 4);
    assert.ok(uv.array.every((v) => v > 0 && v < 1));
    for (let i = 0; i < normal.count; i++) {
      assert.ok(normal.getX(i) < -0.7 && normal.getZ(i) < -0.6);
    }
  }
  assert.equal(
    buildShopSigns(
      new Map([
        [`gml:${WAKO_ID}`, {}],
        [`gml:${GINZA_PLACE_ID}`, {}],
      ]),
    ),
    null,
  );
});

test('GINZA SIX trees sit inside the roof edge and clear the recessed plant rooms', () => {
  const { position } = buildGinzaSixDetails().attributes;
  let crowns = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < 58) continue;
    const dx = position.getX(i) - 1098.06;
    const dz = position.getZ(i) - 202.72;
    const inward = (dx * 86.5 + dz * 74.36) / Math.hypot(86.5, 74.36);
    assert.ok(inward > 2 && inward < 13);
    crowns++;
  }
  assert.ok(crowns > 0);
});

test('Yodobashi prints follow the station curve and clear their light boxes', () => {
  const detail = buildYodobashiDetails();
  checkDetail(detail);
  const signs = buildShopSigns(new Map([[`gml:${YODOBASHI_ID}`, {}]]));
  assert.ok(signs);
  const { uv, position } = signs.attributes;
  assert.ok(uv.array.every((u) => u > 0 && u < 1));
  const wall = new THREE.Mesh(detail, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  let vertex = 0;
  for (const { front, l, r, b, t, d } of yodoSigns) {
    front.spans(l, r, (a, end) => {
      const corner = new THREE.Vector3().fromBufferAttribute(position, vertex);
      assert.ok(corner.distanceTo(new THREE.Vector3(...front.at(a, b, d))) < 0.001);
      assert.ok(uv.getX(vertex) < uv.getX(vertex + 2));
      if (a > l) assert.equal(uv.getX(vertex - 2), uv.getX(vertex));
      const s = (a + end) / 2;
      const y = (b + t) / 2;
      const from = new THREE.Vector3(...front.at(s, y, d + 0.4));
      const dir = new THREE.Vector3(...front.at(s, y, d)).sub(from);
      const ray = new THREE.Raycaster(from, dir.clone().normalize(), 0, dir.length() + 0.001);
      assert.equal(ray.intersectObject(wall).length, 0, `blocked print at ${s}, ${y}`);
      vertex += 4;
    });
  }
  assert.equal(position.count, vertex);
});
