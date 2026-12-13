import type { BufferGeometry } from 'three';
import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

export const GINZA_PLACE_ID = 'bldg_2a88c646-05a8-4216-9030-f34b40e1deda';

// The frontage wraps the curved corner at Ginza 4-chome. Distances follow the
// real polyline so the lattice and shop glazing turn together with the shell.
const front = curvedFront([
  [1200.34, 128.29],
  [1187.51, 116.85],
  [1182.13, 114.89],
  [1176.29, 115.36],
  [1171.72, 117.5],
  [1161.26, 129.26],
]);

const PORCELAIN: Color = [0.77, 0.79, 0.77];
const PORCELAIN_NIGHT: Color = [0.11, 0.13, 0.14];
const SHADOW: Color = [0.32, 0.37, 0.38];
const GLASS: Color = [0.12, 0.2, 0.23];
const GLASS_NIGHT: Color = [0.012, 0.035, 0.05];
const SHOP_GLASS: Color = [0.075, 0.17, 0.22];
const BLACK: Color = [0.025, 0.04, 0.05];
const GREEN: Color = [0.11, 0.2, 0.13];
const GREEN_NIGHT: Color = [0.015, 0.04, 0.022];

/** Adds the porcelain fretwork, showroom and terrace to the PLATEAU shell. */
export function buildGinzaPlaceDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  const bays = 4.4;

  function band(y: number, width: number, depth: number, color = PORCELAIN_NIGHT) {
    front.rail(mesh, 0, front.length, y, depth, width, PORCELAIN, color);
  }

  function glassFloors(
    bottom: number,
    top: number,
    floorHeight: number,
    depth: number,
    day: Color,
  ) {
    const rows = Math.ceil((top - bottom) / floorHeight);
    const stepY = (top - bottom) / rows;
    const columns = Math.ceil(front.length / bays);
    const stepS = front.length / columns;
    for (let row = 0; row < rows; row++) {
      const lo = bottom + row * stepY + 0.34;
      const hi = bottom + (row + 1) * stepY - 0.34;
      for (let column = 0; column < columns; column++) {
        const l = column * stepS + 0.22;
        const r = (column + 1) * stepS - 0.22;
        if (hi <= lo || r <= l) continue;
        const lit = (column * 7 + row * 11) % 5 === 0;
        const night: Color = lit ? [0.27, 0.14, 0.065] : GLASS_NIGHT;
        front.panel(mesh, l, r, lo, hi, depth, day, night);
      }
    }
  }

  // Fold four white facets back towards each recessed diamond opening.
  // On the upper floors the diamonds stretch vertically towards the coping.
  function fretwork(bottom: number, top: number, rows: number, stretch: number) {
    const columns = 22;
    const half = front.length / (2 * columns);
    const height = (row: number) => {
      const t = row / rows;
      return bottom + (top - bottom) * t * (1 - stretch + stretch * t);
    };
    front.panel(mesh, 0, front.length, bottom, top, 0.24, GLASS, GLASS_NIGHT);
    for (let row = 0; row <= rows; row++) {
      const y = height(row);
      for (let col = row % 2; col <= 2 * columns; col += 2) {
        const s = col * half;
        for (const dx of [-1, 1]) {
          if (col + dx < 0 || col + dx > 2 * columns) continue;
          for (const dy of [-1, 1]) {
            if (row + dy < 0 || row + dy > rows) continue;
            const tip = height(row + dy);
            const edge = s + dx * half;
            const opening = 0.34 + (0.12 * row) / rows;
            mesh.quad(
              [
                front.at(s, tip, 0.85),
                front.at(edge, y, 0.85),
                front.at(s, y + (tip - y) * opening, 0.42),
                front.at(s + dx * half * opening, y, 0.42),
              ],
              dy > 0 ? [0.53, 0.59, 0.64] : PORCELAIN,
              dy > 0 ? [0.09, 0.11, 0.14] : [0.31, 0.34, 0.37],
            );
          }
        }
      }
    }
  }

  // Two-story glazing gives the street corner a bright, legible showroom base.
  front.panel(mesh, 0, front.length, 0.8, 13.2, 0.15, BLACK, GLASS_NIGHT);
  glassFloors(0.8, 13.2, 6.2, 0.28, SHOP_GLASS);
  for (let s = 0; s <= front.length; s += 3.2) {
    mesh.beam(front.at(s, 0.8, 0.5), front.at(s, 13.2, 0.5), 0.2, PORCELAIN, [0.035, 0.052, 0.06]);
  }
  band(0.72, 0.48, 0.42, [0.13, 0.1, 0.07]);
  band(6.7, 0.3, 0.38);
  band(13.1, 0.72, 0.63);

  // A darker setback at the old 100-foot line reads as the seventh-floor terrace.
  front.panel(mesh, 0, front.length, 30.2, 33.5, 0.19, BLACK, [0.028, 0.055, 0.07]);
  band(30.25, 0.72, 1.02, [0.035, 0.052, 0.06]);
  band(32.8, 0.11, 0.88, [0.025, 0.045, 0.055]);
  band(33.5, 0.48, 0.48);

  fretwork(13.35, 29.95, 17, 0.22);
  fretwork(33.65, 62.1, 17, 0.54);

  // Slim terrace posts and planted troughs sit out in front of the dark recess.
  for (let s = 1.4; s < front.length; s += 2.8) {
    mesh.beam(front.at(s, 30.35, 0.91), front.at(s, 32.7, 0.91), 0.105, PORCELAIN, PORCELAIN_NIGHT);
    front.panel(mesh, s - 0.6, s + 0.6, 30.28, 30.58, 1.02, SHADOW, [0.02, 0.035, 0.04]);
    for (const leaf of [-0.36, 0, 0.36]) {
      const stem = s + leaf;
      mesh.beam(
        front.at(stem, 30.58, 0.96),
        front.at(stem + 0.16, 31.45, 0.96),
        0.09,
        GREEN,
        GREEN_NIGHT,
      );
      mesh.quad(
        [
          front.at(stem - 0.42, 31.1, 0.95),
          front.at(stem + 0.12, 31.05, 0.95),
          front.at(stem - 0.08, 31.63, 0.95),
          front.at(stem + 0.45, 31.55, 0.95),
        ],
        [0.2, 0.31, 0.18],
        GREEN_NIGHT,
      );
    }
  }
  band(31.9, 0.11, 0.91, [0.05, 0.07, 0.07]);

  band(62.25, 0.74, 0.58);
  return mesh.build();
}
