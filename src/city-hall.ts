import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Clockwise around the two parapets, including the four inward folds.
// Each long elevation has three bays. The northeast wall of the north
// tower bends twice, so its three bays are measured separately.
const crowns = [
  [
    [
      [3.12, -52.65],
      [10.63, -46.24],
      [16, -39.03],
      [22.17, -32.7],
      [18.64, -29.25],
    ],
    [
      [22.07, -25.73],
      [2.79, -6.9],
      [-0.39, -10.16],
    ],
    [
      [-3.66, -6.88],
      [-22.79, -26.35],
      [-19.5, -29.46],
    ],
    [
      [-22.67, -32.68],
      [-3.88, -52.77],
      [-0.11, -49.24],
    ],
  ],
  [
    [
      [2.8, 11.97],
      [22.04, 31.18],
      [18.5, 34.62],
    ],
    [
      [21.85, 38.07],
      [2.54, 56.83],
      [-0.47, 53.74],
    ],
    [
      [-3.86, 57.04],
      [-22.75, 37.59],
      [-19.76, 34.69],
    ],
    [
      [-23.56, 30.62],
      [-4.74, 11.1],
      [-0.39, 15.28],
    ],
  ],
] as const;

function point(u: number, v: number, h: number): Point {
  const scale = 1 / (0.981 ** 2 + 0.196 ** 2);
  return [
    -5457 + scale * (0.981 * u + 0.196 * v) - 0.00085 * h,
    h,
    -1946 + scale * (-0.196 * u + 0.981 * v) - 0.000305 * h,
  ];
}

const stone: Color = [0.45, 0.448, 0.43];
const rim: Color = [0.024, 0.027, 0.034];

export function buildCityHallDetails() {
  const g = new DetailGeometry();
  for (const crown of crowns) {
    crown.forEach((face, i) => {
      const next = crown[(i + 1) % crown.length][0];
      for (let j = 0; j < face.length; j++) {
        const [x, z] = face[j],
          [u, v] = face[j + 1] ?? next;
        const dx = u - x,
          dz = v - z,
          length = Math.hypot(dx, dz);
        const edge = (t: number, h: number, d: number) =>
          point(x + t * dx + (d * dz) / length, z + t * dz - (d * dx) / length, h);
        g.beam(edge(0, 243.1, 0), edge(1, 243.1, 0), 0.45, stone, rim);
        if (j >= face.length - 2) continue;
        const bays = face.length === 3 ? 3 : 1;
        for (let k = 0; k <= bays; k++) {
          if (j > 0 && k === 0) continue;
          const s = k / bays;
          g.beam(edge(s, 214.8, 0.17), edge(s, 243.1, 0.17), 0.54, stone, rim);
        }
        for (const h of [214.8, 219, 223.5, 228, 232.5, 237, 241.5]) {
          const heavy = h === 214.8 || h === 241.5;
          g.beam(
            edge(0, h, 0.09),
            edge(1, h, 0.09),
            heavy ? 0.46 : 0.23,
            heavy ? stone : [0.29, 0.3, 0.32],
            heavy ? rim : [0.011, 0.013, 0.017],
          );
        }
      }
    });
  }
  return g.build();
}
