import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCenterDetails } from '../src/shinjuku-center.ts';

test('Shinjuku Center arrises follow the surveyed four-face footprint', () => {
  const geometry = buildCenterDetails();
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  const night = geometry.getAttribute('aNight');
  const index = geometry.getIndex();
  const faces = [
    [
      [-29.03, -23.7],
      [32.48, -20.11],
    ],
    [
      [34.26, -17.96],
      [31.51, 22.62],
    ],
    [
      [29.93, 23.98],
      [-31.61, 20.34],
    ],
    [
      [-33.19, 18.51],
      [-31.08, -21.7],
    ],
  ] as const;

  assert.ok(index);
  assert.equal(index.count % 3, 0);
  assert.ok(index.count / 3 <= 3000);
  for (const attribute of [position, normal, color, night]) {
    assert.equal(attribute.count, position.count);
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const ab = [
      position.getX(b) - position.getX(a),
      position.getY(b) - position.getY(a),
      position.getZ(b) - position.getZ(a),
    ];
    const ac = [
      position.getX(c) - position.getX(a),
      position.getY(c) - position.getY(a),
      position.getZ(c) - position.getZ(a),
    ];
    const area2 = Math.hypot(
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    );
    assert.ok(Number.isFinite(area2) && area2 > 1e-10, `triangle ${i / 3} has nonzero area`);
  }

  const toLocal = (i: number) => {
    const x = position.getX(i) + 5118.5;
    const y = position.getY(i);
    const z = position.getZ(i) + 2188.9;
    return [
      0.981 * x - 0.196 * z + (0.155 * y) / 215.73,
      0.196 * x + 0.981 * z + (0.105 * y) / 215.73,
    ];
  };
  faces.forEach(([start, end], face) => {
    const du = end[0] - start[0];
    const dv = end[1] - start[1];
    const length = Math.hypot(du, dv);
    const count = face % 2 === 0 ? 20 : 14;
    for (let column = 0; column < count; column++) {
      const t = column / (count - 1);
      const expectedU = start[0] + du * t + (dv / length) * 0.48;
      const expectedV = start[1] + dv * t - (du / length) * 0.48;
      let found = false;
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(position.getY(i) - 13) > 0.005) continue;
        const [u, v] = toLocal(i);
        if (Math.hypot(u - expectedU, v - expectedV) <= 0.03) found = true;
      }
      assert.ok(found, `face ${face} arris column ${column} is at its surveyed position`);
    }
  });
});
