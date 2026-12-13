import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const WAKO_ID = 'bldg_23339fff-4976-4d14-a646-d26e16c8ae02';

// The PLATEAU footprint bends around the Ginza crossing. The source points are
// surveyed in the same local metre frame as the streamed building tile.
const perimeter: [number, number][] = [
  [1159.57, 40.35],
  [1177.17, 18.5],
  [1199.68, 40.67],
  [1190.69, 51.26],
  [1187.46, 54.3],
  [1181.44, 55.69],
  [1175.77, 54.84],
  [1170.27, 51.48],
];

const STONE: Color = [0.67, 0.58, 0.44];
const STONE_SHADE: Color = [0.38, 0.31, 0.22];
const STONE_NIGHT: Color = [0.2, 0.142, 0.085];
const FRAME: Color = [0.31, 0.25, 0.18];
const FRAME_NIGHT: Color = [0.024, 0.018, 0.011];
const GLASS: Color = [0.075, 0.11, 0.14];
const GLASS_NIGHT: Color = [0.025, 0.027, 0.028];
const LIT_GLASS: Color = [0.17, 0.13, 0.08];
const LIT_NIGHT: Color = [0.68, 0.35, 0.12];
const BRASS: Color = [0.48, 0.3, 0.12];
const BRASS_NIGHT: Color = [0.2, 0.1, 0.035];
const DIAL: Color = [0.83, 0.77, 0.61];
const DIAL_NIGHT: Color = [0.92, 0.82, 0.56];
const HAND: Color = [0.1, 0.084, 0.056];
const HAND_NIGHT: Color = [0.028, 0.015, 0.01];

function buildFacade(g: DetailGeometry): void {
  // Reversing the outline keeps its positive offset on the outside of the
  // footprint, including the shallow bends along the south elevation.
  const reversedPerimeter = [...perimeter].reverse();
  const facade = curvedFront([...reversedPerimeter, reversedPerimeter[0]]);
  const face = (s: number, y: number, d = 0.18): Point => facade.at(s, y, d);
  const corniceLevels = [0.45, 4.75, 8.05, 11.35, 14.65, 17.95, 21.25, 24.55, 27.5];

  // Cover the generic tile material first so the stone color and restrained
  // night emission remain consistent behind the separate window panes.
  facade.panel(g, 0, facade.length, 0.15, 27.35, 0.12, STONE, STONE_NIGHT);
  facade.rail(g, 0, facade.length, 0.42, 0.32, 0.62, STONE_SHADE, FRAME_NIGHT);
  facade.rail(g, 0, facade.length, 27.4, 0.24, 0.8, STONE, STONE_NIGHT);
  for (const y of corniceLevels.slice(1, -1)) {
    facade.rail(g, 0, facade.length, y, 0.24, y === 24.55 ? 0.4 : 0.2, STONE, STONE_NIGHT);
  }

  const pitch = 4.35;
  const bays = Math.floor(facade.length / pitch);
  for (let bay = 0; bay <= bays; bay++) {
    const s = Math.min(facade.length - 0.22, bay * pitch + 0.1);
    if (s > 0.2) {
      g.beam(face(s, 1.25), face(s, 27.25), 0.28, STONE_SHADE, FRAME_NIGHT);
    }
  }

  for (let row = 0; row < corniceLevels.length - 1; row++) {
    const bottom = corniceLevels[row] + 0.46;
    const top = corniceLevels[row + 1] - 0.48;
    const windowHeight = top - bottom;
    const step = row === 0 ? 5.4 : pitch;
    const count = row === 0 ? Math.floor(facade.length / 5.4) : bays;
    for (let bay = 0; bay < count; bay++) {
      const start = row === 0 ? bay * step + 0.5 : bay * pitch + 0.62;
      const width = row === 0 ? 4.2 : 2.8;
      const end = Math.min(start + width, facade.length - 0.16);
      if (end <= start + 0.5) continue;

      const lit = (bay * 3 + row * 5) % 9 === 0 || (row === 0 && bay % 4 === 0);
      const glass = lit ? LIT_GLASS : GLASS;
      const glow = lit ? LIT_NIGHT : GLASS_NIGHT;
      facade.panel(g, start, end, bottom, top - 0.12, 0.27, glass, glow);
      // Heavy stone jambs, a deep sill and a narrow central mullion give each
      // bay the tall proportions of the older department store elevations.
      for (const s of [start, end]) {
        g.beam(face(s, bottom - 0.08, 0.34), face(s, top, 0.34), 0.17, STONE, STONE_NIGHT);
      }
      g.beam(face(start, bottom, 0.35), face(end, bottom, 0.35), 0.18, STONE, STONE_NIGHT);
      g.beam(face(start, top, 0.35), face(end, top, 0.35), 0.2, STONE, STONE_NIGHT);
      g.beam(
        face((start + end) / 2, bottom + 0.15),
        face((start + end) / 2, top - 0.15),
        0.09,
        FRAME,
        FRAME_NIGHT,
      );
      if (windowHeight > 2.2) {
        g.beam(
          face(start + 0.12, bottom + windowHeight * 0.56, 0.35),
          face(end - 0.12, bottom + windowHeight * 0.56, 0.35),
          0.075,
          FRAME,
          FRAME_NIGHT,
        );
      }
    }
  }

  // Small stone blocks punctuate the parapet above the last window course.
  for (let s = 1.1; s < facade.length - 1; s += 2.25) {
    const p = face(s, 27.62, 0.43);
    g.beam(p, [p[0], p[1] + 0.42, p[2]], 0.24, STONE, STONE_NIGHT);
  }
}

type ClockSide = 'north' | 'east' | 'south' | 'west';

const CLOCK_X = 1181.6;
const CLOCK_Z = 51.8;
// Enclose the slightly rotated tower of the underlying tile on all four sides.
const CLOCK_HALF = 3.22;

function clockPoint(side: ClockSide, run: number, y: number, depth = 0): Point {
  switch (side) {
    case 'north':
      return [CLOCK_X - run, y, CLOCK_Z - CLOCK_HALF - depth];
    case 'east':
      return [CLOCK_X + CLOCK_HALF + depth, y, CLOCK_Z - run];
    case 'south':
      return [CLOCK_X + run, y, CLOCK_Z + CLOCK_HALF + depth];
    case 'west':
      return [CLOCK_X - CLOCK_HALF - depth, y, CLOCK_Z + run];
  }
}

function addClockFace(g: DetailGeometry, side: ClockSide): void {
  const centerY = 35.45;
  const centerDepth = 0.24;
  const ringRadius = 2.03;
  const dialRadius = 1.85;

  const polar = (angle: number, radius: number, depth = centerDepth): Point =>
    clockPoint(side, Math.sin(angle) * radius, centerY + Math.cos(angle) * radius, depth);

  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI * 2) / 32;
    const b = ((i + 1) * Math.PI * 2) / 32;
    g.quad(
      [polar(a, dialRadius), polar(b, dialRadius), polar(a, ringRadius), polar(b, ringRadius)],
      BRASS,
      BRASS_NIGHT,
    );
    g.quad(
      [
        polar(a, 0.025, centerDepth + 0.025),
        polar(b, 0.025, centerDepth + 0.025),
        polar(a, dialRadius, centerDepth + 0.025),
        polar(b, dialRadius, centerDepth + 0.025),
      ],
      DIAL,
      DIAL_NIGHT,
    );
  }

  // Twelve raised hour marks, with longer cardinal marks like the original
  // Seiko dial. The two hands are set to a legible, familiar 10:10 position.
  for (let hour = 0; hour < 12; hour++) {
    const angle = (hour * Math.PI * 2) / 12;
    const major = hour % 3 === 0;
    const inner = major ? 1.32 : 1.44;
    const outer = 1.7;
    g.beam(
      polar(angle, inner, centerDepth + 0.075),
      polar(angle, outer, centerDepth + 0.075),
      major ? 0.115 : 0.075,
      BRASS,
      HAND_NIGHT,
    );
  }

  const handBase = clockPoint(side, 0, centerY, centerDepth + 0.09);
  for (const [angle, length, width] of [
    [(-11 * Math.PI) / 36, 1.04, 0.14],
    [Math.PI / 3, 1.48, 0.105],
  ] as const) {
    g.beam(
      handBase,
      clockPoint(
        side,
        Math.sin(angle) * length,
        centerY + Math.cos(angle) * length,
        centerDepth + 0.09,
      ),
      width,
      HAND,
      HAND_NIGHT,
    );
  }

  // A small polished boss covers the hand pivot on every face.
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI * 2) / 16;
    const b = ((i + 1) * Math.PI * 2) / 16;
    const inner = 0.012;
    const outer = 0.16;
    const pa = clockPoint(
      side,
      Math.sin(a) * inner,
      centerY + Math.cos(a) * inner,
      centerDepth + 0.16,
    );
    const pb = clockPoint(
      side,
      Math.sin(b) * inner,
      centerY + Math.cos(b) * inner,
      centerDepth + 0.16,
    );
    const pOuterA = clockPoint(
      side,
      Math.sin(a) * outer,
      centerY + Math.cos(a) * outer,
      centerDepth + 0.16,
    );
    const pOuterB = clockPoint(
      side,
      Math.sin(b) * outer,
      centerY + Math.cos(b) * outer,
      centerDepth + 0.16,
    );
    g.quad([pa, pb, pOuterA, pOuterB], BRASS, BRASS_NIGHT);
  }
}

function buildClockTower(g: DetailGeometry): void {
  // Follow the broad, curved stone pedestal beneath the narrower clock shaft.
  const pedestal = curvedFront([
    [1175.11, 54.42],
    [1175.77, 54.84],
    [1181.44, 55.69],
    [1187.46, 54.3],
    [1187.96, 53.82],
  ]);
  pedestal.spans(0, pedestal.length, (a, b) => {
    g.quad(
      [
        pedestal.at(a, 30.49, 0.28),
        pedestal.at(b, 30.49, 0.28),
        pedestal.at(a, 30.49, -0.6),
        pedestal.at(b, 30.49, -0.6),
      ],
      STONE,
      STONE_NIGHT,
    );
  });
  pedestal.panel(g, 0, pedestal.length, 27.35, 30.45, 0.28, STONE, STONE_NIGHT);
  pedestal.rail(g, 0, pedestal.length, 30.45, 0.35, 0.38, STONE_SHADE, BRASS_NIGHT);
  pedestal.rail(g, 0, pedestal.length, 28.25, 0.36, 0.27, STONE, BRASS_NIGHT);
  const bottom = 28.4;
  const clockBase = 38.85;
  const half = CLOCK_HALF;
  const wallDepth = 0.035;

  const sideList: ClockSide[] = ['north', 'east', 'south', 'west'];
  for (const side of sideList) {
    const lowerLeft = clockPoint(side, -half, bottom, wallDepth);
    const lowerRight = clockPoint(side, half, bottom, wallDepth);
    const upperLeft = clockPoint(side, -half, clockBase, wallDepth);
    const upperRight = clockPoint(side, half, clockBase, wallDepth);
    g.quad([lowerLeft, lowerRight, upperLeft, upperRight], STONE, STONE_NIGHT);
    g.beam(
      clockPoint(side, -half, bottom),
      clockPoint(side, half, bottom),
      0.34,
      STONE_SHADE,
      FRAME_NIGHT,
    );
    g.beam(clockPoint(side, -half, 38.55), clockPoint(side, half, 38.55), 0.32, STONE, STONE_NIGHT);
    g.beam(
      clockPoint(side, -half, clockBase),
      clockPoint(side, half, clockBase),
      0.42,
      STONE,
      STONE_NIGHT,
    );

    // Fine corner pilasters tie the four clock faces together.
    g.beam(
      clockPoint(side, -half + 0.2, bottom, 0.13),
      clockPoint(side, -half + 0.2, clockBase, 0.13),
      0.24,
      STONE_SHADE,
      FRAME_NIGHT,
    );
    g.beam(
      clockPoint(side, half - 0.2, bottom, 0.13),
      clockPoint(side, half - 0.2, clockBase, 0.13),
      0.24,
      STONE_SHADE,
      FRAME_NIGHT,
    );
    addClockFace(g, side);
  }

  const roofHalf = half + 0.34;
  const eaveY = 39.12;
  const apexY = 41.23;
  const corners: Point[] = [
    [CLOCK_X - roofHalf, eaveY, CLOCK_Z - roofHalf],
    [CLOCK_X + roofHalf, eaveY, CLOCK_Z - roofHalf],
    [CLOCK_X + roofHalf, eaveY, CLOCK_Z + roofHalf],
    [CLOCK_X - roofHalf, eaveY, CLOCK_Z + roofHalf],
  ];
  const topHalf = 0.72;
  const roofTop: Point[] = [
    [CLOCK_X - topHalf, apexY, CLOCK_Z - topHalf],
    [CLOCK_X + topHalf, apexY, CLOCK_Z - topHalf],
    [CLOCK_X + topHalf, apexY, CLOCK_Z + topHalf],
    [CLOCK_X - topHalf, apexY, CLOCK_Z + topHalf],
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const upperA = roofTop[i];
    const upperB = roofTop[(i + 1) % 4];
    g.quad([a, b, upperA, upperB], [0.29, 0.21, 0.12], [0.035, 0.019, 0.008]);
    g.beam(a, upperA, 0.13, BRASS, BRASS_NIGHT);
  }
  for (let i = 0; i < 4; i++) {
    g.beam(corners[i], corners[(i + 1) % 4], 0.38, STONE_SHADE, FRAME_NIGHT);
  }
  const finialBase: Point = [CLOCK_X, apexY - 0.1, CLOCK_Z];
  g.beam(finialBase, [CLOCK_X, 41.93, CLOCK_Z], 1.46, BRASS, BRASS_NIGHT);
}

export function buildWakoDetails() {
  const g = new DetailGeometry();
  buildFacade(g);
  buildClockTower(g);
  return g.build();
}
