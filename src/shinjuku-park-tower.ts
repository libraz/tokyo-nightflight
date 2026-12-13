import { DetailGeometry, type Point } from './landmark-detail.ts';

type Roof = {
  valley: readonly [Point, Point];
  corners: readonly [Point, Point, Point, Point];
  tips: readonly [Point, Point];
};

// Surveyed outline vertices from the Shinjuku ward 2025 PLATEAU LOD2 tile.
// Heights are relative to the feature ground datum (GML minimum Y = 37.59 m).
// The ridge tips are measured at the uppermost PLATEAU vertices for each tier.
const ROOFS: readonly Roof[] = [
  {
    valley: [
      [-5536.22, 216.88, -1471.35],
      [-5512.4, 216.9, -1455.31],
    ],
    corners: [
      [-5511.04, 216.7, -1483.15],
      [-5543.96, 216.7, -1476.68],
      [-5537.43, 216.7, -1443.6],
      [-5504.53, 216.7, -1450.05],
    ],
    tips: [
      [-5516.28, 238.9, -1475.22],
      [-5532.38, 238.9, -1451.44],
    ],
  },
  {
    valley: [
      [-5556.46, 195.46, -1506.63],
      [-5532.2, 195.48, -1490.54],
    ],
    corners: [
      [-5531.0, 195.5, -1518.3],
      [-5564.1, 195.5, -1511.9],
      [-5557.58, 195.5, -1478.58],
      [-5524.41, 195.5, -1485.1],
    ],
    tips: [
      [-5536.32, 211.7, -1510.73],
      [-5552.37, 211.7, -1486.45],
    ],
  },
  {
    valley: [
      [-5576.33, 173.07, -1541.69],
      [-5552.07, 173.1, -1525.79],
    ],
    corners: [
      [-5551.41, 173.5, -1552.64],
      [-5583.04, 173.5, -1546.46],
      [-5576.75, 173.5, -1515.11],
      [-5545.35, 173.5, -1521.15],
    ],
    tips: [
      [-5556.1, 189.8, -1545.76],
      [-5572.33, 189.8, -1521.73],
    ],
  },
];

const STEEL_DAY = [0.48, 0.54, 0.59] as const;
const STEEL_NIGHT = [0.12, 0.17, 0.23] as const;
const RIDGE_DAY = [0.67, 0.71, 0.74] as const;
const RIDGE_NIGHT = [0.3, 0.35, 0.43] as const;
const GRID_NIGHT = [0.025, 0.038, 0.06] as const;

function interpolate(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function raised([x, y, z]: Point): Point {
  return [x, y + 0.25, z];
}

/** Each pair of glass triangles shares a low diagonal valley. The two high
 * points are opposite corners of the inner square, inset from the parapet.
 * https://www.shinjukuparktower.com/eyes/place/view-180829.html
 */
export function buildParkTowerDetails() {
  const geometry = new DetailGeometry();
  for (const roof of ROOFS) {
    const perimeter = roof.corners.map(raised);
    for (let i = 0; i < 4; i++) {
      geometry.beam(perimeter[i], perimeter[(i + 1) % 4], 0.38, STEEL_DAY, [0.035, 0.042, 0.052]);
    }
    const [a, b] = roof.valley.map(raised);
    geometry.beam(a, b, 0.4, STEEL_DAY, STEEL_NIGHT);
    for (const point of roof.tips) {
      const tip = raised(point);
      const foot: Point = [tip[0], a[1], tip[2]];
      geometry.beam(foot, tip, 0.62, RIDGE_DAY, RIDGE_NIGHT);
      for (const end of [a, b]) {
        geometry.beam(end, tip, 0.58, RIDGE_DAY, RIDGE_NIGHT);
        geometry.beam(end, foot, 0.42, STEEL_DAY, STEEL_NIGHT);
        // On the vertical triangular gables the mullions stop at the rake.
        for (let i = 1; i < 8; i++) {
          const t = i / 8;
          geometry.beam(
            interpolate(end, foot, t),
            interpolate(end, tip, t),
            0.14,
            STEEL_DAY,
            GRID_NIGHT,
          );
          geometry.beam(
            interpolate(foot, tip, t),
            interpolate(end, tip, t),
            0.14,
            STEEL_DAY,
            GRID_NIGHT,
          );
        }
      }
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        geometry.beam(interpolate(a, tip, t), interpolate(b, tip, t), 0.18, STEEL_DAY, GRID_NIGHT);
        geometry.beam(interpolate(a, b, t), tip, 0.14, STEEL_DAY, GRID_NIGHT);
      }
      if (roof === ROOFS[0]) {
        const mast: Point = [tip[0], tip[1] + 3.5, tip[2]];
        geometry.beam(tip, mast, 0.22, RIDGE_DAY, STEEL_NIGHT);
        for (const end of [a, b]) {
          geometry.beam(
            interpolate(tip, end, 0.11),
            interpolate(tip, mast, 0.55),
            0.14,
            STEEL_DAY,
            STEEL_NIGHT,
          );
        }
      }
    }
  }
  return geometry.build();
}
