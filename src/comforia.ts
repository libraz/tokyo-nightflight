import * as THREE from 'three';

import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// LOD2 residential perimeter above the low east annex. Walking around
// this outline, (-dz, dx) points out into the street.
const FOOTPRINT: readonly (readonly [number, number])[] = [
  [-3982.4, -2666.5],
  [-3985.3, -2653.1],
  [-3987.6, -2638.9],
  [-3988.9, -2627.4],
  [-3977.5, -2621.1],
  [-3977.3, -2624.6],
  [-3974.0, -2622.5],
  [-3974.0, -2621.2],
  [-3966.4, -2620.2],
  [-3966.3, -2621.4],
  [-3962.9, -2621.0],
  [-3962.6, -2619.6],
  [-3956.3, -2621.2],
  [-3952.8, -2619.7],
  [-3948.5, -2626.8],
  [-3949.4, -2627.3],
  [-3947.2, -2644.5],
  [-3946.2, -2644.9],
  [-3941.6, -2679.5],
  [-3953.6, -2687.6],
  [-3953.9, -2685.0],
  [-3964.3, -2687.2],
  [-3962.7, -2692.9],
  [-3976.4, -2691.4],
  [-3983.34, -2666.88],
];

const DAY_CONCRETE: Color = [0.48, 0.5, 0.51];
const DAY_EDGE: Color = [0.63, 0.65, 0.65];
const NIGHT_CONCRETE: Color = [0.03, 0.025, 0.022];
const NIGHT_EDGE: Color = [0.058, 0.047, 0.035];

/** Adds architectural details to the existing PLATEAU shell in city coordinates. */
export function buildComforiaDetails(): THREE.BufferGeometry {
  const mesh = new DetailGeometry();

  // A shallow cantilever at every residential floor makes the balcony rhythm
  // read against the model's uninterrupted LOD2 walls.
  for (let floor = 0; floor <= 30; floor++) {
    const y = 9.8 + 3.15 * floor;
    for (let i = 0; i < FOOTPRINT.length; i++) {
      const [ax, az] = FOOTPRINT[i];
      const [bx, bz] = FOOTPRINT[(i + 1) % FOOTPRINT.length];
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz);
      if (length < 1.4) continue;

      const nx = -dz / length;
      const nz = dx / length;
      const projection = floor === 30 ? 1.2 : 0.88;
      const outerA: Point = [ax + nx * projection, y + 0.12, az + nz * projection];
      const outerB: Point = [bx + nx * projection, y + 0.12, bz + nz * projection];
      const innerA: Point = [ax, y + 0.12, az];
      const innerB: Point = [bx, y + 0.12, bz];
      // Triangle order gives the horizontal upper face an upward normal.
      mesh.quad([innerA, outerA, innerB, outerB], DAY_EDGE, NIGHT_EDGE);

      const lowerA: Point = [outerA[0], y - 0.14, outerA[2]];
      const lowerB: Point = [outerB[0], y - 0.14, outerB[2]];
      mesh.quad([outerA, outerB, lowerA, lowerB], DAY_CONCRETE, NIGHT_CONCRETE);
    }
  }

  // Restrained vertical fins break the long balcony runs into the narrower
  // window bays seen in the reference elevations.
  for (let i = 0; i < FOOTPRINT.length; i++) {
    const [ax, az] = FOOTPRINT[i];
    const [bx, bz] = FOOTPRINT[(i + 1) % FOOTPRINT.length];
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    if (length < 12) continue;
    const nx = -dz / length;
    const nz = dx / length;
    const bays = Math.max(1, Math.floor(length / 7.2));
    for (let bay = 1; bay < bays; bay++) {
      const t = bay / bays;
      const x = THREE.MathUtils.lerp(ax, bx, t) + nx * 0.16;
      const z = THREE.MathUtils.lerp(az, bz, t) + nz * 0.16;
      const halfWidth = 0.075;
      const p0: Point = [x - (dz / length) * halfWidth, 10.0, z + (dx / length) * halfWidth];
      const p1: Point = [x + (dz / length) * halfWidth, 10.0, z - (dx / length) * halfWidth];
      const p2: Point = [p0[0], 103.5, p0[2]];
      const p3: Point = [p1[0], 103.5, p1[2]];
      mesh.quad([p0, p1, p2, p3], DAY_EDGE, [0.008, 0.012, 0.019]);
    }
  }

  // The two outward-leaning walls share a miter at the southwest corner.
  const corner = FOOTPRINT[3];
  const glassDay: Color = [0.095, 0.21, 0.32];
  const frame: Color = [0.025, 0.042, 0.064];
  const frameNight: Color = [0.004, 0.022, 0.046];
  // Indirect pool light spreads across the lower panes and fades towards the soffit.
  const bands: [number, Color][] = [
    [104.3, [0.016, 0.057, 0.115]],
    [105.8, [0.027, 0.096, 0.19]],
    [107.4, [0.035, 0.122, 0.24]],
    [109.0, [0.031, 0.108, 0.22]],
    [111.5, [0.018, 0.064, 0.145]],
    [113.3, [0.012, 0.042, 0.09]],
  ];
  const base = 104.3;
  const top = 113.3;
  const flare = 1.85;
  const walls = [
    { end: FOOTPRINT[1], edgeStart: FOOTPRINT[1], edgeEnd: corner, bays: 12 },
    { end: FOOTPRINT[4], edgeStart: corner, edgeEnd: FOOTPRINT[4], bays: 7 },
  ].map(({ end, edgeStart, edgeEnd, bays }) => {
    const dx = edgeEnd[0] - edgeStart[0];
    const dz = edgeEnd[1] - edgeStart[1];
    const length = Math.hypot(dx, dz);
    return { end, nx: -dz / length, nz: dx / length, bays };
  });
  // Offsets are in horizontal metres. The shared corner moves along the miter
  // so both wall faces receive the same perpendicular displacement.
  const [firstWall, secondWall] = walls;
  const normalDot = firstWall.nx * secondWall.nx + firstWall.nz * secondWall.nz;
  const miterScale = 1 / (1 + normalDot);
  const miter = [
    (firstWall.nx + secondWall.nx) * miterScale,
    (firstWall.nz + secondWall.nz) * miterScale,
  ];
  for (const { end, nx, nz, bays } of walls) {
    const [ex, ez] = end;
    const point = (t: number, y: number, extra = 0): Point => {
      const out = 0.12 + (flare * (y - base)) / (top - base) + extra;
      return [
        THREE.MathUtils.lerp(corner[0] + miter[0] * out, ex + nx * out, t),
        y,
        THREE.MathUtils.lerp(corner[1] + miter[1] * out, ez + nz * out, t),
      ];
    };
    const strip = (a: number, b: number, y0: number, y1: number, extra: number) =>
      [point(a, y0, extra), point(b, y0, extra), point(a, y1, extra), point(b, y1, extra)] as const;
    for (let i = 1; i < bands.length; i++) {
      const [lo, low] = bands[i - 1];
      const [hi, high] = bands[i];
      mesh.quad(strip(0, 1, lo, hi, 0), glassDay, low, [low, low, high, high]);
    }
    for (let i = 0; i <= bays; i++) {
      const a = Math.max(0, (i - 0.036) / bays),
        b = Math.min(1, (i + 0.036) / bays);
      mesh.quad(strip(a, b, base, top, 0.04), frame, frameNight);
      if (i < bays)
        mesh.quad(
          strip((i + 0.43) / bays, (i + 0.57) / bays, 112.92, 113.03, 0.06),
          DAY_EDGE,
          [0.22, 0.16, 0.095],
        );
    }
    for (const y of [105.9, 110.9]) mesh.quad(strip(0, 1, y, y + 0.11, 0.05), frame, frameNight);
    // Close the side of the projecting glass and bridge back to the roof,
    // leaving the circular skylight fully visible.
    const recess = -flare - 0.4;
    mesh.quad([[ex, base, ez], point(1, base), [ex, top, ez], point(1, top)], frame, frameNight);
    mesh.quad(
      [point(0, top, recess), point(1, top, recess), point(0, top, 0.85), point(1, top, 0.85)],
      DAY_EDGE,
      NIGHT_EDGE,
    );
    mesh.quad(strip(0, 1, top - 0.18, top, 0.85), DAY_EDGE, [0.024, 0.052, 0.085]);
    mesh.quad(
      [
        point(0, top - 0.18),
        point(1, top - 0.18),
        point(0, top - 0.18, 0.85),
        point(1, top - 0.18, 0.85),
      ],
      DAY_CONCRETE,
      NIGHT_EDGE,
    );
  }

  // A narrow halo traces the circular roof opening. The center stays empty so
  // the actual PLATEAU skylight remains visible through the added geometry.
  const centerX = -3973.0;
  const centerZ = -2677.0;
  const outerRadius = 3.55;
  const innerRadius = 3.18;
  const ringY = 114.27;
  const ringSegments = 40;
  for (let i = 0; i < ringSegments; i++) {
    const a = (i / ringSegments) * Math.PI * 2;
    const b = ((i + 1) / ringSegments) * Math.PI * 2;
    const p: Point = [
      centerX + Math.cos(a) * innerRadius,
      ringY,
      centerZ + Math.sin(a) * innerRadius,
    ];
    const q: Point = [
      centerX + Math.cos(a) * outerRadius,
      ringY,
      centerZ + Math.sin(a) * outerRadius,
    ];
    const r: Point = [
      centerX + Math.cos(b) * innerRadius,
      ringY,
      centerZ + Math.sin(b) * innerRadius,
    ];
    const s: Point = [
      centerX + Math.cos(b) * outerRadius,
      ringY,
      centerZ + Math.sin(b) * outerRadius,
    ];
    mesh.quad([p, q, r, s], [0.45, 0.5, 0.53], NIGHT_EDGE);
  }

  return mesh.build();
}
