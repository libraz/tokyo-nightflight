import type { Color, DetailGeometry, Point } from './landmark-detail.ts';

type Project = (run: number, height: number, depth: number) => Point;
const silver: Color = [0.51, 0.56, 0.62];
const shade: Color = [0.013, 0.022, 0.041];
const glass: Color = [0.046, 0.104, 0.17];
const edge: Color = [0.064, 0.122, 0.21];

/** Three pairs of glazed corridors in the opening between the two wings. */
export function addFujiWalks(g: DetailGeometry, point: Project): void {
  for (const z of [-4, 18]) {
    for (const x of [-40, 0]) {
      const top = x === 0 && z < 0 ? 96 : 101;
      // The shaft and its glazing must share the facade axes. A vertical
      // square beam would instead align its corners with the world axes.
      const corners = [
        [-3.25, -3.25],
        [3.25, -3.25],
        [3.25, 3.25],
        [-3.25, 3.25],
      ];
      const corner = (i: number, h: number) =>
        point(x + corners[i % 4][0], h, z + corners[i % 4][1]);
      for (let i = 0; i < 4; i++) {
        g.quad(
          [corner(i, 31.8), corner(i + 1, 31.8), corner(i, top), corner(i + 1, top)],
          silver,
          shade,
        );
      }
      g.quad([corner(0, top), corner(1, top), corner(3, top), corner(2, top)], silver, shade);
      for (const side of [-1, 1]) {
        const face = z + side * 3.32;
        g.quad(
          [
            point(x - 2.5, 32, face),
            point(x + 2.5, 32, face),
            point(x - 2.5, top - 0.4, face),
            point(x + 2.5, top - 0.4, face),
          ],
          glass,
          [0.01, 0.015, 0.028],
        );
        for (const dx of [-2.5, 0, 2.5]) {
          g.beam(point(x + dx, 32, face), point(x + dx, top, face), 0.34, silver, edge);
        }
        for (let y = 34; y < top; y += 4) {
          g.beam(point(x - 2.5, y, face), point(x + 2.5, y, face), 0.22, silver, shade);
        }
      }
    }
    for (const y of [61, 77, 93]) {
      // Upper and lower metal chords cap the glass; their ends enter the wings.
      for (const h of [y, y + 4.5]) {
        g.quad(
          [
            point(-68, h, z - 2.5),
            point(28, h, z - 2.5),
            point(-68, h, z + 2.5),
            point(28, h, z + 2.5),
          ],
          silver,
          shade,
        );
      }
      for (const side of [-1, 1]) {
        const p = (x: number, h: number) => point(x, y + h, z + side * 2.5);
        for (const h of [0.3, 4.2]) {
          g.beam(p(-68, h), p(28, h), 0.6, silver, h > 2 ? edge : shade);
        }
        for (let i = 0; i < 40; i++) {
          const x = -68 + i * 2.4;
          const lit = Math.sin(Math.floor(i / 3) * 42 + y + side * z);
          const light: Color =
            lit > 0.64 ? [0.29, 0.23, 0.15] : lit > 0 ? [0.072, 0.14, 0.23] : [0.021, 0.044, 0.092];
          g.quad([p(x, 0.5), p(x + 2.4, 0.5), p(x, 4), p(x + 2.4, 4)], glass, light);
          const jamb = (dx: number, h: number) => point(x + dx, y + h, z + side * 2.58);
          g.quad(
            [jamb(-0.08, 0.55), jamb(0.08, 0.55), jamb(-0.08, 3.95), jamb(0.08, 3.95)],
            silver,
            shade,
          );
        }
        g.beam(p(-68, 3.2), p(28, 3.2), 0.12, silver, shade);
      }
    }
  }
}
