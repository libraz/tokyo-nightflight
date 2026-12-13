import { frontage } from './frontage.ts';
import type { Color, DetailGeometry } from './landmark-detail.ts';

export const TOHO_GML_ID = 'bldg_7506fc9f-1045-4cdc-9f35-9de5a01de82d';

// Measured outer corners of the PLATEAU podium. Distances start at the
// viewer's left on each elevation, before the folds in the metal cladding.
function elevation(x1: number, z1: number, x2: number, z2: number) {
  const at = frontage(x1, z1, x2, z2);
  const half = Math.hypot(x2 - x1, z2 - z1) / 2;
  return (x: number, y: number, d: number) => at(x - half, y, d);
}
export const tohoPoint = elevation(-4559.85, -2558.98, -4514.04, -2545.6);
export const westPoint = elevation(-4544.45, -2624.72, -4562.06, -2563.27);

export const TOHO_FOLDS: readonly [number, number][] = [
  [0, 0],
  [12.6, -1.4],
  [22.45, 0.1],
  [26, -1.45],
  [33, 0.1],
  [47.74, 0],
];

/** South cinema elevation, measured from the left edge and following its folds. */
export function south(x: number, y: number, offset: number) {
  let segment = 0;
  while (segment < TOHO_FOLDS.length - 2 && x > TOHO_FOLDS[segment + 1][0]) segment++;
  const [x0, d0] = TOHO_FOLDS[segment];
  const [x1, d1] = TOHO_FOLDS[segment + 1];
  const depth = d0 + ((d1 - d0) * (x - x0)) / (x1 - x0) + offset;
  return tohoPoint(x, y, depth);
}

export const SILVER: Color = [0.59, 0.62, 0.61];
export const SILVER_NIGHT: Color = [0.105, 0.125, 0.14];
export const FRAME: Color = [0.2, 0.24, 0.26];
export const DARK_NIGHT: Color = [0.009, 0.014, 0.021];

type Elevation = typeof tohoPoint;
function span(at: Elevation, left: number, right: number) {
  if (at !== south) return [left, right];
  return [left, ...TOHO_FOLDS.map(([x]) => x).filter((x) => x > left && x < right), right];
}

export function quad(
  mesh: DetailGeometry,
  at: Elevation,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  const points = span(at, left, right);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    mesh.quad(
      [at(a, bottom, depth), at(b, bottom, depth), at(a, top, depth), at(b, top, depth)],
      day,
      night,
    );
  }
}

export function rail(
  mesh: DetailGeometry,
  at: Elevation,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = SILVER,
  night: Color = SILVER_NIGHT,
): void {
  const points = span(at, left, right);
  for (let i = 0; i < points.length - 1; i++) {
    mesh.beam(at(points[i], y, depth), at(points[i + 1], y, depth), width, day, night);
  }
}

export function mullion(
  mesh: DetailGeometry,
  at: Elevation,
  x: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = DARK_NIGHT,
): void {
  mesh.beam(at(x, bottom, depth), at(x, top, depth), width, day, night);
}
