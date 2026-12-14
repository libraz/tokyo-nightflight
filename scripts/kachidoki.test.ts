import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildKachidokiSpan } from '../src/kachidoki.ts';

function deckPoint(s: number, t: number): THREE.Vector3 {
  const alongX = (2083.46 - 2061.88) / Math.hypot(2083.46 - 2061.88, 1071.96 - 1087.87);
  const alongZ = (1071.96 - 1087.87) / Math.hypot(2083.46 - 2061.88, 1071.96 - 1087.87);
  const acrossX = -alongZ;
  const acrossZ = alongX;
  return new THREE.Vector3(
    2061.88 + alongX * t + acrossX * s,
    8,
    1087.87 + alongZ * t + acrossZ * s,
  );
}

test('reflects only the selected bridge feature, keeps its material data, and closes the cut', () => {
  const source = new THREE.BufferGeometry();
  const seam = deckPoint(0, -4);
  const innerA = deckPoint(-1, -4);
  const innerB = deckPoint(-1, 4);
  const otherA = deckPoint(-4, -3);
  const otherB = deckPoint(-4, 3);
  const otherC = deckPoint(-2, 0);
  const vertices = [seam, innerA, innerB, otherA, otherB, otherC];
  source.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      vertices.flatMap((point) => point.toArray()),
      3,
    ),
  );
  source.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      vertices.flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  source.setAttribute(
    'aInfo',
    new THREE.Float32BufferAttribute(
      vertices.flatMap((_, i) => [0, 8, i + 0.25, 12]),
      4,
    ),
  );
  source.setAttribute('_batchid', new THREE.Uint8BufferAttribute([7, 7, 7, 9, 9, 9], 1));
  // The first triangle has an upward-facing winding. The second is another feature.
  source.setIndex([0, 2, 1, 3, 4, 5]);

  const span = buildKachidokiSpan(
    source,
    new THREE.Matrix4(),
    source.getAttribute('_batchid') as THREE.BufferAttribute,
    7,
  );
  assert.ok(span);
  assert.equal(span.getAttribute('position').count, 3);
  assert.equal(span.getIndex()?.count, 3);
  assert.deepEqual(
    Array.from(span.getAttribute('aInfo').array),
    [0, 8, 0.25, 12, 0, 8, 2.25, 12, 0, 8, 1.25, 12],
  );

  const positions = span.getAttribute('position');
  const center = deckPoint(0, 0);
  const first = new THREE.Vector3().fromBufferAttribute(positions, 0);
  const alongX = (2083.46 - 2061.88) / Math.hypot(2083.46 - 2061.88, 1071.96 - 1087.87);
  const alongZ = (1071.96 - 1087.87) / Math.hypot(2083.46 - 2061.88, 1071.96 - 1087.87);
  const across = new THREE.Vector2(-alongZ, alongX);
  const firstSide = across.dot(new THREE.Vector2(first.x - center.x, first.z - center.z));
  assert.ok(Math.abs(firstSide + 0.08) < 1e-4, 'the reflected edge overlaps the source deck');

  const index = span.getIndex() as THREE.BufferAttribute;
  const a = new THREE.Vector3().fromBufferAttribute(positions, index.getX(0));
  const b = new THREE.Vector3().fromBufferAttribute(positions, index.getX(1));
  const c = new THREE.Vector3().fromBufferAttribute(positions, index.getX(2));
  const faceNormal = b.sub(a).cross(c.sub(a));
  const vertexNormal = new THREE.Vector3().fromBufferAttribute(span.getAttribute('normal'), 0);
  assert.ok(faceNormal.dot(vertexNormal) > 0, 'reflected winding agrees with its normals');
});

test('returns no supplemental geometry when the target feature is absent', () => {
  const source = new THREE.BufferGeometry();
  source.setAttribute('position', new THREE.Float32BufferAttribute([0, 8, 0, 1, 8, 0, 0, 8, 1], 3));
  source.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  source.setAttribute('aInfo', new THREE.Float32BufferAttribute(new Array(12).fill(0), 4));
  assert.equal(
    buildKachidokiSpan(
      source,
      new THREE.Matrix4(),
      new THREE.Uint8BufferAttribute([2, 2, 2], 1),
      7,
    ),
    undefined,
  );
});
