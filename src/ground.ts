/**
 * @file Everything at street level: the bare ground with the lamps of the wider
 * metropolis, lamp-lit road surfaces, traffic, railway track, station platforms and
 * trains. The water surface is built here from the same data.
 *
 * Ground and water share the far depth so the coplanar layers never z-fight;
 * road light is additive and depth-tested against the buildings only. It belongs to
 * the night: by day the streets come from the aerial photograph. Railways carry no
 * street lighting, so track reads as a dark corridor that only platforms and trains
 * light up.
 */
import * as THREE from 'three';
import { buildBridgeTruss } from './bridge.ts';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import { prepareTransport } from './ground/bridge-grades.ts';
import { CLASS_RAIL, type GroundData, HEADER, ROAD_WIDTH } from './ground/data.ts';
import { junctions } from './ground/junctions.ts';
import { bakeOpenness } from './ground/openness.ts';
import { buildPlatforms } from './ground/platforms.ts';
import { buildRoads, lowerDeckHeight, SHOP_LIGHT_GLSL, upperDeckHeight } from './ground/roads.ts';
import { buildTraffic } from './ground/traffic.ts';
import { buildTrains } from './ground/trains.ts';
import { LampMap } from './lamp-map.ts';
import { currentQuality, tierSettings } from './quality.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  FOG_GLSL,
  GROUND_GLSL,
  HASH_GLSL,
  STREET_GLSL,
} from './shader-chunks.ts';
import { cullLightRows, MAIN_VIEW_LAYER } from './visibility.ts';
import { Water } from './water.ts';

const GROUND_RADIUS = 70000;

const flatVertex = /* glsl */ `
varying vec3 vPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
#ifdef BACKGROUND
  ${BACKGROUND_DEPTH_GLSL}
#endif
}
`;

// Keep the light pools on the apron and the freight above it in register.
const QUAY_GLSL = /* glsl */ `
vec2 quayCoordinates(vec2 p) {
  vec2 axis = normalize(vec2(0.038, 1.0));
  vec2 offset = p - vec2(650.0, 4285.0);
  return vec2(dot(offset, axis), dot(offset, vec2(-axis.y, axis.x)));
}

vec3 quayLamp(vec2 yard, out float pool) {
  // Stagger the rows of high mast lights. The spill dies out before
  // the next loading bay, leaving unlit stretches between work areas.
  vec2 grid = yard / vec2(93.0, 61.0);
  grid.x += floor(grid.y) * 0.43;
  vec2 bay = floor(grid);
  float activeBay = hash21(bay + 13.7);
  vec2 q = (fract(grid) - 0.5) * vec2(5.8, 4.7);
  pool = exp(-dot(q, q)) * (0.22 + 1.6 * activeBay * activeBay);
  float amber = smoothstep(450.0, 920.0, yard.x) * (0.62 + 0.38 * activeBay);
  return mix(vec3(0.57, 0.72, 1.0), vec3(1.0, 0.42, 0.10), amber);
}
`;

const groundFragment = /* glsl */ `
varying vec3 vPos;
${HASH_GLSL}
${FOG_GLSL}
${GROUND_GLSL}
${STREET_GLSL}
${SHOP_LIGHT_GLSL}
${QUAY_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  vec2 p = vPos.xz;
  // Built-up land seen from far off: grey with a green cast where it thins out.
  vec3 albedo = mix(vec3(0.20, 0.23, 0.17), vec3(0.34, 0.34, 0.33), fbm(p / 2600.0 + 4.0))
    * (0.8 + 0.4 * fbm(p / 45.0));
  vec3 color = albedo * (uAmbient + uKeyColor * max(uKeyDir.y, 0.0));
  vec3 distantRoadGlow = vec3(0.0);
  if (uLights > 0.0) {
    vec3 lamp = streetLampColor(p);
    vec3 street = streetLightMap(p);
    vec3 local = districtLight(street);
    float frontage = street.r * (1.0 - smoothstep(0.91, 0.99, street.r));
    color += albedo * (lamp * street.r * 0.052 + local * (0.035 + 0.24 * street.r)
      + shopLight(p, street, dist) * frontage * 0.12) * uLights;
    // The road mask carries the real street layout beyond the detailed building
    // range. Let its lamps resolve as soft city highlights at aerial distances,
    // fading across the edge of the mapped area into the wider light field.
    float mappedEdge = min(min(p.x - uDetailBounds.x, p.y - uDetailBounds.y),
      min(uDetailBounds.z - p.x, uDetailBounds.w - p.y));
    float mappedFade = smoothstep(-700.0, 700.0, mappedEdge);
    float distantRoads = smoothstep(2500.0, 6000.0, dist) * mappedFade * street.r;
    float districtLevel = street.g + street.b;
    vec3 districtTint = local / max(0.001, districtLevel);
    vec3 distantLamp = mix(lamp, districtTint, 0.58 * smoothstep(0.08, 0.42, districtLevel));
    distantRoadGlow = (distantLamp * 0.038 + local * 0.073) * distantRoads * uLights;
  }

  // Small warm pools follow the dry Shibaura quay around the loop. The water
  // mesh is drawn above this plane, so the glow ends naturally at the shoreline.
  if (abs(p.x - 610.0) < 310.0 && abs(p.y - 3800.0) < 210.0 && uLights > 0.0) {
    float quayWest = exp(-0.5 * dot((p - vec2(475.0, 3710.0)) / vec2(38.0, 24.0),
      (p - vec2(475.0, 3710.0)) / vec2(38.0, 24.0)));
    float quayCorner = exp(-0.5 * dot((p - vec2(568.0, 3760.0)) / vec2(30.0, 22.0),
      (p - vec2(568.0, 3760.0)) / vec2(30.0, 22.0)));
    float quayPier = exp(-0.5 * dot((p - vec2(693.0, 3850.0)) / vec2(27.0, 20.0),
      (p - vec2(693.0, 3850.0)) / vec2(27.0, 20.0)));
    float quayEast = exp(-0.5 * dot((p - vec2(750.0, 3880.0)) / vec2(19.0, 17.0),
      (p - vec2(750.0, 3880.0)) / vec2(19.0, 17.0)));
    float quayPools = quayWest * 0.095 + quayCorner * 0.08 + quayPier * 0.10 + quayEast * 0.07;
    vec3 warmBounce = vec3(1.0, 0.39, 0.13) * quayPools;

    // Short angled traces suggest lit quay edges between the harbour work areas.
    vec2 q0 = vec2(475.0, 3710.0);
    vec2 q1 = vec2(568.0, 3760.0);
    vec2 q2 = vec2(693.0, 3850.0);
    vec2 q3 = vec2(750.0, 3880.0);
    vec2 ab = q1 - q0;
    float t0 = clamp(dot(p - q0, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 bc = q2 - q1;
    float t1 = clamp(dot(p - q1, bc) / dot(bc, bc), 0.0, 1.0);
    vec2 cd = q3 - q2;
    float t2 = clamp(dot(p - q2, cd) / dot(cd, cd), 0.0, 1.0);
    float quayEdge = exp(-dot(p - q0 - ab * t0, p - q0 - ab * t0) / 30.0)
      + exp(-dot(p - q1 - bc * t1, p - q1 - bc * t1) / 34.0)
      + exp(-dot(p - q2 - cd * t2, p - q2 - cd * t2) / 22.0);
    warmBounce += vec3(1.0, 0.52, 0.24) * quayEdge * 0.025;
    // The service road turns around the anchorage building. Align it with
    // the bridge rather than the north-south edge of the container yard.
    vec2 axis = vec2(0.9325, 0.3612);
    vec2 offset = p - vec2(610.0, 3775.0);
    vec2 local = vec2(dot(offset, axis), dot(offset, vec2(-axis.y, axis.x)));
    vec2 corner = abs(local) - vec2(49.0, 29.0);
    float turn = abs(length(max(corner, 0.0)) - 17.0);
    float entry = max(abs(local.y + 46.0), max(-local.x, local.x - 114.0));
    float drive = min(turn, entry);
    float road = 1.0 - smoothstep(3.6, 5.4, drive);
    float kerb = exp(-pow(abs(drive - 4.8), 2.0));
    float grain = valueNoise(p / 4.5);
    float sodium = (0.10 + 1.35 * valueNoise(local / 14.0))
      * (1.0 - smoothstep(90.0, 115.0, local.x));
    warmBounce += vec3(1.0, 0.39, 0.095) * sodium
      * (0.051 * road + 0.075 * kerb + 0.136 * exp(-drive * drive / 133.0));
    color += warmBounce * (0.36 + 0.52 * valueNoise(p / 9.0)) * uLights;

    // Cool floodlight on the concrete around the tower legs, separated by
    // darker planted areas. Water masks the outer edge of the promenade.
    vec2 delta = p - vec2(745.4, 3827.5);
    vec2 foot = vec2(dot(delta, axis), abs(dot(delta, vec2(-axis.y, axis.x))) - 15.4);
    float apron = exp(-dot(foot, foot) / 185.0);
    float park = 1.0 - smoothstep(24.0, 40.0, length((p - vec2(727.0, 3833.0)) * vec2(1.0, 0.66)));
    float path = 1.0 - smoothstep(1.3, 2.4, abs(p.x - 757.0));
    float walkway = exp(-dot(foot, foot) / 1300.0) * path;
    vec3 landscaping = vec3(0.026, 0.046, 0.018) * park * (0.28 + grain);
    color += (landscaping + vec3(0.79, 0.86, 1.0) * (0.24 * apron + 0.065 * walkway)
      * (0.58 + 0.65 * grain)) * uLights;

    // Low pools of work light break up the apron between the trailer rows.
    vec2 yard = (p - vec2(710.0, 3715.0)) / vec2(74.0, 95.0);
    color += vec3(0.012, 0.015, 0.022) * (1.0 - smoothstep(0.40, 1.0, length(yard)))
      * (0.76 + 0.34 * grain) * uLights;
  }

  // Follow the east seawall south from the tip of the freight quay.
  // The water mesh masks the apron at the actual shoreline.
  if (uLights > 0.0 && p.x > 390.0 && p.x < 735.0 && p.y > 4190.0 && p.y < 5650.0) {
    vec2 yard = quayCoordinates(p);
    vec2 edge = smoothstep(vec2(-80.0, -22.0), vec2(2.0, 12.0), yard)
      * (1.0 - smoothstep(vec2(1190.0, 165.0), vec2(1320.0, 225.0), yard));
    float pool;
    vec3 lamp = quayLamp(yard, pool);
    float surface = 0.25 + 1.05 * valueNoise(yard / vec2(12.0, 5.0));
    float light = (0.013 + 0.32 * pool) * surface;
    // Broken lane paint and short parallel loading lines catch the lights.
    float lane = 1.0 - smoothstep(0.6, 2.2, abs(yard.y - 47.0));
    float dash = smoothstep(0.2, 0.28, abs(fract(yard.x / 24.0) - 0.5));
    float stripe = 1.0 - smoothstep(0.025, 0.12, abs(fract(yard.x / 13.0) - 0.5));
    float marks = lane * dash + stripe * (1.0 - smoothstep(6.0, 9.0, abs(yard.y - 67.0)));
    light += marks * (0.022 + pool * 0.19) * (1.0 - smoothstep(600.0, 1800.0, dist));
    color += lamp * light * edge.x * edge.y * uLights;
  }
  gl_FragColor = vec4(
    applyFog(color, vPos)
      + (outskirtLamps(p) + distantRoadGlow) * lightFog(vPos), 1.0);
}
`;

/** Fixed groups of unresolved lights beyond the street survey. Water and
 * ground do not write depth, so leave a conservative gap over Tokyo Bay. */
function buildDistantLights(detailBounds: THREE.Vector4, uniforms: SharedUniforms): THREE.Points {
  const positions: number[] = [];
  const tints: number[] = [];
  let seed = 0x52ba7e31;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const radius = 33000;
  const inBay = (x: number, z: number): boolean =>
    z > 4700 && x + 0.22 * (z - 10000) > -3200 && x < 20500;
  const addLamp = (x: number, z: number): void => {
    const radial = Math.hypot(x, z);
    const outside = Math.max(
      detailBounds.x - x,
      x - detailBounds.z,
      detailBounds.y - z,
      z - detailBounds.w,
    );
    if (radial >= radius || outside <= -1100 || inBay(x, z)) return;
    const fade =
      THREE.MathUtils.smoothstep(outside, -1100, 1300) *
      (1 - THREE.MathUtils.smoothstep(radial, 27000, radius));
    const high = random() < 0.035;
    const y = high ? 35 + random() * 30 : 8 + random() * 18;
    const core = random() < 0.035;
    const color = random();
    const intensity = fade * (core ? 0.52 + random() * 0.38 : 0.07 + random() * 0.18);
    let r: number;
    let g: number;
    let b: number;
    if (core && color < 0.5) {
      r = 1.0;
      g = 0.91 + random() * 0.08;
      b = 0.78 + random() * 0.2;
    } else if (color < 0.68) {
      r = 1.0;
      g = 0.48 + random() * 0.27;
      b = 0.2 + random() * 0.2;
    } else {
      r = 0.62 + random() * 0.18;
      g = 0.74 + random() * 0.2;
      b = 1.0;
    }
    positions.push(x, y, z);
    tints.push(r * intensity, g * intensity, b * intensity);
  };

  const cell = 550;
  for (let z = -radius; z <= radius; z += cell) {
    for (let x = -radius; x <= radius; x += cell) {
      const cx = x + (random() - 0.5) * cell;
      const cz = z + (random() - 0.5) * cell;
      if (cx * cx + cz * cz > (radius + 455) ** 2) continue;
      if (random() < 0.75) {
        const count = 3 + Math.floor(random() * 4);
        for (let i = 0; i < count; i++) {
          addLamp(cx + (random() - 0.5) * 360, cz + (random() - 0.5) * 360);
        }
      } else if (random() < 0.22) {
        addLamp(cx, cz);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        ${ATMOSPHERE_GLSL}
        uniform float uPixelScale;
        attribute vec3 tint;
        varying vec3 vLight;
        void main() {
          vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
          vec3 world = (modelMatrix * vec4(position, 1.0)).xyz;
          float dist = length(mv.xyz);
          float size = uPixelScale * 14.0 / max(dist, 1.0);
          float distanceFade = smoothstep(4000.0, 7000.0, dist);
          float peakTint = max(max(tint.r, tint.g), tint.b);
          float brightnessBoost = mix(1.4, 3.5, smoothstep(0.25, 0.52, peakTint));
          vLight = tint * brightnessBoost * uLights * lightFog(world) * min(1.0, size * size)
            * distanceFade;
          gl_PointSize = clamp(size, 2.5, 3.5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLight;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          gl_FragColor = vec4(vLight * exp(-dot(d, d) * 20.0), 1.0);
        }
      `,
    }),
  );
  points.layers.set(MAIN_VIEW_LAYER);
  points.renderOrder = 2;
  cullLightRows(points, uniforms.uLights, 512);
  return points;
}

function buildGroundPlane(uniforms: SharedUniforms, bounds: THREE.Vector4): THREE.Mesh {
  const geometry = new THREE.CircleGeometry(GROUND_RADIUS, 64).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    vertexShader: flatVertex,
    fragmentShader: groundFragment,
    defines: { BACKGROUND: 1 },
    uniforms: { ...uniforms, uDetailBounds: { value: bounds } },
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    stencilWrite: true,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilRef: 1,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKGROUND_ORDER.ground;
  return mesh;
}

/** Stacked freight containers and high mast lights on the Shibaura quay. */
function buildShibauraCargo(uniforms: SharedUniforms): THREE.InstancedMesh {
  const instances: {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    tint: THREE.Color;
    type: number;
  }[] = [];
  let seed = 0x51b4a;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const axis = new THREE.Vector2(0.038, 1).normalize();
  const yaw = -Math.atan2(axis.y, axis.x);
  const palette = [0x526775, 0x68745f, 0x7a5949, 0x475c68, 0x887c63, 0x596a65];
  const rows = [
    [28, 22, 1190],
    [35, 40, 1180],
    [58, 232, 1190],
    [72, 246, 1180],
    [87, 232, 1160],
    [101, 255, 1190],
  ];
  const addBox = (
    along: number,
    inward: number,
    y: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    type = 0,
  ) => {
    const tint = new THREE.Color(color);
    instances.push({
      x: 650 + axis.x * along - axis.y * inward,
      y,
      z: 4285 + axis.y * along + axis.x * inward,
      sx,
      sy,
      sz,
      tint,
      type,
    });
  };
  for (const [inward, start, end] of rows) {
    let along = start;
    while (along < end) {
      along += 10 + random() * 27;
      const clusterEnd = Math.min(end, along + 38 + random() * 62);
      while (along + 6.1 < clusterEnd) {
        const length = random() < 0.23 ? 6.1 : 12.2;
        if (along + length > clusterEnd) break;
        const levels = random() < 0.12 ? 3 : random() < 0.63 ? 2 : 1;
        const row = inward + (random() - 0.5) * 0.7;
        for (let level = 0; level < levels; level++) {
          const color = palette[Math.floor(random() * palette.length)];
          addBox(along + length / 2, row, 1.295 + level * 2.59, length, 2.59, 2.44, color);
        }
        along += length + 0.45;
      }
      along = clusterEnd + 12 + random() * 26;
    }
  }
  // Leave a clear service lane between the two banks of containers.
  for (let i = 0; i < 13; i++) {
    for (const row of [0, 1]) {
      const along = (i + 0.5 - row * 0.43) * 93;
      if (row && along < 232) continue;
      const inward = (row + 0.5) * 61;
      addBox(along, inward, 10, 0.4, 20, 0.4, 0x59636b, 1);
      addBox(along, inward, 20.2, 4.4, 0.4, 0.8, 0x7d8790, 1);
      for (const dx of [-1.35, 1.35]) {
        addBox(along + dx, inward, 19.75, 1.5, 0.5, 0.88, 0xfff4df, 2);
      }
    }
  }
  // Parked trailers north of the tower. Leave the turning aisle and
  // a strip along the seawall clear. They share the freight draw call.
  for (const z of [3689, 3711, 3733, 3755]) {
    // The access road cuts diagonally across the last parking row.
    for (let x = z === 3755 ? 724.5 : 693; x <= 746; x += 4.5) {
      if (random() < 0.22) continue;
      instances.push({
        x,
        y: 1.65,
        z: z + random() * 1.2,
        sx: 12.2,
        sy: 3.2,
        sz: 2.55,
        tint: new THREE.Color(random() < 0.65 ? 0x8993a2 : 0x475369),
        type: 3,
      });
    }
  }
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
      attribute vec3 aTint; attribute float aType;
      varying vec3 vPos; varying vec3 vNormal; varying vec3 vTint; varying vec3 vLocal;
      varying vec3 vSize; varying float vType;
      void main() {
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vPos = world.xyz; vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (size * size)));
        vTint = aTint; vLocal = position; vSize = size; vType = aType;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
      fragmentShader: /* glsl */ `
      ${HASH_GLSL}
      ${QUAY_GLSL}
      ${FOG_GLSL}
      varying vec3 vPos; varying vec3 vNormal; varying vec3 vTint; varying vec3 vLocal;
      varying vec3 vSize; varying float vType;
      void main() {
        vec3 n = normalize(vNormal);
        float pool;
        vec3 lamp = quayLamp(quayCoordinates(vPos.xz), pool);
        float phase = vLocal.x * vSize.x * 26.0;
        float rib = sin(phase) * (1.0 - smoothstep(0.8, 3.14, fwidth(phase)));
        float seam = smoothstep(0.35, 0.5, abs(vLocal.y));
        float face = 1.0 + (0.16 * rib - 0.32 * seam) * abs(n.x);
        float flood = (0.26 + 2.8 * pool) * max(0.13, dot(n, normalize(vec3(0.34, 1.0, -0.35))));
        vec3 color = vTint * (0.036 + lamp * flood * face);
        if (vType > 2.5) {
          // The parked trailers sit outside the high-mast lighting grid.
          float spill = 0.36 + 0.64 * valueNoise(vPos.xz / 28.0);
          color = vTint * vec3(0.19, 0.21, 0.26) * spill * (0.14 + 0.86 * max(n.y, 0.0));
        } else if (vType > 1.5) color = lamp * (3.0 + 5.0 * pool);
        // Fade into the daytime aerial imagery without leaving black silhouettes.
        // Screen-space coverage keeps the stacks depth-tested throughout twilight.
        if (uLights < 1.0) {
          float threshold = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
          if (threshold >= smoothstep(0.0, 0.48, uLights)) discard;
          vec3 daylight = vTint * (uAmbient + uKeyColor * max(dot(n, uKeyDir), 0.0));
          color = mix(daylight, color, uLights);
        }
        gl_FragColor = vec4(applyFog(color, vPos), 1.0);
      }`,
    }),
    instances.length,
  );
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(instances.length * 3), 3);
  const type = new THREE.InstancedBufferAttribute(new Float32Array(instances.length), 1);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < instances.length; i++) {
    const item = instances[i];
    matrix.compose(
      new THREE.Vector3(item.x, item.y, item.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(item.sx, item.sy, item.sz),
    );
    mesh.setMatrixAt(i, matrix);
    tint.setXYZ(i, item.tint.r, item.tint.g, item.tint.b);
    type.setX(i, item.type);
  }
  mesh.geometry.setAttribute('aTint', tint);
  mesh.geometry.setAttribute('aType', type);
  mesh.name = 'Shibaura cargo';
  return mesh;
}

/** Extent of the road data as `(minX, minZ, maxX, maxZ)` in metres. */
function roadBounds(data: GroundData): THREE.Vector4 {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const road of data.roads) {
    for (let i = HEADER; i + 1 < road.length; i += 2) {
      bounds[0] = Math.min(bounds[0], road[i]);
      bounds[1] = Math.min(bounds[1], road[i + 1]);
      bounds[2] = Math.max(bounds[2], road[i]);
      bounds[3] = Math.max(bounds[3], road[i + 1]);
    }
  }
  return new THREE.Vector4(...bounds).divideScalar(data.scale);
}

export interface Ground {
  /** Road, track and platform light; switched off entirely in daylight. */
  roads: THREE.Group;
  /** Structural spans over water that remain visible when road lighting is off. */
  dayBridges: THREE.Group;
  bridgeTruss: THREE.InstancedMesh;
  traffic: THREE.Points;
  trains: THREE.Group;
  /** The ground plane; it lies in the water plane and stays out of reflections. */
  plane: THREE.Mesh;
  water: Water;
  /** Extent of the mapped streets as `(minX, minZ, maxX, maxZ)` in metres. */
  detailBounds: THREE.Vector4;
  /** Street lamp and sign light ahead of the camera, sampled by facades at night. */
  lampMap: LampMap;
}

/** Bake street illumination once. One texel spans about 9 m, giving soft
 * pavement edges when sampled on the ground and on nearby facades. */
function streetMap(data: GroundData, bounds: THREE.Vector4): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.scale(canvas.width / (bounds.z - bounds.x), canvas.height / (bounds.w - bounds.y));
  ctx.translate(-bounds.x, -bounds.y);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let cls = CLASS_RAIL - 1; cls >= 0; cls--) {
    ctx.lineWidth = ROAD_WIDTH[cls] + 14;
    ctx.strokeStyle = ['#f00', '#e00', '#900', '#400'][cls];
    ctx.beginPath();
    for (const road of data.roads) {
      if (road[0] !== cls) continue;
      ctx.moveTo(road[HEADER] / data.scale, road[HEADER + 1] / data.scale);
      for (let i = HEADER + 2; i < road.length; i += 2) {
        ctx.lineTo(road[i] / data.scale, road[i + 1] / data.scale);
      }
    }
    ctx.stroke();
  }
  // Pack pools of commercial light into the remaining two channels. Radius
  // and colour are artistic estimates from aerial views, in local metres.
  const centres = [
    [139.7671, 35.6812, 760, 'gold'], // Marunouchi
    [139.763, 35.675, 430, 'gold'], // Yurakucho
    [139.74543, 35.65858, 160, 'gold'], // Tokyo Tower floodlights
    [139.7292, 35.6601, 400, 'gold'], // Roppongi
    [139.702, 35.6584, 255, 'blue'], // Shibuya station
    [139.7005, 35.6598, 190, 'blue'], // Shibuya crossing
    [139.6988, 35.6611, 220, 'blue'], // Center-gai
    [139.6957, 35.6592, 245, 'blue'], // Shibuya west offices
    [139.7004, 35.6906, 280, 'blue'], // Shinjuku station
    [139.7024, 35.6915, 260, 'blue'], // East exit and Shinjuku-dori
    [139.7039, 35.6939, 285, 'blue'], // Kabukicho
    [139.6941, 35.6912, 330, 'blue'], // Shinjuku west offices
    [139.7006, 35.6867, 240, 'blue'], // Southern station approaches
    [139.7712, 35.6981, 175, 'blue'], // Akihabara Electric Town
    [139.7715, 35.7001, 155, 'blue'], // Chuo-dori north of the station
    [139.765, 35.6715, 480, 'blue'], // Ginza
  ] as const;
  for (const [lon, lat, radius, hue] of centres) {
    // Screen overlapping shopping streets to avoid a flat, saturated core.
    ctx.globalCompositeOperation = hue === 'blue' ? 'screen' : 'lighter';
    const [x, north] = projectLonLat(lon, lat);
    const z = -north;
    const gradient = ctx.createRadialGradient(x, z, 0, x, z, radius);
    const channel = hue === 'gold' ? '#00ff00' : '#0000ff';
    gradient.addColorStop(0, channel);
    gradient.addColorStop(0.4, `${channel}aa`);
    gradient.addColorStop(1, `${channel}00`);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
  }

  // Combine platform triangles by their area-weighted centroid in coarse cells.
  // This makes station light depend on platform footprint rather than the number
  // of clipped vector-tile fragments that happened to describe it.
  const stationCellSize = 125;
  const stationCells = new Map<string, { area: number; x: number; z: number }>();
  const { positions, indices } = data.platforms;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] * 2;
    const b = indices[i + 1] * 2;
    const c = indices[i + 2] * 2;
    const ax = positions[a] / data.scale;
    const az = positions[a + 1] / data.scale;
    const bx = positions[b] / data.scale;
    const bz = positions[b + 1] / data.scale;
    const cx = positions[c] / data.scale;
    const cz = positions[c + 1] / data.scale;
    const area = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) * 0.5;
    if (area < 0.01) continue;
    const x = (ax + bx + cx) / 3;
    const z = (az + bz + cz) / 3;
    const key = `${Math.floor(x / stationCellSize)},${Math.floor(z / stationCellSize)}`;
    let cell = stationCells.get(key);
    if (!cell) {
      cell = { area: 0, x: 0, z: 0 };
      stationCells.set(key, cell);
    }
    cell.area += area;
    cell.x += x * area;
    cell.z += z * area;
  }

  // Screen blending keeps these modest station halos from washing out the
  // manually placed district centres above, even where they overlap.
  ctx.globalCompositeOperation = 'screen';
  for (const cell of stationCells.values()) {
    const x = cell.x / cell.area;
    const z = cell.z / cell.area;
    const strength = 0.3 * Math.sqrt(Math.min(cell.area, 16_000) / 16_000);
    const cool = 0.42 + 0.26 * (0.5 + 0.5 * Math.sin((x + z) * 0.0018));
    const warm = 1.0 - cool;
    const radius = 150;
    const gradient = ctx.createRadialGradient(x, z, 0, x, z, radius);
    gradient.addColorStop(0, `rgba(0,${255 * warm},${255 * cool},${strength})`);
    gradient.addColorStop(0.38, `rgba(0,${255 * warm},${255 * cool},${strength * 0.56})`);
    gradient.addColorStop(1, `rgba(0,${255 * warm},${255 * cool},0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

/** Open widths over the street-map bounds; row 0 is the minimum-z edge, like `streetMap`. */
function openMap(data: GroundData, bounds: THREE.Vector4): THREE.DataTexture {
  const size = tierSettings(currentQuality()).openSize;
  const texture = new THREE.DataTexture(
    bakeOpenness(data, bounds, size),
    size,
    size,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Loads the pre-built ground data and builds the street-level layers. */
export async function createGround(uniforms: SharedUniforms): Promise<Ground> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/ground.json`);
  const data = (await response.json()) as GroundData;
  const detailBounds = roadBounds(data);
  uniforms.uStreetBounds.value.copy(detailBounds);
  uniforms.uStreetMap.value = streetMap(data, detailBounds);
  uniforms.uOpenMap.value = openMap(data, detailBounds);
  uniforms.uOpenMapReady.value = 1;
  const nodes = junctions(data);
  const paths = prepareTransport(data, nodes);
  const dayBridges = new THREE.Group();
  dayBridges.name = 'Daytime bridges';
  const roads = buildRoads(data, uniforms, paths, nodes, dayBridges);
  roads.add(buildPlatforms(data, uniforms, paths));
  roads.add(buildDistantLights(detailBounds, uniforms));
  roads.add(buildShibauraCargo(uniforms));
  return {
    roads,
    dayBridges,
    bridgeTruss: buildBridgeTruss(uniforms, upperDeckHeight, lowerDeckHeight),
    traffic: buildTraffic(data, uniforms, paths),
    trains: buildTrains(data, uniforms, paths),
    plane: buildGroundPlane(uniforms, detailBounds),
    water: new Water(data, uniforms),
    detailBounds,
    lampMap: new LampMap(roads, uniforms, tierSettings(currentQuality())),
  };
}
