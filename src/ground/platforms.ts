import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from '../shader-chunks.ts';
import { CLASS_RAIL, type GroundData } from './data.ts';
import { type Polyline, ROAD_Y, roadPoints } from './roads.ts';

const PLATFORM_Y = 1.3;
const TRACK_CELL_SIZE = 64;
const TRACK_SEGMENT_LENGTH = 16;
const MAX_TRACK_DISTANCE = 28;
const MAX_PLATFORM_GRADE = 0.05;

interface RailSegment {
  x0: number;
  z0: number;
  y0: number;
  x1: number;
  z1: number;
  y1: number;
}

type RailIndex = Map<string, RailSegment[]>;

function trackCell(x: number, z: number): string {
  return `${Math.floor(x / TRACK_CELL_SIZE)},${Math.floor(z / TRACK_CELL_SIZE)}`;
}

/** Index running tracks around platforms, including level tracks that anchor the datum. */
function railIndex(data: GroundData, gradedPaths?: ReadonlyMap<number[], Polyline>): RailIndex {
  const index: RailIndex = new Map();
  const inv = 1 / data.scale;
  for (const road of data.roads) {
    if (road[0] !== CLASS_RAIL) continue;
    const { xs, ys, zs } = gradedPaths?.get(road) ?? roadPoints(road, inv);
    for (let i = 1; i < xs.length; i++) {
      const x0 = xs[i - 1];
      const z0 = zs[i - 1];
      const y0 = ys[i - 1];
      const x1 = xs[i];
      const z1 = zs[i];
      const y1 = ys[i];
      const length = Math.hypot(x1 - x0, z1 - z0);
      const pieces = Math.max(1, Math.ceil(length / TRACK_SEGMENT_LENGTH));
      for (let piece = 0; piece < pieces; piece++) {
        const from = piece / pieces;
        const to = (piece + 1) / pieces;
        const segment: RailSegment = {
          x0: THREE.MathUtils.lerp(x0, x1, from),
          z0: THREE.MathUtils.lerp(z0, z1, from),
          y0: THREE.MathUtils.lerp(y0, y1, from),
          x1: THREE.MathUtils.lerp(x0, x1, to),
          z1: THREE.MathUtils.lerp(z0, z1, to),
          y1: THREE.MathUtils.lerp(y0, y1, to),
        };
        const cell = trackCell((segment.x0 + segment.x1) / 2, (segment.z0 + segment.z1) / 2);
        const entries = index.get(cell) ?? [];
        entries.push(segment);
        index.set(cell, entries);
      }
    }
  }
  return index;
}

function trackHeightAt(x: number, z: number, index: RailIndex): number {
  const cx = Math.floor(x / TRACK_CELL_SIZE);
  const cz = Math.floor(z / TRACK_CELL_SIZE);
  const maxDistanceSq = MAX_TRACK_DISTANCE * MAX_TRACK_DISTANCE;
  let bestDistanceSq = maxDistanceSq;
  let height = ROAD_Y;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const candidates = index.get(`${cx + dx},${cz + dz}`);
      if (!candidates) continue;
      for (const segment of candidates) {
        const vx = segment.x1 - segment.x0;
        const vz = segment.z1 - segment.z0;
        const lengthSq = vx * vx + vz * vz;
        const t =
          lengthSq > 0
            ? THREE.MathUtils.clamp(
                ((x - segment.x0) * vx + (z - segment.z0) * vz) / lengthSq,
                0,
                1,
              )
            : 0;
        const px = segment.x0 + vx * t;
        const pz = segment.z0 + vz * t;
        const distanceSq = (x - px) ** 2 + (z - pz) ** 2;
        const candidateHeight = THREE.MathUtils.lerp(segment.y0, segment.y1, t);
        const tied = Math.abs(distanceSq - bestDistanceSq) < 0.01;
        if (distanceSq > bestDistanceSq || (tied && candidateHeight >= height)) continue;
        bestDistanceSq = distanceSq;
        height = candidateHeight;
      }
    }
  }
  return Math.max(0, height - ROAD_Y);
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 === 0 ? (values[middle - 1] + values[middle]) / 2 : values[middle];
}

/** Keep gentle grades, and use the component median when a local height jump folds the deck. */
function smoothPlatformHeights(
  positions: Float32Array,
  vertices: number[],
  triangles: number[],
): void {
  if (vertices.length < 3) return;
  let steep = false;
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    for (const [first, second] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const horizontal = Math.hypot(
        positions[first] - positions[second],
        positions[first + 2] - positions[second + 2],
      );
      const rise = Math.abs(positions[first + 1] - positions[second + 1]);
      if ((horizontal === 0 && rise > 0) || rise / horizontal > MAX_PLATFORM_GRADE) {
        steep = true;
        break;
      }
    }
    if (steep) break;
  }
  if (!steep) return;
  const height = median(vertices.map((i) => positions[i + 1]));
  for (const i of vertices) positions[i + 1] = height;
}

const platformVertex = /* glsl */ `
attribute vec3 aPlatform;
varying vec3 vPos;
varying vec3 vPlatform;
void main() {
  vPlatform = aPlatform;
  vPos = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
}
`;

const platformFragment = /* glsl */ `
varying vec3 vPos;
varying vec3 vPlatform;
${HASH_GLSL}
${ATMOSPHERE_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  // Keep a row under each side of the canopy, merging on narrow platforms.
  float along = vPlatform.x;
  float halfWidth = vPlatform.z;
  float row = max(0.0, min(halfWidth * 0.70, halfWidth - 1.2));
  float across = abs(vPlatform.y) - row;
  vec2 footprint = fwidth(vPlatform.xy);
  // Broaden the tubes as they become subpixel, preserving their energy.
  float variance = 0.10 + footprint.y * footprint.y / 6.0;
  float strip = exp(-across * across / variance) * sqrt(0.10 / variance);
  float offset = (fract(along / 6.0 + 0.5) - 0.5) * 6.0;
  float tube = mix(exp(-offset * offset / 2.4), 0.45, smoothstep(0.7, 5.0, footprint.x));
  float district = valueNoise(vPos.xz / 180.0);
  vec3 lamp = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.82, 0.59), smoothstep(0.44, 0.79, district));
  float ambient = 0.105 + 0.08 * valueNoise(vPos.xz / 18.0);
  float light = ambient + strip * (0.16 + 0.85 * tube);
  light = mix(light, 0.205, smoothstep(2.0, 8.0, footprint.y));
  gl_FragColor = vec4(lamp * light * lightFog(dist) * uLights, 1.0);
}
`;

/** Fit canopy rows to a gently curving platform in its principal-axis frame. */
function followPlatformCurve(local: Float32Array, vertices: number[], triangles: number[]): void {
  if (vertices.length < 5) return;
  let start = Infinity;
  let end = -Infinity;
  for (const i of vertices) {
    start = Math.min(start, local[i]);
    end = Math.max(end, local[i]);
  }
  const length = end - start;
  if (length < 30 || length < 4 * local[vertices[0] + 2]) return;

  // Slice the footprint across its long axis. Taking only the outermost
  // intersections keeps stairs and other holes from pulling the rows inward.
  const count = Math.ceil(length / 6);
  const step = length / count;
  const centres = new Float64Array(count);
  const widths = new Float64Array(count);
  const distances = new Float64Array(count);
  let deviation = 0;
  for (let k = 0; k < count; k++) {
    const x = start + (k + 0.5) * step;
    let low = Infinity;
    let high = -Infinity;
    for (let j = 0; j < triangles.length; j++) {
      const a = triangles[j];
      const b = triangles[j % 3 === 2 ? j - 2 : j + 1];
      if (x < Math.min(local[a], local[b]) || x >= Math.max(local[a], local[b])) continue;
      const t = (x - local[a]) / (local[b] - local[a]);
      const y = THREE.MathUtils.lerp(local[a + 1], local[b + 1], t);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    if (high <= low) return;
    centres[k] = (low + high) * 0.5;
    widths[k] = (high - low) * 0.5;
    deviation = Math.max(deviation, Math.abs(centres[k]));
    if (k > 0) {
      const drift = centres[k] - centres[k - 1];
      // Abrupt steps usually belong to a concourse or a branch. A single
      // curved strip would kink across the junction, so keep its planar UVs.
      if (Math.abs(drift) + Math.abs(widths[k] - widths[k - 1]) > step) return;
      distances[k] = distances[k - 1] + Math.hypot(step, drift);
    }
  }
  if (deviation < 0.75) return;

  // Extrapolate the centreline to the end caps, keeping the last measured
  // width. Space the fittings by distance around the bend, not its chord.
  for (const i of vertices) {
    const section = (local[i] - start) / step - 0.5;
    const k = THREE.MathUtils.clamp(Math.floor(section), 0, count - 2);
    const t = section - k;
    local[i] = THREE.MathUtils.lerp(distances[k], distances[k + 1], t);
    const y = local[i + 1] - THREE.MathUtils.lerp(centres[k], centres[k + 1], t);
    const width = THREE.MathUtils.lerp(widths[k], widths[k + 1], THREE.MathUtils.clamp(t, 0, 1));
    local[i + 1] = THREE.MathUtils.clamp(y, -width, width);
    local[i + 2] = width;
  }
}

/** Local metres along and across each connected platform, plus its half-width. */
function platformCoordinates(positions: Float32Array, indices: number[]): THREE.BufferAttribute {
  const parent = Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const first = root(indices[i]);
    parent[root(indices[i + 1])] = first;
    parent[root(indices[i + 2])] = first;
  }
  const groups = new Map<number, { vertices: number[]; triangles: number[] }>();
  for (const index of indices) {
    const id = root(index);
    let group = groups.get(id);
    if (!group) {
      group = { vertices: [], triangles: [] };
      groups.set(id, group);
    }
    group.triangles.push(index * 3);
  }
  for (let i = 0; i < parent.length; i++) groups.get(root(i))?.vertices.push(i * 3);

  const local = new Float32Array(positions.length);
  for (const { vertices, triangles } of groups.values()) {
    if (vertices.length < 3) continue;
    smoothPlatformHeights(positions, vertices, triangles);
    // Principal axis of the footprint, independent of the triangulation.
    let x = 0;
    let z = 0;
    for (const i of vertices) {
      x += positions[i];
      z += positions[i + 2];
    }
    x /= vertices.length;
    z /= vertices.length;
    let xx = 0;
    let xz = 0;
    let zz = 0;
    for (const i of vertices) {
      const dx = positions[i] - x;
      const dz = positions[i + 2] - z;
      xx += dx * dx;
      xz += dx * dz;
      zz += dz * dz;
    }
    const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let min = Infinity;
    let max = -Infinity;
    for (const i of vertices) {
      const dx = positions[i] - x;
      const dz = positions[i + 2] - z;
      local[i] = dx * c + dz * s;
      local[i + 1] = dz * c - dx * s;
      min = Math.min(min, local[i + 1]);
      max = Math.max(max, local[i + 1]);
    }
    for (const i of vertices) {
      local[i + 1] -= (min + max) * 0.5;
      local[i + 2] = (max - min) * 0.5;
    }
    followPlatformCurve(local, vertices, triangles);
  }
  return new THREE.BufferAttribute(local, 3);
}

export function buildPlatforms(
  data: GroundData,
  uniforms: SharedUniforms,
  gradedPaths?: ReadonlyMap<number[], Polyline>,
): THREE.Mesh {
  const inv = 1 / data.scale;
  const source = data.platforms.positions;
  const positions = new Float32Array((source.length / 2) * 3);
  const tracks = railIndex(data, gradedPaths);
  for (let i = 0; i < source.length / 2; i++) {
    const x = source[i * 2] * inv;
    const z = source[i * 2 + 1] * inv;
    positions.set([x, PLATFORM_Y + trackHeightAt(x, z, tracks), z], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPlatform', platformCoordinates(positions, data.platforms.indices));
  geometry.setIndex(data.platforms.indices);
  const material = new THREE.ShaderMaterial({
    vertexShader: platformVertex,
    fragmentShader: platformFragment,
    uniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  return mesh;
}
