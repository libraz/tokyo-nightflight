import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

const BASE_Y = 28.2;
const ROOF_Y = 200.4;
const OFFICE_TOP = 199.4;
const FLOOR_PITCH = 3.78;
const CENTER_X = -5370;
const CENTER_Z = -2150;

// Surveyed roof outline, clockwise from the first northwest corner.
const ROOF = [
  [-33.81, -14.52],
  [15.08, -23.34],
  [27.85, -8.3],
  [10.82, 38.54],
  [-8.44, 42.15],
  [-40.87, 4.38],
] as const;

const CORNER: Color = [0.43, 0.46, 0.49];
const FRAME: Color = [0.48, 0.51, 0.54];
const NIGHT_FRAME: Color = [0.015, 0.019, 0.026];
const SOFFIT: Color = [0.29, 0.32, 0.35];
const NIGHT_SOFFIT: Color = [0.004, 0.006, 0.01];

function edgeLength(a: number, b: number): number {
  return Math.hypot(ROOF[b][0] - ROOF[a][0], ROOF[b][1] - ROOF[a][1]);
}

function outward(a: number, b: number): readonly [number, number] {
  const dx = ROOF[b][0] - ROOF[a][0];
  const dz = ROOF[b][1] - ROOF[a][1];
  const length = Math.hypot(dx, dz);
  let nx = dz / length;
  let nz = -dx / length;
  const mx = (ROOF[a][0] + ROOF[b][0]) / 2;
  const mz = (ROOF[a][1] + ROOF[b][1]) / 2;
  if (mx * nx + mz * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return [nx, nz];
}

function point(face: number, along: number, y: number, offset = 0): Point {
  const next = (face + 1) % ROOF.length;
  const t = (y - BASE_Y) / (ROOF_Y - BASE_Y);
  const [nx, nz] = outward(face, next);
  const x0 = ROOF[face][0];
  const z0 = ROOF[face][1];
  const x1 = ROOF[next][0];
  const z1 = ROOF[next][1];
  return [
    CENTER_X + x0 + (x1 - x0) * along + 0.14 * (1 - t) + nx * offset,
    y,
    CENTER_Z + z0 + (z1 - z0) * along + 0.06 * (1 - t) + nz * offset,
  ];
}

/** Fine curtain wall frames on the six faces of the Shinjuku Sumitomo Building. */
export function buildSumitomoDetails() {
  const geometry = new DetailGeometry();

  for (let face = 0; face < ROOF.length; face++) {
    const next = (face + 1) % ROOF.length;
    const length = edgeLength(face, next);
    const divisions = Math.max(5, Math.round(length / 3.4));

    // Slim vertical mullions sit just proud of the modeled glass.
    for (let i = 1; i < divisions; i++) {
      const u = i / divisions;
      const y0 = BASE_Y + 0.55;
      geometry.beam(
        point(face, u, y0, 0.17),
        point(face, u, OFFICE_TOP - 0.12, 0.17),
        0.16,
        FRAME,
        NIGHT_FRAME,
      );
    }

    // Low, narrow floor joints align the window bands to the surveyed slab.
    for (let floor = OFFICE_TOP; floor >= BASE_Y; floor -= FLOOR_PITCH) {
      const halfHeight = 0.055;
      geometry.quad(
        [
          point(face, 0, floor - halfHeight, 0.18),
          point(face, 1, floor - halfHeight, 0.18),
          point(face, 0, floor + halfHeight, 0.18),
          point(face, 1, floor + halfHeight, 0.18),
        ],
        SOFFIT,
        NIGHT_SOFFIT,
      );
    }

    // A subtle head trim closes the curtain wall beneath the roof.
    geometry.quad(
      [
        point(face, 0, OFFICE_TOP - 0.08, 0.2),
        point(face, 1, OFFICE_TOP - 0.08, 0.2),
        point(face, 0, ROOF_Y, 0.2),
        point(face, 1, ROOF_Y, 0.2),
      ],
      CORNER,
      NIGHT_FRAME,
    );
  }

  // The six arrises carry broad, continuous corner piers up to the roof.
  for (let corner = 0; corner < ROOF.length; corner++) {
    const [nx, nz] = outward(corner, (corner + 1) % ROOF.length);
    const x = ROOF[corner][0] + 0.14 + nx * 0.2;
    const z = ROOF[corner][1] + 0.06 + nz * 0.2;
    geometry.beam(
      [CENTER_X + x, BASE_Y + 0.35, CENTER_Z + z],
      [CENTER_X + ROOF[corner][0] + nx * 0.2, ROOF_Y, CENTER_Z + ROOF[corner][1] + nz * 0.2],
      0.58,
      CORNER,
      NIGHT_FRAME,
    );
  }

  // The coping follows only the roof perimeter and stays clear of rooftop plant.
  for (let face = 0; face < ROOF.length; face++) {
    geometry.beam(
      point(face, 0, ROOF_Y, 0.16),
      point(face, 1, ROOF_Y, 0.16),
      0.22,
      CORNER,
      NIGHT_FRAME,
    );
  }

  return geometry.build();
}
