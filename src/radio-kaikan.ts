import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

/** Exact PLATEAU feature for the Radio Kaikan tower. */
export const RADIO_GML_ID = 'bldg_36c39baf-8d4c-48ef-80e3-026660ac9619';

const CENTER_X = 1805.55;
const CENTER_Z = -2894.15;
// The street frontage runs westward by about 22.3 m from its left corner.
const FRONT_X = -0.99975;
const FRONT_Z = -0.02242;
// Positive depth points north, away from the tower and toward the station.
const NORTH_X = 0.02242;
const NORTH_Z = -0.99975;

const SILVER: Color = [0.57, 0.63, 0.67];
const SILVER_NIGHT: Color = [0.044, 0.059, 0.072];
const DARK_GLASS: Color = [0.11, 0.18, 0.23];
const DARK_GLASS_NIGHT: Color = [0.011, 0.021, 0.032];
const GLASS: Color = [0.24, 0.39, 0.46];
const GLASS_NIGHT: Color = [0.022, 0.045, 0.057];
const TEAL: Color = [0.19, 0.52, 0.56];
const TEAL_NIGHT: Color = [0.023, 0.069, 0.075];
const PALE_BLUE: Color = [0.42, 0.63, 0.68];
const PALE_BLUE_NIGHT: Color = [0.034, 0.071, 0.079];
const OCHRE: Color = [0.66, 0.48, 0.19];
const OCHRE_NIGHT: Color = [0.073, 0.045, 0.014];
const GREEN: Color = [0.25, 0.49, 0.38];
const GREEN_NIGHT: Color = [0.024, 0.054, 0.037];
const RED: Color = [0.52, 0.18, 0.15];
const RED_NIGHT: Color = [0.061, 0.015, 0.012];

/** Frontage coordinates used by attached shop signs. Positive depth points north. */
export function radioPoint(x: number, y: number, depth: number): Point {
  return [CENTER_X + FRONT_X * x + NORTH_X * depth, y, CENTER_Z + FRONT_Z * x + NORTH_Z * depth];
}

function faceQuad(
  geometry: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  geometry.quad(
    [
      radioPoint(left, bottom, depth),
      radioPoint(right, bottom, depth),
      radioPoint(left, top, depth),
      radioPoint(right, top, depth),
    ],
    day,
    night,
  );
}

/** Add the coloured glass blades and street-level frames of Radio Kaikan. */
export function buildRadioKaikanDetails(): BufferGeometry {
  const geometry = new DetailGeometry();

  // A warm yellow fascia backs the large street sign. The smaller cyan panel
  // at its right follows the narrow colour band in the reference photograph.
  faceQuad(geometry, -10.8, 6.0, 6.0, 11.2, 0.7, [0.9, 0.64, 0.12], [0.13, 0.052, 0.006]);
  faceQuad(geometry, 6.3, 10.8, 6.0, 11.2, 0.7, [0.11, 0.53, 0.67], [0.012, 0.066, 0.105]);

  // Pale corner stiles and their short returns show the narrow building sides.
  for (const side of [-1, 1]) {
    const x = side * 11.14;
    geometry.beam(radioPoint(x, 2.5, 0.2), radioPoint(x, 47.2, 0.2), 0.38, SILVER, SILVER_NIGHT);
    for (const depth of [-4, -12, -20, -28, -35, -42]) {
      if (side === -1 && depth < -35) continue;
      const p = radioPoint(x + side * 0.18, 2.8, depth);
      const q = radioPoint(x + side * 0.18, 47.1, depth);
      geometry.beam(p, q, 0.16, SILVER, SILVER_NIGHT);
    }
  }

  // The outer glazing is divided into tall, narrow panels in alternating
  // blue, turquoise and warm cladding. Open gaps preserve the PLATEAU windows.
  const blades: readonly (readonly [number, number, Color, Color])[] = [
    [-9.35, -8.72, PALE_BLUE, PALE_BLUE_NIGHT],
    [-7.65, -7.12, GLASS, GLASS_NIGHT],
    [-5.95, -5.36, TEAL, TEAL_NIGHT],
    [-4.15, -3.57, DARK_GLASS, DARK_GLASS_NIGHT],
    [-2.34, -1.78, PALE_BLUE, PALE_BLUE_NIGHT],
    [-0.5, 0.08, GREEN, GREEN_NIGHT],
    [1.35, 1.92, GLASS, GLASS_NIGHT],
    [3.17, 3.74, OCHRE, OCHRE_NIGHT],
    [4.97, 5.54, TEAL, TEAL_NIGHT],
    [6.8, 7.34, PALE_BLUE, PALE_BLUE_NIGHT],
    [8.54, 9.05, RED, RED_NIGHT],
    [10.0, 10.52, GLASS, GLASS_NIGHT],
  ];

  for (const [left, right, day, night] of blades) {
    // Keep the lower two levels open around the sign and entry. Above it, the
    // strips follow the existing floor rows without filling entire windows.
    faceQuad(geometry, left, right, 11.45, 47.25, 0.38, day, night);
  }

  // Fine silver mullions and slim story bands articulate the glazed frontage.
  for (let x = -9.9; x <= 10.0; x += 1.55) {
    geometry.beam(
      radioPoint(x, 11.4, 0.32),
      radioPoint(x, 47.2, 0.32),
      0.085,
      SILVER,
      SILVER_NIGHT,
    );
  }
  for (const y of [11.35, 15.0, 18.65, 22.3, 25.95, 29.6, 33.25, 36.9, 40.55, 44.2, 47.15]) {
    geometry.beam(
      radioPoint(-11.05, y, 0.43),
      radioPoint(11.05, y, 0.43),
      y === 11.35 || y === 47.15 ? 0.24 : 0.11,
      SILVER,
      SILVER_NIGHT,
    );
  }

  // Recessed entrance bay under the sign, separate from the upper windows.
  faceQuad(geometry, -11, 11, 0.15, 6, 0.2, DARK_GLASS, DARK_GLASS_NIGHT);
  for (let i = 0; i < 12; i++) {
    const x = -10.8 + i * 1.8;
    faceQuad(
      geometry,
      x + 0.09,
      x + 1.71,
      0.25,
      4.3,
      0.36,
      GLASS,
      i === 5 || i === 6 ? [0.09, 0.052, 0.031] : [0.26, 0.17, 0.085],
    );
    geometry.beam(radioPoint(x, 0.2, 0.41), radioPoint(x, 4.4, 0.41), 0.11, SILVER, SILVER_NIGHT);
  }
  for (const x of [-9.1, 5.9]) {
    geometry.beam(radioPoint(x, 0, 0.62), radioPoint(x, 6, 0.62), 0.55, SILVER, SILVER_NIGHT);
  }
  geometry.beam(
    radioPoint(-10.9, 4.5, 0.58),
    radioPoint(10.9, 4.5, 0.58),
    0.32,
    SILVER,
    SILVER_NIGHT,
  );
  for (let i = 0; i < 30; i++) {
    const x = -8.4 + i * 0.47;
    geometry.beam(
      radioPoint(x, 4.7, 0.75),
      radioPoint(x, 4.7, 1.14),
      0.12,
      OCHRE,
      [0.83, 0.48, 0.16],
    );
  }
  // The frontage stops at the 47.4 m parapet. Equipment sits farther back.
  geometry.beam(
    radioPoint(-11.2, 47.4, 0.15),
    radioPoint(11.2, 47.4, 0.15),
    0.46,
    SILVER,
    SILVER_NIGHT,
  );
  for (const side of [-1, 1]) {
    geometry.beam(
      radioPoint(side * 11.1, 47.4, 0.15),
      radioPoint(side * 11.1, 47.4, side < 0 ? -35.4 : -43.5),
      0.4,
      SILVER,
      SILVER_NIGHT,
    );
  }
  return geometry.build();
}
