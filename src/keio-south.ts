import type { Color, DetailGeometry, Point } from './landmark-detail.ts';

type Project = (x: number, y: number, z: number) => Point;

const DAY_RIB: Color = [0.68, 0.71, 0.73];
const DAY_EDGE: Color = [0.78, 0.8, 0.81];
const NIGHT_RIB: Color = [0.026, 0.033, 0.042];
const NIGHT_REVEAL: Color = [0.007, 0.011, 0.018];
const GLASS: Color = [0.035, 0.072, 0.105];

/** Adds the recessed end glazing and room-bay ribs on Keio Plaza South Tower. */
export function addSouthWing(g: DetailGeometry, point: Project): void {
  const base = 43;
  const floors = 24;
  const pitch = 3.6;
  const facadeTop = base + floors * pitch;
  const west = 12.055;
  const east = 40.68;
  const zStart = 47.19;
  const zEnd = 87.94;
  const bayStart = 48.55;
  const bayWidth = 3.8;
  const bays = 10;

  // White ribs divide the long glazed elevations into ten hotel room bays.
  // The outer ribs sit just ahead of the surveyed wall plane.
  for (const [x, offset] of [
    [west, -0.18],
    [east, 0.18],
  ] as const) {
    for (let bay = 0; bay <= bays; bay++) {
      const z = bayStart + bay * bayWidth;
      g.beam(
        point(x + offset, base + 0.3, z),
        point(x + offset, facadeTop, z),
        bay === 0 || bay === bays ? 0.19 : 0.15,
        DAY_RIB,
        NIGHT_RIB,
      );
    }
  }

  // Recessed dark glazing sits behind the end openings while the modeled
  // side returns remain visible around the two narrow reveals.
  for (const glassZ of [86.9, 48.2]) {
    const left = 23.08;
    const right = 30.17;
    for (let floor = 0; floor < floors; floor++) {
      const y = base + pitch * floor;
      const top = y + 3.34;
      const warm = floor % 5 === 1 || floor % 7 === 4;
      const glow: Color = warm ? [0.11, 0.074, 0.039] : [0.018, 0.037, 0.06];
      const pane: readonly [Point, Point, Point, Point] = [
        point(left, y + 0.16, glassZ),
        point(right, y + 0.16, glassZ),
        point(left, top, glassZ),
        point(right, top, glassZ),
      ];
      g.quad(pane, GLASS, glow);
      // A bright narrow transom aligns to each occupied storey.
      g.beam(
        point(left - 0.08, top + 0.08, glassZ - 0.035),
        point(right + 0.08, top + 0.08, glassZ - 0.035),
        0.11,
        DAY_EDGE,
        NIGHT_REVEAL,
      );
    }
    // Slim jambs connect the reveal glass to the existing side walls.
    for (const x of [left, right]) {
      g.beam(point(x, base, glassZ), point(x, facadeTop, glassZ), 0.14, DAY_EDGE, NIGHT_REVEAL);
    }
    // Close the top edge of the deep recess beneath the roof plant.
    g.beam(
      point(left, facadeTop, glassZ),
      point(right, facadeTop, glassZ),
      0.18,
      DAY_EDGE,
      NIGHT_REVEAL,
    );
  }

  // A restrained coping traces the two long upper elevations and aligns with
  // the measured roof datum without entering the plant enclosure.
  for (const x of [west, east]) {
    g.beam(
      point(x, facadeTop, bayStart - 0.2),
      point(x, facadeTop, bayStart + bays * bayWidth + 0.2),
      0.24,
      DAY_EDGE,
      NIGHT_RIB,
    );
  }
  // Short end caps finish the hotel parapet above the continuous curtain wall.
  for (const z of [zStart, zEnd]) {
    g.beam(point(west, facadeTop, z), point(east, facadeTop, z), 0.2, DAY_EDGE, NIGHT_RIB);
  }
}
