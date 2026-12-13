import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSumitomoDetails } from '../src/sumitomo.ts';

test('Sumitomo facade frames follow the surveyed triangular tower and floor grid', () => {
  const geometry = buildSumitomoDetails();
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const night = geometry.getAttribute('aNight');
  const index = geometry.getIndex();

  geometry.computeBoundingBox();
  assert.ok(index);
  assert.ok(geometry.boundingBox);
  assert.equal(position.count, color.count);
  assert.equal(position.count, night.count);
  assert.ok(index.count / 3 < 3000);
  assert.ok(index.count / 3 > 1000);
  assert.ok(geometry.boundingBox.min.y >= 28.1);
  assert.ok(geometry.boundingBox.max.y <= 200.6);

  for (let i = 0; i < position.count; i++) {
    assert.ok(Number.isFinite(position.getX(i)));
    assert.ok(Number.isFinite(position.getY(i)));
    assert.ok(Number.isFinite(position.getZ(i)));
    assert.ok(Number.isFinite(color.getX(i) + color.getY(i) + color.getZ(i)));
    assert.ok(Number.isFinite(night.getX(i) + night.getY(i) + night.getZ(i)));
  }

  // Each of the six facade faces receives one thin joint every 3.78 m.
  for (let floor = 199.4, count = 0; floor >= 28.2; floor -= 3.78, count++) {
    const bandEdge = floor - 0.055;
    let vertices = 0;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - bandEdge) < 0.001) vertices++;
    }
    assert.equal(vertices, 12, `floor ${count} at ${floor.toFixed(2)} m`);
  }

  // The last office joint remains beneath the separately modeled rooftop plant.
  let highestOfficeVertex = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y < 199.5) highestOfficeVertex = Math.max(highestOfficeVertex, y);
  }
  assert.ok(Math.abs(highestOfficeVertex - 199.455) < 0.001);
});
