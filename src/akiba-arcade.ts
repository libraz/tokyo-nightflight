import type { BufferGeometry } from 'three';
import { arcadePoint as at } from './akiba-fronts.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

const RED: Color = [0.72, 0.028, 0.055];
const RED_NIGHT: Color = [0.052, 0.003, 0.008];
const DEEP_RED: Color = [0.19, 0.012, 0.03];
const DEEP_RED_NIGHT: Color = [0.019, 0.002, 0.005];
const BLACK: Color = [0.025, 0.035, 0.062];
const BLACK_NIGHT: Color = [0.014, 0.02, 0.043];
const GLASS: Color = [0.075, 0.14, 0.2];
const GLASS_NIGHT: Color = [0.055, 0.084, 0.12];
const CHROME: Color = [0.48, 0.54, 0.59];
const CHROME_NIGHT: Color = [0.018, 0.024, 0.034];
const PINK: Color = [0.95, 0.13, 0.32];
const PINK_NIGHT: Color = [1.55, 0.025, 0.085];
const CYAN: Color = [0.17, 0.72, 0.86];
const CYAN_NIGHT: Color = [0.04, 0.82, 1.2];
const AMBER: Color = [0.96, 0.55, 0.13];
const AMBER_NIGHT: Color = [1.2, 0.25, 0.025];

function panel(
  g: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  g.quad(
    [
      at(left, bottom, depth),
      at(right, bottom, depth),
      at(left, top, depth),
      at(right, top, depth),
    ],
    day,
    night,
  );
}

function beam(
  g: DetailGeometry,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  depth: number,
  width: number,
  day: Color,
  night: Color,
): void {
  g.beam(at(x1, y1, depth), at(x2, y2, depth), width, day, night);
}

function fasciaFrame(
  g: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
): void {
  // The lettering pass has a 15 cm clear margin inside these rails.
  for (const x of [left, right]) {
    beam(g, x, bottom, x, top, depth, 0.09, CHROME, CHROME_NIGHT);
  }
  for (const y of [bottom, top]) {
    beam(g, left, y, right, y, depth, 0.09, CHROME, CHROME_NIGHT);
  }
}

function addSignBackings(g: DetailGeometry): void {
  panel(g, -8.94, 8.94, 4.96, 8.54, 0.43, DEEP_RED, DEEP_RED_NIGHT);
  fasciaFrame(g, -8.95, 8.95, 4.97, 8.53, 0.5);

  panel(g, -8.94, 8.94, 37.88, 45.12, 0.43, DEEP_RED, DEEP_RED_NIGHT);
  fasciaFrame(g, -8.95, 8.95, 37.87, 45.13, 0.5);

  panel(g, -9.27, -6.08, 10.82, 34.18, 0.43, DEEP_RED, DEEP_RED_NIGHT);
  fasciaFrame(g, -9.28, -6.07, 10.81, 34.19, 0.5);
}

function addCanopyAndEntry(g: DetailGeometry): void {
  // A broad red-edged canopy gives the ground-floor doors an arcade entrance.
  panel(g, -5.8, 5.8, 8.92, 9.4, 1.24, RED, RED_NIGHT);
  g.quad(
    [at(-5.8, 9.4, 0.38), at(5.8, 9.4, 0.38), at(-5.8, 9.4, 1.24), at(5.8, 9.4, 1.24)],
    CHROME,
    CHROME_NIGHT,
  );
  beam(g, -5.82, 8.9, 5.82, 8.9, 1.26, 0.15, CHROME, CHROME_NIGHT);
  beam(g, -5.82, 9.44, 5.82, 9.44, 1.26, 0.13, PINK, PINK_NIGHT);
  for (let i = 0; i < 30; i++) {
    const x = -5.42 + i * 0.374;
    beam(g, x, 9.05, x, 9.27, 1.28, 0.09, AMBER, AMBER_NIGHT);
  }

  panel(g, -5.1, 5.1, 0.25, 4.25, 0.23, BLACK, BLACK_NIGHT);
  for (let i = 0; i < 10; i++) {
    const left = -4.9 + i * 1.09;
    const right = left + 0.99;
    panel(
      g,
      left,
      right,
      0.35,
      4.08,
      0.32,
      GLASS,
      i === 4 || i === 5 ? [0.75, 0.19, 0.07] : GLASS_NIGHT,
    );
    beam(g, left - 0.025, 0.2, left - 0.025, 4.2, 0.4, 0.085, CHROME, CHROME_NIGHT);
  }
  beam(g, -5.13, 4.35, 5.13, 4.35, 0.41, 0.2, CHROME, CHROME_NIGHT);
  for (const x of [-5.5, 5.5]) {
    beam(g, x, 0.2, x, 9.1, 0.35, 0.23, RED, RED_NIGHT);
    beam(g, x, 0.4, x, 4.15, 0.43, 0.07, PINK, PINK_NIGHT);
  }
  // Narrow cyan service lights mark the paired entrance doors.
  for (const x of [-0.9, 0.9]) {
    panel(g, x - 0.73, x + 0.73, 0.35, 4.06, 0.43, GLASS, [0.42, 0.17, 0.08]);
    beam(g, x - 0.68, 0.6, x - 0.68, 3.8, 0.48, 0.045, CYAN, CYAN_NIGHT);
  }
}

function addWindowRows(g: DetailGeometry): void {
  const floors = [11.55, 14.95, 18.35, 21.75, 25.15, 28.55, 31.95, 35.35];
  const bays: readonly (readonly [number, number])[] = [
    [-5.75, -4.65],
    [-4.2, -3.12],
    [-2.76, -1.68],
    [-1.32, -0.24],
    [0.24, 1.32],
    [1.68, 2.76],
    [3.12, 4.2],
    [4.65, 5.75],
    [6.28, 7.15],
    [7.48, 8.31],
  ];

  for (let row = 0; row < floors.length; row++) {
    const bottom = floors[row];
    const top = bottom + 2.34;
    for (let col = 0; col < bays.length; col++) {
      const [left, right] = bays[col];
      panel(
        g,
        left,
        right,
        bottom,
        top,
        0.22,
        col % 3 === 0 ? GLASS : BLACK,
        row % 3 === 1 && col % 4 === 2 ? [0.36, 0.14, 0.045] : GLASS_NIGHT,
      );
      beam(
        g,
        left - 0.035,
        bottom - 0.03,
        left - 0.035,
        top + 0.03,
        0.32,
        0.07,
        CHROME,
        CHROME_NIGHT,
      );
    }
    // A thin red fascia marks each floor while leaving the glazing exposed.
    panel(g, -5.95, 5.95, bottom - 0.28, bottom - 0.08, 0.34, RED, RED_NIGHT);
    panel(g, 6.1, 8.46, bottom - 0.28, bottom - 0.08, 0.34, RED, RED_NIGHT);
  }

  // The blade lights stop at the vertical sign and the top store sign zones.
  for (const x of [-5.98, -4.55, -2.91, -1.55, 1.55, 2.91, 4.55, 5.98, 8.53, 9.35]) {
    beam(g, x, 11.0, x, 36.8, 0.41, x === 5.98 || x === 8.53 ? 0.18 : 0.09, RED, RED_NIGHT);
  }
  for (const y of [10.96, 37.38, 46.1]) {
    beam(g, -9.42, y, 9.42, y, 0.34, y === 46.1 ? 0.28 : 0.16, CHROME, CHROME_NIGHT);
  }
}

function addPixelBadge(g: DetailGeometry): void {
  // A deep, framed 8-bit cabinet motif evokes the game-floor displays in Akiba.
  panel(g, -3.62, 3.62, 17.1, 29.92, 0.43, BLACK, BLACK_NIGHT);
  for (const x of [-3.72, 3.72]) {
    beam(g, x, 16.98, x, 30.04, 0.51, 0.18, CYAN, CYAN_NIGHT);
  }
  for (const y of [17.0, 30.02]) {
    beam(g, -3.72, y, 3.72, y, 0.51, 0.18, PINK, PINK_NIGHT);
  }
  panel(g, -3.24, 3.24, 17.48, 29.54, 0.47, [0.035, 0.022, 0.085], [0.024, 0.012, 0.058]);

  // A rising rocket with a cyan porthole and a tapered, amber exhaust.
  const pixels = [
    '......#......',
    '.....###.....',
    '.....###...#.',
    '....#####....',
    '....#...#....',
    '.#..#.#.#....',
    '....#...#....',
    '....#####....',
    '...#######...',
    '..#########..',
    '..##.###.##..',
    '..#.......#..',
    '.....###.....',
    '....#####....',
    '.....###.....',
    '.....###..#..',
    '......#......',
    '..#...#......',
    '.............',
    '......#......',
  ];
  const cell = 0.43;
  const pitch = 0.49;
  const left = -((pixels[0].length - 1) * pitch + cell) / 2;
  const top = 28.28;
  for (let row = 0; row < pixels.length; row++) {
    for (let col = 0; col < pixels[row].length; col++) {
      if (pixels[row][col] !== '#') continue;
      const x = left + col * pitch;
      const y = top - row * 0.53;
      panel(
        g,
        x,
        x + cell,
        y - cell,
        y,
        0.54,
        row < 12 ? CYAN : AMBER,
        row < 12 ? CYAN_NIGHT : AMBER_NIGHT,
      );
    }
  }
  // Tiny alternating lamps run down each side of the badge.
  for (let row = 0; row < 11; row++) {
    const y = 18.02 + row * 1.08;
    for (const x of [-3.4, 3.4]) {
      const color = row % 2 === 0 ? AMBER : PINK;
      beam(g, x, y, x, y + 0.28, 0.55, 0.11, color, row % 2 === 0 ? AMBER_NIGHT : PINK_NIGHT);
    }
  }
}

function addRoofBand(g: DetailGeometry): void {
  panel(g, -9.48, 9.48, 46.45, 49.9, 0.22, DEEP_RED, DEEP_RED_NIGHT);
  for (let x = -9.18; x <= 9.2; x += 0.72) {
    beam(g, x, 46.58, x, 49.65, 0.39, 0.09, RED, RED_NIGHT);
  }
  beam(g, -9.62, 49.98, 9.62, 49.98, 0.45, 0.34, CHROME, CHROME_NIGHT);
  beam(g, -9.48, 50.47, 9.48, 50.47, 0.37, 0.17, PINK, PINK_NIGHT);
  for (let i = 0; i < 38; i++) {
    const x = -9.3 + i * 0.5;
    beam(g, x, 50.55, x, 50.81, 0.42, 0.07, AMBER, AMBER_NIGHT);
  }
}

function addChamferWrap(g: DetailGeometry): void {
  // The left return follows the measured cut corner from the PLATEAU footprint.
  // Local coordinates are projected onto the front's along and outward axes.
  const start = { x: -9.7, d: -0.14 };
  const end = { x: -15.45, d: -9.5 };
  const point = (t: number, y: number, extraDepth = 0) => {
    const x = start.x + (end.x - start.x) * t;
    const d = start.d + (end.d - start.d) * t + extraDepth;
    return at(x, y, d);
  };
  const face = (
    t1: number,
    t2: number,
    bottom: number,
    top: number,
    depth: number,
    day: Color,
    night: Color,
  ) => {
    g.quad(
      [
        point(t1, bottom, depth),
        point(t2, bottom, depth),
        point(t1, top, depth),
        point(t2, top, depth),
      ],
      day,
      night,
    );
  };

  face(0, 1, 0.2, 51.2, 0, RED, RED_NIGHT);
  for (const y of [4.7, 9.1, 13.0, 16.8, 20.6, 24.4, 28.2, 32.0, 35.8, 46.2, 50.0]) {
    face(0.015, 0.985, y, y + 0.18, 0.045, CHROME, CHROME_NIGHT);
  }
  for (const t of [0.18, 0.38, 0.62, 0.82]) {
    const a = point(t, 9.4, 0.08);
    const b = point(t, 36.8, 0.08);
    g.beam(a, b, 0.14, t < 0.5 ? PINK : CYAN, t < 0.5 ? PINK_NIGHT : CYAN_NIGHT);
  }
  // Vertical dark window slots make the narrow side read as a return facade.
  for (let row = 0; row < 8; row++) {
    const bottom = 10.2 + row * 3.45;
    const top = bottom + 2.12;
    for (const [t1, t2] of [
      [0.08, 0.16],
      [0.25, 0.34],
      [0.43, 0.52],
      [0.61, 0.7],
      [0.78, 0.87],
    ]) {
      g.quad(
        [
          point(t1, bottom, 0.06),
          point(t2, bottom, 0.06),
          point(t1, top, 0.06),
          point(t2, top, 0.06),
        ],
        GLASS,
        GLASS_NIGHT,
      );
    }
  }
}

/** A layered red arcade front with illuminated game-floor details. */
export function buildAkibaArcade(): BufferGeometry {
  const g = new DetailGeometry();
  panel(g, -9.7, 9.7, 0.2, 51.2, -0.14, RED, RED_NIGHT);
  addSignBackings(g);
  addCanopyAndEntry(g);
  addWindowRows(g);
  addPixelBadge(g);
  addRoofBand(g);
  addChamferWrap(g);
  return g.build();
}
