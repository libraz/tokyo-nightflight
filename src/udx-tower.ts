import type { BufferGeometry } from 'three';
import { paneLight } from './akiba-office.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';
import { udxEast, udxNorth, udxSouth } from './udx.ts';

const EAST_LENGTH = Math.hypot(1889.84 - 1875.69, -3219.33 + 3079.08);
const SOUTH_WIDTH = Math.hypot(1875.69 - 1833.94, -3079.08 + 3082.8);
const NORTH_WIDTH = Math.hypot(1889.84 - 1847.13, -3219.33 + 3221.89);

const WALL: Color = [0.065, 0.09, 0.115];
const WALL_NIGHT: Color = [0.0025, 0.004, 0.006];
const GLASS: Color = [0.14, 0.22, 0.28];
const FRAME: Color = [0.42, 0.48, 0.51];
const FRAME_SHADE: Color = [0.25, 0.3, 0.33];
const FRAME_NIGHT: Color = [0.009, 0.012, 0.015];
const OFFICE_WARM: Color = [0.17, 0.135, 0.1];
const OFFICE_COOL: Color = [0.105, 0.15, 0.2];
const CORE: Color = [0.045, 0.06, 0.071];
const CORE_NIGHT: Color = [0.0035, 0.0055, 0.0075];

type Front = (s: number, y: number, d: number) => Point;

function westPoint(s: number, y: number, d: number): Point {
  // The west elevation mirrors the surveyed east wall. The south and north
  // end walls differ by about a metre, so interpolate their measured widths.
  const t = (s + EAST_LENGTH / 2) / EAST_LENGTH;
  const widthX = 41.75 + (42.71 - 41.75) * t;
  const widthZ = 3.72 + (2.56 - 3.72) * t;
  const east = udxEast(s, y, 0);
  const nx = 140.25 / EAST_LENGTH;
  const nz = 14.15 / EAST_LENGTH;
  return [east[0] - widthX - nx * d, y, east[2] - widthZ - nz * d];
}

function quad(
  g: DetailGeometry,
  front: Front,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  g.quad(
    [
      front(left, bottom, depth),
      front(right, bottom, depth),
      front(left, top, depth),
      front(right, top, depth),
    ],
    day,
    night,
  );
}

function bar(
  g: DetailGeometry,
  front: Front,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  g.beam(front(left, y, depth), front(right, y, depth), width, day, night);
}

function fin(
  g: DetailGeometry,
  front: Front,
  s: number,
  bottom: number,
  top: number,
  depth: number,
  width: number,
  day: Color = FRAME,
  night: Color = FRAME_NIGHT,
): void {
  g.beam(front(s, bottom, depth), front(s, top, depth), width, day, night);
}

function buildWall(
  g: DetailGeometry,
  front: Front,
  length: number,
  bayPitch: number,
  shortEnd: boolean,
  variant: number,
): void {
  const left = -length / 2 + 0.18;
  const right = length / 2 - 0.18;
  quad(g, front, left, right, 24.05, 105.12, 0.06, WALL, WALL_NIGHT);

  // Floors 6–22 run from the podium up to the recessed roof at 99 m.
  const floors = 17;
  const floorPitch = (99 - 24) / floors;
  const count = Math.floor((right - left) / bayPitch);
  const actualPitch = (right - left) / count;
  for (let floor = 0; floor < floors; floor++) {
    const base = 25.05 + floor * floorPitch;
    const top = base + 2.8;

    for (let bay = 0; bay < count; bay++) {
      const s0 = left + bay * actualPitch + 0.09;
      const s1 = left + (bay + 1) * actualPitch - 0.09;
      // Group neighbouring panes into suites. Two vertical service cores
      // interrupt the long rows of offices on the east and west faces.
      const along = (bay + 0.5) / count;
      const core = !shortEnd && (Math.abs(along - 0.21) < 0.036 || Math.abs(along - 0.79) < 0.036);
      const suite = Math.floor((bay + (floor % 3)) / (shortEnd ? 4 : 6));
      const seed = Math.sin((floor + 1) * 51.7 + suite * 19.23 + variant * 73.4) * 43758.545;
      const level = seed - Math.floor(seed);
      const lit = !core && level < (floor > 11 ? 0.4 : 0.34);
      const hasBlinds = !core && level < (floor > 11 ? 0.79 : 0.58);
      const glow = lit
        ? paneLight(level < 0.075 ? OFFICE_WARM : OFFICE_COOL, floor, bay, variant)
        : core
          ? CORE_NIGHT
          : WALL_NIGHT;
      quad(g, front, s0, s1, base, top, 0.2, GLASS, glow);
      if (hasBlinds) {
        const blind = (bay * 3 + floor * 7) % 13 === 0;
        quad(
          g,
          front,
          s0,
          s1,
          base,
          base + (blind ? 1.68 : 0.43),
          0.245,
          FRAME_SHADE,
          lit ? FRAME_NIGHT : WALL_NIGHT,
        );
        quad(
          g,
          front,
          s0,
          s1,
          top - 0.23,
          top - 0.08,
          0.25,
          FRAME,
          lit ? (level < 0.075 ? [0.28, 0.2, 0.13] : [0.19, 0.24, 0.29]) : WALL_NIGHT,
        );
      }
    }

    // A continuous projecting sunshade casts a dark horizontal line at each slab.
    const y = base - 0.38;
    const reach = shortEnd ? 0.55 : 1.02;
    g.quad(
      [front(left, y, 0.15), front(right, y, 0.15), front(left, y, reach), front(right, y, reach)],
      FRAME_SHADE,
      CORE_NIGHT,
    );
    quad(g, front, left, right, y - 0.14, y + 0.12, reach, FRAME, FRAME_NIGHT);
  }
  // Keep the equipment screen above the last office floor dark.
  for (let y = 99.3; y < 104.7; y += 0.78)
    quad(g, front, left, right, y, y + 0.16, 0.24, FRAME_SHADE, FRAME_NIGHT);

  // Continuous vertical fins appear every few office bays on long elevations.
  const finStep = shortEnd ? actualPitch / 2 : actualPitch * 3;
  for (let s = left; s < right - 0.01; s += finStep) {
    if (shortEnd) {
      g.quad(
        [
          front(s, 24.35, 0.28),
          front(s, 24.35, 0.84),
          front(s, 104.7, 0.28),
          front(s, 104.7, 0.84),
        ],
        FRAME,
        FRAME_NIGHT,
      );
      quad(g, front, s - 0.065, s + 0.065, 24.35, 104.7, 0.84, FRAME, [0.13, 0.17, 0.19]);
    } else {
      fin(g, front, s, 24.35, 104.7, 0.42, 0.14);
    }
  }

  // Fine end caps and a raised sill finish the full-height curtain wall.
  for (const s of [left - 0.12, right + 0.12]) {
    fin(g, front, s, 24.2, 105.05, 0.43, 0.26, FRAME, FRAME_NIGHT);
  }
  bar(g, front, left - 0.2, right + 0.2, 24.22, 0.44, 0.3, FRAME, FRAME_NIGHT);
  bar(g, front, left - 0.2, right + 0.2, 104.8, 0.46, 0.32, FRAME, FRAME_NIGHT);
}

function roof(g: DetailGeometry): void {
  const southHalf = SOUTH_WIDTH / 2 - 4.2;
  const northHalf = NORTH_WIDTH / 2 - 4.2;
  const eastHalf = EAST_LENGTH / 2 - 5;

  // Thin overhanging eaves wrap the roof perimeter above the glass.
  bar(g, udxSouth, -SOUTH_WIDTH / 2, SOUTH_WIDTH / 2, 105.2, 0.74, 0.55, FRAME, FRAME_NIGHT);
  bar(g, udxNorth, -NORTH_WIDTH / 2, NORTH_WIDTH / 2, 105.2, 0.74, 0.55, FRAME, FRAME_NIGHT);
  bar(g, udxEast, -EAST_LENGTH / 2, EAST_LENGTH / 2, 105.2, 0.74, 0.55, FRAME, FRAME_NIGHT);
  bar(g, westPoint, -EAST_LENGTH / 2, EAST_LENGTH / 2, 105.2, 0.74, 0.55, FRAME, FRAME_NIGHT);
  for (const [front, width] of [
    [udxSouth, SOUTH_WIDTH],
    [udxNorth, NORTH_WIDTH],
  ] as const) {
    bar(g, front, -width / 2, width / 2, 105.82, 0.26, 0.24, [0.58, 0.65, 0.68], FRAME_NIGHT);
  }
  for (const front of [udxEast, westPoint]) {
    bar(
      g,
      front,
      -EAST_LENGTH / 2,
      EAST_LENGTH / 2,
      105.82,
      0.26,
      0.24,
      [0.58, 0.65, 0.68],
      FRAME_NIGHT,
    );
  }

  // A set-back dark service court leaves the centre of the roof below the
  // perimeter eaves. The low parapet encloses rooftop equipment.
  quad(g, udxSouth, -southHalf, southHalf, 98.95, 104.75, -3.7, CORE, CORE_NIGHT);
  quad(g, udxNorth, -northHalf, northHalf, 98.95, 104.75, -3.7, CORE, CORE_NIGHT);
  quad(g, udxEast, -eastHalf, eastHalf, 98.95, 104.75, -3.7, CORE, CORE_NIGHT);
  quad(g, westPoint, -eastHalf, eastHalf, 98.95, 104.75, -3.7, CORE, CORE_NIGHT);
  bar(g, udxSouth, -southHalf, southHalf, 104.75, -3.7, 0.22, FRAME, FRAME_NIGHT);
  bar(g, udxNorth, -northHalf, northHalf, 104.75, -3.7, 0.22, FRAME, FRAME_NIGHT);
  bar(g, udxEast, -eastHalf, eastHalf, 104.75, -3.7, 0.22, FRAME, FRAME_NIGHT);
  bar(g, westPoint, -eastHalf, eastHalf, 104.75, -3.7, 0.22, FRAME, FRAME_NIGHT);

  // A few large dark roof planes describe a recessed central court without
  // filling it with decorative equipment.
  const sw = udxSouth(-southHalf, 99, -3.55);
  const se = udxSouth(southHalf, 99, -3.55);
  const ne = udxNorth(-northHalf, 99, -3.55);
  const nw = udxNorth(northHalf, 99, -3.55);
  g.quad([sw, se, nw, ne], CORE, CORE_NIGHT);
  // Small service housings sit low in the recess.
  for (const [l, r] of [
    [-eastHalf + 8, -eastHalf + 26],
    [-2, 14],
    [eastHalf - 28, eastHalf - 9],
  ]) {
    quad(g, udxEast, l, r, 99.1, 100.9, -2.2, [0.14, 0.17, 0.18], CORE_NIGHT);
    bar(g, udxEast, l, r, 100.9, -2.2, 0.12, FRAME, FRAME_NIGHT);
  }
}

export function buildUdxTower(): BufferGeometry {
  const g = new DetailGeometry();
  buildWall(g, udxEast, EAST_LENGTH, 2.72, false, 0);
  buildWall(g, westPoint, EAST_LENGTH, 2.72, false, 1);
  buildWall(g, udxSouth, SOUTH_WIDTH, 2.6, true, 2);
  buildWall(g, udxNorth, NORTH_WIDTH, 2.6, true, 3);
  roof(g);
  return g.build();
}
