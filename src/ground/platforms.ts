import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from '../shader-chunks.ts';
import type { GroundData } from './data.ts';

const PLATFORM_Y = 1.3;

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

export function buildPlatforms(data: GroundData, uniforms: SharedUniforms): THREE.Mesh {
  const inv = 1 / data.scale;
  const source = data.platforms.positions;
  const positions = new Float32Array((source.length / 2) * 3);
  for (let i = 0; i < source.length / 2; i++) {
    positions.set([source[i * 2] * inv, PLATFORM_Y, source[i * 2 + 1] * inv], i * 3);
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
