import type { Color, DetailGeometry } from './landmark-detail.ts';
import { mullion, quad, rail, south, tohoPoint } from './toho-fronts.ts';

const WALL: Color = [0.53, 0.55, 0.53];
const WALL_NIGHT: Color = [0.14, 0.16, 0.16];
const EDGE: Color = [0.28, 0.31, 0.31];
const EDGE_NIGHT: Color = [0.045, 0.055, 0.06];
const GLASS: Color = [0.075, 0.11, 0.12];
const GLASS_NIGHT: Color = [0.014, 0.024, 0.031];
const FRAME: Color = [0.68, 0.69, 0.66];
const FRAME_NIGHT: Color = [0.071, 0.084, 0.092];
const ROOM: Color = [0.24, 0.18, 0.11];

/** Adds the gridded Gracery tower above the cinema podium. */
export function addHotel(g: DetailGeometry): void {
  const low = 45.35;
  const high = 131.35;
  const left = 33.05;
  const right = 47.62;

  // South end wall, measured from the hotel tower in the source shell.
  quad(g, south, left, right, low, high, 0.12, WALL, WALL_NIGHT);
  quad(g, south, left, 34.1, low, high, 0.2, EDGE, EDGE_NIGHT);
  quad(g, south, 46.6, right, low, high, 0.2, EDGE, EDGE_NIGHT);
  quad(g, south, 34.1, 46.6, low + 0.2, high - 0.2, 0.21, GLASS, GLASS_NIGHT);

  const levels = 29;
  const pitch = 2.96;
  // The narrow end above the hotel name has broad pale spandrels, with
  // dark horizontal reveals and two fine joints instead of guest-room bays.
  for (let floor = 0; floor < levels; floor++) {
    const y = 45.72 + floor * pitch;
    quad(g, south, 34.1, 46.6, y, Math.min(y + 2.32, high), 0.33, WALL, FRAME_NIGHT);
    rail(g, south, 34.1, 46.6, y + 0.24, 0.42, 0.17, FRAME, WALL_NIGHT);
  }
  for (const x of [34.11, 38.25, 42.45, 46.59]) {
    mullion(g, south, x, 45.65, 131.1, 0.37, 0.055, EDGE, EDGE_NIGHT);
  }
  rail(g, south, left, right, 131.2, 0.28, 0.38, FRAME, FRAME_NIGHT);

  // The central wing projects eight metres toward the plaza. At 122 m
  // its roof steps back to the main guest-room block for the final floors.
  function wing(
    back: number,
    front: number,
    base: number,
    top: number,
    bays: number,
    projected: boolean,
  ) {
    const west = (d: number, y: number, offset: number) =>
      tohoPoint((projected ? 25.25 + d * 0.006 : 33.06 + d * 0.003) - offset, y, d);
    quad(g, west, back, front, base, top, 0.12, GLASS, GLASS_NIGHT);
    const span = (front - back) / bays;
    for (let floor = 0; floor < levels; floor++) {
      const y = 45.72 + floor * pitch;
      if (y < base - 0.02 || y + 2.45 > top) continue;
      quad(g, west, back, front, y, y + 0.79, 0.29, FRAME, FRAME_NIGHT);
      rail(g, west, back, front, y + 0.8, 0.36, 0.13, WALL, EDGE_NIGHT);
      for (let bay = 0; bay < bays; bay++) {
        const d = back + bay * span;
        // Stable differences in curtain closure and room colour.
        const seed = Math.sin((d + floor * 19.3) * 36.733) * 4271.27;
        const u = seed - Math.floor(seed);
        if (u < 0.47) continue;
        const glow: Color =
          u > 0.88
            ? [0.27, 0.205, 0.128]
            : u > 0.65
              ? [0.145, 0.114, 0.081]
              : [0.067, 0.058, 0.052];
        quad(g, west, d + 0.17, d + span - 0.17, y + 0.94, y + 2.55, 0.25, ROOM, glow);
        quad(
          g,
          west,
          d + 0.17,
          d + span - 0.17,
          y + 2.55 - (1 - u) * 1.83,
          y + 2.55,
          0.28,
          EDGE,
          EDGE_NIGHT,
        );
      }
    }
    for (let bay = 0; bay <= bays; bay++) {
      mullion(
        g,
        west,
        back + bay * span,
        base,
        top,
        0.36,
        bay % 4 === 0 ? 0.4 : 0.16,
        FRAME,
        FRAME_NIGHT,
      );
    }
    rail(g, west, back, front, top, 0.35, 0.25, FRAME, FRAME_NIGHT);
  }
  // Recessed strip of lobby glazing faces the outdoor terrace.
  const lobby = (d: number, y: number, offset: number) => tohoPoint(33 - offset, y, d);
  quad(g, lobby, -21.45, -0.1, 41.38, low, 0.18, GLASS, GLASS_NIGHT);
  for (let i = 0; i < 10; i++) {
    const d = -21.35 + i * 2.12;
    quad(
      g,
      lobby,
      d,
      d + 1.98,
      41.52,
      44.92,
      0.26,
      GLASS,
      i % 4 === 0 ? [0.048, 0.044, 0.04] : [0.16, 0.115, 0.072],
    );
    mullion(g, lobby, d, 41.4, low, 0.32, 0.1, EDGE, EDGE_NIGHT);
  }
  rail(g, lobby, -21.45, -0.1, 45.15, 0.39, 0.32, EDGE, EDGE_NIGHT);
  wing(-78.2, -56.4, low, high, 6, false);
  wing(-56.4, -21.45, 122, high, 10, false);
  wing(-21.45, -0.1, low, high, 6, false);
  wing(-56.4, -21.45, 49.85, 121.95, 10, true);
  for (const d of [-56.4, -21.45]) {
    const side = (x: number, y: number, offset: number) =>
      tohoPoint(x, y, d + (d < -30 ? -offset : offset));
    quad(g, side, 25, 33, 49.85, 121.95, 0.1, EDGE, EDGE_NIGHT);
    for (let floor = 2; floor < 26; floor++) {
      const y = 45.72 + floor * pitch;
      quad(g, side, 25, 33, y, y + 0.79, 0.18, FRAME, FRAME_NIGHT);
    }
  }
}
