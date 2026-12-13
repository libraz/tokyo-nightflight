import type { BufferGeometry } from 'three';
import { frontage } from './frontage.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { cross } from './shinjuku-fronts.ts';

const BRONZE: Color = [0.22, 0.19, 0.15];
const BRONZE_NIGHT: Color = [0.055, 0.038, 0.026];
const GLASS: Color = [0.035, 0.095, 0.13];
const GLASS_NIGHT: Color = [0.024, 0.075, 0.13];
const WARM_GLASS: Color = [0.3, 0.16, 0.075];
const COOL_GLASS: Color = [0.06, 0.19, 0.29];
const MAGENTA_GLASS: Color = [0.19, 0.075, 0.2];
const FRAME: Color = [0.34, 0.31, 0.27];
const FRAME_NIGHT: Color = [0.052, 0.057, 0.065];
const CYAN: Color = [0.22, 0.61, 0.69];
const CYAN_NIGHT: Color = [0.025, 0.22, 0.32];
const AMBER: Color = [0.71, 0.43, 0.18];
const AMBER_NIGHT: Color = [0.36, 0.16, 0.035];

function vertical(
  g: DetailGeometry,
  s: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color,
  night: Color,
): void {
  const p = cross.at(s, bottom, depth);
  const q = cross.at(s, top, depth);
  g.beam(p, q, width, day, night);
}

function addWindowRow(g: DetailGeometry, bottom: number, top: number, row: number): void {
  const left = 0.44;
  const right = cross.length - 0.44;
  const pitch = row === 0 ? 2.48 : 2.32;
  const inset = 0.16;
  for (let s = left + inset, bay = 0; s < right - inset; s += pitch, bay++) {
    const end = Math.min(s + pitch - inset * 2, right - inset);
    const variant = (bay + row * 2) % 5;
    const tint = variant === 1 ? WARM_GLASS : variant === 3 ? MAGENTA_GLASS : COOL_GLASS;
    const glow: Color =
      row === 0
        ? variant === 1
          ? AMBER_NIGHT
          : GLASS_NIGHT
        : row === 1
          ? [0.035, 0.25, 0.38]
          : [0.3, 0.045, 0.19];
    cross.panel(g, s, end, bottom, top, 0.08, tint, glow);
    cross.panel(
      g,
      s,
      end,
      top - 0.18,
      top - 0.04,
      0.13,
      FRAME,
      row === 0 ? [0.78, 0.5, 0.25] : row === 1 ? [0.14, 0.72, 1.08] : [1, 0.19, 0.55],
    );
    // Slim bronze jambs leave generous glass between each bay.
    vertical(g, s - 0.055, bottom - 0.06, top + 0.06, 0.18, 0.095, FRAME, FRAME_NIGHT);
  }
}

function addFacade(g: DetailGeometry): void {
  // Bronze-backed curtain wall, split into curved segments by the survey path.
  cross.panel(g, 0.1, 20.4, 0.2, 13.48, -0.18, BRONZE, BRONZE_NIGHT);

  addWindowRow(g, 0.72, 3.72, 0);
  addWindowRow(g, 5.78, 8.22, 1);
  addWindowRow(g, 8.92, 11.62, 2);

  // The two printed shop names sit over dark backing within framed openings.
  cross.panel(g, 5.02, 12.98, 4.24, 5.51, 0.29, GLASS, [0.035, 0.06, 0.09]);
  cross.rail(g, 4.98, 13.02, 4.18, 0.42, 0.14, FRAME, FRAME_NIGHT);
  cross.rail(g, 4.98, 13.02, 5.57, 0.42, 0.14, FRAME, FRAME_NIGHT);
  cross.panel(g, 4.42, 16.08, 11.92, 13.29, 0.29, GLASS, [0.035, 0.06, 0.09]);
  cross.rail(g, 4.36, 16.14, 11.86, 0.43, 0.14, FRAME, FRAME_NIGHT);
  cross.rail(g, 4.36, 16.14, 13.35, 0.43, 0.14, FRAME, FRAME_NIGHT);

  // Deep entrance portals and mullions mark the three public floors.
  for (const s of [0.34, cross.length - 0.34]) {
    vertical(g, s, 0.45, 13.42, 0.2, 0.19, FRAME, FRAME_NIGHT);
  }
  for (let s = 0.65; s < cross.length - 0.5; s += 2.28) {
    vertical(g, s, 0.5, 3.92, 0.2, 0.075, FRAME, FRAME_NIGHT);
    vertical(g, s, 5.72, 8.27, 0.2, 0.075, FRAME, FRAME_NIGHT);
    vertical(g, s, 8.86, 11.69, 0.2, 0.075, FRAME, FRAME_NIGHT);
  }
  for (const y of [0.52, 4.0, 5.64, 8.36, 8.78, 11.76, 13.48]) {
    cross.rail(g, 0.18, 20.32, y, 0.18, 0.12, FRAME, FRAME_NIGHT);
  }
  // Warm ceiling strips catch the glazing between each public floor.
  for (const y of [3.83, 8.31, 11.7]) {
    cross.rail(g, 0.35, 20.15, y, 0.29, 0.045, AMBER, AMBER_NIGHT);
  }

  // A deeper central door recess interrupts the lower display glazing.
  cross.panel(g, 9.2, 11.25, 0.55, 3.78, 0.24, [0.018, 0.035, 0.051], GLASS_NIGHT);
  vertical(g, 9.2, 0.58, 3.73, 0.38, 0.09, CYAN, CYAN_NIGHT);
  vertical(g, 10.225, 0.58, 3.73, 0.38, 0.075, FRAME, FRAME_NIGHT);
  vertical(g, 11.25, 0.58, 3.73, 0.38, 0.09, CYAN, CYAN_NIGHT);

  // Narrow continuous fins express the curved, three-storey frontage.
  for (let s = 0.7; s < cross.length - 0.6; s += 2.28) {
    vertical(g, s, 0.3, 4.0, 0.26, 0.065, CYAN, CYAN_NIGHT);
    vertical(g, s, 5.62, 8.38, 0.26, 0.065, FRAME, FRAME_NIGHT);
    vertical(g, s, 8.76, 11.8, 0.26, 0.065, CYAN, CYAN_NIGHT);
  }

  // Slim frame just outside the animated screen and below the roof edge.
  vertical(g, 0.61, 13.55, 21.82, 0.22, 0.14, FRAME, FRAME_NIGHT);
  vertical(g, 19.89, 13.55, 21.82, 0.22, 0.14, FRAME, FRAME_NIGHT);
  cross.rail(g, 0.59, 19.91, 13.55, 0.22, 0.13, FRAME, FRAME_NIGHT);
  cross.rail(g, 0.59, 19.91, 21.845, 0.22, 0.07, CYAN, CYAN_NIGHT);
  // Small cyan brackets sit at the two outer corners without crossing the image.
  for (const s of [0.64, 20.0]) {
    vertical(g, s, 12.95, 13.55, 0.24, 0.075, CYAN, CYAN_NIGHT);
  }
}

/** Three-storey curved glass frontage surrounding the Cross Shinjuku screen. */
export function buildCrossDetails(): BufferGeometry {
  const g = new DetailGeometry();
  addFacade(g);
  // The narrow west wall is visible from the station beyond the screen's
  // curved tip. Continue the bronze spandrels around that corner.
  const west = frontage(-4629.62, -2305.4, -4636.87, -2288.57);
  const end = Math.hypot(7.25, 16.83) / 2;
  const bands: [number, number, Color, Color][] = [
    [0.2, 0.72, BRONZE, BRONZE_NIGHT],
    [0.72, 3.72, GLASS, GLASS_NIGHT],
    [3.72, 5.78, BRONZE, BRONZE_NIGHT],
    [5.78, 8.22, COOL_GLASS, [0.035, 0.25, 0.38]],
    [8.22, 8.92, BRONZE, BRONZE_NIGHT],
    [8.92, 11.62, MAGENTA_GLASS, [0.3, 0.045, 0.19]],
    [11.62, 13.6, BRONZE, BRONZE_NIGHT],
    [13.6, 21.86, GLASS, [0.012, 0.021, 0.035]],
  ];
  for (const [b, t, day, night] of bands) {
    const base = west(end, b, 0.12),
      top = west(end, t, 0.12);
    g.quad([west(-end, b, 0.12), base, west(-end, t, 0.12), top], day, night);
    g.quad([base, cross.at(0.1, b, -0.18), top, cross.at(0.1, t, -0.18)], day, night);
  }
  for (let s = end; s >= -end; s -= 1.54) {
    g.beam(west(s, 0.25, 0.19), west(s, 13.55, 0.19), 0.14, FRAME, FRAME_NIGHT);
  }
  return g.build();
}
