import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const QFRONT_GML_ID = 'bldg_5f7ff4f3-a620-4fd0-a380-3ec46435cd27';
export const QFRONT_PATH: [number, number][] = [
  [-4678.94, 1357.7],
  [-4662.02, 1355.68],
];

const dx = QFRONT_PATH[1][0] - QFRONT_PATH[0][0];
const dz = QFRONT_PATH[1][1] - QFRONT_PATH[0][1];
const length = Math.hypot(dx, dz);
const tangent: readonly [number, number] = [dx / length, dz / length];
// The south-facing street side is the outward face of the curved QFRONT shell.
const outward: readonly [number, number] = [-tangent[1], tangent[0]];
const center: readonly [number, number] = [
  (QFRONT_PATH[0][0] + QFRONT_PATH[1][0]) / 2,
  (QFRONT_PATH[0][1] + QFRONT_PATH[1][1]) / 2,
];

const FRAME_DAY: Color = [0.55, 0.68, 0.72];
const FRAME_NIGHT: Color = [0.025, 0.055, 0.075];
const GLASS_DAY: Color = [0.085, 0.19, 0.25];
const GLASS_NIGHT: Color = [0.008, 0.021, 0.034];
const SHOP_NIGHT: Color = [0.24, 0.12, 0.036];

/** Coordinates measured from the Q'S EYE screen, with positive depth toward the crossing. */
export function qfrontPoint(x: number, y: number, depth = 0): Point {
  return [
    center[0] + tangent[0] * x + outward[0] * depth,
    y,
    center[1] + tangent[1] * x + outward[1] * depth,
  ];
}

/** Adds the glazed frame and street-level storefront around QFRONT's animated screens. */
export function buildQfrontDetails(): BufferGeometry {
  const geometry = new DetailGeometry();
  const pane = (
    left: number,
    right: number,
    bottom: number,
    top: number,
    depth: number,
    day: Color,
    night: Color,
  ) => {
    geometry.quad(
      [
        qfrontPoint(left, bottom, depth),
        qfrontPoint(right, bottom, depth),
        qfrontPoint(left, top, depth),
        qfrontPoint(right, top, depth),
      ],
      day,
      night,
    );
  };
  const beam = (
    ax: number,
    ay: number,
    ad: number,
    bx: number,
    by: number,
    bd: number,
    width: number,
    glow: Color = FRAME_NIGHT,
  ) => geometry.beam(qfrontPoint(ax, ay, ad), qfrontPoint(bx, by, bd), width, FRAME_DAY, glow);

  // Shop glazing is divided into bays under the broad animated display.
  for (let left = -8.15; left < 8.1; left += 1.62) {
    const right = Math.min(left + 1.45, 8.15);
    pane(left, right, 0.75, 4.25, 0.18, [0.24, 0.22, 0.17], SHOP_NIGHT);
    pane(left, right, 6.55, 10.3, 0.18, GLASS_DAY, [0.026, 0.037, 0.046]);
    pane(left, right, 10.65, 14.4, 0.18, GLASS_DAY, [0.011, 0.028, 0.044]);
    pane(left, right, 14.75, 18.68, 0.18, GLASS_DAY, [0.019, 0.038, 0.052]);
  }

  // Narrow glass wings stay visible on either side of the three stacked screens.
  pane(-8.05, -6.72, 19.05, 36.55, 0.18, GLASS_DAY, GLASS_NIGHT);
  pane(6.72, 8.1, 19.05, 36.55, 0.18, GLASS_DAY, GLASS_NIGHT);

  // Upper glass resumes above the main display, leaving both fascia signs open.
  for (let left = -8.15; left < 8.1; left += 1.62) {
    const right = Math.min(left + 1.45, 8.15);
    pane(left, right, 36.9, 40.7, 0.16, GLASS_DAY, [0.015, 0.035, 0.05]);
    pane(left, right, 44.35, 48.15, 0.16, GLASS_DAY, [0.012, 0.031, 0.047]);
    pane(left, right, 48.5, 52.1, 0.16, GLASS_DAY, [0.018, 0.039, 0.054]);
  }

  // Bright aluminum mullions trace the two curved ends of the frontage.
  for (let x = -8.12; x <= 8.13; x += 1.62) {
    const outsideScreen = Math.abs(x) > 6.6;
    const addVertical = (bottom: number, top: number) =>
      beam(x, bottom, 0.34, x, top, 0.34, outsideScreen ? 0.2 : 0.105);
    addVertical(0.6, 4.35);
    addVertical(6.45, 18.7);
    if (outsideScreen) addVertical(19.02, 36.58);
    addVertical(36.88, 40.72);
    addVertical(44.28, 52.1);
  }

  // A fine bezel-like frame surrounds the video without crossing its active area.
  for (const x of [-6.62, 6.62]) {
    beam(x, 18.78, 0.48, x, 36.83, 0.48, 0.22);
  }
  beam(-6.62, 18.78, 0.48, 6.62, 18.78, 0.48, 0.18);
  beam(-6.62, 36.83, 0.48, 6.62, 36.83, 0.48, 0.18);
  beam(-8.2, 18.74, 0.3, -6.7, 18.74, 0.3, 0.13);
  beam(6.7, 18.74, 0.3, 8.18, 18.74, 0.3, 0.13);
  beam(-8.2, 36.84, 0.3, -6.7, 36.84, 0.3, 0.13);
  beam(6.7, 36.84, 0.3, 8.18, 36.84, 0.3, 0.13);

  // Floor bands wrap the shallow frontage. Their level spacing is kept clear of the screens.
  for (const y of [10.45, 14.55, 18.78, 36.84, 40.8, 44.28, 48.3, 52.15]) {
    beam(-8.15, y, 0.29, 8.15, y, 0.29, y === 18.78 || y === 36.84 ? 0.16 : 0.095);
  }

  // Wrap the silver curtain wall onto both angled returns, stopping before
  // the setback on the east elevation. Keep the display itself unobstructed.
  for (const side of [-1, 1]) {
    const sx = side === 1 ? 0.32 : -0.63;
    const sz = side === 1 ? -0.95 : -0.78;
    const edge = (u: number, y: number): Point =>
      qfrontPoint(side * 8.48 + sx * u, y, 0.25 + sz * u);
    for (let i = 0; i < 7; i++) {
      const a = i * 1.64,
        b = a + 1.64;
      for (const [bottom, top] of [
        [0.55, 4.4],
        [4.45, 10.4],
        [10.45, 18.75],
        [18.78, 36.85],
        [36.9, 48.4],
      ]) {
        geometry.quad(
          [edge(a, bottom), edge(b, bottom), edge(a, top), edge(b, top)],
          GLASS_DAY,
          top < 5 ? SHOP_NIGHT : top < 11 ? [0.105, 0.073, 0.05] : GLASS_NIGHT,
        );
      }
      geometry.beam(edge(a, 0.5), edge(a, 48.4), 0.125, FRAME_DAY, FRAME_NIGHT);
    }
    for (const y of [4.45, 6.4, 10.45, 14.55, 18.78, 36.84, 40.8, 44.28, 48.3]) {
      geometry.beam(edge(0, y), edge(11.48, y), 0.14, FRAME_DAY, FRAME_NIGHT);
    }
    geometry.beam(edge(11.48, 0.5), edge(11.48, 48.4), 0.32, FRAME_DAY, FRAME_NIGHT);
  }

  // The parapet sits on the 52.15 m roof, just inside the upper wall.
  const roof: readonly (readonly [number, number])[] = [
    [-8.3, -0.9],
    [8.1, -0.8],
    [12.0, -12.5],
    [4.1, -15.7],
    [6.5, -21.5],
    [-12.8, -30.1],
    [-20.5, -15.8],
  ];
  for (let i = 0; i < roof.length; i++) {
    const a = roof[i];
    const b = roof[(i + 1) % roof.length];
    beam(a[0], 52.15, a[1], b[0], 52.15, b[1], 0.44, [0.07, 0.11, 0.14]);
    beam(a[0], 53.05, a[1], b[0], 53.05, b[1], 0.28, [0.045, 0.07, 0.092]);
    beam(a[0], 52.15, a[1], a[0], 53.05, a[1], 0.18);
  }

  return geometry.build();
}
