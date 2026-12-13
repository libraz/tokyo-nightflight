import { curvedFront } from './frontage.ts';

export const CENTRAL_WEST_ID = 'bldg_11c7b980-8011-40d4-84a5-49eb18123dd8';
export const CENTRAL_EAST_ID = 'bldg_12bda564-1343-4720-94a7-7ed6bc67b146';

// Street-level PLATEAU corners in left-to-right order. Each path continues
// from one street to the other, including the short faces at the corner.
export const west = curvedFront([
  [-4586.63, -2420.76],
  [-4578.3, -2418.41],
  [-4576.46, -2419.7],
  [-4571.91, -2435.86],
]);
export const east = curvedFront([
  [-4552.63, -2430.07],
  [-4557.82, -2413.25],
  [-4557.0, -2412.11],
  [-4556.28, -2411.43],
  [-4555.35, -2411.0],
  [-4543.22, -2407.51],
]);

// Projecting lightbox on the west wall. Positive offset faces Yasukuni-dori.
// Use the straight wall normal here. The corner's miter would skew the box.
const bladeMount = west.at(14.9, 0, 0);
const next = west.at(15.9, 0, 0);
const dx = next[0] - bladeMount[0],
  dz = next[2] - bladeMount[2];
export const bladePoint = (reach: number, y: number, offset: number) =>
  [bladeMount[0] - offset * dx - reach * dz, y, bladeMount[2] - offset * dz + reach * dx] as const;
