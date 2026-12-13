import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { ekimaePoint as at } from './shibuya-fronts.ts';

const FRAME: Color = [0.55, 0.6, 0.61];
const FRAME_NIGHT: Color = [0.045, 0.073, 0.084];
const WALL: Color = [0.17, 0.23, 0.26];
const WALL_NIGHT: Color = [0.064, 0.084, 0.11];
const GLASS: Color = [0.18, 0.3, 0.37];
const LIT: Color = [0.25, 0.18, 0.11];
const GOLD: Color = [0.62, 0.39, 0.12];
const GOLD_NIGHT: Color = [0.18, 0.075, 0.018];

function face(
  mesh: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  mesh.quad(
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
  mesh: DetailGeometry,
  x1: number,
  y1: number,
  d1: number,
  x2: number,
  y2: number,
  d2: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  mesh.beam(at(x1, y1, d1), at(x2, y2, d2), width, day, night);
}

function signBacking(
  mesh: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
) {
  face(mesh, left, right, bottom, top, 0.56, [0.055, 0.095, 0.12], [0.008, 0.018, 0.029]);
  for (const x of [left - 0.1, right + 0.1]) {
    rail(mesh, x, bottom - 0.08, 0.65, x, top + 0.08, 0.65, 0.14);
  }
  for (const y of [bottom - 0.08, top + 0.08]) {
    rail(mesh, left - 0.1, y, 0.65, right + 0.1, y, 0.65, 0.14);
  }
}

function shopfront(mesh: DetailGeometry): void {
  // The shallow commercial podium follows the full measured wall to its corner.
  face(mesh, -12.1, 22.45, 0.16, 31.35, 0.12, WALL, WALL_NIGHT);
  const stories = [0.7, 5.15, 9.6, 14.05, 18.5, 22.95, 27.4];
  for (let row = 0; row < stories.length; row++) {
    const bottom = stories[row];
    const height = row === 6 ? 2.65 : row === 0 ? 3.25 : 2.75;
    for (let col = 0; col < 12; col++) {
      const left = -11.65 + col * 2.82;
      const right = Math.min(left + 2.3, 22.12);
      const lit = (row * 5 + col * 3) % 7 === 1 || (row === 0 && col % 3 !== 1);
      face(
        mesh,
        left,
        right,
        bottom,
        bottom + height,
        0.23,
        GLASS,
        lit ? LIT : [0.014, 0.025, 0.035],
      );
      rail(mesh, left - 0.09, bottom - 0.03, 0.31, left - 0.09, bottom + height + 0.03, 0.31, 0.13);
      rail(
        mesh,
        right + 0.09,
        bottom - 0.03,
        0.31,
        right + 0.09,
        bottom + height + 0.03,
        0.31,
        0.13,
      );
    }
    rail(mesh, -12.05, bottom + height + 0.18, 0.34, 22.38, bottom + height + 0.18, 0.34, 0.22);
  }
  // Two recessed entries sit under the south-east corner of the screen wall.
  for (const [left, right] of [
    [-10.1, -6.3],
    [11.35, 16.2],
  ]) {
    face(mesh, left, right, 0.28, 3.95, 0.41, [0.027, 0.05, 0.069], [0.012, 0.025, 0.04]);
    rail(
      mesh,
      (left + right) / 2,
      0.35,
      0.49,
      (left + right) / 2,
      3.78,
      0.49,
      0.1,
      GOLD,
      GOLD_NIGHT,
    );
  }
  // An understated canopy and roof parapet tie the window rows together.
  rail(mesh, -11.4, 4.45, 0.68, 3.2, 4.45, 0.68, 0.44, FRAME, FRAME_NIGHT);
  rail(mesh, -11.4, 4.74, 0.58, 3.2, 4.74, 0.58, 0.12, GOLD, GOLD_NIGHT);
  rail(mesh, -12.1, 29.75, 0.3, 22.45, 29.75, 0.3, 0.44);
  rail(mesh, -12.1, 31.38, 0.3, 22.45, 31.38, 0.3, 0.2);
  for (const x of [-12, 22.35]) {
    rail(mesh, x, 29.65, 0.32, x, 31.42, 0.32, 0.22);
  }
}

function screenFrame(mesh: DetailGeometry): void {
  // The front bezel stays outside the 21.6 m by 16.32 m pair of live panels.
  for (const x of [-11.02, 11.02]) {
    rail(mesh, x, 32.72, 0.18, x, 49.4, 0.18, 0.25);
  }
  for (const y of [32.72, 49.4]) {
    rail(mesh, -11.02, y, 0.18, 11.02, y, 0.18, 0.25);
  }
  // Rear trusses sit behind the screen and meet the roof terrace parapet.
  for (const x of [-11.65, 11.65]) {
    rail(mesh, x, 31.35, -1.72, x, 50.15, -1.72, 0.24);
    rail(mesh, x, 31.4, -0.32, x, 50.15, -0.32, 0.2);
    rail(mesh, x, 31.4, -1.72, x, 31.4, -0.32, 0.2);
    rail(mesh, x, 50.15, -1.72, x, 50.15, -0.32, 0.2);
  }
  for (const depth of [-1.72, -0.32]) {
    rail(mesh, -11.65, 50.15, depth, 11.65, 50.15, depth, 0.22);
    rail(mesh, -11.65, 31.4, depth, 11.65, 31.4, depth, 0.22);
  }
  // Short diagonals brace each side of the elevated housing above the roof.
  for (const x of [-11.55, 11.55]) {
    rail(mesh, x, 31.42, -1.6, x, 33.65, -0.4, 0.2, GOLD, GOLD_NIGHT);
    rail(mesh, x, 48.0, -0.4, x, 50.1, -1.6, 0.2, GOLD, GOLD_NIGHT);
  }
}

function tenantSigns(mesh: DetailGeometry): void {
  signBacking(mesh, -10.6, -3.6, 20, 27.5);
  signBacking(mesh, -3.1, 5.9, 20, 23.5);
  signBacking(mesh, -3.1, 5.9, 23.9, 27.5);
  signBacking(mesh, 6.4, 10.6, 7, 27.5);
}

/** Models Shibuya Station Vision's roof-mounted screen frame and glazed base. */
export function buildEkimaeDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  shopfront(mesh);
  screenFrame(mesh);
  tenantSigns(mesh);
  return mesh.build();
}
