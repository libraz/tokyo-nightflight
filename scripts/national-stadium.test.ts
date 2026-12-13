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

  // Sample the sheet beside the centre rib.
  const roof = castDown(mesh, 90, 1);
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

test('roof ribs follow radial seams and leave the central opening clear', () => {
  const geometry = stadiumGeometry();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const part = geometry.getAttribute('aPart') as THREE.BufferAttribute;
  const ribCenters = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    assert.ok(Number.isFinite(uv.getX(i) + uv.getY(i)));
    if (part.getX(i) !== Surface.Roof) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radius = Math.hypot(x, Math.max(0, Math.abs(z) - 34.8));
    if (radius < 57 || radius > 110) continue;
    const roofHeight = 46.6 + ((111 - radius) / 57.5) * 0.6;
    if (y - roofHeight > 0.1) ribCenters.add(Math.round(uv.getX(i) * 240));
  }
  assert.equal(ribCenters.size, 120);
  assert.ok([...ribCenters].every((station) => station % 2 === 0));
  assert.ok(geometry.boundingBox && geometry.boundingBox.max.y < 48);
  const mesh = new THREE.Mesh(geometry);
  for (const [x, z] of [
    [90, 0],
    [0, 124.8],
  ]) {
    const hit = castDown(mesh, x, z);
    assert.ok(hit?.face && hit.face.normal.y > 0);
    assert.ok(hit.point.y > 46.95, 'the ridge projects above both straight and curved sections');
  }
  geometry.dispose();
});

test('the inner roof edge has a raised coping above the roof surface', () => {
  const geometry = stadiumGeometry();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const part = geometry.getAttribute('aPart') as THREE.BufferAttribute;
  let copingVertices = 0;
  for (let i = 0; i < position.count; i++) {
    if (part.getX(i) !== Surface.Roof) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radius = Math.hypot(x, Math.max(0, Math.abs(z) - 34.8));
    if (radius > 53 && radius < 56 && y > 47.4) copingVertices++;
  }
  assert.ok(copingVertices > 400, 'raised coping encloses the roof opening');
  geometry.dispose();
});
