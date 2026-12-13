import type * as THREE from 'three';
import { DetailGeometry, type Point } from './landmark-detail.ts';

type Outline = readonly (readonly [number, number])[];

// Horizontal LOD2 section contours, measured from the exterior triangles.
// They describe the two stepped crowns rather than a simplified tower box.
const PODIUM: Outline = [
  [-4675.0, -2628.7],
  [-4674.1, -2626.6],
  [-4672.6, -2625.0],
  [-4669.1, -2623.9],
  [-4670.0, -2620.7],
  [-4656.9, -2616.7],
  [-4655.9, -2619.8],
  [-4642.9, -2615.9],
  [-4629.2, -2661.0],
  [-4621.3, -2658.6],
  [-4618.4, -2668.2],
  [-4618.5, -2670.8],
  [-4656.7, -2682.6],
  [-4657.9, -2681.7],
  [-4659.3, -2679.9],
  [-4665.5, -2658.8],
  [-4671.1, -2660.5],
  [-4671.8, -2657.0],
  [-4670.4, -2655.9],
  [-4675.2, -2640.0],
  [-4674.8, -2638.6],
  [-4672.6, -2636.4],
];

const CROWN: Outline = [
  [-4658.7, -2680.9],
  [-4670.2, -2643.2],
  [-4665.7, -2622.7],
  [-4650.5, -2618.2],
  [-4648.1, -2618.5],
  [-4645.4, -2621.3],
  [-4634.6, -2656.1],
  [-4638.2, -2676.9],
  [-4656.9, -2682.5],
];

const BASE_SILVER: readonly [number, number, number] = [0.32, 0.38, 0.44];
const EDGE_SILVER: readonly [number, number, number] = [0.52, 0.59, 0.64];
const BASE_GLOW = [0.009, 0.026, 0.057] as const;
const TIP_GLOW = [0.08, 0.19, 0.3] as const;
const POINT_GLOW = [0.23, 0.58, 1.1] as const;

// Both outlines wind clockwise in X/Z. Each panel is perpendicular to its
// own wall and tapers to a narrow point above the PLATEAU parapet.
function addFinnedCrown(
  mesh: DetailGeometry,
  outline: Outline,
  base: number,
  eave: number,
  rise: number,
): void {
  let phase = 0;
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / length,
      tz = (bz - az) / length;
    const count = Math.max(1, Math.round(length / 1.55));
    const step = length / count;
    const point = (s: number, y: number, out: number): Point => [
      ax + tx * s - tz * out,
      y,
      az + tz * s + tx * out,
    ];
    // Broad sweeps rise towards the corners. A finer ripple breaks up the
    // silhouette, with open slots revealing the animated light behind it.
    for (let j = 0; j < count; j++) {
      const s = (j + 0.5) * step;
      const corner = Math.exp(-Math.min(s, length - s) / 5.5);
      const ripple = 0.5 + 0.5 * Math.cos((phase + s) * 0.63);
      const peak = eave + rise * (0.73 * corner + 0.27 * ripple);
      const half = step * 0.29;
      const shoulder = peak - 1.0;
      const left = point(s - half, shoulder, 0.32);
      const right = point(s + half, shoulder, 0.32);
      mesh.quad(
        [point(s - half, base, 0.18), point(s + half, base, 0.18), left, right],
        BASE_SILVER,
        BASE_GLOW,
        [BASE_GLOW, BASE_GLOW, TIP_GLOW, TIP_GLOW],
      );
      mesh.quad(
        [left, right, point(s - 0.065, peak, 0.38), point(s + 0.065, peak, 0.38)],
        EDGE_SILVER,
        TIP_GLOW,
        [TIP_GLOW, TIP_GLOW, POINT_GLOW, POINT_GLOW],
      );
      // A folded return gives the thin fins depth at oblique angles.
      mesh.quad(
        [
          point(s, base, 0.04),
          point(s, base, 0.27),
          point(s, shoulder, 0.04),
          point(s, shoulder, 0.46),
        ],
        EDGE_SILVER,
        BASE_GLOW,
        [BASE_GLOW, BASE_GLOW, TIP_GLOW, TIP_GLOW],
      );
      mesh.beam(
        point(s, peak - 0.29, 0.43),
        point(s, peak + 0.05, 0.43),
        0.14,
        EDGE_SILVER,
        POINT_GLOW,
      );
    }
    phase += length;
  }
}

export function buildKabukichoDetails(): THREE.BufferGeometry {
  const mesh = new DetailGeometry();
  addFinnedCrown(mesh, PODIUM, 91.85, 101.8, 5.2);
  addFinnedCrown(mesh, CROWN, 205.8, 214.3, 5.5);
  return mesh.build();
}
