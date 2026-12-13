import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildKeioDetails } from '../src/keio-plaza.ts';

test('Keio end landings and recessed glazing stay on their respective hotel grids', () => {
  const geometry = buildKeioDetails();
  const p = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const glass = [new Set<number>(), new Set<number>()];
  const landings = new Set<number>();
  assert.equal(p.count, geometry.getAttribute('aNight').count);
  assert.equal(p.count, geometry.getAttribute('color').count);
  assert.ok(geometry.index && geometry.index.count / 3 < 4000);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const x = p.getX(i) + 5230;
    const z = p.getZ(i) + 2015;
    const east = 0.981 * x - 0.196 * z + (y - 120) * 0.00075;
    const south = 0.196 * x + 0.981 * z + (y - 120) * 0.0005;
    assert.ok(Number.isFinite(east + south + y));
    assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 0.99);
    if (south < -41.9 && Math.abs(normal.getY(i)) > 0.999 && Math.abs(east - 1) < 0.005) {
      landings.add(Math.round(y * 100));
    }
    if (Math.abs(east - 23.08) > 0.005) continue;
    if (Math.abs(south - 48.2) < 0.005) glass[0].add(Math.round(y * 100));
    if (Math.abs(south - 86.9) < 0.005) glass[1].add(Math.round(y * 100));
  }
  const levels = new Set<number>();
  for (let i = 0; i < 24; i++) {
    levels.add(4316 + i * 360);
    levels.add(4634 + i * 360);
  }
  for (const end of glass) assert.deepEqual(end, levels);
  for (let i = 0; i < 39; i++) {
    assert.ok(landings.has(3900 + i * 330));
    assert.ok(landings.has(3875 + i * 330));
  }
});
