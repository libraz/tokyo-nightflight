import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

const FRAME_DAY: Color = [0.62, 0.68, 0.71];
const FRAME_NIGHT: Color = [0.045, 0.068, 0.09];
const FOYER_NIGHT: Color = [0.24, 0.145, 0.065];
const SHADE: Color = [0.015, 0.025, 0.04];

type Plan = readonly (readonly [number, number])[];
// PLATEAU sections start at the north end of the station-facing wall.
// The east wing ends at 70.4 m. The offices step back again at 99 m.
const PODIUM: Plan = [
  [-4442.8, 1431.35],
  [-4424.4, 1478.4],
  [-4337.85, 1450.3],
  [-4345.8, 1425.8],
  [-4314.4, 1399.7],
  [-4318.4, 1386.8],
  [-4414.4, 1417.55],
  [-4413.4, 1419.85],
];
const THEATRE: Plan = [
  PODIUM[0],
  PODIUM[1],
  [-4342.2, 1451.8],
  [-4360.4, 1400.4],
  PODIUM[6],
  PODIUM[7],
];
const TOWER: Plan = [
  [-4435.5, 1436],
  [-4423.6, 1469.3],
  [-4353.3, 1444.1],
  [-4367.8, 1403.9],
  [-4385.9, 1410.1],
  [-4386.4, 1408.6],
  [-4414.5, 1417.6],
  [-4413.5, 1419.9],
  [-4420.8, 1422.7],
  [-4418, 1429.7],
];

// Offset perpendicular to each wall so the trim follows the recessed corners.
function wall(plan: Plan, index: number) {
  const [x, z] = plan[index],
    [endX, endZ] = plan[(index + 1) % plan.length];
  const dx = endX - x,
    dz = endZ - z,
    length = Math.hypot(dx, dz);
  return (t: number, y: number, depth: number): Point => [
    x + dx * t - (dz * depth) / length,
    y,
    z + dz * t + (dx * depth) / length,
  ];
}

export function buildHikarieDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  function cornice(plan: Plan, y: number, width: number, night: Color) {
    for (let i = 0; i < plan.length; i++) {
      const p = wall(plan, i);
      mesh.beam(p(0, y, width * 0.42), p(1, y, width * 0.42), width, FRAME_DAY, night);
    }
  }
  cornice(PODIUM, 29, 0.58, SHADE);
  cornice(PODIUM, 43.5, 0.92, FRAME_NIGHT);
  cornice(PODIUM, 70.4, 0.72, SHADE);
  cornice(THEATRE, 98.95, 1.05, FRAME_NIGHT);
  cornice(TOWER, 173.8, 0.95, FRAME_NIGHT);

  // Deep portals above the shops, around the theatre and at the office setback.
  // Leave the glass and occupied rooms visible in the openings.
  const west = wall(PODIUM, 0);
  for (const [base, top, inset, width] of [
    [9, 43.5, 0.035, 1.15],
    [44, 85, 0.015, 1.55],
    [86, 98.9, 0.09, 0.75],
  ]) {
    const depth = width * 0.8;
    for (const t of [inset, 1 - inset]) {
      mesh.beam(west(t, base, depth), west(t, top, depth), width, FRAME_DAY, FRAME_NIGHT);
    }
    mesh.beam(west(inset, top, depth), west(1 - inset, top, depth), width, FRAME_DAY, FRAME_NIGHT);
  }
  for (const y of [54, 61.3]) {
    mesh.beam(west(0.04, y, 1.1), west(0.96, y, 1.1), 0.52, FRAME_DAY, FOYER_NIGHT);
  }
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    mesh.beam(west(t, 54, 0.7), west(t, 61.3, 0.7), 0.17, FRAME_DAY, SHADE);
    mesh.beam(west(t, 85, 0.55), west(t, 98.9, 0.55), 0.35, FRAME_DAY, FRAME_NIGHT);
  }
  // Narrow silver fins wrap around the long office faces and the west return.
  for (const [index, bays] of [
    [0, 10],
    [1, 21],
    [2, 12],
    [3, 5],
    [5, 8],
    [9, 5],
  ]) {
    const p = wall(TOWER, index);
    for (let i = 0; i <= bays; i++) {
      const corner = i === 0 || i === bays;
      const t = i / bays;
      mesh.beam(
        p(t, 99, 0.34),
        p(t, 173.8, 0.34),
        corner ? 0.62 : 0.21,
        FRAME_DAY,
        corner ? FRAME_NIGHT : SHADE,
      );
    }
  }
  return mesh.build();
}
