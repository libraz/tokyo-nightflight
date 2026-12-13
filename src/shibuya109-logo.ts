import type { Color, DetailGeometry } from './landmark-detail.ts';
import { towerPoint as at } from './shibuya109.ts';

type XY = readonly [number, number];
const edge: Color = [0.16, 0.025, 0.086];
const side: Color = [0.16, 0.012, 0.06];

// Raised channel letters. Coordinates are unrolled metres on the east face,
// so the edges and strokes follow the same curve as the aluminium cladding.
export function add109Logo(g: DetailGeometry) {
  function stroke(a: XY, b: XY, c: XY, d: XY) {
    const pink = (a[0] + 4) / 8;
    const day: Color = [0.94 - 0.42 * pink, 0.024, 0.13 + 0.38 * pink];
    const front = (p: XY) => at(p[0], p[1], 0.46);
    const back = (p: XY) => at(p[0], p[1], 0.085);
    g.quad([front(a), front(b), front(c), front(d)], day, [
      1.6 - 0.56 * pink,
      0.13,
      0.32 + 0.54 * pink,
    ]);
    g.quad([back(a), back(b), front(a), front(b)], edge, side);
    g.quad([back(c), back(d), front(c), front(d)], edge, side);
  }
  function arc(cx: number, cy: number, r: number, start: number, end: number, n: number) {
    function point(i: number, w: number): XY {
      const t = start + ((end - start) * i) / n;
      return [cx + (r + w) * Math.cos(t), cy + (r + w) * Math.sin(t)];
    }
    for (let i = 0; i < n; i++)
      stroke(point(i, -0.27), point(i + 1, -0.27), point(i, 0.27), point(i + 1, 0.27));
  }
  // The two loops meet, with a short stem on the left and a curved tail on the right.
  arc(-1.18, 46.64, 1.48, 0, 2 * Math.PI, 32);
  arc(1.78, 46.64, 1.48, 0, 2 * Math.PI, 32);
  stroke([-2.93, 44.89], [-2.93, 47.75], [-2.39, 44.89], [-2.39, 47.75]);
  arc(-3.3, 47.75, 0.64, 0, Math.PI / 2, 8);
  stroke([-3.79, 48.12], [-3.3, 48.12], [-3.79, 48.66], [-3.3, 48.66]);
  stroke([2.99, 45.52], [2.99, 46.64], [3.53, 45.52], [3.53, 46.64]);
  arc(1.28, 45.52, 1.98, -Math.PI / 2, 0, 12);

  // Condensed SHIBUYA lettering below the loops, clear of the 9's descender.
  // Pairs of coordinates on a two-by-two grid, one polyline per stroke.
  const glyphs = [
    ['200001212202'], // S
    ['0002', '2022', '0121'], // H
    ['1012'], // I
    ['020020212202', '0121'], // B
    ['00022220'], // U
    ['001120', '1112'], // Y
    ['0201102122', '0121'], // A
  ];
  for (const [i, lines] of glyphs.entries()) {
    for (const line of lines) {
      const p = (j: number) =>
        at(-2.92 + i * 0.54 + Number(line[j]) * 0.17, 44.36 - Number(line[j + 1]) * 0.39, 0.23);
      for (let j = 2; j < line.length; j += 2)
        g.beam(p(j - 2), p(j), 0.085, [0.07, 0.04, 0.06], [0.75, 0.52, 0.62]);
    }
  }
}
