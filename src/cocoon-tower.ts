import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// The three projecting classroom wings are separated by recessed glass.
// PLATEAU sections in metres about (-4982.5, -2175), excluding the annex.
// Each row gives height and the left/right ends of the west, southeast
// and north faces in perimeter order. The north face bows out at midspan.
type Face = readonly [number, number, number, number, number?];
const SECTIONS: readonly (readonly [number, Face, Face, Face])[] = [
  [22, [-21.5, -11.5, -19.8, 15.3], [-1, 23.6, 20.5, 9.8], [17.8, -11.9, -6.6, -21.8, 1.6]],
  [72, [-26.2, -11.4, -24.6, 15], [2.9, 27.4, 24.1, 13.8], [20.4, -15.6, -4, -26, 1.3]],
  [80, [-26.9, -11.4, -25.3, 15], [2.5, 26.7, 23.9, 13], [20.5, -15.3, -3.8, -25.8, 1.2]],
  [120, [-24, -11.4, -22.3, 14.7], [1.3, 25, 22.8, 11.1], [21.2, -14, -2.7, -24.9, 0.9]],
  [130, [-23.1, -11.5, -21.4, 14.5], [0.5, 23.8, 21.9, 9.9], [20.7, -13, -3.1, -24, 0.7]],
  [150, [-19.4, -11.9, -17.7, 13.9], [-2, 20.4, 19.4, 6.6], [18.5, -9.8, -5, -20.8, 0.25]],
  [199, [-9.8, -13.1, -8, 12.3], [-8, 12.3, 13.3, -1.7], [13.3, -1.7, -9.8, -13.1]],
  [210, [-2.1, -3, -1.9, 0.7], [-1.9, 0.7, 1.3, -1.3], [1.3, -1.3, -2.1, -3]],
];

const DAY: Color = [0.78, 0.8, 0.82];
const NIGHT: Color = [0.11, 0.134, 0.17];

function edge(face: Face, u: number, y: number, lift: number): Point {
  const [x, z, x2, z2, bow = 0] = face;
  const dx = x2 - x,
    dz = z2 - z;
  const normal = (lift + 4 * bow * u * (1 - u)) / Math.hypot(dx, dz);
  return [-4982.5 + x + dx * u - dz * normal, y, -2175 + z + dz * u + dx * normal];
}

/** Clip each diagonal to the face edges so the glass corners stay open. */
export function buildCocoonDetails(): BufferGeometry {
  const mesh = new DetailGeometry();
  for (const wing of [1, 2, 3] as const) {
    for (let i = 1; i < SECTIONS.length; i++) {
      const a = SECTIONS[i - 1],
        b = SECTIONS[i];
      const row = (y: number, u: number, lift: number): Point => {
        const t = (y - a[0]) / (b[0] - a[0]);
        const lo = edge(a[wing], u, y, lift),
          hi = edge(b[wing], u, y, lift);
        return [lo[0] + (hi[0] - lo[0]) * t, y, lo[2] + (hi[2] - lo[2]) * t];
      };
      for (const u of [0, 1]) {
        mesh.quad(
          [
            row(a[0], u - 0.009, 0.73),
            row(a[0], u + 0.009, 0.73),
            row(b[0], u - 0.009, 0.73),
            row(b[0], u + 0.009, 0.73),
          ],
          DAY,
          NIGHT,
        );
      }
      // Two pitches give the overlapping steel bands distinct crossing heights.
      for (const [rise, spacing, halfWidth] of [
        [48, 12, 0.009],
        [31, 15.5, 0.006],
      ]) {
        for (const reverse of [false, true]) {
          const lift = (reverse ? 0.47 : 0.36) + (rise === 48 ? 0.22 : 0);
          for (
            let start = Math.floor((a[0] - rise) / spacing) * spacing;
            start < b[0];
            start += spacing
          ) {
            const end = Math.min(start + rise, b[0]);
            const pair = (y: number): [Point, Point] => {
              const t = (y - start) / rise;
              const u = reverse ? 1 - t : t;
              return [row(y, u - halfWidth, lift), row(y, u + halfWidth, lift)];
            };
            for (let y = Math.max(start, a[0]); y < end; y += 4) {
              mesh.quad([...pair(y), ...pair(Math.min(y + 4, end))], DAY, NIGHT);
            }
          }
        }
      }
    }
  }
  return mesh.build();
}
