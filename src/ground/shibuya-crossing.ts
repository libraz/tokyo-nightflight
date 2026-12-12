import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from '../shader-chunks.ts';
import { buildShibuyaPedestrians, type CrossingCorners } from './shibuya-pedestrians.ts';

const IMAGE_CENTER: readonly [number, number] = [528.5, 460.65];
const WORLD_CENTER: readonly [number, number] = [-4657, 1387.5];
const METRES_PER_PIXEL = 0.097;
const ASPHALT_Y = 0.32;
const CROSSWALK_Y = 0.34;

type Pixel = readonly [number, number];

// GSI seamlessphoto z18, tiles x232798–232799 / y103245–103246.
// Pixel coordinates in a 5× enlargement of the 170×154 crop starting
// at (112,174) in the NW tile. The first two corners span the entrance.
// The oblique reference was aligned to these tiles using the five crossings.
// Sidewalk edges and approach markings are approximate ground-plane traces.
const asphalt: Pixel[] = [
  [154, 476],
  [157, 300],
  [246, 323],
  [396, 328],
  [481, 290],
  [547, 198],
  [685, 222],
  [642, 335],
  [674, 375],
  [742, 409],
  [701, 542],
  [635, 556],
  [552, 606],
  [540, 618],
  [509, 685],
  [299, 633],
  [299, 555],
  [229, 509],
];
const crossings: [Pixel, Pixel, Pixel, Pixel][] = [
  [
    [547, 198],
    [524, 284],
    [642, 335],
    [685, 222],
  ],
  [
    [481, 290],
    [396, 328],
    [552, 606],
    [631, 557],
  ],
  [
    [674, 375],
    [742, 409],
    [701, 542],
    [635, 556],
  ],
  [
    [299, 555],
    [299, 633],
    [509, 685],
    [540, 618],
  ],
  [
    [157, 300],
    [246, 323],
    [229, 509],
    [154, 476],
  ],
];
const landings: Pixel[][] = [
  [
    [246, 323],
    [252, 221],
    [150, 92],
    [172, 48],
    [279, 105],
    [481, 87],
    [547, 198],
    [524, 284],
    [481, 290],
    [396, 328],
    [316, 302],
    [289, 334],
  ],
  [
    [509, 685],
    [540, 618],
    [552, 606],
    [631, 557],
    [635, 556],
    [701, 542],
    [701, 655],
    [669, 701],
    [586, 738],
  ],
  [
    [156, 525],
    [154, 476],
    [229, 509],
    [299, 555],
    [299, 633],
    [253, 670],
    [226, 598],
  ],
  [
    [674, 375],
    [642, 335],
    [685, 222],
    [696, 250],
    [774, 340],
    [742, 409],
  ],
];
const redPaving: Pixel[][] = [
  [
    [242, 340],
    [246, 323],
    [284, 324],
    [269, 356],
  ],
  [
    [461, 711],
    [478, 677],
    [509, 685],
    [533, 706],
    [504, 740],
  ],
  [
    [152, 474],
    [145, 500],
    [211, 529],
    [229, 509],
  ],
];
const tactilePaths: Pixel[][] = [
  [
    [166, 84],
    [267, 203],
    [290, 258],
  ],
  [
    [249, 99],
    [306, 165],
    [348, 265],
  ],
  [
    [389, 313],
    [437, 300],
    [488, 275],
    [531, 234],
    [549, 196],
  ],
  [
    [607, 51],
    [559, 192],
  ],
  [
    [569, 625],
    [669, 676],
  ],
  [
    [602, 583],
    [623, 658],
  ],
  [
    [564, 715],
    [608, 633],
    [668, 629],
  ],
  [
    [684, 312],
    [699, 368],
    [727, 386],
    [747, 402],
  ],
  [
    [209, 515],
    [252, 548],
    [252, 599],
  ],
];
const lanePaint: Pixel[][] = [
  [
    [132, 483],
    [128, 295],
  ],
  [
    [548, 183],
    [598, 7],
  ],
  [
    [731, 505],
    [747, 435],
  ],
  [
    [131, 424],
    [-99, 386],
  ],
  [
    [128, 368],
    [-105, 332],
  ],
  [
    [742, 466],
    [885, 495],
  ],
  [
    [587, 393],
    [615, 350],
    [627, 397],
    [587, 393],
  ],
];

const vertexShader = /* glsl */ `
attribute float aCrossing;
attribute float aSurface;
varying float vCrossing;
varying float vSurface;
varying vec3 vPos;
void main() {
  vCrossing = aCrossing;
  vSurface = aSurface;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `

varying float vCrossing;
varying float vSurface;
varying vec3 vPos;
${ATMOSPHERE_GLSL}
${HASH_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  float fade = (1.0 - smoothstep(1800.0, 3600.0, dist)) * uLights * lightFog(dist);
  vec3 color;
  vec3 paint = vec3(0.15, 0.148, 0.143);
  if (vSurface < 0.5) {
    color = vec3(0.012, 0.013, 0.016) * (0.8 + 0.4 * valueNoise(vPos.xz * 0.36));
  } else if (vSurface < 1.5) {
    const float spacing = 0.98;
    float phase = abs(mod(vCrossing + spacing * 0.5, spacing) - spacing * 0.5);
    float halfStripe = 0.255;
    float aa = max(0.5 * fwidth(vCrossing), 0.006);
    float stripe = 1.0 - smoothstep(halfStripe - aa, halfStripe + aa, phase);
    stripe = mix(stripe, 0.52, smoothstep(0.10, 0.38, aa));
    stripe *= 1.0 - smoothstep(0.65, 2.0, aa);
    color = paint * stripe;
  } else if (vSurface < 2.5) {
    color = vec3(0.042, 0.036, 0.033) * (0.8 + 0.4 * valueNoise(vPos.xz * 0.75));
  } else if (vSurface < 3.5) {
    color = vec3(0.105, 0.021, 0.012);
  } else if (vSurface < 4.5) {
    color = vec3(0.14, 0.081, 0.009);
  } else {
    color = paint * 0.75;
  }
  gl_FragColor = vec4(color * fade, 1.0);
}
`;

function worldPoint(pixel: Pixel): [number, number] {
  return [
    WORLD_CENTER[0] + (pixel[0] - IMAGE_CENTER[0]) * METRES_PER_PIXEL,
    WORLD_CENTER[1] + (pixel[1] - IMAGE_CENTER[1]) * METRES_PER_PIXEL,
  ];
}

/** Adds a triangulated pixel-space polygon to the shared crossing geometry. */
function addPolygon(
  geometry: { positions: number[]; crossing: number[]; surfaces: number[]; indices: number[] },
  corners: readonly Pixel[],
  surface: number,
  along: readonly number[] = [],
): void {
  const shape = corners.map(([x, y]) => new THREE.Vector2(x, y));
  const triangles = THREE.ShapeUtils.triangulateShape(shape, []);
  const first = geometry.positions.length / 3;
  const y = surface === 0 ? ASPHALT_Y : CROSSWALK_Y;
  for (let i = 0; i < corners.length; i++) {
    const [x, z] = worldPoint(corners[i]);
    geometry.positions.push(x, y, z);
    geometry.crossing.push((along[i] ?? 0) * METRES_PER_PIXEL);
    geometry.surfaces.push(surface);
  }
  for (const [a, b, c] of triangles) geometry.indices.push(first + a, first + b, first + c);
}

export function buildShibuyaCrossing(uniforms: SharedUniforms): THREE.Mesh {
  const data = {
    positions: [] as number[],
    crossing: [] as number[],
    surfaces: [] as number[],
    indices: [] as number[],
  };

  addPolygon(data, asphalt, 0);
  for (const corners of crossings) {
    // Project onto a single normal to the mean entrance edge. Interpolating
    // equal end distances on a trapezoid bends stripes at the triangle seam.
    const [a, b, c, d] = corners;
    const dx = b[0] - a[0] + c[0] - d[0];
    const dz = b[1] - a[1] + c[1] - d[1];
    const length = Math.hypot(dx, dz);
    const along = corners.map(([x, z]) => ((x - a[0]) * dz - (z - a[1]) * dx) / length);
    addPolygon(data, corners, 1, along);
  }
  for (const polygon of landings) addPolygon(data, polygon, 2);
  for (const polygon of redPaving) addPolygon(data, polygon, 3);

  function stroke(path: Pixel[], widthMetres: number, surface: number) {
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i - 1];
      const [u, v] = path[i];
      const scale = widthMetres / (2 * METRES_PER_PIXEL * Math.hypot(u - x, v - z));
      const nx = (v - z) * scale;
      const nz = (x - u) * scale;
      addPolygon(
        data,
        [
          [x + nx, z + nz],
          [u + nx, v + nz],
          [u - nx, v - nz],
          [x - nx, z - nz],
        ],
        surface,
      );
    }
  }
  for (const path of tactilePaths) stroke(path, 0.48, 4);
  for (const path of lanePaint) stroke(path, 0.32, 5);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('aCrossing', new THREE.Float32BufferAttribute(data.crossing, 1));
  geometry.setAttribute('aSurface', new THREE.Float32BufferAttribute(data.surfaces, 1));
  geometry.setIndex(data.indices);

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Shibuya Scramble Crossing';
  mesh.renderOrder = 1;
  const worldCrossings: CrossingCorners[] = crossings.map(([a, b, c, d]) => [
    worldPoint(a),
    worldPoint(b),
    worldPoint(c),
    worldPoint(d),
  ]);
  mesh.add(buildShibuyaPedestrians(worldCrossings, uniforms));
  return mesh;
}
