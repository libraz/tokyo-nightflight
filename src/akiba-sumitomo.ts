import type { BufferGeometry } from 'three';
import { paneLight } from './akiba-office.ts';
import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

export const AKIBA_SUMITOMO_ID = 'bldg_dff78476-eb77-419f-80f0-4ba67e1164e0';

type Front = ReturnType<typeof curvedFront>;

// PLATEAU wall trace starting at the small southwest chamfer.
const outline: [number, number][] = [
  [2041.81, -3087.59],
  [2043.04, -3086.57],
  [2067.65, -3084.84],
  [2072.93, -3145.57],
  [2047.19, -3147.88],
];
const facades = outline
  .slice(1)
  .map((point, i) => curvedFront([point, outline[(i + 2) % outline.length]]));

const GLASS: Color = [0.105, 0.19, 0.29];
const FRAME: Color = [0.68, 0.73, 0.76];
const FRAME_DARK: Color = [0.25, 0.31, 0.37];
const OFFICE_FRAME_NIGHT: Color = [0.012, 0.016, 0.02];
const CORE: Color = [0.035, 0.055, 0.08];
const UNLIT: Color = [0.008, 0.017, 0.034];
const OFFICE_UNLIT: Color = [0.002, 0.0035, 0.007];
const OFFICE_WARM: Color = [0.19, 0.145, 0.105];
const OFFICE_COOL: Color = [0.115, 0.16, 0.21];
const LOBBY_GLASS: Color = [0.065, 0.15, 0.22];
const PILLAR: Color = [0.66, 0.7, 0.71];
const LOBBY_GLOW: Color = [0.135, 0.098, 0.061];
const LOBBY_LIGHT: Color = [0.36, 0.26, 0.15];

function facadePanel(
  geometry: DetailGeometry,
  front: Front,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  d0: number,
  d1: number,
  day: Color,
  night: Color,
  topLight?: Color,
): void {
  geometry.quad(
    [front.at(s0, y0, d0), front.at(s1, y0, d0), front.at(s0, y1, d1), front.at(s1, y1, d1)],
    day,
    night,
    topLight && [night, night, topLight, topLight],
  );
}

function detailRail(
  geometry: DetailGeometry,
  front: Front,
  s0: number,
  s1: number,
  y: number,
  depth: number,
  width: number,
  day: Color,
  night: Color,
): void {
  geometry.beam(front.at(s0, y, depth), front.at(s1, y, depth), width, day, night);
}

function officeCurtainWall(geometry: DetailGeometry, front: Front, faceIndex: number): void {
  const left = 0.25;
  const right = front.length - 0.25;
  facadePanel(geometry, front, left, right, 23.9, 103.7, 0.12, 0.12, CORE, OFFICE_UNLIT);

  const floors = 18;
  const pitch = (103.55 - 24.1) / floors;
  const bayCount = Math.max(8, Math.floor((right - left) / 2.2));
  const bayWidth = (right - left) / bayCount;
  for (let floor = 0; floor < floors; floor++) {
    const bottom = 24.15 + floor * pitch;
    const top = bottom + 2.77;
    for (let bay = 0; bay < bayCount; bay++) {
      const s0 = left + bay * bayWidth + 0.075;
      const s1 = left + (bay + 1) * bayWidth - 0.075;
      const suite = Math.floor((bay + (floor % 3)) / 4);
      const seed = Math.sin((floor + 1) * 73.73 + suite * 19.17 + faceIndex * 41.3) * 43758.545;
      const chance = seed - Math.floor(seed);
      const lit = chance < (floor > 15 ? 0.4 : 0.34);
      const glow = lit
        ? paneLight(chance < 0.075 ? OFFICE_WARM : OFFICE_COOL, floor, bay, faceIndex)
        : OFFICE_UNLIT;
      facadePanel(geometry, front, s0, s1, bottom, top, 0.28, 0.28, GLASS, glow);

      // Thin horizontal shadows divide the glazing into grouped office panes.
      const hasShade = chance < (floor > 15 ? 0.7 : 0.46);
      if (hasShade && (floor + bay + faceIndex) % 4 === 0) {
        facadePanel(
          geometry,
          front,
          s0 + 0.04,
          s1 - 0.04,
          bottom + 1.62,
          bottom + 1.74,
          0.32,
          0.32,
          FRAME_DARK,
          OFFICE_UNLIT,
        );
      }
    }

    detailRail(
      geometry,
      front,
      left,
      right,
      bottom - 0.12,
      0.32,
      0.105,
      FRAME_DARK,
      OFFICE_FRAME_NIGHT,
    );
  }

  // Closely spaced vertical fins rise above the glass at the full height of the
  // office floors and turn the corner with a deeper projection.
  const finCount = bayCount;
  for (let i = 0; i <= finCount; i++) {
    const s = left + ((right - left) * i) / finCount;
    const projection = i === 0 || i === finCount ? 0.78 : 0.68;
    front.panel(
      geometry,
      s - 0.13,
      s + 0.13,
      23.65,
      104.45,
      projection,
      FRAME,
      [0.019, 0.025, 0.032],
    );
    for (const offset of [-0.13, 0.13]) {
      const x = s + offset;
      geometry.quad(
        [
          front.at(x, 23.65, 0.3),
          front.at(x, 23.65, projection),
          front.at(x, 104.45, 0.3),
          front.at(x, 104.45, projection),
        ],
        FRAME_DARK,
        [0.008, 0.011, 0.015],
      );
    }
  }

  detailRail(
    geometry,
    front,
    left - 0.1,
    right + 0.1,
    23.75,
    0.54,
    0.32,
    FRAME,
    OFFICE_FRAME_NIGHT,
  );
  detailRail(
    geometry,
    front,
    left - 0.1,
    right + 0.1,
    103.95,
    0.56,
    0.38,
    FRAME,
    OFFICE_FRAME_NIGHT,
  );
}

function lobby(geometry: DetailGeometry, front: Front): void {
  const left = 0.1;
  const right = front.length - 0.1;
  const count = Math.floor(front.length / 4.8);
  const width = (right - left) / count;
  // Cover the host windows all the way to the pavement.
  front.panel(geometry, 0, front.length, 0, 23.9, 0.12, CORE, UNLIT);

  for (let bay = 0; bay < count; bay++) {
    const s0 = left + bay * width + 0.38;
    const s1 = left + (bay + 1) * width - 0.38;
    // Lobby light falls off above the entrance doors.
    const mainEntry = Math.abs((s0 + s1) / 2 - front.length / 2) < 5;
    facadePanel(
      geometry,
      front,
      s0,
      s1,
      0.22,
      mainEntry ? 16.1 : 19.4,
      0.32,
      0.32,
      LOBBY_GLASS,
      bay % 3 === 1 ? UNLIT : LOBBY_GLOW,
      bay % 3 === 1 ? UNLIT : [0.035, 0.028, 0.023],
    );
    if (mainEntry) {
      facadePanel(
        geometry,
        front,
        s0 + 0.45,
        s1 - 0.45,
        0.1,
        15.8,
        0.39,
        0.39,
        [0.12, 0.2, 0.27],
        [0.34, 0.245, 0.15],
        [0.066, 0.049, 0.034],
      );
    }

    for (const y of [6.2, 11.1, 16.2]) {
      detailRail(geometry, front, s0, s1, y, 0.48, 0.19, FRAME_DARK, UNLIT);
    }
    const columnS = left + bay * width + 0.09;
    geometry.beam(
      front.at(columnS, 0, 0.86),
      front.at(columnS, 21.55, 0.86),
      mainEntry ? 0.62 : 0.4,
      PILLAR,
      [0.034, 0.029, 0.023],
    );
  }

  detailRail(geometry, front, left, right, 22.65, 1.0, 0.6, FRAME, [0.042, 0.033, 0.023]);
  detailRail(geometry, front, left, right, 21.95, 0.82, 0.28, PILLAR, LOBBY_LIGHT);
  detailRail(geometry, front, left, right, 0.14, 0.75, 0.26, FRAME_DARK, UNLIT);
}

function mechanicalCrown(geometry: DetailGeometry, front: Front): void {
  const inset = 2.25;
  const left = inset;
  const right = front.length - inset;
  facadePanel(geometry, front, left, right, 103.8, 112.15, 0.33, 0.33, CORE, OFFICE_UNLIT);
  detailRail(geometry, front, left, right, 103.9, 0.51, 0.34, FRAME_DARK, OFFICE_UNLIT);
  detailRail(geometry, front, left, right, 112.0, 0.51, 0.35, FRAME, OFFICE_FRAME_NIGHT);
  const divisions = Math.floor((right - left) / 1.7);
  for (let i = 0; i <= divisions; i++) {
    const s = left + ((right - left) * i) / divisions;
    facadePanel(
      geometry,
      front,
      s - 0.09,
      s + 0.09,
      104.2,
      111.9,
      0.57,
      0.57,
      FRAME_DARK,
      OFFICE_UNLIT,
    );
  }
}

export function buildAkibaSumitomoDetails(): BufferGeometry {
  const geometry = new DetailGeometry();
  for (const [index, front] of facades.entries()) {
    lobby(geometry, front);
    // Close the corner gaps, including the southwest chamfer.
    const next = facades[(index + 1) % facades.length];
    geometry.quad(
      [
        front.at(front.length, 0, 0.12),
        next.at(0, 0, 0.12),
        front.at(front.length, 23.9, 0.12),
        next.at(0, 23.9, 0.12),
      ],
      CORE,
      UNLIT,
    );
    officeCurtainWall(geometry, front, index);
    mechanicalCrown(geometry, front);
  }
  return geometry.build();
}
