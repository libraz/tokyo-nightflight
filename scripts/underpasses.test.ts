import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SharedUniforms } from '../src/environment.ts';
import { buildUnderpassLights } from '../src/ground/underpasses.ts';

const uniforms = {} as SharedUniforms;
const street = { cls: 1, path: { xs: [-120, 120], ys: [0.3, 0.3], zs: [0, 0], along: [0, 240] } };
function track(x: number, y: number) {
  return { cls: 4, path: { xs: [x, x], ys: [y, y], zs: [-120, 120], along: [0, 240] } };
}
test('ordinary level crossings, parallel routes and road overpasses have no ceiling lamps', () => {
  assert.equal(
    buildUnderpassLights(
      [street, track(0, 0.3), track(10, 3), { cls: 4, path: { ...street.path, ys: [7, 7] } }],
      uniforms,
    ),
    undefined,
  );
  assert.equal(
    buildUnderpassLights(
      [{ ...street, path: { ...street.path, ys: [12, 12] } }, track(0, 6.8)],
      uniforms,
    ),
    undefined,
  );
});
test('multiple tracks share warm pools under the lowest soffit, even across cell boundaries', () => {
  const mesh = buildUnderpassLights(
    [street, track(0, 9.5), track(0, 6.8), track(4, 6.8), track(15, 6.8)],
    uniforms,
  );
  assert.ok(mesh);
  assert.equal(mesh.geometry.index?.count, 48);
  const { position, aPool } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = aPool.getZ(i) ? 5.68 : 0.36;
    assert.ok(Math.abs(position.getY(i) - y) < 1e-4);
  }
  assert.equal(mesh.material.depthWrite, false);
  assert.equal(mesh.material.depthTest, true);
});

test('light on a descending approach stays above the surface at the landing', () => {
  const ramp = {
    cls: 2,
    path: { xs: [-20, 0, 50], ys: [1.9, 0.3, 0.3], zs: [0, 0, 0], along: [0, 20, 70] },
  };
  const mesh = buildUnderpassLights([ramp, track(-1, 6.8)], uniforms);
  assert.ok(mesh);
  const { position } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++) assert.ok(position.getY(i) >= 0.359);
});
