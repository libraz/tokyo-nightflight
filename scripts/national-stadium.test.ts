import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Surface, stadiumGeometry } from '../src/national-stadium-geometry.ts';

function castDown(mesh: THREE.Mesh, x: number, z: number, y = 100) {
  return new THREE.Raycaster(
    new THREE.Vector3(x, y, z),
    new THREE.Vector3(0, -1, 0),
  ).intersectObject(mesh)[0];
}

test('stadium shell follows the measured footprint and height', () => {
  const geometry = stadiumGeometry();
  const bounds =
    geometry.boundingBox ??
    new THREE.Box3().setFromBufferAttribute(
      geometry.getAttribute('position') as THREE.BufferAttribute,
    );
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(size.x > 260 && size.x < 270);
  assert.ok(size.z > 328 && size.z < 339);
  assert.ok(size.y > 46 && size.y < 48);
  geometry.dispose();
});

test('roof opening, field, seating and canopy are visible in the bowl', () => {
  const geometry = stadiumGeometry();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const field = castDown(mesh, 0, 0);
  assert.ok(field?.face);
  assert.equal(geometry.getAttribute('aPart').getX(field.face.a), Surface.Field);
  assert.ok(field.point.y < 2, 'the roof opening remains clear above the playing surface');

  const seats = castDown(mesh, 70, 0, 42);
  assert.ok(seats?.face);
  assert.equal(geometry.getAttribute('aPart').getX(seats.face.a), Surface.Seats);
  assert.ok(seats.point.y > 2 && seats.point.y < 30);

  const roof = castDown(mesh, 90, 0);
  assert.ok(roof?.face);
  assert.equal(geometry.getAttribute('aPart').getX(roof.face.a), Surface.Roof);
  assert.ok(roof.face.normal.y > 0.9, 'roof triangles face up');
  geometry.dispose();
});

test('each indexed surface has valid, nonzero triangles', () => {
  const geometry = stadiumGeometry();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const part = geometry.getAttribute('aPart') as THREE.BufferAttribute;
  const index = geometry.index;
  assert.ok(index && index.count > 0 && index.count % 3 === 0);
  const surfaces = new Set<number>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i);
    const ib = index.getX(i + 1);
    const ic = index.getX(i + 2);
    const surface = part.getX(ia);
    assert.equal(part.getX(ib), surface);
    assert.equal(part.getX(ic), surface);
    surfaces.add(surface);
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-8);
  }
  assert.ok(
    surfaces.has(Surface.Field) && surfaces.has(Surface.Seats) && surfaces.has(Surface.Roof),
  );
  geometry.dispose();
});
