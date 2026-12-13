import * as THREE from 'three';

import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Roof coordinates are projected onto the surveyed long and cross axes of the
// tower. Heights are relative to the PLATEAU ground datum.
const UPPER_ROOF_Y = 229.1;
const DECK_Y = 225.1;
const RAIL_TOP_Y = 228.1;
const CENTER: Point = [-4503.6, UPPER_ROOF_Y, 1509.5];
const LONG: readonly [number, number] = [0.92, -0.392];
const CROSS: readonly [number, number] = [0.392, 0.92];

const RAIL_DAY: Color = [0.5, 0.57, 0.59];
const RAIL_NIGHT: Color = [0.05, 0.085, 0.11];
const DECK_DAY: Color = [0.38, 0.4, 0.39];
const DECK_NIGHT: Color = [0.025, 0.032, 0.036];
const TURF_DAY: Color = [0.12, 0.25, 0.065];
const TURF_NIGHT: Color = [0.012, 0.035, 0.012];
const MARK_DAY: Color = [0.91, 0.66, 0.16];
const MARK_NIGHT: Color = [0.28, 0.17, 0.035];
const HAMMOCK_DAY: Color = [0.055, 0.065, 0.066];

function at(longitudinal: number, across: number, y: number): Point {
  return [
    CENTER[0] + LONG[0] * longitudinal + CROSS[0] * across,
    y,
    CENTER[2] + LONG[1] * longitudinal + CROSS[1] * across,
  ];
}

/** Details the top observation deck and its helipad on Shibuya Scramble Square. */
export function buildShibuyaSkyDetails(): THREE.BufferGeometry {
  const geometry = new DetailGeometry();
  const turfY = UPPER_ROOF_Y + 0.18;
  const markingY = turfY + 0.035;
  const railBase = DECK_Y;
  const railTop = RAIL_TOP_Y;

  // Cross sections of the raised landing pad, including the chamfered corners.
  const lawn = [
    [-14.25, -8.2, -5],
    [-12.1, -10.3, 10.9],
    [-9.6, -12.9, 11.2],
    [4, -12.9, 11.2],
    [7.6, -16.4, 11.2],
    [11, -16.4, 11.2],
    [16.6, -10.7, 10.5],
  ];
  for (let i = 1; i < lawn.length; i++) {
    const [z, l, r] = lawn[i - 1],
      [z2, l2, r2] = lawn[i];
    geometry.quad(
      [at(l, z, turfY), at(l2, z2, turfY), at(r, z, turfY), at(r2, z2, turfY)],
      TURF_DAY,
      TURF_NIGHT,
    );
  }

  // Painted landing lines.
  for (const long of [-8.2, 8.2]) {
    geometry.beam(at(long, -9.15, markingY), at(long, 9.15, markingY), 0.18, MARK_DAY, MARK_NIGHT);
  }
  for (const across of [-9.15, 9.15]) {
    geometry.beam(
      at(-8.2, across, markingY),
      at(8.2, across, markingY),
      0.18,
      MARK_DAY,
      MARK_NIGHT,
    );
  }

  // The circle and H are kept in the center of the green pad and remain visible
  // from the flight path. Small beam segments provide a clean, crisp circle.
  const radius = 3.6;
  const circlePoints = 32;
  for (let i = 0; i < circlePoints; i++) {
    const a = (i / circlePoints) * Math.PI * 2;
    const b = ((i + 1) / circlePoints) * Math.PI * 2;
    geometry.beam(
      at(Math.cos(a) * radius, Math.sin(a) * radius, markingY),
      at(Math.cos(b) * radius, Math.sin(b) * radius, markingY),
      0.16,
      MARK_DAY,
      MARK_NIGHT,
    );
  }
  geometry.beam(at(-2.2, -1.65, markingY), at(2.2, -1.65, markingY), 0.38, MARK_DAY, MARK_NIGHT);
  geometry.beam(at(-2.2, 1.65, markingY), at(2.2, 1.65, markingY), 0.38, MARK_DAY, MARK_NIGHT);
  geometry.beam(at(0, -1.65, markingY), at(0, 1.65, markingY), 0.42, MARK_DAY, MARK_NIGHT);

  // The real deck is glass-fronted. Posts and a narrow cap suggest the clear
  // barrier while leaving the city view open in this opaque detail material.
  const railCorners = [
    [-29.98, 0.6],
    [-29, 28.5],
    [24.5, 28.77],
    [24.8, -29.9],
    [5.8, -30],
    [5.8, -24.8],
    [-25.4, -27],
    [-24, 4.4],
    [-27, 4.5],
    [-27.4, 0.3],
  ] as const;
  for (let edge = 0; edge < railCorners.length; edge++) {
    const [aLong, aAcross] = railCorners[edge];
    const [bLong, bAcross] = railCorners[(edge + 1) % railCorners.length];
    const edgeLength = Math.hypot(bLong - aLong, bAcross - aAcross);
    const count = Math.ceil(edgeLength / 2.2);
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const long = THREE.MathUtils.lerp(aLong, bLong, t);
      const across = THREE.MathUtils.lerp(aAcross, bAcross, t);
      if (i % 2 === 0) {
        const lamp = (offset: number) =>
          at(
            long + (offset * (bLong - aLong)) / edgeLength,
            across + (offset * (bAcross - aAcross)) / edgeLength,
            railTop + 0.1,
          );
        geometry.beam(lamp(-0.28), lamp(0.28), 0.19, [0.83, 0.74, 0.56], [0.58, 0.39, 0.19]);
      }
      geometry.beam(
        at(long, across, railBase),
        at(long, across, railTop),
        0.085,
        RAIL_DAY,
        RAIL_NIGHT,
      );
    }
    const a = at(aLong, aAcross, railTop);
    const b = at(bLong, bAcross, railTop);
    geometry.beam(a, b, 0.11, RAIL_DAY, [0.13, 0.17, 0.17]);
  }

  // Sagging hammock nets on the east side of the observation area.
  for (let i = 0; i < 8; i++) {
    const z = -12 + i * 3.7;
    const net = (t: number, offset: number) =>
      at(12.2 + 8.4 * t, z + offset, 228.45 - 0.38 * Math.sin(t * Math.PI));
    for (let j = 0; j < 6; j++) {
      const a = j / 6,
        b = (j + 1) / 6;
      geometry.quad(
        [net(a, 0), net(a, 2.9), net(b, 0), net(b, 2.9)],
        HAMMOCK_DAY,
        [0.006, 0.009, 0.014],
      );
    }
    geometry.beam(net(0, 0), net(1, 0), 0.12, RAIL_DAY, RAIL_NIGHT);
  }
  // Paired escalators connect the western edge of the lawn to the lower deck.
  const ramp = (t: number, z: number) => at(-13 - 9.5 * t, z, turfY + (DECK_Y + 0.14 - turfY) * t);
  geometry.quad([ramp(0, 2), ramp(0, -2), ramp(1, 2), ramp(1, -2)], DECK_DAY, DECK_NIGHT);
  for (const z of [-2, 0, 2]) {
    const rail = (t: number): Point => {
      const [x, y, depth] = ramp(t, z);
      return [x, y + 0.87, depth];
    };
    geometry.quad([ramp(0, z), ramp(1, z), rail(0), rail(1)], RAIL_DAY, RAIL_NIGHT);
    geometry.beam(rail(0), rail(1), 0.13, RAIL_DAY, [0.34, 0.46, 0.56]);
  }
  return geometry.build();
}
