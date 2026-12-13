import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createUniforms } from '../src/environment.ts';
import { createTokyoTower } from '../src/tokyo-tower.ts';

test('Tokyo Tower observatories have outward sloped supports in one deck mesh', () => {
  const tower = createTokyoTower(createUniforms());
  const deckMeshes = tower.children.filter(
    (child): child is THREE.Mesh =>
      child instanceof THREE.Mesh && (child.material as THREE.ShaderMaterial).defines?.DECK === 1,
  );
  assert.equal(deckMeshes.length, 1, 'the deck details share one draw call');

  const position = deckMeshes[0].geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = deckMeshes[0].geometry.getAttribute('normal') as THREE.BufferAttribute;
  const slopedPanel = (minimumY: number, maximumY: number) => {
    for (let i = 0; i < position.count; i += 3) {
      const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
      const nx = (normal.getX(i) + normal.getX(i + 1) + normal.getX(i + 2)) / 3;
      const ny = (normal.getY(i) + normal.getY(i + 1) + normal.getY(i + 2)) / 3;
      const nz = (normal.getZ(i) + normal.getZ(i + 1) + normal.getZ(i + 2)) / 3;
      const radial =
        nx * (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) +
        nz * (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2));
      if (y >= minimumY && y <= maximumY && ny < -0.12 && ny > -0.92 && radial > 0) return true;
    }
    return false;
  };

  const closedUnderside = (height: number) => {
    for (let i = 0; i < position.count; i += 3) {
      const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
      const ny = (normal.getY(i) + normal.getY(i + 1) + normal.getY(i + 2)) / 3;
      if (Math.abs(y - height) < 1e-4 && ny < -0.99) return true;
    }
    return false;
  };

  assert.ok(slopedPanel(142.5, 145), 'the lower observatory pedestal slopes outward');
  assert.ok(slopedPanel(242.5, 245), 'the upper observatory pedestal slopes outward');
  assert.ok(closedUnderside(142.5), 'the lower pedestal has a closed underside');
  assert.ok(closedUnderside(242.5), 'the upper pedestal has a closed underside');
});
