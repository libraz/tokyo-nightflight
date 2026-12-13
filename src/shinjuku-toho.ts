import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import {
  DARK_NIGHT,
  FRAME,
  mullion,
  quad,
  rail,
  SILVER,
  SILVER_NIGHT,
  south,
  tohoPoint,
  westPoint,
} from './toho-fronts.ts';
import { addHotel } from './toho-hotel.ts';
import { addSculpture } from './toho-sculpture.ts';
import { addTerrace } from './toho-terrace.ts';

const DARK: Color = [0.045, 0.055, 0.064];
const GLASS: Color = [0.12, 0.17, 0.19];
const GLASS_NIGHT: Color = [0.018, 0.031, 0.038];
const SILVER_SHADE: Color = [0.39, 0.43, 0.44];
const WARM: Color = [0.84, 0.48, 0.2];

function podiumSouth(mesh: DetailGeometry): void {
  // Dark glazing and the deep cinema entrance at street level.
  quad(mesh, south, 0.05, 47.55, 0.25, 12.1, 0.1, GLASS, GLASS_NIGHT);
  for (let x = 0.55; x < 47.4; x += 2.25) {
    mullion(mesh, south, x, 0.45, 11.55, 0.38, 0.08, FRAME, DARK_NIGHT);
  }
  for (const y of [3.25, 6.6, 10.9, 12.05]) {
    rail(mesh, south, 0.05, 47.55, y, 0.39, 0.13, SILVER, SILVER_NIGHT);
  }

  // The cinema portal sits in shadow beneath the sloping foyer. A pair of
  // deep jambs frames the doors and the illuminated poster case on the right.
  quad(mesh, south, 33.15, 47.55, 0.08, 9.97, 0.52, DARK, [0.005, 0.008, 0.013]);
  for (const x of [33.8, 46.9]) {
    mullion(mesh, south, x, 0.08, 9.98, 0.68, 1.12, DARK, DARK_NIGHT);
  }
  for (let i = 0; i < 4; i++) {
    const x = 34.45 + i * 1.96;
    const light: Color = i === 1 || i === 2 ? [0.25, 0.145, 0.064] : [0.063, 0.049, 0.039];
    quad(mesh, south, x, x + 1.88, 0.12, 5.55, 0.61, GLASS, light);
    rail(mesh, south, x, x + 1.88, 3.38, 0.7, 0.11, FRAME, DARK_NIGHT);
    mullion(mesh, south, x + 0.93, 0.15, 3.35, 0.69, 0.065);
    for (const shift of [0.79, 1.07])
      mullion(mesh, south, x + shift, 0.85, 1.65, 0.8, 0.055, SILVER, SILVER_NIGHT);
  }
  for (const y of [5.72, 6.38, 7.04]) {
    rail(mesh, south, 34.4, 42.25, y, 0.66, 0.14, FRAME, DARK_NIGHT);
    rail(mesh, south, 35.1, 41.55, y - 0.1, 0.66, 0.048, WARM, [0.65, 0.36, 0.15]);
  }
  quad(mesh, south, 42.48, 46.18, 0.2, 7.44, 0.64, FRAME, GLASS_NIGHT);
  rail(mesh, south, 34.4, 46.2, 7.56, 0.86, 0.14, SILVER, SILVER_NIGHT);
  // Lower retail windows continue under the folded poster wall.
  for (let i = 0; i < 8; i++) {
    const x = 15.3 + i * 2.2;
    quad(
      mesh,
      south,
      x,
      x + 2.04,
      0.2,
      3.11,
      0.47,
      GLASS,
      i % 3 === 1 ? [0.085, 0.081, 0.077] : [0.215, 0.147, 0.076],
    );
    mullion(mesh, south, x + 1, 0.2, 3.11, 0.54, 0.06);
    rail(mesh, south, x, x + 2.04, 3.19, 0.49, 0.085, WARM, [0.45, 0.27, 0.125]);
  }
  // The cinema's large upper wall is clad in folded horizontal metal panels.
  // Each fold catches light separately, with shadow gaps and narrow end fins.
  quad(mesh, south, 0.06, 47.65, 12.2, 43.05, 0.13, SILVER_SHADE, [0.068, 0.079, 0.091]);
  // The shallow seams are flush strips. Only the parapet and the fold edges
  // need solid sections. Omit the courses hidden by the poster and glazing.
  const bays: readonly [number, number, number][] = [
    [0.12, 12.45, 0.77],
    [12.75, 22.2, 0.94],
    [22.65, 25.8, 1.17],
    [33.25, 47.45, 0.92],
  ];
  for (const [left, right, gain] of bays) {
    for (let row = 0; row < 40; row++) {
      const y = 12.65 + row * 0.76;
      if (left > 33 && (y < 23.5 || (y > 29.6 && y < 32.6))) continue;
      const light = gain * (row % 4 === 0 ? 1.2 : row % 3 === 0 ? 0.85 : 1);
      const tone: Color = [0.078 * light, 0.09 * light, 0.103 * light];
      quad(mesh, south, left, right, y, y + 0.7, 0.22, row % 4 === 0 ? SILVER : SILVER_SHADE, tone);
    }
  }
  for (const x of [0.28, 12.55, 22.46, 25.95, 33.02, 47.48]) {
    mullion(mesh, south, x, 12.4, 42.85, 0.34, 0.11, SILVER, SILVER_NIGHT);
  }
  for (const y of [12.3, 42.96, 43.27]) rail(mesh, south, 0.06, 47.65, y, 0.46, 0.22);

  // The glazed foyer flares out over the doors. Its horizontal sunshades
  // follow the sloping glass and stop at the poster's return.
  const foyer = (x: number, y: number, d: number) => south(x, y, d + (23.5 - y) * 0.085);
  quad(mesh, foyer, 33.15, 47.55, 10, 23.5, 0.4, [0.13, 0.23, 0.32], [0.032, 0.062, 0.099]);
  for (let row = 0; row <= 9; row++) rail(mesh, foyer, 33.15, 47.55, 10 + row * 1.5, 0.54, 0.13);
  for (const x of [33.2, 36.8, 40.4, 44, 47.5]) mullion(mesh, foyer, x, 10, 23.5, 0.46, 0.08);
  mesh.quad(
    [south(33.15, 10, 0.2), south(47.55, 10, 0.2), foyer(33.15, 10, 0.45), foyer(47.55, 10, 0.45)],
    DARK,
    DARK_NIGHT,
  );
  for (const x of [33.15, 47.55]) {
    mesh.quad(
      [south(x, 10, 0.14), foyer(x, 10, 0.4), south(x, 23.5, 0.14), foyer(x, 23.5, 0.4)],
      FRAME,
      DARK_NIGHT,
    );
  }
  // Ventilation grilles interrupt the silver courses below the IMAX sign.
  quad(mesh, south, 33.15, 47.55, 29.6, 33.25, 0.36, [0.12, 0.14, 0.125], DARK_NIGHT);
  for (let i = 0; i < 14; i++) {
    const y = 29.68 + i * 0.26;
    quad(mesh, south, 33.15, 47.55, y, y + 0.14, 0.41, [0.28, 0.3, 0.26], [0.052, 0.058, 0.055]);
  }
  // Recessed downlights in the soffit above the marquee.
  for (let i = 0; i < 9; i++) {
    const x = 34.1 + i * 1.58;
    mesh.quad(
      [
        south(x, 9.97, 0.86),
        south(x + 0.32, 9.97, 0.86),
        south(x, 9.97, 1.1),
        south(x + 0.32, 9.97, 1.1),
      ],
      WARM,
      [1.25, 0.87, 0.48],
    );
  }
  // Deep, dark surrounds sit behind the printed face and cinema name plates.
  // The sign atlas sits farther forward and remains legible over these frames.
  quad(mesh, south, 25.65, 33.35, 12.85, 41.9, 0.34, DARK, DARK_NIGHT);
  quad(mesh, south, 34.72, 39.8, 35.62, 42.32, 0.36, DARK, DARK_NIGHT);
  quad(mesh, south, 33.8, 47.15, 43.42, 45.16, 0.35, DARK, DARK_NIGHT);
  quad(mesh, south, 34.55, 46.35, 7.65, 9.75, 0.67, DARK, DARK_NIGHT);

  // Small corner flashings and a cap finish the cinema's parapet.
  rail(mesh, south, 0.0, 47.74, 43.35, 0.5, 0.42, [0.72, 0.74, 0.72], SILVER_NIGHT);
  rail(mesh, south, 0.0, 47.74, 42.93, 0.5, 0.11, FRAME, DARK_NIGHT);
}

function podiumWest(mesh: DetailGeometry): void {
  const west = westPoint;

  // The west elevation is a broad light metal box with a dark screen recess.
  quad(mesh, west, 0.05, 63.8, 0.3, 12.25, 0.1, GLASS, GLASS_NIGHT);
  for (let x = 0.4; x < 63.7; x += 2.5) {
    mullion(mesh, west, x, 0.45, 11.9, 0.34, 0.07, FRAME, DARK_NIGHT);
  }
  for (const y of [3.3, 7.0, 10.8, 12.15]) {
    rail(mesh, west, 0.1, 63.8, y, 0.37, 0.14, SILVER, SILVER_NIGHT);
  }
  quad(mesh, west, 0.05, 63.8, 12.35, 43.0, 0.08, SILVER_SHADE, [0.068, 0.079, 0.091]);
  // The large screen is slightly inset between the silver frame and side wings.
  quad(mesh, west, 24.2, 47.25, 21.5, 41.65, 0.31, DARK, DARK_NIGHT);
  for (const x of [23.7, 47.75]) {
    mullion(mesh, west, x, 20.95, 42.08, 0.46, 0.52, [0.69, 0.71, 0.69], SILVER_NIGHT);
  }
  for (const y of [20.9, 41.95, 42.92, 43.28]) {
    rail(mesh, west, 0.05, 63.8, y, 0.44, 0.22);
  }
  // Fine folded seams describe the long silver returns around the billboard.
  for (let y = 13.0; y < 20.8; y += 0.76) {
    rail(mesh, west, 0.15, 63.65, y, 0.23, 0.1, SILVER, SILVER_NIGHT);
  }
  for (let y = 42.1; y < 43.0; y += 0.34) {
    rail(mesh, west, 0.1, 63.8, y, 0.21, 0.11, SILVER, SILVER_NIGHT);
  }
  for (const x of [0.15, 13.3, 23.7, 47.85, 63.7]) {
    mullion(mesh, west, x, 12.5, 42.95, 0.24, 0.11, SILVER, SILVER_NIGHT);
  }

  // Horizontal planting troughs below the screen on the plaza side.
  for (let i = 0; i < 7; i++) {
    const y = 12.6 + i * 1.18;
    quad(mesh, west, 25, 46, y, y + 1.12, 0.32, [0.055, 0.11, 0.043], [0.013, 0.024, 0.014]);
    rail(mesh, west, 25, 46, y, 0.43, 0.14, FRAME, DARK_NIGHT);
  }
  // The low TOHO lettering has its own black fascia above the doors.
  quad(mesh, west, 27.5, 43.8, 6.85, 9.0, 0.42, DARK, DARK_NIGHT);
  rail(mesh, west, 27.35, 44.0, 6.72, 0.5, 0.12, SILVER, SILVER_NIGHT);
  rail(mesh, west, 27.35, 44.0, 9.12, 0.5, 0.12, SILVER, SILVER_NIGHT);
  rail(mesh, west, 0.05, 63.8, 12.34, 0.42, 0.18);
  rail(mesh, west, 0.05, 63.8, 43.31, 0.42, 0.38, [0.73, 0.75, 0.73], SILVER_NIGHT);
}

export function buildTohoDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  podiumSouth(mesh);
  podiumWest(mesh);
  addHotel(mesh);
  addTerrace(mesh);
  addSculpture(mesh, (x, y, d) => tohoPoint(x + 26, y + 43.3, d + 0.25));
  return mesh.build();
}
