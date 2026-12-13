import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// PLATEAU sections along the shader's fixed axes. Each row is the height,
// then offsets at the north and south ends of the west and east elevations.
// The base has a small setback at 21 m before the long slope to the shaft.
const SECTIONS = [
  [2, -28.08, -28.62, 26.85, 26.3],
  [21, -28.1, -28.65, 26.84, 26.28],
  [21.1, -27.61, -28.14, 26.34, 25.78],
  [40, -23.65, -23.97, 22.59, 22.31],
  [60, -19.49, -19.58, 18.76, 18.51],
  [77.65, -15.81, -15.72, 15.38, 15.17],
  [194.8, -15.92, -15.82, 15.28, 15.08],
] as const;
type Section = (typeof SECTIONS)[number];
const PIER_DAY: Color = [0.74, 0.77, 0.79];
const PIER_NIGHT: Color = [0.075, 0.091, 0.114];
const REVEAL: Color = [0.021, 0.028, 0.037];

function point(across: number, run: number, y: number): Point {
  return [-5057.7 + 0.943 * across - 0.333 * run, y, -2296.6 + 0.333 * across + 0.943 * run];
}

export function buildSompoDetails() {
  const geometry = new DetailGeometry();
  for (const side of [-1, 1]) {
    const north = side < 0 ? -28.5 : -29.2;
    const south = side < 0 ? 26.7 : 27.1;
    function at(row: Section, run: number, depth: number): Point {
      const i = side < 0 ? 1 : 3;
      const t = (run - north) / (south - north);
      return point(row[i] + (row[i + 1] - row[i]) * t + side * depth, run, row[0]);
    }
    // The darker returns meet the wall and shade the sides of the piers.
    // Keep each column on the same 3.2 m window grid through the flare.
    for (let column = -8; column <= 8; column++) {
      const run = column * 3.2;
      const l = run - 0.23,
        r = run + 0.23;
      for (let i = 1; i < SECTIONS.length; i++) {
        const a = SECTIONS[i - 1],
          b = SECTIONS[i];
        geometry.quad(
          [at(a, l, 0.42), at(a, r, 0.42), at(b, l, 0.42), at(b, r, 0.42)],
          PIER_DAY,
          PIER_NIGHT,
        );
        for (const edge of [l, r]) {
          geometry.quad(
            [at(a, edge, 0), at(a, edge, 0.42), at(b, edge, 0), at(b, edge, 0.42)],
            PIER_DAY,
            REVEAL,
          );
        }
      }
    }
    for (const row of [SECTIONS[1], SECTIONS[6]]) {
      geometry.beam(at(row, north, 0.2), at(row, south, 0.2), 0.54, PIER_DAY, PIER_NIGHT);
    }
  }
  return geometry.build();
}
