import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { magnetPoint as at, magnetWestPoint as west } from './shibuya-fronts.ts';

const WALL: Color = [0.64, 0.67, 0.67];
const WALL_NIGHT: Color = [0.16, 0.17, 0.19];
const GLASS: Color = [0.055, 0.105, 0.13];
const GLASS_NIGHT: Color = [0.018, 0.035, 0.047];
const LIT: Color = [0.4, 0.22, 0.09];
const METAL: Color = [0.34, 0.39, 0.4];
const METAL_NIGHT: Color = [0.078, 0.102, 0.13];
const RED: Color = [0.6, 0.035, 0.055];
const RED_NIGHT: Color = [0.18, 0.008, 0.018];

export function buildMagnetDetails(): BufferGeometry {
  const g = new DetailGeometry();
  const south = (
    left: number,
    right: number,
    bottom: number,
    top: number,
    depth: number,
    day: Color,
    night: Color,
  ) =>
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
  const westPanel = (
    left: number,
    right: number,
    bottom: number,
    top: number,
    depth: number,
    day: Color,
    night: Color,
  ) =>
    g.quad(
      [
        west(left, bottom, depth),
        west(right, bottom, depth),
        west(left, top, depth),
        west(right, top, depth),
      ],
      day,
      night,
    );
  const southBeam = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    d: number,
    w: number,
    day = METAL,
    night = METAL_NIGHT,
  ) => g.beam(at(x1, y1, d), at(x2, y2, d), w, day, night);
  const westBeam = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    d: number,
    w: number,
    day = METAL,
    night = METAL_NIGHT,
  ) => g.beam(west(x1, y1, d), west(x2, y2, d), w, day, night);

  // The shallow south face is divided into dark glass bays under silver bands.
  south(-7.84, 7.84, 0.35, 31.4, -0.1, GLASS, GLASS_NIGHT);
  south(-3.8, 4.18, 31.4, 42.35, -0.1, GLASS, GLASS_NIGHT);
  south(4.18, 7.8, 31.4, 41.4, -0.1, GLASS, GLASS_NIGHT);
  for (let x = -7.45; x < 7.4; x += 1.68) {
    const right = Math.min(x + 1.48, 7.45);
    south(x, right, 1.1, 4.45, 0.22, GLASS, LIT);
    south(x, right, 5.3, 8.45, 0.22, GLASS, Math.round(x) % 3 === 0 ? LIT : GLASS_NIGHT);
    south(x, right, 9.3, 13.15, 0.22, GLASS, Math.round(x) % 4 === 0 ? LIT : GLASS_NIGHT);
    southBeam(x - 0.05, 0.8, x - 0.05, 13.25, 0.34, 0.105);
  }
  for (const y of [0.75, 4.76, 8.78, 13.45, 18.55, 24.05]) {
    southBeam(-7.65, y, 7.65, y, 0.3, 0.14);
  }

  // Cool highlights break up the dark glass around the recessed video wall.
  for (const x of [-7.56, -6.1, -4.77, 4.77, 6.1, 7.56]) {
    southBeam(x, 13.4, x, 31.15, 0.16, 0.08);
  }
  for (const y of [14.3, 17.7, 27.6, 30.6]) {
    southBeam(-7.6, y, 7.6, y, 0.18, 0.09);
  }
  for (let x = -3.6; x < 7.6; x += 1.45) {
    southBeam(x, 31.4, x, 41.32, 0.29, 0.075);
  }
  // The animated screen opening remains clear. A silver bezel sits just outside it.
  southBeam(-4.48, 18.87, -4.48, 23.94, 0.39, 0.18);
  southBeam(4.48, 18.87, 4.48, 23.94, 0.39, 0.18);
  southBeam(-4.48, 18.87, 4.48, 18.87, 0.39, 0.15);
  southBeam(-4.48, 23.94, 4.48, 23.94, 0.39, 0.15);

  // The name fascia is framed around a separate daylight print.
  south(-5.72, 5.72, 24.2, 27.05, 0.34, [0.08, 0.12, 0.14], [0.018, 0.026, 0.031]);
  for (const x of [-5.78, 5.78]) southBeam(x, 24.12, x, 27.12, 0.46, 0.18, WALL, METAL_NIGHT);
  for (const y of [24.12, 27.12]) southBeam(-5.78, y, 5.78, y, 0.46, 0.18, WALL, METAL_NIGHT);
  south(-7.6, -5.9, 27.55, 30.85, 0.24, GLASS, GLASS_NIGHT);
  south(5.9, 7.6, 27.55, 30.85, 0.24, GLASS, GLASS_NIGHT);
  for (let x = -3.67; x < 7.3; x += 1.45) {
    south(
      x,
      Math.min(x + 1.23, 7.35),
      32.2,
      35.8,
      0.22,
      GLASS,
      x > -3 && x < 2 ? LIT : GLASS_NIGHT,
    );
  }

  // The crown follows the building's stepped roof rather than flattening it.
  southBeam(-7.75, 31.34, -3.82, 31.34, 0.24, 0.32, WALL, METAL_NIGHT);
  southBeam(-3.82, 42.17, 4.19, 42.17, 0.24, 0.36, WALL, METAL_NIGHT);
  southBeam(4.19, 41.34, 7.75, 41.34, 0.24, 0.32, WALL, METAL_NIGHT);
  southBeam(-3.82, 31.5, -3.82, 42.35, 0.2, 0.2, METAL, METAL_NIGHT);
  southBeam(4.19, 31.5, 4.19, 41.5, 0.2, 0.2, METAL, METAL_NIGHT);
  for (const y of [30.95, 36.45, 41.95]) southBeam(-3.7, y, 4.08, y, 0.22, 0.14);
  southBeam(4.3, 36.2, 7.65, 36.2, 0.22, 0.14);

  // The white west parapet ends at 34.2 m, below the inset glass crown.
  westPanel(0, 46.9, 0.35, 34.15, 0.12, WALL, WALL_NIGHT);
  for (let x = 0.5; x < 46.9; x += 2.6) {
    westBeam(x, 11, x, 34.1, 0.15, 0.035);
  }
  for (const y of [12, 15, 18, 21, 24, 27, 30, 33]) {
    westBeam(0.1, y, 46.8, y, 0.15, 0.035);
  }
  for (const y of [14, 22.5, 28]) {
    for (const [l, r] of [
      [0, 35.5],
      [40.2, 46.9],
    ]) {
      westPanel(l, r, y, y + 0.84, 0.22, GLASS, GLASS_NIGHT);
    }
  }
  for (const [l, r, h] of [
    [0.5, 4, 10.5],
    [5.6, 29.6, 12],
    [31.6, 44.5, 7.15],
  ]) {
    westPanel(l, r, 0.35, h, 0.24, GLASS, GLASS_NIGHT);
    for (let x = l + 0.1; x < r - 1.6; x += 1.85) {
      westPanel(x, x + 1.6, 0.65, 4.0, 0.28, GLASS, LIT);
      westBeam(x, 0.4, x, h, 0.36, 0.095);
    }
    for (let y = 5; y < h - 0.6; y += 3.6) {
      westPanel(l, r, y, y + 0.18, 0.28, WALL, [0.54, 0.41, 0.26]);
      westPanel(l, r, y + 0.19, y + 0.55, 0.28, GLASS, [0.13, 0.12, 0.095]);
    }
    westBeam(l, 4.25, r, 4.25, 0.42, 0.23, RED, RED_NIGHT);
    westBeam(l, h, r, h, 0.36, 0.25);
  }
  westBeam(0, 34, 46.9, 34, 0.27, 0.25);
  // Fold the ribbon windows over the bevel towards Hachiko Square.
  const bevel = (y: number) =>
    [west(46.9, y, 0.12), at(-14.93, y, -5.83), at(-7.84, y, -0.1)] as const;
  function wrap(bottom: number, top: number, day: Color, night: Color) {
    const b = bevel(bottom),
      t = bevel(top);
    for (let i = 0; i < 2; i++) g.quad([b[i], b[i + 1], t[i], t[i + 1]], day, night);
  }
  wrap(0.35, 4.05, GLASS, LIT);
  wrap(4.05, 4.36, RED, RED_NIGHT);
  wrap(4.36, 10.5, GLASS, GLASS_NIGHT);
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    g.beam(
      at(-14.93 + 7.09 * t, 0.35, -5.83 + 5.73 * t),
      at(-14.93 + 7.09 * t, 10.5, -5.83 + 5.73 * t),
      0.16,
      METAL,
      METAL_NIGHT,
    );
  }
  let base = 10.5;
  for (const y of [14, 22.5, 28]) {
    wrap(base, y, WALL, WALL_NIGHT);
    wrap(y, y + 0.84, GLASS, GLASS_NIGHT);
    base = y + 0.84;
  }
  wrap(base, 31.4, WALL, WALL_NIGHT);
  for (const y of [12, 15, 18, 21, 24, 27, 30]) {
    const [a, b, c] = bevel(y);
    g.beam(a, b, 0.045, METAL, METAL_NIGHT);
    g.beam(b, c, 0.045, METAL, METAL_NIGHT);
  }
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const x = -14.93 + 7.09 * t,
      d = -5.83 + 5.73 * t;
    g.beam(at(x, 10.5, d), at(x, 31.4, d), 0.055, METAL, METAL_NIGHT);
  }
  return g.build();
}
