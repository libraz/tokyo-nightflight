import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMitsuiDetails } from '../src/mitsui.ts';

test('reinforced X braces cover all nine crossings at both short ends', () => {
  const geometry = buildMitsuiDetails();
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex();
  assert.ok(index);
  const vertices = Array.from({ length: p.count }, (_, i) => {
    const dx = p.getX(i) + 5259;
    const dz = p.getZ(i) + 2211.1;
    return { run: dx * 0.9814 - dz * 0.192, across: dx * 0.192 + dz * 0.9814, y: p.getY(i) };
  });
  for (const v of vertices) assert.ok(Number.isFinite(v.run + v.across + v.y));
  for (const end of [-29.7, 29.7])
    for (let i = 0; i < 9; i++) {
      const y = 23.4 + 21.6 * i;
      assert.ok(
        vertices.some(
          (v) =>
            Math.abs(v.run - end) < 1.5 && Math.abs(v.across) <= 1.5 && Math.abs(v.y - y) < 1.5,
        ),
        `${end}, ${y}`,
      );
    }
  for (let i = 0; i < index.count; i += 3) {
    const a = vertices[index.getX(i)],
      b = vertices[index.getX(i + 1)],
      c = vertices[index.getX(i + 2)];
    const ab = [b.run - a.run, b.y - a.y, b.across - a.across];
    const ac = [c.run - a.run, c.y - a.y, c.across - a.across];
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    assert.ok(Math.hypot(...cross) > 1e-8, `triangle ${i / 3}`);
  }
});
