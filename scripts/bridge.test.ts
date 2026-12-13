import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildBridgeTruss } from '../src/bridge.ts';
import { createUniforms } from '../src/environment.ts';
import { lowerDeckHeight, upperDeckHeight } from '../src/ground/roads.ts';

test('Rainbow Bridge truss has gussets and warm marker lamps on both sides', () => {
  const mesh = buildBridgeTruss(createUniforms(), upperDeckHeight, lowerDeckHeight);
  const kinds = mesh.geometry.getAttribute('aPart') as THREE.InstancedBufferAttribute;
  const origin = new THREE.Vector2(1009, 3930);
  const spanAxis = new THREE.Vector2(0.9325, 0.3612);
  const sideAxis = new THREE.Vector2(-0.3612, 0.9325);
  const gussets = new Map<string, number>();
  const nodeSpans = new Map<number, Set<number>>();
  const lamps: Array<{ span: number; side: number; y: number }> = [];
  const point = new THREE.Vector3();

  const litPosts: number[] = [];
  assert.equal(kinds.count, mesh.count);
  for (let i = 0; i < mesh.count; i++) {
    const matrix = new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, i * 16);
    assert.ok(matrix.elements.every(Number.isFinite), `instance ${i} has a finite transform`);
    const kind = kinds.getX(i);
    if (kinds.getY(i) > 0) litPosts.push(kinds.getY(i));
    if (kind !== 2 && kind !== 3) continue;
    const halfDepth = new THREE.Vector3().setFromMatrixColumn(matrix, 2).length() / 2;
    point.setFromMatrixPosition(matrix);
    const relative = new THREE.Vector2(point.x - origin.x, point.z - origin.y);
    const span = relative.dot(spanAxis) / spanAxis.lengthSq();
    const side = relative.dot(sideAxis) / sideAxis.lengthSq();
    assert.ok(Math.abs(span) <= 350.01);
    assert.ok(Math.abs(side) > 12.3, 'detail is outside the truss');
    assert.ok(Math.abs(side) - halfDepth < 12.33, 'detail reaches the underlying steel');
    if (kind === 2) {
      lamps.push({ span, side, y: point.y });
    } else {
      const upper = Math.abs(point.y - (upperDeckHeight(span) - 1.4)) < 1e-3;
      const lower = Math.abs(point.y - (lowerDeckHeight(span) - 0.5)) < 1e-3;
      assert.ok(upper || lower, `gusset ${i} joins an upper or lower chord`);
      const key = `${side > 0 ? 'positive' : 'negative'}-${upper ? 'upper' : 'lower'}`;
      gussets.set(key, (gussets.get(key) ?? 0) + 1);
      const nodeKey = Math.round(span * 100);
      const nodeSides = nodeSpans.get(nodeKey) ?? new Set<number>();
      nodeSides.add(Math.sign(side));
      nodeSpans.set(nodeKey, nodeSides);
    }
  }

  assert.deepEqual([...gussets.entries()].sort(), [
    ['negative-lower', 61],
    ['negative-upper', 61],
    ['positive-lower', 61],
    ['positive-upper', 61],
  ]);
  assert.equal(nodeSpans.size, 61);
  for (let i = 0; i <= 60; i++) {
    const span = -350 + (700 * i) / 60;
    assert.deepEqual([...(nodeSpans.get(Math.round(span * 100)) ?? [])].sort(), [-1, 1]);
  }
  assert.equal(lamps.length, 62);
  assert.deepEqual(
    litPosts,
    lamps.map((lamp) => lamp.y),
  );
  for (const side of [-1, 1]) {
    const sideLamps = lamps
      .filter((lamp) => Math.sign(lamp.side) === side)
      .sort((a, b) => a.span - b.span);
    assert.equal(sideLamps.length, 31);
    for (let i = 0; i < sideLamps.length; i++) {
      const lamp = sideLamps[i];
      assert.ok(Math.abs(lamp.y - (lowerDeckHeight(lamp.span) - 0.5 + 4.5)) < 1e-3);
      if (i > 0) assert.ok(Math.abs(lamp.span - sideLamps[i - 1].span - 700 / 30) < 1e-3);
    }
  }
});
