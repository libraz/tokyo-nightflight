import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { BeaconBatch } from '../src/beacon-batch.ts';

function setup() {
  const time = { value: 4.4 };
  const intensity = { value: 1 };
  const material = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position, 1.0); gl_PointSize = 1.0; }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const batch = new BeaconBatch(material, time, intensity);
  const camera = new THREE.PerspectiveCamera(90, 1, 1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const projectionView = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projectionView);
  return { batch, time, intensity, frustum };
}

function source(positions: number[], phases: number[]): [Float32Array, Float32Array] {
  return [new Float32Array(positions), new Float32Array(phases)];
}

test('only tile-visibility events add lights, and reflection hiding is respected', () => {
  const { batch, frustum } = setup();
  const west = new THREE.Group();
  const east = new THREE.Group();
  batch.set(west, ...source([-2, 0, 0], [0]));
  batch.set(east, ...source([2, 0, 0], [-0.25]));

  assert.equal(batch.points.intersectsFrustum(frustum), false);
  assert.equal(batch.points.geometry.drawRange.count, 0);

  batch.setVisible(west, true);
  batch.setVisible(east, true);
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 2);
  assert.deepEqual(
    Array.from(batch.points.geometry.getAttribute('position').array.slice(0, 6)),
    [-2, 0, 0, 2, 0, 0],
  );
  assert.deepEqual(
    Array.from(batch.points.geometry.getAttribute('aPhase').array.slice(0, 2)),
    [0, -0.25],
  );

  const positions = batch.points.geometry.getAttribute('position');
  assert.ok(positions instanceof THREE.BufferAttribute);
  const version = positions.version;
  batch.setVisible(east, false);
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 1);
  assert.deepEqual(
    Array.from(batch.points.geometry.getAttribute('position').array.slice(0, 3)),
    [-2, 0, 0],
  );

  assert.equal(positions.version, version, 'shrinking the tail should only change the draw range');
  east.visible = false;
  batch.setVisible(east, true);
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 1);
  assert.deepEqual(
    Array.from(batch.points.geometry.getAttribute('position').array.slice(0, 3)),
    [-2, 0, 0],
  );
  east.visible = true;
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 2);

  west.visible = false;
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 1);
  assert.equal(positions.getX(0), 2);
  assert.equal(batch.points.geometry.getAttribute('aPhase').getX(0), -0.25);
});

test('tile spheres, flashing phases and daylight each cull before upload', () => {
  const { batch, frustum, time, intensity } = setup();
  const near = new THREE.Group();
  const far = new THREE.Group();
  batch.set(near, ...source([0, 0, 0], [0]));
  batch.set(far, ...source([1000, 0, 0], [0]));
  batch.setVisible(near, true);
  batch.setVisible(far, true);

  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 1);

  time.value = 5.2;
  assert.equal(batch.points.intersectsFrustum(frustum), false);
  assert.equal(batch.points.geometry.drawRange.count, 0);

  time.value = 4.4;
  intensity.value = 0;
  assert.equal(batch.points.intersectsFrustum(frustum), false);
  assert.equal(batch.points.geometry.drawRange.count, 0);

  intensity.value = 1;
  batch.remove(near);
  assert.equal(batch.points.intersectsFrustum(frustum), false);
  assert.equal(batch.points.geometry.drawRange.count, 0);
});

test('buffers grow geometrically, update only written ranges and skip identical selections', () => {
  const { batch, frustum } = setup();
  const scene = new THREE.Group();
  const count = 300;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count).fill(-1);
  batch.set(scene, positions, phases);
  batch.setVisible(scene, true);

  const oldGeometry = batch.points.geometry;
  let oldDisposed = false;
  oldGeometry.addEventListener('dispose', () => {
    oldDisposed = true;
  });

  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.notEqual(batch.points.geometry, oldGeometry);
  assert.ok(oldDisposed);
  assert.equal(batch.points.geometry.drawRange.count, count);
  assert.deepEqual(
    (batch.points.geometry.getAttribute('position') as THREE.BufferAttribute).updateRanges,
    [{ start: 0, count: count * 3 }],
  );
  assert.deepEqual(
    (batch.points.geometry.getAttribute('aPhase') as THREE.BufferAttribute).updateRanges,
    [{ start: 0, count }],
  );

  const positionsAttribute = batch.points.geometry.getAttribute(
    'position',
  ) as THREE.BufferAttribute;
  const phasesAttribute = batch.points.geometry.getAttribute('aPhase') as THREE.BufferAttribute;
  const positionVersion = positionsAttribute.version;
  const phaseVersion = phasesAttribute.version;
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(positionsAttribute.version, positionVersion);
  assert.equal(phasesAttribute.version, phaseVersion);

  batch.remove(scene);
  assert.equal(batch.points.intersectsFrustum(frustum), false);
  assert.equal(batch.points.geometry.drawRange.count, 0);
});

test('same-count source swaps upload only the changed suffix and merge pending ranges', () => {
  const { batch, frustum } = setup();
  const west = new THREE.Group();
  const east = new THREE.Group();
  const replacement = new THREE.Group();
  batch.set(west, ...source([-2, 0, 0], [0]));
  batch.set(east, ...source([2, 0, 0], [-0.25]));
  batch.setVisible(west, true);
  batch.setVisible(east, true);
  assert.equal(batch.points.intersectsFrustum(frustum), true);

  const positions = batch.points.geometry.getAttribute('position') as THREE.BufferAttribute;
  const phases = batch.points.geometry.getAttribute('aPhase') as THREE.BufferAttribute;
  positions.clearUpdateRanges();
  phases.clearUpdateRanges();
  east.visible = false;
  batch.set(replacement, ...source([0, 1, 0], [0.25]));
  batch.setVisible(replacement, true);

  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.equal(batch.points.geometry.drawRange.count, 2, 'the source swap keeps the draw count');
  assert.deepEqual(positions.updateRanges, [{ start: 3, count: 3 }]);
  assert.deepEqual(phases.updateRanges, [{ start: 1, count: 1 }]);
  assert.deepEqual(Array.from(positions.array.slice(0, 6)), [-2, 0, 0, 0, 1, 0]);

  west.visible = false;
  assert.equal(batch.points.intersectsFrustum(frustum), true);
  assert.deepEqual(
    positions.updateRanges,
    [{ start: 0, count: 6 }],
    'a new write keeps the earlier unconsumed suffix upload',
  );
  assert.deepEqual(phases.updateRanges, [{ start: 0, count: 2 }]);
});

test('growth after a partial selection change rewrites the full selected batch', () => {
  const { batch, frustum } = setup();
  const first = new THREE.Group();
  const second = new THREE.Group();
  const firstPositions = new Float32Array(250 * 3);
  const firstPhases = new Float32Array(250).fill(-1);
  batch.set(first, firstPositions, firstPhases);
  batch.setVisible(first, true);
  assert.equal(batch.points.intersectsFrustum(frustum), true);

  const oldGeometry = batch.points.geometry;
  const secondPositions = new Float32Array(10 * 3).fill(1);
  const secondPhases = new Float32Array(10).fill(-1);
  batch.set(second, secondPositions, secondPhases);
  batch.setVisible(second, true);
  assert.equal(batch.points.intersectsFrustum(frustum), true);

  assert.notEqual(batch.points.geometry, oldGeometry);
  assert.equal(batch.points.geometry.drawRange.count, 260);
  assert.deepEqual(
    (batch.points.geometry.getAttribute('position') as THREE.BufferAttribute).updateRanges,
    [{ start: 0, count: 260 * 3 }],
  );
  assert.deepEqual(
    (batch.points.geometry.getAttribute('aPhase') as THREE.BufferAttribute).updateRanges,
    [{ start: 0, count: 260 }],
  );
});

test('invalid source lengths are rejected', () => {
  const { batch } = setup();
  assert.throws(
    () => batch.set(new THREE.Group(), new Float32Array(4), new Float32Array(1)),
    /counts must match/,
  );
});
