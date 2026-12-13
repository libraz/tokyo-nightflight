import * as THREE from 'three';
import { KIND_SKYTREE, SKYTREE } from './city-features.ts';

type Point = readonly [number, number, number];
type Ring = { y: number; radius: number; round?: boolean };

const SIDES = 12;
const SUBDIVISIONS = SIDES / 6;
const BASE_Y = 495.55;
const CENTER_X = SKYTREE.x + 1.15;
const CENTER_Z = SKYTREE.z + 2.0;

/** Builds one closed, faceted gain-tower mesh in the city coordinate frame. */
export function buildSkytreeMast(
  groundY: number,
  topY: number,
  seed: number,
): THREE.BufferGeometry {
  return buildSkytreeGeometry(groundY, topY, seed, false);
}

/** Builds the gain tower with the observation deck and spiral gallery in one mesh. */
export function buildSkytreeDetails(
  groundY: number,
  topY: number,
  seed: number,
): THREE.BufferGeometry {
  return buildSkytreeGeometry(groundY, topY, seed, true);
}

function buildSkytreeGeometry(
  groundY: number,
  topY: number,
  seed: number,
  details: boolean,
): THREE.BufferGeometry {
  if (![groundY, topY, seed].every(Number.isFinite) || topY < 630.9) {
    throw new RangeError('Skytree mast requires finite metadata and a top above 630.9 m');
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const info: number[] = [];
  const rings: Ring[] = [
    { y: BASE_Y, radius: 0 },
    { y: BASE_Y, radius: 6.5 },
    { y: 496.3, radius: 6.5 },
    { y: 496.3, radius: 3.02 },
    { y: 497.1, radius: 3.02 },
    { y: 497.28, radius: 3.18 },
    { y: 497.55, radius: 3.18 },
    { y: 497.73, radius: 3.02 },
    { y: 522.2, radius: 3.02 },
    { y: 522.38, radius: 3.13 },
    { y: 522.63, radius: 3.13 },
    { y: 522.81, radius: 3.02 },
    { y: 550, radius: 3.02 },
  ];

  for (let section = 0; section < 4; section++) {
    const base = 550 + section * 10;
    rings.push(
      { y: base + 0.3, radius: 3.84, round: true },
      { y: base + 0.58, radius: 4.1, round: true },
      { y: base + 9.42, radius: 4.1, round: true },
      { y: base + 9.7, radius: 3.84, round: true },
      { y: base + 10, radius: 3.84, round: true },
    );
  }

  rings.push(
    { y: 590.35, radius: 2.72 },
    { y: 603.0, radius: 2.64 },
    { y: 603.2, radius: 2.83 },
    { y: 603.5, radius: 2.83 },
    { y: 603.7, radius: 2.58 },
    { y: 614.8, radius: 2.52 },
    { y: 615.1, radius: 4.2 },
    { y: 620.15, radius: 4.2 },
    { y: 620.45, radius: 4.08 },
    { y: 620.7, radius: 3.42 },
    { y: 621.0, radius: 3.35 },
    { y: 621.2, radius: 3.65 },
    { y: 621.85, radius: 3.65 },
    { y: 622.12, radius: 3.05 },
    { y: 625.6, radius: 2.86 },
    { y: 626.0, radius: 2.72 },
    { y: 629.8, radius: 2.72 },
    { y: 630.05, radius: 2.94 },
    { y: 630.35, radius: 2.94 },
    { y: 630.6, radius: 2.42 },
    { y: topY - 0.45, radius: 2.42 },
    { y: topY - 0.22, radius: 2.62 },
    { y: topY, radius: 2.62 },
    { y: topY, radius: 0 },
  );
  if (rings.some((ring, i) => i > 0 && ring.y < rings[i - 1].y)) {
    throw new RangeError('Skytree mast profile must ascend');
  }

  const hex = Array.from({ length: SIDES }, (_, i) => {
    const side = Math.floor(i / SUBDIVISIONS);
    const t = (i % SUBDIVISIONS) / SUBDIVISIONS;
    const a = ((side * 60 + 30) * Math.PI) / 180;
    const b = (((side + 1) * 60 + 30) * Math.PI) / 180;
    return [
      Math.cos(a) * (1 - t) + Math.cos(b) * t,
      Math.sin(a) * (1 - t) + Math.sin(b) * t,
    ] as const;
  });

  const center = (y: number): Point => [CENTER_X, y, CENTER_Z];
  const vertex = (ring: Ring, i: number): Point => {
    const angle = (i * 2 * Math.PI) / SIDES + Math.PI / 6;
    const x = ring.round ? Math.cos(angle) : hex[i][0];
    const z = ring.round ? Math.sin(angle) : hex[i][1];
    return [CENTER_X + x * ring.radius, ring.y, CENTER_Z + z * ring.radius];
  };

  for (let level = 0; level + 1 < rings.length; level++) {
    const lower = rings[level];
    const upper = rings[level + 1];
    const dy = upper.y - lower.y;
    const dr = upper.radius - lower.radius;
    for (let i = 0; i < SIDES; i++) {
      const next = (i + 1) % SIDES;
      const a = vertex(lower, i);
      const b = vertex(lower, next);
      const c = vertex(upper, next);
      const d = vertex(upper, i);
      const ex = (b[0] - a[0] + c[0] - d[0]) * 0.5;
      const ez = (b[2] - a[2] + c[2] - d[2]) * 0.5;
      const edgeLength = Math.hypot(ex, ez);
      const expected: Point = [(dy * ez) / edgeLength, -dr, (-dy * ex) / edgeLength];
      if (lower.radius === 0) triangle(center(lower.y), c, d, expected);
      else if (upper.radius === 0) triangle(a, b, center(upper.y), expected);
      else quad(a, b, c, d, expected);
    }
  }

  if (details) {
    addObservationEaves();
    addSpiralGallery();
    addServiceColumn();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;

  function triangle(a: Point, b: Point, c: Point, expected: Point): void {
    let p1 = b;
    let p2 = c;
    let normal = cross(subtract(p1, a), subtract(p2, a));
    if (dot(normal, expected) < 0) {
      p1 = c;
      p2 = b;
      normal = cross(subtract(p1, a), subtract(p2, a));
    }
    const n = normalize(normal);
    for (const p of [a, p1, p2]) {
      positions.push(...p);
      normals.push(...n);
      info.push(groundY, topY - groundY, seed, KIND_SKYTREE);
    }
  }

  function quad(a: Point, b: Point, c: Point, d: Point, expected: Point): void {
    triangle(a, b, c, expected);
    triangle(a, c, d, expected);
  }

  function cross(a: Point, b: Point): [number, number, number] {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }

  function dot(a: Point, b: Point): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function subtract(a: Point, b: Point): Point {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function normalize(a: Point): Point {
    const length = Math.hypot(...a);
    return [a[0] / length, a[1] / length, a[2] / length];
  }

  function polar(angle: number, radius: number, y: number): Point {
    return [CENTER_X + Math.cos(angle) * radius, y, CENTER_Z + Math.sin(angle) * radius];
  }

  function addClosedBand(
    start: number,
    end: number,
    segments: number,
    innerRadius: number,
    outerRadius: number,
    lower: (angle: number) => number,
    upper: (angle: number) => number,
    closeEnds: boolean,
  ): void {
    for (let i = 0; i < segments; i++) {
      const a = start + ((end - start) * i) / segments;
      const b = start + ((end - start) * (i + 1)) / segments;
      const lowA = lower(a);
      const lowB = lower(b);
      const highA = upper(a);
      const highB = upper(b);
      const middle = (a + b) * 0.5;
      const radial: Point = [Math.cos(middle), 0, Math.sin(middle)];
      const inward: Point = [-radial[0], 0, -radial[2]];
      quad(
        polar(a, outerRadius, lowA),
        polar(b, outerRadius, lowB),
        polar(b, outerRadius, highB),
        polar(a, outerRadius, highA),
        radial,
      );
      quad(
        polar(a, innerRadius, lowA),
        polar(a, innerRadius, highA),
        polar(b, innerRadius, highB),
        polar(b, innerRadius, lowB),
        inward,
      );
      quad(
        polar(a, innerRadius, lowA),
        polar(b, innerRadius, lowB),
        polar(b, outerRadius, lowB),
        polar(a, outerRadius, lowA),
        [0, -1, 0],
      );
      quad(
        polar(a, innerRadius, highA),
        polar(a, outerRadius, highA),
        polar(b, outerRadius, highB),
        polar(b, innerRadius, highB),
        [0, 1, 0],
      );
    }
    if (closeEnds) {
      for (const angle of [start, end]) {
        const low = lower(angle);
        const high = upper(angle);
        const tangent: Point = [-Math.sin(angle), 0, Math.cos(angle)];
        const expected: Point = angle === start ? [-tangent[0], 0, -tangent[2]] : tangent;
        quad(
          polar(angle, innerRadius, low),
          polar(angle, outerRadius, low),
          polar(angle, outerRadius, high),
          polar(angle, innerRadius, high),
          expected,
        );
      }
    }
  }

  function addObservationEaves(): void {
    const segments = 96;
    for (const y of [354, 359, 364]) {
      const shell = 18.3 + (y - 351) * 0.451;
      addClosedBand(
        0,
        2 * Math.PI,
        segments,
        shell - 0.7,
        shell + 0.85,
        () => y - 0.16,
        () => y + 0.16,
        false,
      );
    }
  }

  function addSpiralGallery(): void {
    const segments = 96;
    const start = 0.09;
    const end = 2 * Math.PI - 0.09;
    const floor = (angle: number) => 459 + (4.8 * angle) / (2 * Math.PI);
    addClosedBand(
      start,
      end,
      segments,
      10.7,
      19.65,
      (angle) => floor(angle) - 0.12,
      (angle) => floor(angle) + 2.25,
      true,
    );
  }

  function addServiceColumn(): void {
    addClosedBand(
      -0.092,
      0.092,
      8,
      10.7,
      19.5,
      () => 458.8,
      () => 466.1,
      true,
    );
  }
}
