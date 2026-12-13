import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { yunika } from './shinjuku-fronts.ts';

const BLACK: Color = [0.035, 0.046, 0.058];
const BLACK_NIGHT: Color = [0.008, 0.014, 0.021];
const GLASS: Color = [0.13, 0.19, 0.23];
const GLASS_NIGHT: Color = [0.018, 0.033, 0.047];
const METAL: Color = [0.55, 0.59, 0.59];
const METAL_NIGHT: Color = [0.065, 0.082, 0.092];
const LIT: Color = [0.9, 0.48, 0.16];
const TICKER: Color = [1.1, 0.035, 0.09];

const panel = yunika.panel;

function rail(
  mesh: DetailGeometry,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = METAL,
  night: Color = METAL_NIGHT,
): void {
  yunika.rail(mesh, left, right, y, depth, width, day, night);
}

function facade(mesh: DetailGeometry): void {
  const length = yunika.length;
  // Dark curtain wall behind the real exterior screen and its ad bands.
  panel(mesh, 0, length, 0.2, 49.0, -0.16, BLACK, BLACK_NIGHT);

  // The curved retail podium uses narrow glass bays and warm interior floors.
  for (let floor = 0; floor < 5; floor++) {
    const bottom = 0.7 + floor * 3.65;
    const top = bottom + 2.75;
    panel(mesh, 0.15, length - 0.15, bottom, top, 0.12, GLASS, GLASS_NIGHT);
    // Ceiling strips and lit display shelves sit behind the thin window grid.
    for (let bay = 0; bay < 27; bay++) {
      const s = 0.22 + bay * 1.44;
      const warm = (bay * 5 + floor * 3) % 11 < 4;
      if (warm || floor === 0) {
        panel(
          mesh,
          s,
          s + 1.42,
          bottom,
          top,
          0.16,
          GLASS,
          warm ? [0.24, 0.17, 0.105] : [0.11, 0.15, 0.18],
        );
        panel(
          mesh,
          s,
          s + 1.42,
          top - 0.29,
          top - 0.1,
          0.19,
          METAL,
          warm ? [0.89, 0.65, 0.37] : [0.54, 0.77, 0.89],
        );
        panel(mesh, s + 0.17, s + 1.24, bottom + 0.1, bottom + 0.8, 0.2, BLACK, BLACK_NIGHT);
      }
      panel(mesh, s, s + 0.085, bottom, top, 0.25, METAL, METAL_NIGHT);
    }
    rail(mesh, 0, length, top + 0.18, 0.28, 0.13);
    if (floor < 4) {
      rail(mesh, 0.1, length - 0.1, bottom + 0.43, 0.3, 0.035, LIT, [0.22, 0.09, 0.025]);
    }
  }
  rail(mesh, 0, length, 18.45, 0.32, 0.22, METAL, METAL_NIGHT);

  // Thin illuminated ticker below the large three-panel video.
  rail(mesh, 0.2, length - 0.2, 19.05, 0.34, 0.12, METAL, METAL_NIGHT);
  rail(mesh, 0.2, length - 0.2, 20.55, 0.34, 0.12, TICKER, [0.62, 0.008, 0.025]);
  // Keep the animated video between y=21 and 28.36 open.
  rail(mesh, 0, length, 20.78, 0.38, 0.2, METAL, METAL_NIGHT);
  rail(mesh, 0, length, 28.55, 0.38, 0.2, METAL, METAL_NIGHT);

  // The dark name band carries the daylight YUNIKA lettering.
  panel(mesh, 0.12, length - 0.12, 28.65, 31.35, 0.24, BLACK, BLACK_NIGHT);
  for (const y of [28.52, 31.48]) rail(mesh, 0.1, length - 0.1, y, 0.39, 0.14);
  for (let s = 0.55; s < length; s += 1.65) {
    mesh.beam(yunika.at(s, 28.8, 0.43), yunika.at(s, 31.3, 0.43), 0.07, METAL, METAL_NIGHT);
  }

  // Bright cladding behind three separate upper-floor advertisement panels.
  panel(mesh, 0.12, length - 0.12, 31.6, 43.0, 0.2, [0.65, 0.69, 0.68], [0.245, 0.265, 0.29]);
  for (const [left, right] of [
    [2.0, 11.0],
    [15.0, 24.0],
    [28.0, 37.0],
  ]) {
    panel(mesh, left, right, 32.85, 41.85, 0.42, [0.11, 0.16, 0.19], BLACK_NIGHT);
    for (const s of [left - 0.16, right + 0.16]) {
      mesh.beam(yunika.at(s, 32.65, 0.5), yunika.at(s, 42.02, 0.5), 0.16, METAL, METAL_NIGHT);
    }
  }
  for (const y of [31.55, 42.88]) rail(mesh, 0.1, length - 0.1, y, 0.42, 0.22);

  // The black crown holds two daylight Alpen nameplates. Fine ribs follow its curve.
  panel(mesh, 0.1, length - 0.1, 43.05, 48.95, 0.18, BLACK, BLACK_NIGHT);
  for (const y of [43.05, 48.9]) rail(mesh, 0, length, y, 0.36, 0.2);
  for (let s = 0.4; s < length; s += 1.3) {
    mesh.beam(yunika.at(s, 43.25, 0.31), yunika.at(s, 48.8, 0.31), 0.065, METAL, METAL_NIGHT);
  }
  for (const [left, right] of [
    [1, 18],
    [21, 38],
  ]) {
    panel(mesh, left, right, 43.8, 48.2, 0.48, [0.055, 0.085, 0.11], BLACK_NIGHT);
    for (const y of [43.68, 48.32]) rail(mesh, left - 0.12, right + 0.12, y, 0.55, 0.12);
  }
}

export function buildYunikaDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  facade(mesh);
  return mesh.build();
}
