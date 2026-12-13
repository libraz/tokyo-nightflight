import type { Color, DetailGeometry, Point } from './landmark-detail.ts';

type SurfacePoint = (x: number, y: number, depth: number) => Point;

const SKIN: Color = [0.13, 0.16, 0.15];
const SKIN_DARK: Color = [0.082, 0.104, 0.101];
const SKIN_LIT: Color = [0.18, 0.19, 0.17];
const SKIN_GLOW: Color = [0.063, 0.061, 0.054];
const SOCKET: Color = [0.018, 0.022, 0.022];
const IVORY: Color = [0.72, 0.62, 0.42];
const EYE: Color = [0.46, 0.19, 0.045];

function hash(a: number, b: number, seed: number): number {
  const value = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function tinted(color: Color, amount: number): Color {
  return [color[0] * amount, color[1] * amount, color[2] * amount];
}

/** A triangulated, subtly uneven stone surface with a different tone per facet. */
function ellipsoid(
  g: DetailGeometry,
  at: SurfacePoint,
  center: readonly [number, number, number],
  radius: readonly [number, number, number],
  color: Color,
  glow: Color,
  seed: number,
  segments = 14,
  bands = 8,
) {
  // Even rings let opposite edges meet in strips across each end.
  segments += segments % 2;
  const [cx, cy, cd] = center;
  const [rx, ry, rd] = radius;
  const rings: Point[][] = [];
  for (let row = 0; row <= bands; row++) {
    const latitude = -1.48 + (row / bands) * 2.96;
    const c = Math.cos(latitude);
    const s = Math.sin(latitude);
    const ring: Point[] = [];
    for (let column = 0; column <= segments; column++) {
      const angle = (column / segments) * Math.PI * 2;
      const rough =
        1 +
        0.045 * Math.sin(angle * 3 + seed) * Math.cos(latitude * 2) +
        0.025 * Math.sin(angle * 7 - seed * 0.7) * Math.cos(latitude * 3);
      const x = cx + rx * c * Math.cos(angle) * rough;
      const y = cy + ry * s + Math.min(0.065, ry * 0.1) * Math.sin(angle * 5 + seed) * c;
      const depth = cd + rd * c * Math.sin(angle) * rough;
      ring.push(at(x, y, depth));
    }
    rings.push(ring);
  }

  for (let row = 0; row < bands; row++) {
    for (let column = 0; column < segments; column++) {
      const shade = 0.68 + hash(row, column, seed) * 0.48;
      // Footlights rake the lower facets. Keep the crown in cooler shadow.
      const facing = Math.sin(((column + 0.5) * 2 * Math.PI) / segments);
      const gain = shade * (0.3 + 0.78 * (1 - row / bands) + 0.35 * facing);
      const facet = tinted(color, shade);
      g.quad(
        [
          rings[row][column],
          rings[row][column + 1],
          rings[row + 1][column],
          rings[row + 1][column + 1],
        ],
        facet,
        tinted(glow, gain),
      );
    }
  }

  for (const ring of [rings[0], rings[bands]]) {
    for (let i = 0; i < segments / 2 - 1; i++) {
      g.quad([ring[i], ring[i + 1], ring[segments - 1 - i], ring[segments - 2 - i]], color, glow);
    }
  }
}

/** A tapered, curved stone talon grown from sampled center points. */
function talon(
  g: DetailGeometry,
  at: SurfacePoint,
  x: number,
  path: readonly (readonly [number, number, number])[],
  radii: readonly number[],
  seed: number,
) {
  const sides = 8;
  const rings: Point[][] = [];
  for (let row = 0; row < path.length; row++) {
    const [xOffset, y, depth] = path[row];
    const radius = radii[row] * 1.2;
    const [, prevY, prevD] = path[Math.max(0, row - 1)];
    const [, nextY, nextD] = path[Math.min(path.length - 1, row + 1)];
    const tangent = Math.atan2(nextD - prevD, nextY - prevY);
    const ring: Point[] = [];
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const across = Math.cos(angle) * radius;
      const forward = Math.sin(angle) * radius;
      ring.push(
        at(
          x + xOffset + across,
          y - Math.sin(tangent) * forward,
          depth + Math.cos(tangent) * forward,
        ),
      );
    }
    rings.push(ring);
  }
  for (let row = 0; row < rings.length - 1; row++) {
    for (let side = 0; side < sides; side++) {
      const shade = 0.82 + hash(row, side, seed) * 0.25;
      g.quad(
        [rings[row][side], rings[row][side + 1], rings[row + 1][side], rings[row + 1][side + 1]],
        tinted(row >= path.length - 4 ? IVORY : SKIN, shade),
        tinted(row >= path.length - 4 ? [0.24, 0.16, 0.09] : SKIN_GLOW, shade),
      );
    }
  }
}

function tooth(
  g: DetailGeometry,
  at: SurfacePoint,
  x: number,
  rootY: number,
  tipY: number,
  depth: number,
  width: number,
  seed: number,
) {
  const rings: Point[][] = [];
  const segments = 8;
  for (let row = 0; row <= 4; row++) {
    const t = row / 4;
    const y = rootY + (tipY - rootY) * t;
    const r = width * (1 - t) + 0.008;
    const ring: Point[] = [];
    for (let side = 0; side <= segments; side++) {
      const angle = (side / segments) * Math.PI * 2;
      ring.push(at(x + Math.cos(angle) * r, y, depth + Math.sin(angle) * r * 0.55));
    }
    rings.push(ring);
  }
  for (let row = 0; row < rings.length - 1; row++) {
    for (let side = 0; side < segments; side++) {
      const shade = 0.89 + hash(row, side, seed) * 0.17;
      g.quad(
        [rings[row][side], rings[row][side + 1], rings[row + 1][side], rings[row + 1][side + 1]],
        tinted(IVORY, shade),
        [0.42, 0.29, 0.15],
      );
    }
  }
}

/** Adds an original stone kaiju head and its three gripping claws above the cinema parapet. */
export function addSculpture(g: DetailGeometry, at: SurfacePoint): void {
  // The thick neck disappears behind the roof edge and leans out toward the street.
  // Behind the deepest fold the parapet is 1.45 m inside the baseline.
  const neck: SurfacePoint = (x, y, d) => at(x, y, Math.min(d, -1.96 + Math.max(0, y - 0.5)));
  ellipsoid(g, neck, [0, -0.25, -3.88], [3.15, 2.8, 3.28], SKIN_DARK, SKIN_GLOW, 1, 14, 7);
  ellipsoid(g, neck, [0, 2.2, -3.85], [2.4, 2.92, 2.65], SKIN, SKIN_GLOW, 2, 16, 9);

  // A sloping shoulder and arm disappear behind the parapet. The broad palm
  // overlaps both the arm and the three roots, so the grip reads as one mass.
  ellipsoid(g, neck, [-2.25, 0.18, -3.18], [2.65, 1.85, 2.15], SKIN_DARK, SKIN_GLOW, 18, 14, 8);
  ellipsoid(g, neck, [-4.05, 0.05, -2.35], [1.95, 0.96, 1.35], SKIN, SKIN_GLOW, 19, 12, 7);
  // This un-clipped forearm bridges the recessed shoulder to the top of the ledge.
  ellipsoid(g, at, [-4.58, 0.45, -0.96], [1.53, 0.98, 1.34], SKIN_DARK, SKIN_GLOW, 20, 14, 8);
  ellipsoid(g, at, [-5.12, -0.14, -0.82], [1.52, 0.74, 1.32], SKIN_LIT, SKIN_GLOW, 21, 13, 7);
  for (let knuckle = 0; knuckle < 3; knuckle++) {
    const x = -6.05 + knuckle * 0.94;
    ellipsoid(
      g,
      at,
      [x, 0.05, -0.08],
      [0.42, 0.38, 0.43],
      SKIN_DARK,
      SKIN_GLOW,
      22 + knuckle,
      9,
      5,
    );
  }

  // Broad brow and tapering skull, assembled as adjoining carved stone masses.
  ellipsoid(g, at, [0, 5.64, -4.2], [2.72, 2.28, 1.92], SKIN, SKIN_GLOW, 3, 18, 11);
  ellipsoid(g, at, [0, 4.04, -1.28], [1.78, 0.88, 1.69], SKIN_LIT, SKIN_GLOW, 4, 16, 9);
  for (const side of [-1, 1]) {
    // The muzzle corners overlap the cheek pads to close the jaw hinge.
    ellipsoid(
      g,
      at,
      [side * 1.37, 2.92, -0.95],
      [0.48, 0.93, 1.34],
      SKIN_DARK,
      SKIN_GLOW,
      54 + side,
      10,
      6,
    );
    ellipsoid(
      g,
      at,
      [side * 1.55, 4.42, -3.04],
      [0.92, 1.38, 1.5],
      SKIN_DARK,
      SKIN_GLOW,
      5 + side,
      13,
      8,
    );
    ellipsoid(
      g,
      at,
      [side * 1.55, 6.05, -2.53],
      [0.53, 0.31, 0.2],
      SOCKET,
      [0.012, 0.004, 0.001],
      8 + side,
      12,
      6,
    );
    ellipsoid(
      g,
      at,
      [side * 1.55, 6.04, -2.34],
      [0.23, 0.13, 0.1],
      EYE,
      [0.51, 0.21, 0.036],
      10 + side,
      10,
      6,
    );
    ellipsoid(
      g,
      at,
      [side * 1.57, 6.04, -2.245],
      [0.043, 0.09, 0.043],
      [0.016, 0.011, 0.007],
      [0.002, 0.001, 0],
      12 + side,
      8,
      5,
    );

    // Irregular overlapping scales break up the smooth silhouette at the temples.
    for (let i = 0; i < 7; i++) {
      const t = i * 0.41;
      ellipsoid(
        g,
        at,
        [side * (1.18 + 1.25 * Math.sin(t)), 5.32 + 1.68 * Math.cos(t), -2.86 - 0.13 * (i % 2)],
        [0.46, 0.44, 0.48],
        i % 2 ? SKIN_DARK : SKIN,
        SKIN_GLOW,
        90 + i,
        8,
        4,
      );
    }
    ellipsoid(
      g,
      at,
      [side * 1.48, 6.45, -2.38],
      [0.93, 0.34, 0.47],
      SKIN_DARK,
      tinted(SKIN_GLOW, 0.68),
      84 + side,
      10,
      5,
    );
    // Raised brow ridges turn down at the temples and cast a strong eye socket.
    g.beam(at(0.12 * side, 6.48, -2.82), at(1.05 * side, 6.61, -2.76), 0.34, SKIN_DARK, SKIN_GLOW);
    g.beam(at(1.05 * side, 6.61, -2.76), at(1.97 * side, 6.28, -2.29), 0.29, SKIN, SKIN_GLOW);

    // Short cheek creases and coarse scutes catch only a little warm light.
    for (let ridge = 0; ridge < 3; ridge++) {
      const y = 3.92 + ridge * 0.34;
      g.beam(
        at(side * 1.36, y, -1.92 + ridge * 0.06),
        at(side * (1.94 - ridge * 0.08), y + 0.12, -1.5 + ridge * 0.05),
        0.075,
        SKIN_LIT,
        SKIN_GLOW,
      );
    }
  }

  // Shape the jaw as a curved cavity with a red tongue behind two continuous
  // lip ridges. The back surface sits behind the teeth and follows the muzzle.
  const mouthHalf = 1.52;
  const upperLip = (x: number) => 3.18 - 0.27 * (x / mouthHalf) ** 2;
  const lowerLip = (x: number) => 2.26 + 0.3 * (x / mouthHalf) ** 2;
  const mouthDepth = (x: number) => 0.12 + 0.2 * (1 - (x / mouthHalf) ** 2);
  const mouthSteps = 14;
  for (let step = 0; step < mouthSteps; step++) {
    const x0 = -mouthHalf + (2 * mouthHalf * step) / mouthSteps;
    const x1 = -mouthHalf + (2 * mouthHalf * (step + 1)) / mouthSteps;
    g.quad(
      [
        at(x0, upperLip(x0), mouthDepth(x0) - 0.08),
        at(x1, upperLip(x1), mouthDepth(x1) - 0.08),
        at(x0, lowerLip(x0), mouthDepth(x0) - 0.08),
        at(x1, lowerLip(x1), mouthDepth(x1) - 0.08),
      ],
      [0.055, 0.009, 0.012],
      [0.004, 0.001, 0.001],
    );
  }
  ellipsoid(
    g,
    at,
    [0, 2.42, 0.25],
    [0.64, 0.13, 0.055],
    [0.36, 0.045, 0.055],
    [0.065, 0.009, 0.006],
    15,
    12,
    6,
  );
  ellipsoid(g, at, [0, 1.9, -1.28], [1.55, 0.54, 1.78], SKIN_DARK, SKIN_GLOW, 16, 15, 8);

  // The upper muzzle remains separate from the lower jaw across the open gap.
  ellipsoid(g, at, [0, 3.52, -0.92], [1.65, 0.43, 1.42], SKIN_LIT, SKIN_GLOW, 17, 14, 7);
  for (let i = 0; i <= 10; i++) {
    const x = -mouthHalf + (2 * mouthHalf * i) / 10;
    const topY = upperLip(x);
    const bottomY = lowerLip(x);
    if (i < 10) {
      const nextX = -mouthHalf + (2 * mouthHalf * (i + 1)) / 10;
      const nextTop = upperLip(nextX);
      const nextBottom = lowerLip(nextX);
      const front0 = mouthDepth(x) + 0.14;
      const front1 = mouthDepth(nextX) + 0.14;
      g.beam(
        at(x, topY + 0.035, front0),
        at(nextX, nextTop + 0.035, front1),
        0.18,
        SKIN_LIT,
        [0.035, 0.013, 0.005],
      );
      g.beam(
        at(x, bottomY - 0.025, front0),
        at(nextX, nextBottom - 0.025, front1),
        0.22,
        SKIN_DARK,
        [0.032, 0.011, 0.004],
      );
    }
  }

  // Uneven teeth follow the same arc as the jaw, leaving the tongue visible.
  for (let i = -4; i <= 4; i++) {
    const x = (i / 4) * mouthHalf * 0.88;
    const curve = 1 - (x / mouthHalf) ** 2;
    const upper = upperLip(x) - 0.035;
    const lower = lowerLip(x) + 0.035;
    const upperDrop = (0.25 + 0.13 * (0.5 + Math.sin(i * 4.3))) * curve;
    const lowerRise = (0.18 + 0.1 * (0.5 + Math.cos(i * 3.1))) * curve;
    tooth(
      g,
      at,
      x,
      upper,
      upper - upperDrop,
      mouthDepth(x) + 0.2,
      i % 3 === 0 ? 0.125 : 0.095,
      30 + i,
    );
    if (i % 2 === 0) {
      tooth(g, at, x + 0.08, lower, lower + lowerRise, mouthDepth(x) + 0.2, 0.087, 40 + i);
    }
  }

  // Nostrils and folded stone plates define the short, heavy muzzle.
  for (const side of [-1, 1]) {
    ellipsoid(
      g,
      at,
      [side * 0.62, 4.23, 0.36],
      [0.16, 0.105, 0.07],
      SOCKET,
      [0.001, 0, 0],
      50 + side,
      9,
      5,
    );
    ellipsoid(
      g,
      at,
      [side * 0.71, 4.55, 0.14],
      [0.42, 0.24, 0.22],
      SKIN_LIT,
      SKIN_GLOW,
      53 + side,
      10,
      5,
    );
  }

  // A low, broken crest of raised stone plates runs back from the crown.
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.53;
    const y = 7.66 - Math.abs(i) * 0.11;
    const depth = -4.48 - Math.abs(i) * 0.17;
    ellipsoid(
      g,
      at,
      [x, y, depth],
      [0.34, 0.63 - Math.abs(i) * 0.06, 0.42],
      i % 2 === 0 ? SKIN_LIT : SKIN_DARK,
      SKIN_GLOW,
      60 + i,
      9,
      6,
    );
  }

  // Three blunt, individually curved digits hook over the parapet edge.
  const path = [
    [0, 0.05, -0.95],
    [-0.04, 0.57, -0.52],
    [-0.02, 0.86, -0.12],
    [0.03, 0.91, 0.29],
    [0.09, 0.78, 0.65],
    [0.08, 0.48, 0.82],
    [0.04, 0.06, 0.91],
    [0.01, -0.41, 0.89],
    [-0.01, -0.86, 0.8],
  ] as const;
  for (let digit = 0; digit < 3; digit++) {
    const x = -5.95 + digit * 0.92;
    const raisedPath = path.map(
      ([dx, y, depth], row) =>
        [
          dx + (digit - 1) * row * 0.024,
          y - Math.abs(digit - 1) * 0.12,
          depth + (digit - 1) * 0.08,
        ] as const,
    );
    talon(
      g,
      at,
      x,
      raisedPath,
      [0.28, 0.32, 0.34, 0.33, 0.31, 0.29, 0.235, 0.15, 0.035],
      70 + digit,
    );
    ellipsoid(g, at, [x, 0.03, -0.2], [0.35, 0.39, 0.37], SKIN_DARK, SKIN_GLOW, 74 + digit, 9, 5);
  }
}
