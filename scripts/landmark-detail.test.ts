import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildCocoonDetails } from '../src/cocoon-tower.ts';
import { buildHikarieDetails } from '../src/hikarie.ts';
import { buildKabukichoDetails } from '../src/kabukicho-tower.ts';
import { buildShibuyaSkyDetails } from '../src/shibuya-sky.ts';
import { buildParkTowerDetails } from '../src/shinjuku-park-tower.ts';
import { buildSompoDetails } from '../src/sompo.ts';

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
