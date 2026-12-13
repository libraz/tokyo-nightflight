import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addFujiWalks } from './fuji-walks.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Local metres along the facade and towards the rear, centred on the surveyed cap.
const X = 2052.6;
const Z = 4993.45;
const NORTH = 0.553;
const EAST = Math.sqrt(1 - NORTH * NORTH);
const LEFT = -68;
const RIGHT = 28;
const DECK = 32;

function point(run: number, h: number, depth: number): Point {
  return [X + EAST * run + NORTH * depth, h, Z - NORTH * run + EAST * depth];
}

// Remove only the filled centre of the Minato shell, including the old half dome.
export const FUJI_OPENING = /* glsl */ `
  float run = dot(vPos.xz - vec2(${X}, ${Z}), vec2(${EAST}, -${NORTH}));
  if (run > ${LEFT}.0 && run < ${RIGHT}.0 && vPos.y > ${DECK}.0) discard;
`;

const metal: Color = [0.43, 0.47, 0.52];
const shadow: Color = [0.006, 0.009, 0.015];

function closeWings(g: DetailGeometry): void {
  // The two sections have different parapet heights and recesses at podium level.
  for (const [x, front, back, top] of [
    [LEFT, -6.75, 21.75, 107.9],
    [RIGHT, -6.9, 22.65, 107.1],
  ]) {
    const side = x === LEFT ? 1 : -1;
    const wall = (
      a: number,
      b: number,
      y: number,
      h: number,
      offset: number,
      day: Color,
      night: Color,
    ) => {
      const p = (z: number, v: number) => point(x + side * offset, v, z);
      g.quad([p(a, y), p(b, y), p(a, h), p(b, h)], day, night);
    };
    wall(front, back, DECK, top, 0, metal, shadow);
    if (x === RIGHT) {
      wall(-20.4, front, DECK, 40, 0, metal, shadow);
      wall(back, 26.1, DECK, 39.65, 0, metal, shadow);
    }
    for (let floor = 0; floor < 17; floor++) {
      const y = 33 + floor * 4.25;
      for (let bay = 0; bay < 13; bay++) {
        const z = front + 0.65 + bay * 2.1;
        const lit = (bay * 3 + floor * 7 + side) % 11 < 3;
        wall(
          z,
          z + 1.92,
          y,
          y + 2.55,
          0.08,
          [0.054, 0.092, 0.13],
          lit ? [0.14, 0.12, 0.089] : shadow,
        );
      }
    }
  }
  const p = (x: number, z: number) => point(x, DECK + 0.04, z);
  g.quad([p(LEFT, -16), p(RIGHT, -16), p(LEFT, 31), p(RIGHT, 31)], [0.24, 0.27, 0.29], shadow);
  // Low perimeter rails and paired skylights break up the flat podium roof.
  for (const x of [LEFT, RIGHT]) {
    g.quad([point(x, 27, -16), point(x, 27, 31), p(x, -16), p(x, 31)], metal, shadow);
  }
  for (const x of [-54, -20, 14]) {
    for (const z of [4, 9]) {
      const a = (u: number, v: number) => point(x + u, DECK + 0.45, z + v);
      g.quad(
        [a(-5, -1.7), a(5, -1.7), a(-5, 1.7), a(5, 1.7)],
        [0.055, 0.1, 0.13],
        [0.065, 0.046, 0.032],
      );
      for (const v of [-1.7, 1.7]) g.beam(a(-5, v), a(5, v), 0.48, metal, shadow);
      for (const u of [-5, -2.5, 0, 2.5, 5]) g.beam(a(u, -1.7), a(u, 1.7), 0.25, metal, shadow);
    }
  }
  for (const z of [-16, 31]) {
    g.quad([point(LEFT, 27, z), point(RIGHT, 27, z), p(LEFT, z), p(RIGHT, z)], metal, shadow);
    g.beam(p(LEFT, z), p(RIGHT, z), 0.42, metal, [0.026, 0.04, 0.065]);
  }
}

export function buildFujiDetails(): THREE.BufferGeometry {
  const g = new DetailGeometry();
  closeWings(g);
  addFujiWalks(g, point);
  const sphere = new THREE.SphereGeometry(16, 64, 32).translate(X, 107.5, Z);
  sphere.deleteAttribute('uv');
  const count = sphere.getAttribute('position').count;
  // Black vertex colour marks the titanium shell for the panel shader.
  for (const name of ['color', 'aNight'])
    sphere.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const result = mergeGeometries([g.build(), sphere]);
  result.computeBoundingSphere();
  return result;
}

// The two bands of metal panels frame a continuous ring of observation windows.
export const FUJI_SURFACE = /* glsl */ `
  vec3 q = vWorld - vec3(${X},107.5,${Z});
  float run = dot(q.xz,vec2(${EAST},-${NORTH}));
  float phase = 0.5 + 0.5 * sin(run * 0.054 + q.y * 0.035 + uTime * 0.08);
  vec3 wash = mix(vec3(0.25,0.48,0.78),vec3(0.50,0.38,0.74),phase);
  glow *= 0.78 + wash * 0.5;
  if (all(equal(vDay,vec3(0.0)))) {
    float lon = atan(n.x,n.z + 0.00001) * 7.639437;
    float lat = asin(clamp(n.y,-1.0,1.0)) * 7.639437;
    vec2 grid = vec2(lon,lat);
    vec2 pixel = max(fwidth(grid),vec2(0.001));
    vec2 edge = abs(fract(grid + 0.5) - 0.5);
    vec2 seam = 1.0 - smoothstep(vec2(0.012),0.022 + pixel,edge);
    seam *= 1.0 - smoothstep(0.16,0.50,pixel);
    float panel = 1.0 - 0.48 * max(seam.x,seam.y);
    float mullion = 1.0 - smoothstep(0.044,0.06 + pixel.x,edge.x);
    float band = 1.0 - smoothstep(1.22,1.37 + fwidth(q.y),abs(q.y - 0.7));
    float glass = band * (1.0 - mix(mullion,0.10,smoothstep(0.24,0.65,pixel.x)));
    vec3 view = normalize(cameraPosition - vWorld);
    float glint = pow(max(0.0,dot(reflect(-view,n),uKeyDir)),34.0);
    float rim = pow(1.0 - clamp(dot(n,view),0.0,1.0),3.0);
    vec3 alloy = mix(vec3(0.46,0.52,0.60),vec3(0.72,0.78,0.86),rim);
    finish = mix(alloy * panel,vec3(0.045,0.11,0.18),glass) + 0.38 * glint;
    float spot = max(0.0,dot(n,vec3(-0.8,0.46,-0.38)));
    glow = mix(wash,vec3(0.78,0.88,1.0),0.3) * (0.038 + 0.23 * spot * spot) * panel;
    float rooms = 0.5 + 0.5 * cos(2.4 * floor(lon));
    rooms = mix(rooms,0.5,smoothstep(0.25,0.75,pixel.x));
    glow = mix(glow,vec3(1.0,0.82,0.58) * (0.09 + 0.24 * rooms),glass);
  }
`;
