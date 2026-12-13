import type { BufferGeometry } from 'three';
import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const DAIBIRU_ID = 'bldg_fd8bcf9b-b06e-4cee-80cf-ee3f44b58957';

// Surveyed outer corners of the glass tower, in south-west, south-east,
// north-east, north-west order. The building's sampled ground is y=1.75 m.
const A: Point = [1798.66, 0, -3013.88];
const B: Point = [1846.37, 0, -3009.67];
const C: Point = [1849.34, 0, -3043.45];
const D: Point = [1801.64, 0, -3047.65];
const TOWER: readonly Point[] = [A, B, C, D];

const GLASS: Color = [0.23, 0.36, 0.44];
const GLASS_NIGHT: Color = [0.012, 0.029, 0.048];
const WINDOW: Color = [0.18, 0.33, 0.47];
const WINDOW_SHADE: Color = [0.14, 0.26, 0.38];
const METAL: Color = [0.58, 0.65, 0.67];
const METAL_NIGHT: Color = [0.065, 0.087, 0.1];
const DARK: Color = [0.075, 0.1, 0.12];
const DARK_NIGHT: Color = [0.016, 0.026, 0.036];
const WARM: Color = [0.34, 0.23, 0.15];
const COOL: Color = [0.15, 0.26, 0.38];

type Edge = ReturnType<typeof curvedFront>;
function edgeFor(a: Point, b: Point) {
  return curvedFront([
    [a[0], a[2]],
    [b[0], b[2]],
  ]);
}
const EDGES = TOWER.map((a, i) => edgeFor(a, TOWER[(i + 1) % TOWER.length]));
function beam(
  g: DetailGeometry,
  edge: Edge,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = METAL,
  night: Color = METAL_NIGHT,
): void {
  g.beam(edge.at(left, y, depth), edge.at(right, y, depth), width, day, night);
}

function fin(
  g: DetailGeometry,
  edge: Edge,
  s: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color = METAL,
  night: Color = METAL_NIGHT,
): void {
  g.beam(edge.at(s, bottom, depth), edge.at(s, top, depth), width, day, night);
}

function suiteLight(floor: number, bay: number, edge: number): Color | null {
  const suite = Math.floor((bay + (floor % 4)) / (4 + (floor % 3)));
  const value = Math.sin((floor + 4) * 61.7 + suite * 34.2 + edge * 18.9) * 43758.5453;
  const level = value - Math.floor(value);
  if (level > 0.48) return null;
  return level < 0.16 ? WARM : COOL;
}

function curtainWall(g: DetailGeometry, edge: Edge, edgeIndex: number): void {
  const left = 0.28;
  const right = edge.length - 0.28;
  const floorBottom = 22.15;
  const roof = 135.55;
  const floors = 26;
  const pitch = (roof - floorBottom) / floors;
  const bays = Math.max(8, Math.floor((right - left) / 1.62));
  const bayPitch = (right - left) / bays;

  // A continuous cool blue curtain wall covers the PLATEAU surface. Individual
  // panes and mullions sit just in front of it to keep generic windows hidden.
  edge.panel(g, left, right, floorBottom, roof, 0.22, GLASS, GLASS_NIGHT);

  for (let floor = 0; floor < floors; floor++) {
    const y = floorBottom + floor * pitch;
    const windowBottom = y + 0.38;
    const windowTop = Math.min(y + pitch - 0.36, roof - 0.16);
    const floorLine = y + pitch - 0.13;

    for (let bay = 0; bay < bays; bay++) {
      const s0 = left + bay * bayPitch + 0.09;
      const s1 = left + (bay + 1) * bayPitch - 0.09;
      const glow = suiteLight(floor, bay, edgeIndex);
      const paneDay =
        Math.sin(bay * 2.87 + floor * 18.37 + edgeIndex) > 0.7 ? WINDOW_SHADE : WINDOW;
      edge.panel(g, s0, s1, windowBottom, windowTop, 0.34, paneDay, glow ?? GLASS_NIGHT);
      if (glow) {
        // A narrow blind at the sill catches less light than the glass above.
        edge.panel(g, s0, s1, windowBottom, windowBottom + 0.22, 0.385, WINDOW_SHADE, [
          glow[0] * 0.2,
          glow[1] * 0.2,
          glow[2] * 0.2,
        ]);
      }
    }

    beam(g, edge, left, right, floorLine, 0.44, 0.105, METAL, METAL_NIGHT);
  }

  // Slender vertical members form the fine grid visible across the broad glass faces.
  for (let bay = 0; bay <= bays; bay++) {
    const s = left + bay * bayPitch;
    g.beam(
      edge.at(s, floorBottom - 0.12, 0.47),
      edge.at(s, roof + 0.1, 0.47),
      bay % 4 === 0 ? 0.17 : 0.088,
      bay % 4 === 0 ? METAL : [0.31, 0.4, 0.44],
      METAL_NIGHT,
    );
  }
  beam(g, edge, 0.02, edge.length - 0.02, floorBottom, 0.44, 0.26);
  beam(g, edge, 0.02, edge.length - 0.02, roof, 0.47, 0.36);
}

function upperCrown(g: DetailGeometry, edge: Edge): void {
  const left = 0.1;
  const right = edge.length - 0.1;
  const bottom = 135.55;
  const top = 141.55;
  edge.panel(g, left, right, bottom, top, 0.24, [0.19, 0.3, 0.38], GLASS_NIGHT);
  for (let i = 0; i < 2; i++) {
    const y = bottom + 0.25 + i * 2.75;
    const bayCount = Math.max(6, Math.floor((right - left) / 2.35));
    const pitch = (right - left) / bayCount;
    for (let bay = 0; bay < bayCount; bay++) {
      const x0 = left + bay * pitch + 0.12;
      const x1 = left + (bay + 1) * pitch - 0.12;
      const glow = suiteLight(i + 32, bay, 4);
      edge.panel(g, x0, x1, y, y + 2.15, 0.39, [0.18, 0.33, 0.47], glow ?? GLASS_NIGHT);
    }
    beam(g, edge, left, right, y + 2.35, 0.5, 0.1);
  }
  for (let bay = 0; bay <= Math.floor((right - left) / 2.2); bay++) {
    const s = left + bay * 2.2;
    if (s < right) fin(g, edge, s, bottom, top, 0.5, 0.075);
  }
}

function podium(g: DetailGeometry): void {
  // Station-side lobby frontage from the surveyed projecting podium corners.
  const left: Point = [1796.65, 0, -2991.31];
  const right: Point = [1836.37, 0, -2987.81];
  const front = edgeFor(left, right);
  const { length, at } = front;

  front.panel(g, 0.5, length - 0.5, 0.2, 18.4, 0.18, DARK, DARK_NIGHT);
  for (let bay = 0; bay < 15; bay++) {
    const s0 = 1.1 + bay * 2.55;
    const s1 = Math.min(s0 + 2.28, length - 0.7);
    const warm = bay % 4 === 0 || bay % 7 === 1;
    front.panel(
      g,
      s0,
      s1,
      1.0,
      17.7,
      0.38,
      [0.16, 0.28, 0.35],
      warm ? [0.34, 0.21, 0.11] : DARK_NIGHT,
    );
    fin(g, front, s0 - 0.1, 0.55, 18.15, 0.64, 0.2);
  }

  // Tall stone portal piers and a deep glass canopy frame the main entrance.
  const colColor: Color = [0.49, 0.54, 0.55];
  for (const s of [0.9, length - 0.9]) {
    g.beam(at(s, 0.1, 0.52), at(s, 20.3, 0.52), 1.65, colColor, METAL_NIGHT);
  }
  g.quad(
    [
      at(0.2, 20.15, 0.25),
      at(length - 0.2, 20.15, 0.25),
      at(0.2, 20.15, 3.6),
      at(length - 0.2, 20.15, 3.6),
    ],
    DARK,
    DARK_NIGHT,
  );
  beam(g, front, 0.4, length - 0.4, 20.75, 3.55, 1.15, METAL, METAL_NIGHT);
  beam(g, front, 0.4, length - 0.4, 19.95, 3.55, 0.22, [0.77, 0.81, 0.79], [0.13, 0.17, 0.18]);
  for (let s = 1.5; s <= length - 1.5; s += 2.0) {
    g.beam(at(s, 1.1, 0.62), at(s, 18.1, 0.62), 0.07, [0.3, 0.41, 0.45], METAL_NIGHT);
  }

  for (const y of [6.3, 12.2, 18.3]) beam(g, front, 0.35, length - 0.35, y, 0.76, 0.24);
  for (const side of [edgeFor(A, left), edgeFor(right, [1838.35, 0, -3010.32])]) {
    side.panel(g, 0, side.length, 0.3, 18.45, 0.32, GLASS, GLASS_NIGHT);
    for (const y of [6.3, 12.2, 18.3]) beam(g, side, 0, side.length, y, 0.45, 0.27);
    for (let x = 0.5; x < side.length; x += 2.25) fin(g, side, x, 0.3, 18.45, 0.52, 0.14);
  }
}

function roofCap(g: DetailGeometry): void {
  // The surveyed perimeter continues past the plant floor to the parapet.
  for (const edge of EDGES) {
    edge.panel(g, 0, edge.length, 141.55, 148.17, 0.3, DARK, DARK_NIGHT);
    for (let s = 1.2; s < edge.length - 1; s += 2.4) fin(g, edge, s, 141.55, 148.17, 0.45, 0.09);
    for (const y of [141.55, 148.03]) beam(g, edge, 0, edge.length, y, 0.48, 0.22);
  }
}

export function buildDaibiruDetails(): BufferGeometry {
  const g = new DetailGeometry();
  for (let i = 0; i < EDGES.length; i++) curtainWall(g, EDGES[i], i);
  for (const edge of EDGES) upperCrown(g, edge);
  podium(g);
  roofCap(g);
  return g.build();
}
