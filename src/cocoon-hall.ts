import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { Color } from './landmark-detail.ts';

// The annex shares its GML ID with the tower, but the surveyed shell is
// an ellipsoid with a longer north-south axis. Offset the panels enough
// that even their flat centres clear the original curved surface.
const skin = 1.022;
const seam: Color = [0.067, 0.104, 0.126];
const shadow: Color = [0.006, 0.009, 0.013];

function ring(row: number, count: number, shift: number) {
  const angle = row === -5 ? Math.asin(-14.09 / (17.13 * skin)) : (row * Math.PI) / 16;
  const radius = skin * Math.cos(angle);
  return Array.from({ length: count }, (_, i) => {
    const t = ((i + shift) * 2 * Math.PI) / count;
    return new Vector3(
      -4947.32 + 16.8 * radius * Math.cos(t),
      14.09 + 17.13 * skin * Math.sin(angle),
      -2177.51 + 23.42 * radius * Math.sin(t),
    );
  });
}

export function buildCocoonHall() {
  const positions: number[] = [],
    colors: number[] = [],
    night: number[] = [],
    indices: number[] = [];
  function panel(a: Vector3, b: Vector3, c: Vector3, glass = false) {
    const base = positions.length / 3;
    const sides = [b.distanceTo(c), c.distanceTo(a), a.distanceTo(b)];
    const perimeter = sides[0] + sides[1] + sides[2];
    // Inset towards the incenter to keep the joints a constant width even
    // where the last courses narrow towards the cap.
    const center = new Vector3()
      .addScaledVector(a, sides[0])
      .addScaledVector(b, sides[1])
      .addScaledVector(c, sides[2])
      .divideScalar(perimeter);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const area2 = normal.length();
    normal.divideScalar(area2);
    const inset = ((glass ? 0.095 : 0.046) * perimeter) / area2;
    const level = Math.sin(center.x * 3.7 + center.z * 5.2 + center.y * 1.2);
    const silver = 0.56 + 0.055 * level;
    const day: Color = glass ? [0.028, 0.078, 0.103] : [silver * 0.9, silver * 1.04, silver * 1.13];
    const warm = 0.115 + 0.07 * level;
    // Let upward-facing metal catch more blue skylight than the underside.
    const sky = 0.022 + 0.047 * Math.max(0, normal.y) + 0.006 * level;
    const glow: Color = glass ? [warm, warm * 0.74, warm * 0.45] : [0.54 * sky, 0.74 * sky, sky];
    for (const p of [a, b, c]) {
      const inner = p.clone().lerp(center, inset);
      if (glass) inner.addScaledVector(normal, -0.08);
      positions.push(...p.toArray(), ...inner.toArray());
      colors.push(...seam, ...day);
      night.push(...shadow, ...glow);
    }
    for (let k = 0; k < 3; k++) {
      const i = base + 2 * k,
        j = base + 2 * ((k + 1) % 3);
      indices.push(i, j, i + 1, i + 1, j, j + 1);
    }
    indices.push(base + 1, base + 3, base + 5);
  }
  let lower = ring(-5, 24, 0);
  for (let row = -4; row <= 5; row++) {
    const upper = ring(row, 24, (row + 5) * 0.5);
    for (let i = 0; i < 24; i++) {
      const j = (i + 1) % 24;
      panel(lower[i], upper[i], lower[j], row === -4);
      panel(upper[i], upper[j], lower[j], row <= -1);
    }
    lower = upper;
  }
  // Halve the panel count without a T-junction. Every two lower edges
  // meet a single upper edge through three triangles.
  const shoulder = ring(6, 12, 2.5);
  const cap = ring(7, 12, 3);
  const tip = new Vector3(-4947.32, 14.09 + 17.13 * skin, -2177.51);
  for (let i = 0; i < 12; i++) {
    const j = (i + 1) % 12;
    const mid = lower[i * 2 + 1];
    panel(lower[2 * i], shoulder[i], mid);
    panel(shoulder[i], shoulder[j], mid);
    panel(mid, shoulder[j], lower[2 * j]);
    panel(shoulder[i], cap[i], shoulder[j]);
    panel(cap[i], cap[j], shoulder[j]);
    panel(cap[i], tip, cap[j]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aNight', new Float32BufferAttribute(night, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
