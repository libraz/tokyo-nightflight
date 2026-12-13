import type { Color, DetailGeometry, Point } from './landmark-detail.ts';
import { tohoPoint } from './toho-fronts.ts';

type RoofPoint = readonly [number, number];

const EDGE: Color = [0.19, 0.22, 0.23];
const EDGE_NIGHT: Color = [0.034, 0.045, 0.05];
const STONE: Color = [0.39, 0.41, 0.4];
const GROUT: Color = [0.21, 0.23, 0.22];
const WARM_LIGHT: Color = [0.95, 0.48, 0.16];
const DARK_GREEN: Color = [0.045, 0.095, 0.047];
const GREEN: Color = [0.075, 0.16, 0.07];
const GREEN_LIGHT: Color = [0.13, 0.22, 0.09];

// The small raised roof at the sculpture base has an irregular, clipped outline
// in the 3D city model. These points follow that measured roof edge in metres.
const PLINTH: readonly RoofPoint[] = [
  [15.6, -12.2],
  [15.8, -13.0],
  [16.5, -14.2],
  [17.6, -15.1],
  [18.9, -15.3],
  [20.4, -15.4],
  [21.1, -15.2],
  [21.9, -14.9],
  [22.4, -14.5],
  [23.4, -13.4],
  [27.3, -6.7],
  [28.0, -5.2],
  [28.0, -3.9],
  [27.8, -3.0],
  [27.0, -2.4],
  [26.4, -2.3],
  [25.7, -2.4],
  [25.2, -2.7],
  [23.5, -3.8],
  [18.3, -7.2],
  [17.4, -7.9],
  [16.4, -9.0],
  [16.1, -9.8],
  [15.8, -10.9],
];

const FLOOR = 44.02;

function point(x: number, y: number, d: number): Point {
  return tohoPoint(x, y, d);
}

function topQuad(
  g: DetailGeometry,
  x0: number,
  d0: number,
  x1: number,
  d1: number,
  y: number,
  color: Color,
  night: Color,
): void {
  // Reverse the x/d winding so top faces have an upward normal.
  g.quad([point(x0, y, d0), point(x0, y, d1), point(x1, y, d0), point(x1, y, d1)], color, night);
}

function inside(x: number, d: number): boolean {
  let result = false;
  for (let i = 0, j = PLINTH.length - 1; i < PLINTH.length; j = i++) {
    const [xi, di] = PLINTH[i];
    const [xj, dj] = PLINTH[j];
    if (di > d !== dj > d && x < ((xj - xi) * (d - di)) / (dj - di) + xi) result = !result;
  }
  return result;
}

function intersectionsX(x: number): number[] {
  const intersections: number[] = [];
  for (let i = 0; i < PLINTH.length; i++) {
    const [x0, d0] = PLINTH[i];
    const [x1, d1] = PLINTH[(i + 1) % PLINTH.length];
    if ((x0 <= x && x1 > x) || (x1 <= x && x0 > x)) {
      intersections.push(d0 + ((d1 - d0) * (x - x0)) / (x1 - x0));
    }
  }
  return intersections.sort((a, b) => a - b);
}

function intersectionsD(d: number): number[] {
  const intersections: number[] = [];
  for (let i = 0; i < PLINTH.length; i++) {
    const [x0, d0] = PLINTH[i];
    const [x1, d1] = PLINTH[(i + 1) % PLINTH.length];
    if ((d0 <= d && d1 > d) || (d1 <= d && d0 > d)) {
      intersections.push(x0 + ((x1 - x0) * (d - d0)) / (d1 - d0));
    }
  }
  return intersections.sort((a, b) => a - b);
}

function buildPavedTop(g: DetailGeometry): void {
  const center = PLINTH.reduce(
    ([x, d], p) => [x + p[0] / PLINTH.length, d + p[1] / PLINTH.length],
    [0, 0],
  );
  const hub = point(center[0], FLOOR, center[1]);
  const rim = PLINTH.map(([x, d]) => point(x, FLOOR, d));
  // Each quad shares the centre and covers two adjacent perimeter edges.
  for (let i = 0; i < rim.length; i += 2) {
    g.quad([rim[i], rim[i + 1], hub, rim[(i + 2) % rim.length]], STONE, EDGE_NIGHT);
  }

  // Regular stone slabs stop just inside the irregular parapet line.
  const spacing = 0.68;
  const inset = 0.045;
  for (let x = 15.7; x < 28; x += spacing) {
    for (let d = -15.4; d < -2.3; d += spacing) {
      const x1 = x + spacing - inset;
      const d1 = d + spacing - inset;
      if (
        [
          [x + inset, d + inset],
          [x1, d + inset],
          [x + inset, d1],
          [x1, d1],
        ].every(([px, pd]) => inside(px, pd))
      ) {
        const variation = Math.round((x * 17 + d * 11) * 10) % 5;
        const shade = variation === 0 ? 0.93 : variation === 1 ? 1.035 : 1;
        const stone: Color = [STONE[0] * shade, STONE[1] * shade, STONE[2] * shade];
        topQuad(g, x + inset, d + inset, x1, d1, FLOOR + 0.009, stone, EDGE_NIGHT);
      }
    }
  }

  // Narrow dark joints follow the paving grid and are clipped at the real edge.
  for (let x = 15.7; x < 28; x += spacing) {
    const hits = intersectionsX(x);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (hits[i + 1] - hits[i] > 0.1) {
        topQuad(g, x - 0.014, hits[i], x + 0.014, hits[i + 1], FLOOR + 0.016, GROUT, EDGE_NIGHT);
      }
    }
  }
  for (let d = -15.4; d < -2.3; d += spacing) {
    const hits = intersectionsD(d);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (hits[i + 1] - hits[i] > 0.1) {
        topQuad(g, hits[i], d - 0.014, hits[i + 1], d + 0.014, FLOOR + 0.017, GROUT, EDGE_NIGHT);
      }
    }
  }
}

function buildPlinthEdge(g: DetailGeometry): void {
  const center = PLINTH.reduce(
    ([x, d], p) => [x + p[0] / PLINTH.length, d + p[1] / PLINTH.length],
    [0, 0],
  );
  const outer = PLINTH.map(([x, d]) => {
    const length = Math.hypot(x - center[0], d - center[1]);
    return [x + ((x - center[0]) / length) * 0.09, d + ((d - center[1]) / length) * 0.09] as const;
  });
  for (let i = 0; i < outer.length; i++) {
    const [x0, d0] = outer[i];
    const [x1, d1] = outer[(i + 1) % outer.length];
    g.quad(
      [point(x0, 41.32, d0), point(x1, 41.32, d1), point(x0, FLOOR, d0), point(x1, FLOOR, d1)],
      EDGE,
      EDGE_NIGHT,
    );
    const [ix, id] = PLINTH[i],
      [jx, jd] = PLINTH[(i + 1) % outer.length];
    g.quad(
      [point(ix, FLOOR, id), point(jx, FLOOR, jd), point(x0, FLOOR, d0), point(x1, FLOOR, d1)],
      EDGE,
      EDGE_NIGHT,
    );
    g.beam(
      point(x0, 43.17, d0),
      point(x1, 43.17, d1),
      0.09,
      [0.34, 0.36, 0.35],
      [0.06, 0.07, 0.07],
    );
  }
}

function addBalustrade(g: DetailGeometry): void {
  // Smoked glass and slim caps keep the rear edge safe while leaving the head
  // and its hands clear from the cinema street side.
  const sections: readonly (readonly [number, number])[] = [
    [2, 7],
    [18, 22],
    [9, 11],
  ];
  for (const [start, end] of sections) {
    const [x0, d0] = PLINTH[start];
    const [x1, d1] = PLINTH[end];
    const length = Math.hypot(x1 - x0, d1 - d0);
    const panels = Math.ceil(length / 1.55);
    for (let panel = 0; panel < panels; panel++) {
      const a = panel / panels;
      const b = (panel + 1) / panels;
      const ax = x0 + (x1 - x0) * a;
      const ad = d0 + (d1 - d0) * a;
      const bx = x0 + (x1 - x0) * b;
      const bd = d0 + (d1 - d0) * b;
      g.quad(
        [point(ax, 44.13, ad), point(bx, 44.13, bd), point(ax, 44.92, ad), point(bx, 44.92, bd)],
        [0.12, 0.18, 0.2],
        [0.018, 0.034, 0.04],
      );
      g.beam(point(ax, 44.14, ad), point(bx, 44.14, bd), 0.055, EDGE, EDGE_NIGHT);
      g.beam(
        point(ax, 44.92, ad),
        point(bx, 44.92, bd),
        0.06,
        [0.47, 0.5, 0.49],
        [0.11, 0.13, 0.13],
      );
      for (const t of panel === 0 ? [a, b] : [b]) {
        const px = x0 + (x1 - x0) * t;
        const pd = d0 + (d1 - d0) * t;
        g.beam(point(px, 44.12, pd), point(px, 44.95, pd), 0.055, [0.34, 0.38, 0.39], EDGE_NIGHT);
      }
    }
  }
}

function planter(g: DetailGeometry, cx: number, cd: number, width: number, depth: number): void {
  const x0 = cx - width / 2;
  const x1 = cx + width / 2;
  const d0 = cd - depth / 2;
  const d1 = cd + depth / 2;
  const bottom = FLOOR + 0.015;
  const top = FLOOR + 0.43;
  const corners = [
    point(x0, bottom, d0),
    point(x1, bottom, d0),
    point(x0, bottom, d1),
    point(x1, bottom, d1),
  ] as const;
  const upper = [
    point(x0, top, d0),
    point(x1, top, d0),
    point(x0, top, d1),
    point(x1, top, d1),
  ] as const;
  g.quad([corners[0], corners[1], upper[0], upper[1]], EDGE, EDGE_NIGHT);
  g.quad([corners[1], corners[3], upper[1], upper[3]], EDGE, EDGE_NIGHT);
  g.quad([corners[3], corners[2], upper[3], upper[2]], EDGE, EDGE_NIGHT);
  g.quad([corners[2], corners[0], upper[2], upper[0]], EDGE, EDGE_NIGHT);
  topQuad(g, x0, d0, x1, d1, top, [0.13, 0.12, 0.1], EDGE_NIGHT);
  topQuad(
    g,
    x0 - 0.06,
    d0 - 0.06,
    x1 + 0.06,
    d1 + 0.06,
    top + 0.045,
    [0.34, 0.36, 0.34],
    EDGE_NIGHT,
  );

  // Low, rounded clumps give the troughs planting without blocking the sculpture.
  for (let i = 0; i < 4; i++) {
    const x = cx + (i - 1.5) * width * 0.19;
    const d = cd + ((i % 2) - 0.5) * depth * 0.2;
    const height = 0.38 + (i % 3) * 0.12;
    foliage(g, x, top + 0.04, d, 0.19, height, 0.16, i % 2 ? GREEN : GREEN_LIGHT);
  }
}

function foliage(
  g: DetailGeometry,
  cx: number,
  cy: number,
  cd: number,
  rx: number,
  ry: number,
  rd: number,
  color: Color,
): void {
  const rings: Point[][] = [];
  const segments = 6;
  const bands = 3;
  for (let row = 0; row <= bands; row++) {
    const lat = -1.3 + (row / bands) * 2.6;
    const ring: Point[] = [];
    for (let col = 0; col <= segments; col++) {
      const angle = (col / segments) * Math.PI * 2;
      const rough = 1 + 0.08 * Math.sin(3 * angle + row * 4.1 + cx);
      ring.push(
        point(
          cx + Math.cos(angle) * Math.cos(lat) * rx * rough,
          cy + Math.sin(lat) * ry,
          cd + Math.sin(angle) * Math.cos(lat) * rd * rough,
        ),
      );
    }
    rings.push(ring);
  }
  for (let row = 0; row < bands; row++) {
    for (let col = 0; col < segments; col++) {
      const tint = row > 1 ? 1.1 : 0.82;
      const leaf: Color = [color[0] * tint, color[1] * tint, color[2] * tint];
      g.quad(
        [rings[row][col], rings[row][col + 1], rings[row + 1][col], rings[row + 1][col + 1]],
        leaf,
        DARK_GREEN,
      );
    }
  }
}

function addPlanters(g: DetailGeometry): void {
  planter(g, 17.9, -10.4, 2.2, 0.94);
  planter(g, 22.0, -14.0, 2.05, 0.9);
  planter(g, 26.8, -6.5, 1.5, 0.8);
}

function addPathLights(g: DetailGeometry): void {
  const lights: readonly RoofPoint[] = [
    [20.7, -9.8],
    [21.4, -6.9],
    [17.4, -12.2],
    [19.8, -13.8],
    [24.1, -12.0],
    [18.7, -8.0],
  ];
  for (const [x, d] of lights) {
    if (!inside(x, d)) continue;
    topQuad(
      g,
      x - 0.24,
      d - 0.075,
      x + 0.24,
      d + 0.075,
      FLOOR + 0.022,
      [0.055, 0.063, 0.065],
      EDGE_NIGHT,
    );
    topQuad(
      g,
      x - 0.16,
      d - 0.028,
      x + 0.16,
      d + 0.028,
      FLOOR + 0.035,
      WARM_LIGHT,
      [0.55, 0.19, 0.035],
    );
  }
}

/** Finishes the raised roof around the rooftop sculpture as a quiet paved terrace. */
export function addTerrace(mesh: DetailGeometry): void {
  buildPlinthEdge(mesh);
  buildPavedTop(mesh);
  addBalustrade(mesh);
  addPlanters(mesh);
  addPathLights(mesh);
}
