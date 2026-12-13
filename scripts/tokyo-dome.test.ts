import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  createDomeGeometry,
  DOME_BLUE_BAND,
  DOME_ENTRANCE,
  DOME_FASCIA,
  DOME_GLAZING,
  DOME_MEMBRANE,
  DOME_STRUCTURE,
  DOME_TRIM,
} from '../src/tokyo-dome-geometry.ts';

test('Tokyo Dome geometry has a full footprint and the surveyed crown height', () => {
  const geometry = createDomeGeometry();
  const bounds =
    geometry.boundingBox ??
    new THREE.Box3().setFromBufferAttribute(
      geometry.getAttribute('position') as THREE.BufferAttribute,
    );
  const size = bounds.getSize(new THREE.Vector3());

  assert.ok(size.x > 205 && size.x < 230);
  assert.ok(size.z > 205 && size.z < 230);
  assert.ok(bounds.min.y >= -0.01);
  assert.ok(Math.abs(bounds.max.y - 56.19) < 0.01);
  assert.ok(geometry.index && geometry.index.count > 0 && geometry.index.count % 3 === 0);
});

test('all shell parts share finite indexed triangles and outward-facing normals', () => {
  const geometry = createDomeGeometry();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const part = geometry.getAttribute('aPart') as THREE.BufferAttribute;
  const index = geometry.index;
  assert.ok(index);
  assert.ok(uv && part);
  const foundParts = new Set<number>();

  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const ids: [number, number, number] = [
      index.getX(triangle),
      index.getX(triangle + 1),
      index.getX(triangle + 2),
    ];
    const type = part.getX(ids[0]);
    foundParts.add(type);
    assert.equal(part.getX(ids[1]), type);
    assert.equal(part.getX(ids[2]), type);

    const a = new THREE.Vector3().fromBufferAttribute(position, ids[0]);
    const b = new THREE.Vector3().fromBufferAttribute(position, ids[1]);
    const c = new THREE.Vector3().fromBufferAttribute(position, ids[2]);
    const face = b.sub(a).cross(c.sub(a));
    assert.ok(face.lengthSq() > 1e-8, `part ${type} contains a degenerate triangle`);
    if (type === DOME_MEMBRANE) assert.ok(face.y > 0, 'canopy faces upward');
  }

  assert.deepEqual(
    [...foundParts].sort((a, b) => a - b),
    [
      DOME_MEMBRANE,
      DOME_STRUCTURE,
      DOME_GLAZING,
      DOME_FASCIA,
      DOME_BLUE_BAND,
      DOME_ENTRANCE,
      DOME_TRIM,
    ],
  );
  for (let i = 0; i < position.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    assert.ok(Number.isFinite(n.x + n.y + n.z));
    assert.ok(Math.abs(n.length() - 1) < 1e-4);
  }
  geometry.dispose();
});

test('facade UVs mark the rear seam and preserve local fascia and canopy ranges', () => {
  const geometry = createDomeGeometry();
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const part = geometry.getAttribute('aPart') as THREE.BufferAttribute;
  const perimeter: number[] = [];
  const fascia: number[] = [];
  const roof: number[] = [];
  const blue: { x: number; y: number; z: number; v: number }[] = [];
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    perimeter.push(u);
    if (part.getX(i) === DOME_FASCIA) fascia.push(v);
    if (part.getX(i) === DOME_MEMBRANE) roof.push(v);
    if (part.getX(i) === DOME_BLUE_BAND) {
      blue.push({
        x: position.getX(i),
        y: position.getY(i),
        z: position.getZ(i),
        v,
      });
    }
  }

  assert.ok(Math.min(...perimeter) < -250);
  assert.ok(Math.max(...perimeter) > 250);
  assert.ok(
    perimeter.some((u) => Math.abs(u) < 2),
    'UV zero is near the entrance',
  );
  assert.equal(Math.min(...fascia), 0);
  assert.equal(Math.max(...fascia), 4.5);
  assert.equal(Math.min(...roof), 0);
  assert.equal(Math.max(...roof), 1);
  assert.ok(Math.min(...blue.map(({ v }) => v)) > 20);
  assert.ok(Math.max(...blue.map(({ v }) => v)) < 50);
  const meanX = blue.reduce((sum, point) => sum + point.x * 0.63 + point.z * 0.78, 0) / blue.length;
  const meanY = blue.reduce((sum, point) => sum + point.y, 0) / blue.length;
  const covariance = blue.reduce(
    (sum, point) => sum + (point.x * 0.63 + point.z * 0.78 - meanX) * (point.y - meanY),
    0,
  );
  const variance = blue.reduce(
    (sum, point) => sum + (point.x * 0.63 + point.z * 0.78 - meanX) ** 2,
    0,
  );
  assert.ok(
    covariance / variance > 0.08 && covariance / variance < 0.11,
    'eave rises 1:10 toward the entrance',
  );
  geometry.dispose();
});

test('seven projecting gate canopies face up and shelter two posts each', () => {
  const geometry = createDomeGeometry();
  const mesh = new THREE.Mesh(geometry);
  const { position, uv, aPart } = geometry.attributes;
  const posts = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    if (aPart.getX(i) !== DOME_TRIM || position.getY(i) !== 0) continue;
    const u = uv.getX(i);
    if (posts.has(u)) continue;
    posts.add(u);
    // The canopy must cover the outer face of each post beyond the continuous eave.
    const origin = new THREE.Vector3().fromBufferAttribute(position, i);
    origin.y = 9;
    const hit = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
    assert.ok(hit?.face && hit.face.normal.y > 0.95);
    assert.equal(aPart.getX(hit.face.a), DOME_TRIM);
    assert.ok(hit.point.y > 6.4 && hit.point.y < 7);
  }
  assert.equal(posts.size, 14);
  for (let gate = -3; gate <= 3; gate++) {
    const offsets = [...posts].map((u) => u - gate * 32.8).filter((d) => Math.abs(d) < 6);
    assert.ok(offsets.some((d) => d < -4) && offsets.some((d) => d > 4));
  }
  geometry.dispose();
});
