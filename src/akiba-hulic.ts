import type { BufferGeometry } from 'three';
import { dim, paneLight } from './akiba-office.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const AKIBA_HULIC_ID = 'bldg_ea2ab14d-e1c6-4db3-978c-76e69ded14de';

type XZ = readonly [number, number];
type Edge = {
  a: XZ;
  b: XZ;
  nx: number;
  nz: number;
  length: number;
};

// Main office tower footprint traced from the PLATEAU walls. The south-facing
// end has several short segments that preserve the building's curved corner.
const TOWER: XZ[] = [
  [1980.56, -3175.35],
  [1975.16, -3127.87],
  [1977.81, -3127.58],
  [1977.7, -3123.93],
  [1978.5, -3121.2],
  [1979.87, -3118.42],
  [1981.5, -3116.2],
  [1982.89, -3114.89],
  [1984.43, -3114.07],
  [1985.98, -3113.27],
  [1995.29, -3113.3],
  [1997.0, -3128.28],
  [2007.15, -3127.13],
  [2012.23, -3171.75],
];

// The plinth widens into the rounded station-side entrance volume.
const PODIUM: XZ[] = [
  [1980.51, -3175.29],
  [1975.12, -3127.83],
  [1973.1, -3111.46],
  [1970.58, -3104.45],
  [1969.41, -3093.09],
  [1969.89, -3089.03],
  [1972.36, -3083.53],
  [1976.27, -3080.48],
  [1980.6, -3079.63],
  [1985.7, -3081.01],
  [1990.02, -3085.46],
  [1991.59, -3088.79],
  [1992.5, -3092.92],
  [1993.91, -3113.39],
  [1995.29, -3113.26],
  [1997, -3128.22],
  [2007.11, -3127.07],
  [2012.19, -3171.68],
];

const ROOF: XZ[] = [
  [1991.99, -3157.34],
  [1987.09, -3138.09],
  [1984.44, -3114.09],
  [1985.98, -3113.27],
  [1995.29, -3113.3],
  [1997.85, -3137.07],
  [1997.22, -3156.79],
];

const GLASS: Color = [0.24, 0.37, 0.43];
const GLASS_DARK: Color = [0.1, 0.17, 0.22];
const WALL: Color = [0.21, 0.28, 0.32];
const FRAME: Color = [0.68, 0.76, 0.78];
const FRAME_NIGHT: Color = [0.1, 0.14, 0.17];
const TOWER_FRAME_NIGHT: Color = [0.02, 0.028, 0.034];
const DARK_NIGHT: Color = [0.015, 0.025, 0.038];
const TOWER_DARK_NIGHT: Color = [0.003, 0.005, 0.008];
const WARM: Color = [0.22, 0.17, 0.115];
const COOL: Color = [0.13, 0.18, 0.23];
const AMBER_NIGHT: Color = [0.12, 0.028, 0.005];
const AMBER_PALE: Color = [0.95, 0.69, 0.32];

function edges(points: XZ[]): Edge[] {
  const area = points.reduce((sum, p, i) => {
    const next = points[(i + 1) % points.length];
    return sum + p[0] * next[1] - next[0] * p[1];
  }, 0);
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    const sign = area < 0 ? 1 : -1;
    return { a, b, length, nx: (sign * -dz) / length, nz: (sign * dx) / length };
  });
}

const towerEdges = edges(TOWER);
const podiumEdges = edges(PODIUM);
const roofEdges = edges(ROOF);

function point(edge: Edge, u: number, y: number, depth: number): Point {
  return [
    edge.a[0] + (edge.b[0] - edge.a[0]) * u + edge.nx * depth,
    y,
    edge.a[1] + (edge.b[1] - edge.a[1]) * u + edge.nz * depth,
  ];
}

function surface(
  g: DetailGeometry,
  edge: Edge,
  start: number,
  end: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  g.quad(
    [
      point(edge, start, bottom, depth),
      point(edge, end, bottom, depth),
      point(edge, start, top, depth),
      point(edge, end, top, depth),
    ],
    day,
    night,
  );
}

function beam(
  g: DetailGeometry,
  edge: Edge,
  start: number,
  end: number,
  y: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  g.beam(point(edge, start, y, depth), point(edge, end, y, depth), width, day, night);
}

function towerFacade(g: DetailGeometry): void {
  const bottom = 28.15;
  const roof = 126.4;
  const floors = 26;
  const pitch = (roof - bottom) / floors;

  for (const [side, edge] of towerEdges.entries()) {
    surface(g, edge, 0.01, 0.99, bottom, roof, 0.1, WALL, TOWER_DARK_NIGHT);
    const bays = Math.max(1, Math.round(edge.length / 2.25));
    const curved = side >= 2 && side <= 7;

    for (let floor = 0; floor < floors; floor++) {
      const y = bottom + floor * pitch;
      const windowBottom = y + 0.47;
      const windowTop = y + 2.83;

      if (curved) {
        surface(g, edge, -0.04, 1.04, y + 0.38, y + pitch - 0.55, 0.42, GLASS, AMBER_NIGHT);
        surface(g, edge, -0.04, 1.04, y + 0.52, y + 0.86, 0.5, AMBER_PALE, [0.52, 0.22, 0.045]);
        continue;
      }
      for (let bay = 0; bay < bays; bay++) {
        const width = 0.92 / bays;
        const left = (bay + 0.04) / bays;
        const right = left + width;
        const seed =
          Math.abs(
            Math.sin((floor + 7) * 34.7 + Math.floor((bay + (floor % 3)) / 3) * 18.3 + side * 7.1) *
              19421.73,
          ) % 1;
        const lit = seed < (floor > 20 ? 0.4 : 0.34);
        const hasBlinds = seed < (floor > 20 ? 0.68 : 0.45);
        const office = lit
          ? paneLight(seed < 0.075 ? WARM : COOL, floor, bay, side)
          : TOWER_DARK_NIGHT;
        surface(g, edge, left, right, windowBottom, windowTop, 0.38, GLASS, office);
        if (hasBlinds && (bay + floor) % 3 === 0) {
          surface(
            g,
            edge,
            left,
            right,
            windowBottom + 0.12,
            windowBottom + (bay % 2 ? 0.52 : 1.35),
            0.43,
            [0.48, 0.56, 0.57],
            lit ? TOWER_FRAME_NIGHT : TOWER_DARK_NIGHT,
          );
        }
      }

      // A crisp continuous horizontal mullion marks every office floor.
      beam(g, edge, 0.015, 0.985, y + 0.13, 0.48, 0.19, FRAME, TOWER_FRAME_NIGHT);
    }

    // Tall facade divisions give the glass a narrow, fine-grained office grid.
    const mullions = Math.max(2, Math.floor(edge.length / 8));
    for (let i = 1; i < mullions; i++) {
      const u = i / mullions;
      g.beam(
        point(edge, u, bottom, 0.52),
        point(edge, u, roof, 0.52),
        0.1,
        FRAME,
        TOWER_FRAME_NIGHT,
      );
    }
  }

  // A shallow overhanging cornice makes the roof step visible from below.
  for (const edge of towerEdges) {
    beam(g, edge, 0.015, 0.985, roof + 0.18, 0.66, 0.42, FRAME, TOWER_FRAME_NIGHT);
  }
}

function podium(g: DetailGeometry): void {
  for (const [index, edge] of podiumEdges.entries()) {
    const count = Math.max(2, Math.round(edge.length / 8));
    surface(g, edge, 0.01, 0.99, 1.0, 28.1, 0.32, GLASS_DARK, DARK_NIGHT);
    for (let bay = 0; bay < count; bay++) {
      const left = (bay + 0.08) / count;
      const right = (bay + 0.92) / count;
      const lit = (bay + index) % 3 !== 1;
      surface(
        g,
        edge,
        left,
        right,
        2.4,
        25.3,
        0.53,
        GLASS,
        lit ? [0.13, 0.088, 0.052] : DARK_NIGHT,
      );
      g.beam(
        point(edge, bay / count, 1.7, 0.7),
        point(edge, bay / count, 26.8, 0.7),
        0.13,
        FRAME,
        FRAME_NIGHT,
      );
    }
    for (const y of [6, 10.5, 15, 19.5, 24]) {
      surface(g, edge, 0, 1, y, y + 0.62, 0.68, FRAME, FRAME_NIGHT);
    }
    beam(g, edge, 0.02, 0.98, 25.9, 0.75, 0.28, FRAME, FRAME_NIGHT);

    // Warm light under the entrance canopy follows the bowed perimeter.
    if (index >= 3 && index <= 12) {
      beam(g, edge, 0.02, 0.98, 27.9, 1.12, 0.22, AMBER_PALE, [0.42, 0.18, 0.055]);
    }
  }
}

function roofCrown(g: DetailGeometry): void {
  const bottom = 126.5;
  const top = 138.8;
  for (const edge of roofEdges) {
    surface(g, edge, 0.01, 0.99, bottom, top, 0.38, GLASS, TOWER_DARK_NIGHT);
    for (let floor = 0; floor < 3; floor++) {
      const y = bottom + 0.5 + floor * 3.9;
      const lit = (floor + Math.round(edge.length)) % 3 === 0;
      surface(
        g,
        edge,
        0.08,
        0.92,
        y,
        y + 2.3,
        0.53,
        GLASS,
        lit ? dim(COOL, 0.76) : TOWER_DARK_NIGHT,
      );
      beam(g, edge, 0.02, 0.98, y - 0.22, 0.6, 0.15, FRAME, TOWER_FRAME_NIGHT);
    }
    const count = Math.max(2, Math.floor(edge.length / 5));
    for (let i = 1; i < count; i++) {
      const u = i / count;
      g.beam(
        point(edge, u, bottom, 0.55),
        point(edge, u, top, 0.55),
        0.12,
        FRAME,
        TOWER_FRAME_NIGHT,
      );
    }
    beam(g, edge, 0.03, 0.97, top, 0.62, 0.24, FRAME, TOWER_FRAME_NIGHT);
  }

  // Retain the surveyed antenna array above the stepped roof.
}

export function buildAkibaHulicDetails(): BufferGeometry {
  const geometry = new DetailGeometry();
  podium(geometry);
  towerFacade(geometry);
  roofCrown(geometry);
  return geometry.build();
}
