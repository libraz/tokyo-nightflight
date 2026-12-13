import * as THREE from 'three';

export const Surface = {
  Concrete: 0,
  Gallery: 1,
  Eaves: 2,
  Planting: 3,
  Roof: 4,
  Soffit: 5,
  Floodlights: 6,
  Seats: 7,
  Ribbon: 8,
  Field: 9,
  Screen: 10,
  Plaza: 11,
  Column: 12,
} as const;

type Section = [radius: number, height: number, halfStraight?: number];
const SEGMENTS = 240;

// Sweep each profile around two semicircles and two straights. Using the
// same stations on each ring keeps the overhangs, walls and bowl watertight.
function station(i: number): [number, number, number] {
  const half = SEGMENTS / 2;
  const sign = i < half ? 1 : -1;
  const j = (i % half) / half;
  if (j < 0.2) return [sign, 0, sign * (10 * j - 1)];
  const angle = ((j - 0.2) / 0.8) * Math.PI;
  return [sign * Math.cos(angle), sign * Math.sin(angle), sign];
}

/** Cross sections follow the Shinjuku LOD2 roof and terrace outlines. */
export function stadiumGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const panels: number[] = [];
  const parts: number[] = [];
  const indices: number[] = [];
  const stations = Array.from({ length: SEGMENTS + 1 }, (_, i) => station(i % SEGMENTS));

  // u goes once around the perimeter. v runs across each individual band.
  function band(part: number, start: Section, end: Section): void {
    const first = parts.length;
    for (const section of [start, end]) {
      const [r, y, straight = 34.8] = section;
      for (const [i, [x, z, offset]] of stations.entries()) {
        positions.push(r * x, y, r * z + offset * straight);
        panels.push(i / SEGMENTS, section === start ? 0 : 1);
        parts.push(part);
      }
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const a = first + i;
      const b = a + SEGMENTS + 1;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  // Stacked timber screens shelter open concourses and planted terraces.
  const S = Surface;
  let edge: Section = [132, 0];
  function to(part: number, ...next: Section) {
    band(part, edge, next);
    edge = next;
  }
  to(S.Plaza, 115, 0.36);
  to(S.Concrete, 115, 1.1);
  for (const [height, radius] of [
    [8, 124],
    [16, 126],
    [24, 127],
    [31.5, 124],
  ]) {
    to(S.Gallery, radius - 3.2, height - 0.5);
    to(S.Soffit, radius, height);
    to(S.Eaves, radius, height + 1.35);
    to(S.Planting, radius - 2, height + 2.4);
    to(S.Concrete, radius - 3, height + 2.4);
  }
  to(S.Gallery, 119, 43.3);
  to(S.Eaves, 120.2, 44.6);
  to(S.Concrete, 120.2, 45.5);
  to(S.Roof, 111, 46.6);
  // A raised lip catches light from the floodlights below the opening.
  to(S.Roof, 55.5, 47.18);
  to(S.Roof, 55.5, 47.46);
  to(S.Roof, 53.5, 47.46);

  // Every other sheet joint carries a raised rib. The roof slopes linearly
  // across this band, so two triangular sections suffice along each seam.
  for (let i = 0; i < SEGMENTS; i += 2) {
    const [x, z, offset] = stations[i];
    const first = parts.length;
    for (const r of [109, 56]) {
      const y = 46.6 + ((111 - r) / 55.5) * 0.58;
      const span = i % 120 < 24 ? 69.6 / 24 : (Math.PI * r) / 96;
      for (const lateral of [-0.16, 0, 0.16]) {
        positions.push(
          r * x - lateral * z,
          y + (lateral === 0 ? 0.18 : -0.02),
          r * z + lateral * x + offset * 34.8,
        );
        panels.push((i + lateral / span) / SEGMENTS, (111 - r) / 55.5);
        parts.push(S.Roof);
      }
    }
    for (let j = first; j < first + 2; j++) {
      indices.push(j, j + 3, j + 4, j, j + 4, j + 1);
    }
  }
  to(S.Concrete, 53.5, 46.25);
  to(S.Floodlights, 54, 45.1);
  to(S.Soffit, 110, 40.6);
  to(S.Screen, 110, 36.5);

  // Three seating tiers, with circulation aisles and a slender LED strip.
  to(S.Seats, 88, 23.5, 37);
  to(S.Concrete, 88, 22.1, 37);
  to(S.Concrete, 91, 22.1, 37);
  to(S.Seats, 73, 13.4, 40);
  to(S.Ribbon, 73, 12.45, 40);
  to(S.Concrete, 76, 12.45, 40);
  to(S.Seats, 54, 2.4, 42.195);
  to(S.Concrete, 54, 0.65, 42.195);

  // Keep the track above the demo's flattened ground and road layers.
  const centre = parts.length;
  positions.push(0, edge[1], 0);
  panels.push(0, 0);
  parts.push(S.Field);
  for (const [i, [x, z, offset]] of stations.entries()) {
    positions.push(x * edge[0], edge[1], z * edge[0] + offset * 42.195);
    panels.push(0, 0);
    parts.push(S.Field);
    if (i > 0) indices.push(centre, centre + i + 1, centre + i);
  }
  // Pairs of raking struts support the cantilever above the open sky walk.
  // Keep these in the same indexed draw as the bowl and exterior.
  const sides = 6;
  for (let i = 0; i < SEGMENTS; i += 2) {
    const [x, z, offset] = stations[i];
    const first = parts.length;
    for (const top of [false, true]) {
      const r = top ? 119.9 : 121.9;
      const lean = top ? (i % 4 === 0 ? 1.6 : -1.6) : 0;
      for (let j = 0; j < sides; j++) {
        const angle = (j / sides) * Math.PI * 2;
        positions.push(
          r * x - lean * z + 0.42 * Math.cos(angle),
          top ? 44.5 : 33.2,
          r * z + lean * x + offset * 34.8 + 0.42 * Math.sin(angle),
        );
        panels.push(i / SEGMENTS, top ? 1 : 0);
        parts.push(S.Column);
      }
    }
    for (let j = 0; j < sides; j++) {
      const a = first + j;
      const b = first + ((j + 1) % sides);
      indices.push(a, a + sides, b + sides, a, b + sides, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(panels, 2));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}
