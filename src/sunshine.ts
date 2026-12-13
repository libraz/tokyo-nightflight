import type { BufferGeometry } from 'three';
import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const SUNSHINE_ID = 'bldg_ac8d4b0e-6f5b-4caf-b9c8-9af3a82685ac';

// Outside corners of the 230.4 m coping. The 229.6 m inner roof is inset
// by a metre and would leave the streamed office walls in front of the glass.
const roof: [number, number][] = [
  [-3104.11, -6371.41],
  [-3043.8, -6331.07],
  [-3018.73, -6368.52],
  [-3079.03, -6408.87],
];
const BASE_Y = 16.4;
const ROOF_Y = 230.4;
const edges = roof.map((a, i) => curvedFront([a, roof[(i + 1) % roof.length]]));
const STONE: Color = [0.61, 0.64, 0.65];
const PALE: Color = [0.78, 0.8, 0.8];

const GLASS: Color = [0.045, 0.12, 0.17];
const STEEL: Color = [0.3, 0.35, 0.37];
const QUIET: Color = [0.012, 0.021, 0.032];

function addTowerWalls(g: DetailGeometry) {
  // The podium already includes the lower storeys.
  const levels = 56;
  const floor = (ROOF_Y - BASE_Y) / levels;
  for (const [side, edge] of edges.entries()) {
    const width = edge.length;
    const bays = side % 2 === 0 ? 24 : 15;
    const pitch = (width - 2.4) / bays;
    edge.panel(g, -0.6, width + 0.6, BASE_Y, ROOF_Y, 0.61, STONE, [0.068, 0.074, 0.082]);
    for (let row = 0; row < levels; row++) {
      const y = BASE_Y + row * floor;
      const dining = row >= levels - 3;
      const deck = row === levels - 1;
      const inset = dining ? 0.4 : 0.77;
      const lower = y + inset,
        upper = y + floor - inset;
      for (let bay = 0; bay < bays; bay++) {
        const left = 1.2 + bay * pitch;
        const light = Math.sin((side * 31 + bay) * 73.13 + row * 135.94) * 43758.54;
        const level = light - Math.floor(light);
        const glow: Color = deck
          ? [0.86, 0.66, 0.37]
          : dining
            ? [0.48 + 0.24 * level, 0.31, 0.14]
            : level < 0.64
              ? QUIET
              : level < 0.87
                ? [0.36, 0.33, 0.26]
                : [0.26, 0.33, 0.41];
        edge.panel(
          g,
          left + 0.13,
          left + pitch - 0.13,
          lower,
          upper,
          0.94,
          level < 0.8 ? GLASS : [0.19, 0.25, 0.27],
          glow,
        );
      }
      if (dining || row % 8 === 0)
        edge.rail(
          g,
          -0.72,
          width + 0.72,
          y + 0.06,
          1.09,
          dining ? 0.52 : 0.32,
          PALE,
          dining ? [0.2, 0.14, 0.085] : [0.092, 0.099, 0.11],
        );
    }
    for (const x of [0, width]) {
      edge.panel(g, x - 1.14, x + 1.14, BASE_Y, ROOF_Y, 1.16, PALE, [0.14, 0.14, 0.13]);
    }
    edge.rail(g, -1.15, width + 1.15, ROOF_Y, 1.07, 0.78, PALE, [0.23, 0.19, 0.13]);
    edge.rail(g, 0, width, ROOF_Y + 0.75, 0.18, 0.26, STEEL, [0.12, 0.11, 0.08]);
  }
}

function roofPoint(x: number, z: number, y: number): Point {
  return [x, y, z];
}

function addPenthouse(
  g: DetailGeometry,
  footprint: readonly (readonly [number, number])[],
  bottom: number,
  top: number,
): void {
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i];
    const b = footprint[(i + 1) % footprint.length];
    const lowerA = roofPoint(a[0], a[1], bottom);
    const lowerB = roofPoint(b[0], b[1], bottom);
    const upperA = roofPoint(a[0], a[1], top);
    const upperB = roofPoint(b[0], b[1], top);
    g.quad([lowerA, lowerB, upperA, upperB], STEEL, [0.045, 0.039, 0.03]);
    g.beam(upperA, upperB, 0.46, PALE, [0.12, 0.095, 0.06]);
  }
  const cap = (i: number): Point => [footprint[i][0], top + 0.08, footprint[i][1]];
  g.quad([cap(0), cap(1), cap(3), cap(2)], PALE, [0.12, 0.095, 0.06]);
}

function addRoof(g: DetailGeometry): void {
  // The two machine rooms and stepped roof blocks follow their surveyed
  // clusters on opposite ends of the roof.
  addPenthouse(
    g,
    [
      [-3094.75, -6380.21],
      [-3084.01, -6396.31],
      [-3081.74, -6394.95],
      [-3092.67, -6379.12],
    ],
    ROOF_Y - 1,
    246.8,
  );
  addPenthouse(
    g,
    [
      [-3042.34, -6346.71],
      [-3033.25, -6360.76],
      [-3030.2, -6359.02],
      [-3038.97, -6345.26],
    ],
    ROOF_Y - 1,
    250.9,
  );

  // Two slim aerials and their obstruction beacons sit on the measured crown.
  for (const [x, z, top] of [
    [-3078.93, -6381.24, 260.4],
    [-3044.23, -6358.5, 259.8],
  ] as const) {
    g.beam([x, 241.4, z], [x, top, z], 0.94, STEEL, [0.12, 0.08, 0.035]);
    g.beam([x, top - 5.5, z], [x, top - 2.2, z], 1.02, PALE, [0.16, 0.11, 0.045]);
    g.beam([x, top, z], [x, top + 0.12, z], 0.82, [0.8, 0.12, 0.04], [0.75, 0.045, 0.008]);
  }
}

/** Detailed Sunshine 60 facade, observation deck and roof equipment. */
export function buildSunshineDetails(): BufferGeometry {
  const g = new DetailGeometry();
  addTowerWalls(g);
  addRoof(g);
  return g.build();
}
