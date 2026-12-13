import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { udxEast, udxSouth } from './udx.ts';

const FRAME: Color = [0.34, 0.43, 0.45];
const FRAME_NIGHT: Color = [0.042, 0.062, 0.071];
const GLASS: Color = [0.13, 0.23, 0.27];
const GLASS_NIGHT: Color = [0.019, 0.052, 0.071];
const DARK: Color = [0.027, 0.043, 0.054];
const DARK_NIGHT: Color = [0.007, 0.014, 0.023];
const WARM_NIGHT: Color = [0.42, 0.22, 0.075];
const WHITE: Color = [0.63, 0.69, 0.67];
const WHITE_NIGHT: Color = [0.075, 0.098, 0.11];
const AMBER: Color = [0.79, 0.47, 0.19];
const AMBER_NIGHT: Color = [0.64, 0.29, 0.07];

function panel(
  g: DetailGeometry,
  at: typeof udxSouth,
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

function rail(
  g: DetailGeometry,
  at: typeof udxSouth,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  g.beam(at(left, y, depth), at(right, y, depth), width, day, night);
}

function mullion(
  g: DetailGeometry,
  at: typeof udxSouth,
  s: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  g.beam(at(s, bottom, depth), at(s, top, depth), width, day, night);
}

function plazaSouth(g: DetailGeometry): void {
  // A deep station canopy caps the low-rise plaza and sits below the office tower.
  panel(g, udxSouth, -20.55, 20.55, 21.65, 23.8, 0.16, DARK, DARK_NIGHT);
  rail(g, udxSouth, -20.7, 20.7, 21.55, 0.54, 0.36, WHITE, WHITE_NIGHT);
  rail(g, udxSouth, -20.7, 20.7, 23.62, 0.54, 0.3, WHITE, WHITE_NIGHT);
  for (let x = -19.8; x <= 19.8; x += 1.8) {
    mullion(g, udxSouth, x, 21.7, 23.55, 0.34, 0.07, WHITE, WHITE_NIGHT);
  }

  // The full south elevation is a shaded glass lobby, divided into storefront bays.
  panel(g, udxSouth, -20.55, 20.55, 0.2, 11.45, 0.06, DARK, DARK_NIGHT);
  for (let i = 0; i < 15; i++) {
    const left = -19.95 + i * 2.65;
    const right = Math.min(left + 2.34, 20.05);
    const lit = i % 5 === 1 || i % 7 === 0;
    panel(g, udxSouth, left, right, 0.55, 10.98, 0.17, GLASS, lit ? WARM_NIGHT : GLASS_NIGHT);
    mullion(g, udxSouth, left - 0.08, 0.38, 11.1, 0.31, 0.15, WHITE, WHITE_NIGHT);
    // Low display counters and ceiling strips hint at the restaurants within UDX.
    if (lit) {
      panel(g, udxSouth, left + 0.2, right - 0.2, 3.05, 3.2, 0.22, AMBER, [0.57, 0.29, 0.08]);
      rail(g, udxSouth, left + 0.16, right - 0.16, 10.65, 0.28, 0.075, AMBER, AMBER_NIGHT);
    }
  }
  for (const y of [0.38, 4.0, 7.55, 11.35]) {
    rail(g, udxSouth, -20.5, 20.5, y, 0.31, y === 11.35 ? 0.22 : 0.1, WHITE, WHITE_NIGHT);
  }

  // Fill the recessed shop floor behind the lettering so the generic
  // office lights do not leak through the fascia or the screen frame.
  panel(g, udxSouth, -20.55, 20.55, 11.45, 18.95, 0.1, DARK, DARK_NIGHT);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const center = side * (7.4 + i * 1.97);
      panel(
        g,
        udxSouth,
        center - 0.9,
        center + 0.9,
        15.12,
        18.75,
        0.21,
        GLASS,
        i % 4 === 0 ? [0.19, 0.13, 0.076] : GLASS_NIGHT,
      );
    }
  }

  // Station forecourt deck and the projecting canopy beneath the video.
  for (const [y, reach] of [
    [5.45, 4.7],
    [11.24, 2.35],
  ]) {
    g.quad(
      [
        udxSouth(-20.6, y, 0.2),
        udxSouth(20.6, y, 0.2),
        udxSouth(-20.6, y, reach),
        udxSouth(20.6, y, reach),
      ],
      FRAME,
      FRAME_NIGHT,
    );
    rail(g, udxSouth, -20.6, 20.6, y, reach, 0.32, WHITE, WHITE_NIGHT);
    rail(g, udxSouth, -20.6, 20.6, y - 0.2, reach, 0.07, WHITE, [0.75, 0.63, 0.4]);
  }
  for (const x of [-18.9, -12.6, -6.3, 6.3, 12.6, 18.9]) {
    mullion(g, udxSouth, x, 0.25, 11.15, 1.75, 0.58, DARK, FRAME_NIGHT);
  }
  for (const [l, r] of [
    [-20.5, -11.8],
    [-7.1, 20.5],
  ]) {
    rail(g, udxSouth, l, r, 6.57, 4.6, 0.08, WHITE, WHITE_NIGHT);
    for (let x = l; x <= r; x += 1.8) mullion(g, udxSouth, x, 5.53, 6.57, 4.6, 0.065);
  }
  // The screen has its own dark recess and an independent outer frame.
  panel(g, udxSouth, -6.18, 6.18, 11.56, 18.94, 0.73, DARK, DARK_NIGHT);
  for (const x of [-6.22, 6.22]) {
    mullion(g, udxSouth, x, 11.53, 18.98, 1.04, 0.16, WHITE, WHITE_NIGHT);
  }
  rail(g, udxSouth, -6.22, 6.22, 11.52, 1.04, 0.17, WHITE, WHITE_NIGHT);
  rail(g, udxSouth, -6.22, 6.22, 18.98, 1.04, 0.17, WHITE, WHITE_NIGHT);

  // Permanent name signs flank the video in the same bright canopy band.
  panel(g, udxSouth, -19.15, -6.42, 12.9, 14.95, 0.76, [0.63, 0.68, 0.66], [0.16, 0.19, 0.19]);
  panel(g, udxSouth, 6.42, 18.2, 12.9, 14.95, 0.76, [0.63, 0.68, 0.66], [0.16, 0.19, 0.19]);
  for (const [left, right] of [
    [-19.28, -6.3],
    [6.3, 18.32],
  ]) {
    for (const y of [12.77, 15.08])
      rail(g, udxSouth, left, right, y, 0.88, 0.1, WHITE, WHITE_NIGHT);
  }

  // A second band of set-back windows completes the station-facing podium.
  panel(g, udxSouth, -20.45, 20.45, 18.95, 21.42, 0.07, GLASS, GLASS_NIGHT);
  for (let x = -19.8; x <= 19.8; x += 1.82) {
    mullion(g, udxSouth, x, 19.05, 21.34, 0.24, 0.065, WHITE, WHITE_NIGHT);
  }
  rail(g, udxSouth, -20.4, 20.4, 19.0, 0.28, 0.14, WHITE, WHITE_NIGHT);
}

function railSideEast(g: DetailGeometry): void {
  const length = Math.hypot(1889.84 - 1875.69, -3219.33 + 3079.08);
  panel(g, udxEast, -length / 2 + 0.1, length / 2 - 0.1, 0.2, 23.45, 0.04, DARK, DARK_NIGHT);

  // Slender glazed bays run alongside the station tracks beneath the broad glass office block.
  const first = -length / 2 + 1.25;
  const pitch = 9.15;
  for (let i = 0; first + i * pitch < length / 2 - 1; i++) {
    const left = first + i * pitch;
    const right = Math.min(left + 7.72, length / 2 - 0.55);
    const restaurant = i % 4 === 1 || i % 7 === 4;
    panel(g, udxEast, left, right, 0.65, 8.5, 0.18, GLASS, restaurant ? WARM_NIGHT : GLASS_NIGHT);
    panel(g, udxEast, left, right, 9.1, 21.05, 0.16, GLASS, i % 5 === 2 ? WARM_NIGHT : GLASS_NIGHT);
    if (restaurant) {
      panel(g, udxEast, left + 0.42, right - 0.42, 1.2, 2.55, 0.26, AMBER, [0.65, 0.29, 0.07]);
      rail(g, udxEast, left + 0.3, right - 0.3, 8.13, 0.3, 0.08, AMBER, AMBER_NIGHT);
    }
    for (const s of [left - 0.25, right + 0.24]) {
      mullion(g, udxEast, s, 0.35, 21.3, 0.3, 0.19, WHITE, WHITE_NIGHT);
    }
    for (const y of [4.6, 8.68, 13.15, 17.25, 21.2]) {
      rail(g, udxEast, left, right, y, 0.3, 0.105, WHITE, WHITE_NIGHT);
    }
  }

  // The projecting dining ledge echoes the deep horizontal rails around UDX.
  for (const y of [0.45, 8.82, 21.55, 23.35]) {
    rail(
      g,
      udxEast,
      -length / 2 + 0.2,
      length / 2 - 0.2,
      y,
      0.52,
      y === 8.82 || y === 21.55 ? 0.38 : 0.23,
      WHITE,
      WHITE_NIGHT,
    );
  }
}

export function buildUdxPodium(): BufferGeometry {
  const g = new DetailGeometry();
  plazaSouth(g);
  railSideEast(g);
  return g.build();
}
