import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { yodoCrown, yodoFront, yodoSigns } from './yodobashi.ts';

type Front = typeof yodoFront;

const STEEL: Color = [0.53, 0.57, 0.58];
const STEEL_DARK: Color = [0.21, 0.25, 0.27];
const STEEL_NIGHT: Color = [0.08, 0.09, 0.105];
const STEEL_PINK: Color = [0.6, 0.54, 0.58];
const PINK_GLOW: Color = [0.13, 0.055, 0.095];
const DARK: Color = [0.035, 0.05, 0.06];
const DARK_NIGHT: Color = [0.009, 0.014, 0.019];
const GLASS: Color = [0.105, 0.18, 0.2];
const WARM_GLOW: Color = [0.32, 0.17, 0.065];
const LIGHT: Color = [0.82, 0.68, 0.43];

function fin(
  g: DetailGeometry,
  front: Front,
  s: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color = STEEL,
  night: Color = STEEL_NIGHT,
): void {
  g.beam(front.at(s, bottom, depth), front.at(s, top, depth), width, day, night);
}

function facadeShell(g: DetailGeometry): void {
  // The low retail facade follows the measured bow in the west wall.
  yodoFront.panel(g, 0.2, yodoFront.length - 0.2, 1.75, 44.35, 0.35, STEEL_DARK, DARK_NIGHT);

  // Broad, dark cladding bands divide the sign wall into retail levels.
  for (const y of [8.5, 11.4, 40.7, 44.05]) {
    yodoFront.rail(
      g,
      0.2,
      yodoFront.length - 0.2,
      y,
      0.58,
      y === 11.4 ? 0.62 : 0.32,
      STEEL,
      STEEL_NIGHT,
    );
  }

  // Entry level glass and warm display bays under the projecting canopy.
  for (let i = 0; i < 15; i++) {
    const left = 2.5 + i * 8.25;
    const right = Math.min(left + 7.75, yodoFront.length - 2.5);
    const active = i % 4 !== 1;
    yodoFront.panel(
      g,
      left,
      right,
      2.05,
      8.18,
      0.49,
      GLASS,
      active && i % 3 === 0 ? WARM_GLOW : DARK_NIGHT,
    );
    fin(g, yodoFront, left - 0.18, 1.95, 8.35, 0.66, 0.16, STEEL, STEEL_NIGHT);
    if (active) {
      yodoFront.rail(g, left + 0.2, right - 0.2, 7.86, 0.72, 0.08, LIGHT, WARM_GLOW);
    }
  }
  yodoFront.rail(g, 2.2, yodoFront.length - 2.2, 2.02, 0.69, 0.18, STEEL, STEEL_NIGHT);

  // A lit canopy marks the main entrance and casts a thin highlight on the curve.
  yodoFront.panel(g, 2, yodoFront.length - 2, 8.25, 8.52, 1.08, STEEL_DARK, DARK_NIGHT);
  yodoFront.rail(g, 2, yodoFront.length - 2, 8.5, 1.12, 0.08, LIGHT, [0.18, 0.09, 0.03]);
  yodoFront.rail(g, 2, yodoFront.length - 2, 8.24, 1.1, 0.12, STEEL, STEEL_NIGHT);

  // Narrow silver mullions stand between the oversized product displays.
  // Spacing leaves generous uninterrupted areas for the framed printed panels.
  for (let s = 2; s < yodoFront.length - 2; s += 6.5) {
    fin(g, yodoFront, s, 11.7, 40.45, 0.6, 0.16, STEEL, STEEL_NIGHT);
  }
  for (const y of [12.1, 39.95]) {
    yodoFront.rail(g, 1.8, yodoFront.length - 1.8, y, 0.65, 0.18, STEEL, STEEL_NIGHT);
  }
}

function framedAds(g: DetailGeometry): void {
  for (const sign of yodoSigns) {
    const front = sign.front;
    // The black recess and narrow metal surround sit behind the printed face.
    front.panel(
      g,
      sign.l - 0.13,
      sign.r + 0.13,
      sign.b - 0.13,
      sign.t + 0.13,
      sign.d - 0.2,
      DARK,
      DARK_NIGHT,
    );
    front.rail(
      g,
      sign.l - 0.14,
      sign.r + 0.14,
      sign.b - 0.09,
      sign.d - 0.07,
      0.13,
      STEEL,
      STEEL_NIGHT,
    );
    front.rail(
      g,
      sign.l - 0.14,
      sign.r + 0.14,
      sign.t + 0.09,
      sign.d - 0.07,
      0.13,
      STEEL,
      STEEL_NIGHT,
    );
    fin(
      g,
      front,
      sign.l - 0.08,
      sign.b - 0.1,
      sign.t + 0.1,
      sign.d - 0.07,
      0.13,
      STEEL,
      STEEL_NIGHT,
    );
    fin(
      g,
      front,
      sign.r + 0.08,
      sign.b - 0.1,
      sign.t + 0.1,
      sign.d - 0.07,
      0.13,
      STEEL,
      STEEL_NIGHT,
    );
    // Warm light strips frame each poster, especially visible after dark.
    fin(g, front, sign.l - 0.23, sign.b + 0.18, sign.t - 0.18, 0.83, 0.045, LIGHT, WARM_GLOW);
    fin(g, front, sign.r + 0.23, sign.b + 0.18, sign.t - 0.18, 0.83, 0.045, LIGHT, WARM_GLOW);
  }
}

function crown(g: DetailGeometry): void {
  const left = 0.2;
  const right = yodoCrown.length - 0.2;
  const bottom = 42.2;
  const top = 63.64;

  // A pale metallic drum rises above the advertising wall.
  // Uplights along the setback wash the lower ribs more strongly.
  const base: Color = [0.34, 0.15, 0.24];
  const rim: Color = [0.042, 0.033, 0.044];
  const { at } = yodoCrown;
  yodoCrown.spans(left, right, (l, r) => {
    g.quad(
      [at(l, bottom, 0.35), at(r, bottom, 0.35), at(l, top, 0.35), at(r, top, 0.35)],
      STEEL_PINK,
      PINK_GLOW,
      [base, base, rim, rim],
    );
  });

  // Fine, closely spaced ribs catch the light across the curved upper level.
  for (let s = left; s <= right; s += 0.82) {
    fin(g, yodoCrown, s, bottom + 0.35, top - 0.52, 0.62, 0.11, STEEL, PINK_GLOW);
  }
  for (const y of [42.55, 46.5, 50.6, 54.7, 58.8, 62.72]) {
    yodoCrown.rail(g, left, right, y, 0.58, y === 62.72 ? 0.2 : 0.09, STEEL, PINK_GLOW);
  }

  // Slim luminous edge strips follow the continuous curved crown.
  yodoCrown.rail(g, left, right, 42.35, 0.78, 0.1, LIGHT, [0.32, 0.11, 0.18]);
  yodoCrown.rail(g, left, right, 63.52, 0.79, 0.18, LIGHT, [0.85, 0.64, 0.48]);
}

function spotlights(g: DetailGeometry): void {
  for (let s = 2.5; s < yodoFront.length - 2.5; s += 5) {
    yodoFront.rail(g, s - 0.22, s + 0.22, 40.85, 0.88, 0.16, STEEL, STEEL_NIGHT);
    fin(g, yodoFront, s, 40.42, 40.84, 1.02, 0.09, LIGHT, WARM_GLOW);
  }
}

export function buildYodobashiDetails(): BufferGeometry {
  const geometry = new DetailGeometry();
  facadeShell(geometry);
  framedAds(geometry);
  spotlights(geometry);
  crown(geometry);
  return geometry.build();
}
