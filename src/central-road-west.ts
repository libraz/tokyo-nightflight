import type { BufferGeometry } from 'three';
import { bladePoint, west } from './central-road.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

const WALL: Color = [0.12, 0.16, 0.18];
const WALL_NIGHT: Color = [0.018, 0.028, 0.04];
const GLASS: Color = [0.07, 0.14, 0.2];
const GLASS_NIGHT: Color = [0.04, 0.085, 0.12];
const WARM: Color = [0.64, 0.32, 0.1];
const WARM_NIGHT: Color = [0.55, 0.19, 0.035];
const CHROME: Color = [0.51, 0.58, 0.6];
const CHROME_NIGHT: Color = [0.08, 0.11, 0.14];
const GOLD: Color = [0.94, 0.56, 0.14];
const GOLD_NIGHT: Color = [1.15, 0.27, 0.025];
const RED: Color = [0.74, 0.035, 0.07];
const RED_NIGHT: Color = [0.56, 0.01, 0.03];
const CYAN: Color = [0.1, 0.57, 0.68];
const CYAN_NIGHT: Color = [0.025, 0.37, 0.55];

function strip(
  g: DetailGeometry,
  s1: number,
  s2: number,
  y1: number,
  y2: number,
  d: number,
  width: number,
  color: Color,
  glow: Color,
): void {
  g.beam(west.at(s1, y1, d), west.at(s2, y2, d), width, color, glow);
}

function frontage(g: DetailGeometry): void {
  west.panel(g, 0.06, west.length - 0.06, 0.2, 33.59, 0.05, WALL, WALL_NIGHT);
  // Bronze fins pick out the side windows between the tenant lightboxes.
  for (let i = 0; i < 7; i++) {
    const s = 11.35 + i * 2.3;
    strip(g, s, s, 7.6, 32.5, 0.32, 0.14, GOLD, [0.35, 0.11, 0.018]);
    for (let floor = 0; floor < 6; floor++) {
      const b = 8.2 + floor * 4.13;
      west.panel(
        g,
        s + 0.14,
        s + 2.05,
        b,
        b + 3.35,
        0.14,
        GLASS,
        (floor + i * 3) % 5 === 1 ? [0.23, 0.11, 0.055] : GLASS_NIGHT,
      );
    }
  }
  // Deep storefront glazing sits beneath the layered signboards.
  for (const [l, r] of [
    [0.45, 3.75],
    [4.95, 8.35],
    [11.15, 14.55],
    [15.05, 18.25],
    [19.45, 22.55],
    [23.05, 26.95],
  ]) {
    west.panel(g, l, r, 0.42, 3.95, 0.16, GLASS, GLASS_NIGHT);
    let bay = 0;
    for (let s = l + 0.08; s < r - 0.2; s += 1.05, bay++) {
      const lit = (bay + Math.round(l * 2)) % 3 !== 0;
      west.panel(
        g,
        s,
        Math.min(s + 0.78, r - 0.08),
        0.56,
        3.72,
        0.22,
        lit ? WARM : GLASS,
        lit ? WARM_NIGHT : GLASS_NIGHT,
      );
      strip(g, s - 0.06, s - 0.06, 0.4, 4, 0.3, 0.085, CHROME, CHROME_NIGHT);
    }
    strip(g, l, r, 4.08, 4.08, 0.32, 0.16, CHROME, CHROME_NIGHT);
  }
  // Two lit fascia boxes leave the printed faces clear of their metal edging.
  for (const [l, r, b, t] of [
    [0.3, 8.42, 4.05, 7.25],
    [0.3, 8.42, 8.85, 12.15],
    [11.3, 24.5, 4.05, 7.25],
    [19, 25, 13.85, 19.25],
  ] as const) {
    west.panel(g, l, r, b, t, 0.42, WALL, WALL_NIGHT);
    for (const y of [b - 0.08, t + 0.08])
      strip(g, l - 0.08, r + 0.08, y, y, 0.55, 0.14, CHROME, CHROME_NIGHT);
    for (const s of [l - 0.08, r + 0.08])
      strip(g, s, s, b - 0.08, t + 0.08, 0.55, 0.13, CHROME, CHROME_NIGHT);
  }

  // Double vertical slot ads are framed as separate light boxes.
  for (const [l, r] of [
    [0.48, 4.22],
    [4.46, 8.28],
  ] as const) {
    west.panel(g, l, r, 14.85, 31.15, 0.4, WALL, WALL_NIGHT);
    for (const s of [l - 0.1, r + 0.1])
      strip(g, s, s, 14.7, 31.3, 0.55, 0.17, CHROME, CHROME_NIGHT);
    for (const y of [14.7, 31.3])
      strip(g, l - 0.1, r + 0.1, y, y, 0.55, 0.17, CHROME, CHROME_NIGHT);
  }

  // Ground-floor canopy with a red fascia and a close row of amber bulbs.
  west.panel(g, 0.25, 8.48, 3.48, 3.92, 1.1, RED, RED_NIGHT);
  strip(g, 0.2, 8.55, 3.94, 3.94, 1.12, 0.16, CHROME, CHROME_NIGHT);
  for (let s = 0.38; s < 8.4; s += 0.36) {
    g.beam(west.at(s, 3.91, 1.13), west.at(s, 4.09, 1.13), 0.1, GOLD, GOLD_NIGHT);
  }
  for (const s of [0.35, 2.1, 4.3, 6.5, 8.4]) {
    strip(g, s, s, 4.25, 7.18, 0.38, 0.1, RED, RED_NIGHT);
  }
  // Stepped window lintels and ribs carry the facade up to its 33.8 m parapet.
  for (let y = 13; y <= 29; y += 4) {
    strip(g, 11.0, 27.2, y, y, 0.24, 0.11, CHROME, CHROME_NIGHT);
    for (let s = 11.3; s < 27; s += 2.35)
      strip(g, s, s, y + 0.2, y + 3.2, 0.2, 0.075, CHROME, CHROME_NIGHT);
  }
  for (const y of [7.65, 12.55, 19.55, 31.8, 33.55]) {
    strip(g, 10.95, 27.3, y, y, 0.27, 0.16, CHROME, CHROME_NIGHT);
  }
  // The rounded corner folds into the side at s=8.65..10.9.
  // A diagonal lattice gives this narrow return its own bright identity.
  for (let y = 6.2; y < 30.7; y += 2.15) {
    strip(g, 8.72, 10.82, y, y + 2.1, 0.4, 0.12, CYAN, CYAN_NIGHT);
    strip(g, 8.72, 10.82, y + 2.1, y, 0.4, 0.12, RED, RED_NIGHT);
  }
  for (const s of [8.72, 9.77, 10.82]) strip(g, s, s, 5.9, 31.0, 0.42, 0.09, CHROME, CHROME_NIGHT);
  for (const y of [5.9, 11, 16.2, 21.4, 26.6, 31.1]) {
    strip(g, 8.68, 10.88, y, y, 0.42, 0.11, GOLD, GOLD_NIGHT);
  }
}

export function buildCentralWest(): BufferGeometry {
  const g = new DetailGeometry();
  frontage(g);
  // The two printed faces cover the lightbox. Frame the exposed edges.
  for (const reach of [0.52, 2.25]) {
    g.beam(bladePoint(reach, 9.4, 0), bladePoint(reach, 16.8, 0), 0.32, CHROME, CHROME_NIGHT);
  }
  for (const y of [9.5, 16.7]) {
    g.beam(bladePoint(0.05, y, 0), bladePoint(2.36, y, 0), 0.32, RED, RED_NIGHT);
  }
  return g.build();
}
