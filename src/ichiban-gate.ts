import type { BufferGeometry } from 'three';

import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const GATE_HOST_ID = 'bldg_0f2d5765-a926-45c3-b8af-ce5037a9689a';

const CENTER_X = -4613.7;
const CENTER_Z = -2426.9;
const ACROSS_X = 0.96;
const ACROSS_Z = 0.28;
const OUT_X = -0.28;
const OUT_Z = 0.96;

const LACQUER: Color = [0.48, 0.027, 0.018];
const LACQUER_NIGHT: Color = [0.42, 0.004, 0.009];
const SHADOW_RED: Color = [0.12, 0.009, 0.008];
const SHADOW_RED_NIGHT: Color = [0.025, 0.001, 0.001];
const SILVER: Color = [0.46, 0.51, 0.54];
const SILVER_NIGHT: Color = [0.045, 0.052, 0.058];
const BULB: Color = [1.0, 0.34, 0.11];
const BULB_GLOW: Color = [1.55, 0.12, 0.045];
const SIGN_CASING: Color = [0.3, 0.037, 0.022];
const SIGN_CASING_NIGHT: Color = [0.11, 0.009, 0.004];

/** Gate-local coordinates, with positive depth pointing toward Yasukuni-dori. */
export function gatePoint(x: number, y: number, depth: number): Point {
  return [CENTER_X + ACROSS_X * x + OUT_X * depth, y, CENTER_Z + ACROSS_Z * x + OUT_Z * depth];
}

type CurvePoint = readonly [number, number];

// The two ribbons rise and dip at different points, making the long, crossed
// outline of the actual gate around its horizontal name board.
const HIGH_ARCH: readonly CurvePoint[] = [
  [-4.85, 5.6],
  [-4.85, 6.8],
  [-4.69, 7.88],
  [-4.19, 8.73],
  [-3.43, 9.34],
  [-2.5, 9.64],
  [-1.3, 9.67],
  [0, 9.67],
  [1.3, 9.67],
  [2.5, 9.64],
  [3.43, 9.34],
  [4.19, 8.73],
  [4.69, 7.88],
  [4.85, 6.8],
  [4.85, 5.6],
];

const LOW_ARCH: readonly CurvePoint[] = [
  [-4.85, 10.13],
  [-4.66, 9.42],
  [-4.15, 8.66],
  [-3.43, 8.11],
  [-2.45, 7.78],
  [-1.28, 7.74],
  [0, 7.74],
  [1.28, 7.74],
  [2.45, 7.78],
  [3.43, 8.11],
  [4.15, 8.66],
  [4.66, 9.42],
  [4.85, 10.13],
];

function sampleCurve(control: readonly CurvePoint[], stepsPerSegment: number): CurvePoint[] {
  const result: CurvePoint[] = [];
  for (let i = 0; i < control.length - 1; i++) {
    const p0 = control[Math.max(0, i - 1)];
    const p1 = control[i];
    const p2 = control[i + 1];
    const p3 = control[Math.min(control.length - 1, i + 2)];
    for (let step = 0; step < stepsPerSegment; step++) {
      const t = step / stepsPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const point: [number, number] = [0, 0];
      for (let axis = 0; axis < 2; axis++) {
        point[axis] =
          0.5 *
          (2 * p1[axis] +
            (-p0[axis] + p2[axis]) * t +
            (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2 +
            (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * t3);
      }
      result.push(point);
    }
  }
  result.push(control[control.length - 1]);
  return result;
}

function addRibbon(mesh: DetailGeometry, path: readonly CurvePoint[], depth: number): void {
  const halfHeight = 0.264;
  const front = depth + 0.3;
  const back = depth - 0.3;
  const points = sampleCurve(path, 3);
  const edges = points.map(([x, y], i) => {
    const previous = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - previous[0];
    const dy = next[1] - previous[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    return {
      lower: [x - nx * halfHeight, y - ny * halfHeight] as CurvePoint,
      upper: [x + nx * halfHeight, y + ny * halfHeight] as CurvePoint,
    };
  });

  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i];
    const b = edges[i + 1];
    mesh.quad(
      [
        gatePoint(a.lower[0], a.lower[1], front),
        gatePoint(b.lower[0], b.lower[1], front),
        gatePoint(a.upper[0], a.upper[1], front),
        gatePoint(b.upper[0], b.upper[1], front),
      ],
      LACQUER,
      LACQUER_NIGHT,
    );
    mesh.quad(
      [
        gatePoint(b.lower[0], b.lower[1], back),
        gatePoint(a.lower[0], a.lower[1], back),
        gatePoint(b.upper[0], b.upper[1], back),
        gatePoint(a.upper[0], a.upper[1], back),
      ],
      LACQUER,
      LACQUER_NIGHT,
    );
    mesh.quad(
      [
        gatePoint(a.upper[0], a.upper[1], front),
        gatePoint(b.upper[0], b.upper[1], front),
        gatePoint(a.upper[0], a.upper[1], back),
        gatePoint(b.upper[0], b.upper[1], back),
      ],
      SILVER,
      SILVER_NIGHT,
    );
    mesh.quad(
      [
        gatePoint(b.lower[0], b.lower[1], front),
        gatePoint(a.lower[0], a.lower[1], front),
        gatePoint(b.lower[0], b.lower[1], back),
        gatePoint(a.lower[0], a.lower[1], back),
      ],
      SILVER,
      SILVER_NIGHT,
    );
  }

  // Small bulbs sit in two rows on each red face, keeping
  // enough separation for the curves to read as thick, curved steel members.
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const next = points[Math.min(i + 1, points.length - 1)];
    const previous = points[Math.max(i - 1, 0)];
    const dx = next[0] - previous[0];
    const dy = next[1] - previous[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    for (const edge of [-1, 1]) {
      const x = p[0] + nx * (halfHeight * 0.5 * edge);
      const y = p[1] + ny * (halfHeight * 0.5 * edge);
      for (const face of [front, back]) {
        mesh.beam(
          gatePoint(x, y, face),
          gatePoint(x, y, face + (face > 0 ? 0.085 : -0.085)),
          0.084,
          BULB,
          BULB_GLOW,
        );
      }
    }
  }
}

function addSignCasing(mesh: DetailGeometry): void {
  // A 0.86 m casing sits behind the two printed faces at depth ±0.43 m.
  const left = -2.58;
  const right = 2.58;
  const bottom = 8.2;
  const top = 9.23;
  const front = 0.43;
  const back = -0.43;
  mesh.quad(
    [
      gatePoint(left, bottom, front),
      gatePoint(left, bottom, back),
      gatePoint(left, top, front),
      gatePoint(left, top, back),
    ],
    SIGN_CASING,
    SIGN_CASING_NIGHT,
  );
  mesh.quad(
    [
      gatePoint(right, bottom, back),
      gatePoint(right, bottom, front),
      gatePoint(right, top, back),
      gatePoint(right, top, front),
    ],
    SIGN_CASING,
    SIGN_CASING_NIGHT,
  );
  for (const y of [bottom, top]) {
    mesh.quad(
      [
        gatePoint(left, y, front),
        gatePoint(right, y, front),
        gatePoint(left, y, back),
        gatePoint(right, y, back),
      ],
      SIGN_CASING,
      SIGN_CASING_NIGHT,
    );
  }
  // The bright narrow rails are outside the text panel's bounds.
  for (const depth of [front + 0.015, back - 0.015]) {
    mesh.beam(
      gatePoint(left - 0.055, bottom - 0.06, depth),
      gatePoint(right + 0.055, bottom - 0.06, depth),
      0.06,
      SILVER,
      SILVER_NIGHT,
    );
    mesh.beam(
      gatePoint(left - 0.055, top + 0.06, depth),
      gatePoint(right + 0.055, top + 0.06, depth),
      0.06,
      SILVER,
      SILVER_NIGHT,
    );
  }
}

/** One two-sided mesh for the illuminated Kabukicho Ichiban-gai entrance gate. */
export function buildIchibanGate(): BufferGeometry {
  const mesh = new DetailGeometry();
  addRibbon(mesh, HIGH_ARCH, 0);
  addRibbon(mesh, LOW_ARCH, 0.1);

  // The steel posts support the curved light boxes above pedestrian height.
  for (const x of [-4.85, 4.85]) {
    mesh.beam(gatePoint(x, 0, 0), gatePoint(x, 5.65, 0), 0.52, SILVER, SILVER_NIGHT);
    mesh.beam(gatePoint(x, 0, 0), gatePoint(x, 0.48, 0), 0.67, SILVER, SHADOW_RED_NIGHT);
    for (const d of [-0.28, 0.28]) {
      mesh.beam(gatePoint(x, 1, d), gatePoint(x, 5.56, d), 0.12, SHADOW_RED, LACQUER_NIGHT);
    }
    // Suspension brackets join the illuminated sign to the upper band.
    mesh.beam(
      gatePoint(x * 0.42, 9.21, 0),
      gatePoint(x * 0.42, 9.56, 0),
      0.12,
      SILVER,
      SILVER_NIGHT,
    );
  }
  addCoffeeShop(mesh);
  addSignCasing(mesh);
  return mesh.build();
}

// The west corner of the entrance, on the same PLATEAU host as the arch.
// Glazing and a recessed warm counter replace the generic ground-floor windows.
function addCoffeeShop(mesh: DetailGeometry) {
  const bronze: Color = [0.26, 0.17, 0.12];
  const dark: Color = [0.018, 0.009, 0.006];
  const frame: Color = [0.19, 0.135, 0.095];
  const pane = (l: number, r: number, b: number, t: number, d: number, night: Color) => {
    mesh.quad(
      [gatePoint(l, b, d), gatePoint(r, b, d), gatePoint(l, t, d), gatePoint(r, t, d)],
      bronze,
      night,
    );
  };
  pane(-12.1, -5.8, 0.05, 5.75, -0.45, dark);
  for (let i = 0; i < 5; i++) {
    const x = -11.97 + i * 1.22;
    pane(x, x + 1.13, 0.32, 3.67, -0.37, i === 3 ? [0.081, 0.049, 0.027] : [0.18, 0.09, 0.036]);
    pane(x, x + 1.13, 1.05, 1.31, -0.33, dark);
    pane(x, x + 1.13, 3.28, 3.37, -0.33, [0.78, 0.48, 0.2]);
  }
  for (const y of [3.8, 5.75]) {
    mesh.beam(gatePoint(-12.1, y, -0.19), gatePoint(-5.77, y, -0.19), 0.19, frame, dark);
  }
}
