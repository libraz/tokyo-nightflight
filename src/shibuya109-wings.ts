import type { BufferGeometry } from 'three';
import { frontage } from './frontage.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { southPoint as south } from './shibuya109.ts';

const SILVER: Color = [0.62, 0.68, 0.71];
const SILVER_NIGHT: Color = [0.075, 0.095, 0.12];
const METAL: Color = [0.36, 0.43, 0.46];
const METAL_NIGHT: Color = [0.045, 0.065, 0.085];
const GLASS: Color = [0.095, 0.2, 0.27];
const GLASS_NIGHT: Color = [0.025, 0.06, 0.1];
const WARM: Color = [0.39, 0.25, 0.14];
const WARM_NIGHT: Color = [0.22, 0.11, 0.045];
const PINK: Color = [0.92, 0.19, 0.42];
const PINK_NIGHT: Color = [0.42, 0.025, 0.11];
const DARK: Color = [0.025, 0.045, 0.065];
const DARK_NIGHT: Color = [0.012, 0.025, 0.04];

// The opposite street wall is the surveyed long diagonal across the rear of
// the block. Its local X axis starts at the measured eastern endpoint.
const northLength = Math.hypot(48.15, 22.7);
const northAxis = frontage(-4793.01, 1371.39, -4841.16, 1348.69);
const north = (s: number, y: number, d: number) => northAxis(s - northLength / 2, y, d);

function panel(
  g: DetailGeometry,
  at: (s: number, y: number, d: number) => readonly [number, number, number],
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
  at: (s: number, y: number, d: number) => readonly [number, number, number],
  s1: number,
  y1: number,
  d1: number,
  s2: number,
  y2: number,
  d2: number,
  width: number,
  day: Color = METAL,
  night: Color = METAL_NIGHT,
): void {
  g.beam(at(s1, y1, d1), at(s2, y2, d2), width, day, night);
}

function storefront(
  g: DetailGeometry,
  at: (s: number, y: number, d: number) => readonly [number, number, number],
  length: number,
  northSide: boolean,
): void {
  const width = length;
  // Silver folded panels establish a strong horizontal facade above the shops.
  panel(g, at, 0.12, width - 0.12, 9.3, 31.2, 0.06, SILVER, SILVER_NIGHT);
  for (const y of [9.25, 15.05, 20.85, 26.65, 31.25]) {
    rail(g, at, 0.08, y, 0.22, width - 0.08, y, 0.22, y === 31.25 ? 0.26 : 0.13);
  }
  // Recessed slit windows catch narrow warm reflections between the metal courses.
  for (const y of [11, 16.8, 22.6, 28.4]) {
    panel(g, at, 0.38, width - 0.38, y, y + 0.94, 0.12, DARK, DARK_NIGHT);
    for (let s = 0.65; s < width - 0.3; s += 1.68) {
      const bright = Math.floor(s * 1.7 + y) % 5 < 2;
      panel(
        g,
        at,
        s,
        Math.min(s + 1.22, width - 0.48),
        y + 0.13,
        y + 0.81,
        0.19,
        GLASS,
        bright ? WARM_NIGHT : GLASS_NIGHT,
      );
      rail(g, at, s - 0.04, y - 0.035, 0.21, s - 0.04, y + 0.97, 0.21, 0.075);
    }
  }
  // Fine seams divide the bright metal panels into tall, measured cassettes.
  for (let s = 0.55; s < width; s += 2.8) {
    rail(g, at, s, 9.48, 0.11, s, 31.1, 0.11, 0.055, METAL, METAL_NIGHT);
  }

  // Shopfront glazing makes the street level read as a department store.
  panel(g, at, 0.12, width - 0.12, 0.2, 8.7, 0.05, DARK, DARK_NIGHT);
  for (let floor = 0; floor < 2; floor++) {
    const bottom = 0.55 + floor * 4.05;
    const top = bottom + 3.28;
    for (let s = 0.32; s < width - 0.3; s += 2.08) {
      const end = Math.min(s + 1.78, width - 0.2);
      const lit = (Math.floor(s * 2) + floor) % 4 !== 1;
      panel(g, at, s, end, bottom, top, 0.13, lit ? WARM : GLASS, lit ? WARM_NIGHT : GLASS_NIGHT);
      rail(g, at, s - 0.04, bottom - 0.08, 0.22, s - 0.04, top + 0.08, 0.22, 0.11);
      rail(g, at, s, bottom + 1.25, 0.23, end, bottom + 1.25, 0.23, 0.045, METAL, METAL_NIGHT);
    }
  }
  for (const y of [0.42, 4.53, 8.72]) {
    rail(g, at, 0.08, y, 0.23, width - 0.08, y, 0.23, 0.16, SILVER, SILVER_NIGHT);
  }
  // A dark recess and pink canopy pick out the retail entrance.
  if (!northSide) {
    panel(g, at, 3.2, 16.0, 0.42, 4.1, 0.27, DARK, DARK_NIGHT);
    for (const s of [3.55, 6.1, 8.65, 11.2, 13.75, 15.65]) {
      rail(g, at, s, 0.5, 0.34, s, 4.0, 0.34, 0.08, SILVER, METAL_NIGHT);
    }
    rail(g, at, 2.95, 4.3, 0.58, 16.3, 4.3, 0.58, 0.3, PINK, PINK_NIGHT);
    rail(g, at, 2.95, 4.55, 0.48, 16.3, 4.55, 0.48, 0.1, SILVER, SILVER_NIGHT);
    // The daylight fascia panels have a clear printed opening on their face.
    panel(g, at, 2.8, 16.2, 5.0, 8.05, 0.44, DARK, DARK_NIGHT);
    rail(g, at, 2.62, 4.88, 0.52, 16.38, 4.88, 0.52, 0.13);
    rail(g, at, 2.62, 8.17, 0.52, 16.38, 8.17, 0.52, 0.13);
  }
}

function adTruss(g: DetailGeometry): void {
  // Outer truss and rear braces frame the 109 forum wall-jack panel.
  const l = 31.6;
  const r = 39.4;
  const b = 8.72;
  const t = 19.28;
  panel(g, south, l + 0.12, r - 0.12, b + 0.12, t - 0.12, 0.42, DARK, DARK_NIGHT);
  for (const s of [l, r]) {
    rail(g, south, s, b, 0.5, s, t, 0.5, 0.22, SILVER, METAL_NIGHT);
    rail(g, south, s, b - 0.3, 0.22, s, t + 0.3, 0.22, 0.17, METAL, METAL_NIGHT);
  }
  for (const y of [b, t]) {
    rail(g, south, l, y, 0.5, r, y, 0.5, 0.22, SILVER, METAL_NIGHT);
    rail(g, south, l - 0.35, y, 0.22, r + 0.35, y, 0.22, 0.17, METAL, METAL_NIGHT);
  }
  for (const s of [l + 0.25, r - 0.25]) {
    rail(g, south, s, b + 0.15, 0.27, s, t - 0.15, 0.27, 0.12, PINK, PINK_NIGHT);
  }
  // Triangulated gussets remain outside the print area.
  for (let y = b + 0.2; y < t - 1; y += 2.1) {
    rail(g, south, l - 0.35, y, 0.24, l - 0.35, y + 1.75, 0.24, 0.1);
    rail(g, south, r + 0.35, y, 0.24, r + 0.35, y + 1.75, 0.24, 0.1);
  }
}

export function build109Wings(): BufferGeometry {
  const g = new DetailGeometry();
  storefront(g, south, 42.37, false);
  storefront(g, north, northLength, true);
  // Finish the short returns on either side of the drum.
  for (const [x, z, ex, ez] of [
    [-4795.64, 1386.41, -4794.35, 1382.53],
    [-4794.4, 1373.55, -4793.01, 1371.39],
  ]) {
    const wall = frontage(x, z, ex, ez);
    const half = Math.hypot(ex - x, ez - z) / 2;
    panel(g, wall, -half, half, 0.2, 31.25, 0.18, DARK, DARK_NIGHT);
    for (let y = 1; y < 30; y += 3.9) {
      panel(g, wall, -half + 0.08, half - 0.08, y, y + 2.95, 0.28, GLASS, GLASS_NIGHT);
      rail(g, wall, -half, y + 3, 0.32, half, y + 3, 0.32, 0.09);
    }
  }
  adTruss(g);
  return g.build();
}
