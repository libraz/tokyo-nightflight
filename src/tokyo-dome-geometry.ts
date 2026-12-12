import * as THREE from 'three';

/** Surface identifiers consumed by the Tokyo Dome shader. */
export const DOME_MEMBRANE = 0;
export const DOME_STRUCTURE = 1;
export const DOME_GLAZING = 2;
export const DOME_FASCIA = 3;
export const DOME_BLUE_BAND = 4;
export const DOME_ENTRANCE = 5;
export const DOME_TRIM = 6;

const SECTIONS = 192;
const EDGE_RADIUS = 96;
const HALF_SPAN = 102;
const ROUNDNESS = 2.75;
const ROTATION = THREE.MathUtils.degToRad(6);
const ENTRANCE_ANGLE = Math.atan2(0.78, 0.63) - ROTATION;
const BACK_ANGLE = ENTRANCE_ANGLE - Math.PI;
const MAX_HEIGHT = 56.19;
const TILT = 0.1;

function outline(angle: number): THREE.Vector3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = HALF_SPAN * Math.sign(c) * Math.abs(c) ** (2 / ROUNDNESS);
  const z = HALF_SPAN * Math.sign(s) * Math.abs(s) ** (2 / ROUNDNESS);
  const cos = Math.cos(ROTATION);
  const sin = Math.sin(ROTATION);
  return new THREE.Vector3(cos * x - sin * z, 0, sin * x + cos * z);
}

/** The shell uses one indexed draw. Neighbouring bands share positions but
 * have separate normals so eaves and ledges retain their hard edges. */
export function createDomeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const parts: number[] = [];
  const indices: number[] = [];
  const columns = SECTIONS + 1;
  const outlinePoints = Array.from({ length: columns }, (_, j) =>
    outline(BACK_ANGLE + (j / SECTIONS) * Math.PI * 2),
  );
  // Start and end at the rear so the sign runs continuously across the entrance.
  const distance = new Float64Array(columns);
  for (let j = 1; j < columns; j++) {
    distance[j] = distance[j - 1] + outlinePoints[j].distanceTo(outlinePoints[j - 1]);
  }
  const sections = outlinePoints.map(({ x, z }, j) => {
    const u = distance[SECTIONS / 2] - distance[j];
    const front = 1 - THREE.MathUtils.smoothstep(Math.abs(u), 100, 215);
    const rim = 34 + TILT * (x * 0.63 + z * 0.78) * (EDGE_RADIUS / HALF_SPAN);
    return { x, z, u, front, rim, band: rim - 0.8, sign: rim - 5.3 };
  });

  // Cross-section from the doors to the roof. The south-east concourse
  // extends beyond the compression ring and tapers into the garden side.
  // Each profile gives the radius, height and optional extra radius in front.
  type Profile = [radius: number, height: number | 'rim' | 'sign' | 'band', extra?: number];
  function band(part: number, start: Profile, end: Profile): void {
    const first = parts.length;
    for (const [radius, height, extra = 0] of [start, end]) {
      for (const section of sections) {
        const scale = (radius + extra * section.front) / HALF_SPAN;
        const y = typeof height === 'number' ? height : section[height];
        positions.push(section.x * scale, y, section.z * scale);
        uvs.push(section.u, part === DOME_FASCIA ? y - section.sign : y);
        parts.push(part);
      }
    }
    for (let j = 0; j < SECTIONS; j++) {
      const a = first + j;
      const b = a + columns;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  // A shallow apron catches the door lighting, wider on the plaza side.
  band(DOME_STRUCTURE, [102, 0, 16], [96, 0.24, 11]);
  band(DOME_STRUCTURE, [96, 0.24, 11], [96, 1.2, 11]);
  band(DOME_ENTRANCE, [96, 1.2, 11], [96, 6, 11]);
  band(DOME_STRUCTURE, [96, 6, 11], [99, 6, 14]);
  band(DOME_TRIM, [99, 6, 14], [99, 6.32, 14]);
  band(DOME_STRUCTURE, [99, 6.32, 14], [98, 7, 13]);
  band(DOME_GLAZING, [98, 7, 13], [98, 14, 10]);
  band(DOME_STRUCTURE, [98, 14, 10], [98, 14.7, 10]);
  band(DOME_GLAZING, [98, 14.7, 10], [94, 'sign']);
  band(DOME_STRUCTURE, [94, 'sign'], [96, 'sign']);
  band(DOME_FASCIA, [96, 'sign'], [96, 'band']);
  band(DOME_BLUE_BAND, [96, 'band'], [EDGE_RADIUS, 'rim']);

  // A single fan at the crown avoids zero-area triangles. The rings curve
  // more sharply as the membrane approaches its tilted support.
  const rows = 32;
  const center = parts.length;
  positions.push(0, MAX_HEIGHT, 0);
  uvs.push(0, 1);
  parts.push(DOME_MEMBRANE);
  for (let i = 1; i <= rows; i++) {
    const radius = i / rows;
    const rise = (1 - radius * radius) ** 0.72;
    const scale = (EDGE_RADIUS / HALF_SPAN) * radius;
    const first = parts.length;
    for (const { x, z, u, rim } of sections) {
      positions.push(x * scale, rim + (MAX_HEIGHT - rim) * rise, z * scale);
      uvs.push(u, 1 - radius);
      parts.push(DOME_MEMBRANE);
    }
    for (let j = 0; j < SECTIONS; j++) {
      const a = first + j;
      if (i === 1) indices.push(center, a + 1, a);
      else {
        const b = a - columns;
        indices.push(b, b + 1, a, b + 1, a + 1, a);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
