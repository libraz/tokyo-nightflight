import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from '../shader-chunks.ts';
import { EXPRESS_PITCH, expressRun, expressTiming, TIMING_STEPS } from '../shinkansen.ts';
import { CLASS_RAIL, type GroundData } from './data.ts';
import { localRun } from './local-runs.ts';
import { PATH_GLSL, PATH_TEXTURE_WIDTH, type PathSpan } from './path-texture.ts';
import { type Polyline, roadPoints } from './roads.ts';
import { trainTiming } from './train-timing.ts';
import { createTrainVisibility } from './train-visibility.ts';

const PATH_STEP = 12;

const CAR_LENGTH = 20;
const BEAM_SEGMENTS = 3;
const BEAM_STEP = 10;
/** Metres of running track per train. */
const TRAIN_SPACING = 2600;
const MIN_TRAIN_PATH = 500;

/** Livery stripe colours of the lines that cross the area. */
const LIVERIES = [0x86c440, 0x00a7e3, 0xf15a22, 0xffd400, 0x00b48d, 0xe0e0e0];

function glslFloat(value: number): string {
  const literal = Math.fround(value).toString();
  return literal.includes('.') || literal.includes('e') ? literal : `${literal}.0`;
}

/**
 * Each vertex follows the track at its own distance along the path. The body
 * pass draws one box per car. The glow pass draws the window spill and short
 * strips of headlight illumination ahead of each leading cab.
 */
const trainVertex = /* glsl */ `
attribute vec4 aPath; // sample start, segments, track length, cycle length
attribute vec4 aCar;
#ifdef GLOW
attribute float aBeam; // segment midpoint in metres from the cab, zero for cabin spill
uniform float uLights;
varying vec2 vHeadlight;
#else
attribute float aLivery;
const vec3 liveries[LIVERY_COUNT] = vec3[LIVERY_COUNT](LIVERY_COLORS);
#endif
uniform float uTime;
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec3 vLivery;
varying vec2 vEnd;
varying vec4 vCabin;
${HASH_GLSL}
${PATH_GLSL}

#ifdef SHINKANSEN
const float BODY_LENGTH = ${(EXPRESS_PITCH - 0.6).toFixed(1)};
const float BODY_WIDTH = 3.36;
#else
const float BODY_LENGTH = ${(CAR_LENGTH - 0.6).toFixed(1)};
const float BODY_WIDTH = 2.9;
#endif
const float BODY_HEIGHT = 3.0;
const float FLOOR_HEIGHT = 1.1;

void main() {
  float pathLength = aPath.z;
  // Let the trailing car clear the track before wrapping the entire train.
  // A negative cycle marks a local track with a timing table. The sign
  // of aCar.y independently controls travel direction and cab lighting.
  float cycle = abs(aPath.w);
  float phase = fract(aCar.x + uTime * aCar.y / cycle);
  float front = phase * cycle;
#ifndef SHINKANSEN
  if (aPath.w < 0.0)
#endif
  {
    float clockIndex = phase * ${TIMING_STEPS.toFixed(1)};
    float table = aPath.x + aPath.y + 1.0 + floor(clockIndex);
    front = mix(pathSample(table).x, pathSample(table + 1.0).x, fract(clockIndex));
  }
  float centre = front + aCar.z;
  float halfLength = BODY_LENGTH * 0.5;
#ifdef GLOW
  vHeadlight = vec2(0.0);
  if (aBeam > 0.0) {
    float direction = sign(aCar.y);
    float cab = centre + direction * halfLength;
    float fade = smoothstep(0.0, 12.0, min(cab, pathLength - cab));
    if (fade * uLights <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    centre = cab + direction * aBeam;
    halfLength = ${(BEAM_STEP / 2).toFixed(1)};
    vHeadlight = vec2(aBeam, fade);
  }
#endif
  float localX = position.x * (2.0 * halfLength);
  float bodyWidth = BODY_WIDTH;
  float heightFraction = position.y + 0.5;
  float bodyHeight = BODY_HEIGHT;
#ifdef SHINKANSEN
#ifndef GLOW
  float profileX = clamp(localX, -centre, pathLength - centre);
  float taper = smoothstep(halfLength - 10.0, halfLength, profileX * aCar.w);
  // Move the middle side ring up to the shoulder, rounding off the roof.
  if (position.y == 0.0) heightFraction = 0.82;
  if (position.y > 0.0) {
    bodyWidth *= 0.87;
    heightFraction -= 0.15 * abs(position.z);
  }
  bodyWidth *= mix(1.0, 0.20, taper);
  bodyHeight *= mix(1.0, 0.36, taper);
#endif
#endif
  float s = centre + localX;
  // Trim the sides and roof at the boundary. A clipped cab face would leave
  // its lamps parked at the endpoint until the whole car had passed.
  if (centre <= -halfLength || centre >= pathLength + halfLength
      || (abs(normal.x) > 0.5 && (s < 0.0 || s > pathLength))) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float f = clamp(s / pathLength, 0.0, 1.0) * aPath.y;
  float i0 = min(floor(f), aPath.y - 1.0);
  vec4 p0 = pathSample(aPath.x + i0);
  vec4 p1 = pathSample(aPath.x + i0 + 1.0);
  vec4 samplePoint = mix(p0, p1, f - i0);
  vec2 heading = vec2(cos(samplePoint.w), sin(samplePoint.w));
  vec3 along = vec3(heading.x, 0.0, heading.y);
  vec3 across = vec3(-heading.y, 0.0, heading.x);
  vec3 world = samplePoint.xyz;
#ifdef GLOW
  world += across * position.z * 9.0;
  world.y += 0.45;
#else
  world += across * position.z * bodyWidth;
  world.y += FLOOR_HEIGHT + heightFraction * bodyHeight;
#endif
  vPos = world;
  // Preserve the window spacing as only part of a car enters the scene.
  vLocal = vec3(clamp(localX, -centre, pathLength - centre),
                heightFraction * bodyHeight, position.z);
  vFace = normal;
  vNormal = along * normal.x + vec3(0.0, normal.y, 0.0) + across * normal.z;
#ifndef GLOW
  vLivery = liveries[int(aLivery)];
#endif
  // Which end of the train this car is (-1, 0, 1), and which way the train runs.
  vEnd = vec2(aCar.w, sign(aCar.y));
  float carSeed = hash21(vec2(aPath.x, aCar.z / (BODY_LENGTH + 0.6)));
  float tintSeed = hash21(vec2(aPath.x + 17.3, aCar.z / (BODY_LENGTH + 0.6)));
  vec3 cabinTint = mix(vec3(1.025, 0.997, 0.96), vec3(0.96, 0.985, 1.035), tintSeed);
  vCabin = vec4(cabinTint, mix(0.94, 1.06, carSeed));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const trainFragment = /* glsl */ `
#ifdef GLOW
varying vec2 vHeadlight;
#endif
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec3 vLivery;
varying vec2 vEnd;
varying vec4 vCabin;
${ATMOSPHERE_GLSL}

const vec3 CABIN = vec3(1.0, 0.95, 0.84);
#ifdef SHINKANSEN
const float WINDOW_PITCH = 1.12;
const float WINDOW_DUTY = 0.42;
const float WINDOW_START = 0.29;
#else
// Two passenger panes between each pair of sliding doors.
const float DOOR_PITCH = 4.7;
const float WINDOW_DUTY = 4.0 * (0.64 + 0.19) / DOOR_PITCH;

float strip(float offset, float halfWidth, float footprint) {
  float w = max(footprint, 0.001);
  return clamp((halfWidth + 0.5 * w - abs(offset)) / w, 0.0, min(1.0, 2.0 * halfWidth / w));
}
#endif

void main() {
  float dist = distance(vPos, cameraPosition);
#ifdef SHINKANSEN
  float windowCoordinate = vLocal.x / WINDOW_PITCH;
  // Integrate each lit window over the pixel footprint to keep the carriages
  // from dimming as their separate windows become subpixel.
  float windowFw = max(fwidth(windowCoordinate), 0.001);
  vec2 bounds = windowCoordinate + vec2(-0.5, 0.5) * windowFw;
  vec2 covered = WINDOW_DUTY * floor(bounds)
    + clamp(fract(bounds) - WINDOW_START, 0.0, WINDOW_DUTY);
  float pane = clamp((covered.y - covered.x) / windowFw, 0.0, 1.0);
  pane = mix(pane, WINDOW_DUTY, smoothstep(0.6, 1.2, windowFw));
  // The cab has no passenger windows or corresponding spill on the track.
  pane *= 1.0 - smoothstep(1.4, 2.2, vLocal.x * vEnd.x);
#else
  // Evaluate the same door glazing for the car side and its light spill.
  float dx = max(fwidth(vLocal.x), 0.001);
  float doorX = abs(mod(vLocal.x, DOOR_PITCH) - 0.5 * DOOR_PITCH);
  float door = strip(doorX, 0.68, dx);
  float doorPanes = strip(doorX - 0.32, 0.19, dx);
  float detail = 1.0 - smoothstep(0.28, 1.35, dx);
  float passengerPanes = strip(doorX - 1.51, 0.64, dx);
  float pane = mix(WINDOW_DUTY, passengerPanes + doorPanes, detail);
  float cab = smoothstep(7.74, 7.86, vLocal.x * vEnd.x);
  pane *= 1.0 - cab;
#endif
#ifdef GLOW
  if (vHeadlight.x > 0.0) {
    float ahead = vHeadlight.x + vEnd.y * vLocal.x;
    float side = abs(vLocal.z) * 9.0;
    // The two pools overlap as the beams spread. Filter the narrow steel
    // highlights to avoid sparkling as the rails become subpixel.
    float width = 0.48 + 0.052 * ahead;
    float offAxis = (side - 0.86) / width;
    float railWidth = max(0.10, fwidth(vLocal.z) * 4.5);
    float rail = (1.0 - smoothstep(0.0, railWidth, abs(side - 0.72))) * 0.10 / railWidth;
    float reach = ${(BEAM_SEGMENTS * BEAM_STEP).toFixed(1)};
    float falloff = smoothstep(0.0, 3.5, ahead) * (1.0 - smoothstep(4.0, reach, ahead));
    float beam = exp(-offAxis * offAxis) * (0.085 + 0.16 * rail) * falloff;
    gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * beam * vHeadlight.y * lightFog(dist) * uLights, 1.0);
    return;
  }
  float across = 1.0 - smoothstep(0.12, 0.5, abs(vLocal.z));
#ifdef SHINKANSEN
  float ends = 1.0 - smoothstep(10.4, 12.2, abs(vLocal.x));
#else
  float ends = 1.0 - smoothstep(8.0, 9.7, abs(vLocal.x));
#endif
  vec3 cabin = CABIN * vCabin.rgb * vCabin.a;
  gl_FragColor = vec4(cabin * 0.10 * across * ends * (pane / WINDOW_DUTY) * lightFog(dist) * uLights, 1.0);
#else
  vec3 n = normalize(vNormal);
#ifdef SHINKANSEN
  vec3 albedo = vec3(0.79, 0.81, 0.83);
#else
  vec3 albedo = vec3(0.50, 0.52, 0.54);
#endif
  vec3 emissive = vec3(0.0);
  if (abs(vFace.z) > 0.5) {
    // Side: a livery stripe under a row of windows, broken by doors and pillars.
#ifdef SHINKANSEN
    float stripe = step(0.95, vLocal.y) * step(vLocal.y, 1.32);
    albedo = mix(albedo, vLivery, stripe);
    float bandFw = max(fwidth(vLocal.y), 0.001);
    float band = smoothstep(1.55 - bandFw * 0.5, 1.55 + bandFw * 0.5, vLocal.y)
      * (1.0 - smoothstep(2.4 - bandFw * 0.5, 2.4 + bandFw * 0.5, vLocal.y));
    band = mix(band, 0.28, smoothstep(0.5, 1.5, bandFw));
    float endCar = step(0.5, abs(vEnd.x));
    float noseDistance = vLocal.x * vEnd.x;
    float windscreen = endCar * smoothstep(2.4, 3.0, noseDistance)
      * (1.0 - smoothstep(5.6, 6.2, noseDistance))
      * smoothstep(1.95, 2.08, vLocal.y) * (1.0 - smoothstep(2.62, 2.74, vLocal.y));
    vec3 darkGlass = vec3(0.012, 0.022, 0.034);
    albedo = mix(albedo, darkGlass, windscreen);
    float litPane = pane * (1.0 - windscreen);
    albedo = mix(albedo, darkGlass, band * litPane);
    emissive = CABIN * vCabin.rgb * (1.25 * vCabin.a) * band * litPane;
#else
    float stripe = step(0.95, vLocal.y) * step(vLocal.y, 1.2);
    albedo = mix(albedo, vLivery, stripe);
    float bandFw = max(fwidth(vLocal.y), 0.001);
    float band = smoothstep(1.35 - bandFw * 0.5, 1.35 + bandFw * 0.5, vLocal.y)
      * (1.0 - smoothstep(2.35 - bandFw * 0.5, 2.35 + bandFw * 0.5, vLocal.y));
    band = mix(band, 1.0 / 3.0, smoothstep(0.5, 1.5, bandFw));
    float seam = strip(doorX, 0.038, dx) + strip(doorX - 0.68, 0.038, dx);
    albedo *= 1.0 - detail * (0.12 * door + 0.48 * seam) * strip(vLocal.y - 1.31, 1.25, bandFw);
    albedo = mix(albedo, vec3(0.025, 0.042, 0.063), band * max(pane, cab));
    band *= 1.0 - detail * door * smoothstep(1.95, 2.16, vLocal.y);
    emissive = CABIN * vCabin.rgb * (1.25 * vCabin.a) * band * pane;
#endif
  } else if (abs(vFace.x) > 0.5) {
    // End of a car: lamps on the two ends of the train, white ahead and red behind.
    float outer = step(0.5, vFace.x * vEnd.x);
#ifdef SHINKANSEN
    float lampRow = step(0.2, vLocal.y) * step(vLocal.y, 0.46) * step(0.24, abs(vLocal.z));
#else
    float dy = fwidth(vLocal.y);
    float dz = fwidth(vLocal.z);
    float glass = strip(vLocal.y - 1.95, 0.69, dy) * strip(vLocal.z, 0.46, dz);
    vec3 face = mix(albedo, vLivery, strip(vLocal.y - 1.08, 0.16, dy));
    face = mix(face, vec3(0.016, 0.032, 0.058), glass);
    albedo = mix(vec3(0.10), face, outer);
    float lampRow = strip(vLocal.y - 0.74, 0.14, dy)
      * (strip(vLocal.z - 0.35, 0.085, dz) + strip(vLocal.z + 0.35, 0.085, dz));
#endif
    vec3 lamp = vFace.x * vEnd.y > 0.0 ? vec3(1.0, 0.95, 0.85) * 6.0 : vec3(1.0, 0.05, 0.03) * 3.0;
    emissive = lamp * lampRow * outer;
  } else {
#ifdef SHINKANSEN
    if (vFace.y > 0.5) {
      float rib = 1.0 - smoothstep(0.025, 0.07, abs(abs(vLocal.z) - 0.29));
      float seam = 1.0 - smoothstep(0.01, 0.04, abs(vLocal.z));
      albedo = mix(vec3(0.74, 0.76, 0.78), vec3(0.62, 0.64, 0.66), 0.24 * rib + 0.10 * seam);
      float windshield = smoothstep(2.6, 3.3, vLocal.x * vEnd.x)
        * (1.0 - smoothstep(5.4, 6.1, vLocal.x * vEnd.x))
        * (1.0 - smoothstep(0.33, 0.47, abs(vLocal.z)));
      albedo = mix(albedo, vec3(0.012, 0.022, 0.034), windshield);
    } else {
      albedo = vec3(0.30, 0.31, 0.33);
    }
#else
    albedo = vec3(0.16, 0.17, 0.19);
    if (vFace.y > 0.5) {
      // A curved shoulder and a central HVAC housing with two fan grilles.
      // Fade the inset details before they shrink below a pixel.
      float z = vLocal.z * 2.9;
      float dz = fwidth(z);
      float shoulder = smoothstep(0.93, 1.45, abs(z));
      albedo = vec3(0.32, 0.34, 0.38) * (1.0 - 0.43 * shoulder);
      float unit = strip(vLocal.x, 2.58, dx) * strip(z, 0.98, dz);
      float cover = strip(vLocal.x, 2.38, dx) * strip(z, 0.84, dz);
      float radius = length(vec2(abs(vLocal.x) - 1.24, z));
      float grille = strip(radius, 0.61, max(dx, dz));
      float hub = strip(radius, 0.16, max(dx, dz));
      float clarity = 1.0 - smoothstep(0.34, 1.7, max(dx, dz));
      albedo *= 1.0 - 0.36 * unit;
      albedo = mix(albedo, vec3(0.55, 0.57, 0.59), cover);
      albedo *= 1.0 - clarity * (0.72 * grille - 0.38 * hub);
    }
#endif
  }
  vec3 lighting = uAmbient * (0.5 + 0.5 * max(n.y, 0.0)) + uKeyColor * max(dot(n, uKeyDir), 0.0);
  vec3 color = mix(albedo * lighting, hazeColor(vPos), surfaceFog(dist))
    + emissive * mix(0.15, 1.0, uLights) * lightFog(dist);
  gl_FragColor = vec4(color, 1.0);
#endif
}
`;

/** Lines resampled at a uniform step into one float texture a vertex shader can walk. */
class PathAtlas {
  private readonly samples: number[] = [];

  add(road: number[], inv: number, gradedPaths?: ReadonlyMap<number[], Polyline>): PathSpan | null {
    const { xs, ys, zs, along } = gradedPaths?.get(road) ?? roadPoints(road, inv);
    if (xs.length < 2) return null;
    const length = along[along.length - 1];
    if (!(length > 0) || !Number.isFinite(length)) return null;
    const segments = Math.max(1, Math.round(length / PATH_STEP));
    const start = this.samples.length / 4;
    let cursor = 0;
    for (let s = 0; s <= segments; s++) {
      const target = (s / segments) * length;
      while (cursor < along.length - 2 && along[cursor + 1] < target) cursor++;
      const span = along[cursor + 1] - along[cursor] || 1;
      const k = (target - along[cursor]) / span;
      this.samples.push(
        xs[cursor] + (xs[cursor + 1] - xs[cursor]) * k,
        THREE.MathUtils.lerp(ys[cursor], ys[cursor + 1], k),
        zs[cursor] + (zs[cursor + 1] - zs[cursor]) * k,
        0,
      );
    }

    // Interpolate the tangent through bends. Unwrap angles across ±π so a
    // westbound train never spins around when the track changes direction.
    let heading = 0;
    for (let s = 0; s <= segments; s++) {
      const prev = (start + Math.max(0, s - 1)) * 4;
      const next = (start + Math.min(segments, s + 1)) * 4;
      const dx = this.samples[next] - this.samples[prev];
      const dz = this.samples[next + 2] - this.samples[prev + 2];
      if (dx * dx + dz * dz > 1e-8) {
        const angle = Math.atan2(dz, dx);
        heading = angle + Math.round((heading - angle) / (2 * Math.PI)) * 2 * Math.PI;
      }
      this.samples[(start + s) * 4 + 3] = heading;
    }
    return { start, segments, length };
  }

  appendTiming(distances: Float32Array): void {
    for (const distance of distances) this.samples.push(distance, 0, 0, 0);
  }

  texture(): THREE.DataTexture {
    const rows = Math.max(1, Math.ceil(this.samples.length / 4 / PATH_TEXTURE_WIDTH));
    const texels = new Float32Array(PATH_TEXTURE_WIDTH * rows * 4);
    texels.set(this.samples);
    const texture = new THREE.DataTexture(
      texels,
      PATH_TEXTURE_WIDTH,
      rows,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    texture.needsUpdate = true;
    return texture;
  }
}

class TrainBatch {
  readonly pathAttr: number[] = [];
  readonly carAttr: number[] = [];
  readonly liveryAttr: number[] = [];
  readonly liveries: THREE.Color[] = [];

  add(
    path: PathSpan,
    cycle: number,
    phase: number,
    speed: number,
    cars: number,
    pitch: number,
    livery: THREE.Color,
  ) {
    let liveryIndex = this.liveries.findIndex((color) => color.equals(livery));
    if (liveryIndex < 0) {
      if (this.liveries.length >= 256) {
        throw new RangeError('Train livery palette exceeds the 8-bit index range');
      }
      liveryIndex = this.liveries.length;
      this.liveries.push(livery.clone());
    }
    for (let c = 0; c < cars; c++) {
      this.pathAttr.push(path.start, path.segments, path.length, cycle);
      const end = c === 0 ? 1 : c === cars - 1 ? -1 : 0;
      this.carAttr.push(phase, speed, -(c + 0.5) * pitch, end);
      this.liveryAttr.push(liveryIndex);
    }
  }
}

/** Trains on the running lines: instanced cars, and the light they throw on the track. */
export function buildTrains(
  data: GroundData,
  uniforms: SharedUniforms,
  gradedPaths?: ReadonlyMap<number[], Polyline>,
): THREE.Group {
  const inv = 1 / data.scale;
  const atlas = new PathAtlas();
  const local = new TrainBatch();
  const express = new TrainBatch();
  const livery = new THREE.Color();

  for (const road of data.roads) {
    if (road[0] !== CLASS_RAIL) continue;
    const path = atlas.add(road, inv, gradedPaths);
    if (!path || path.length < MIN_TRAIN_PATH) continue;
    const run = expressRun(road, data.scale);
    if (run) {
      const tokaido = run.line === 'tokaido';
      const cars = tokaido ? 16 : 10;
      const consist = cars * EXPRESS_PITCH;
      const timing = expressTiming(run, path.length, consist);
      atlas.appendTiming(timing.distances);
      livery.setHex(tokaido ? 0x194f99 : 0x008e89);
      // Use wider headways so a second train cannot enter a slowing consist.
      const count = Math.max(1, Math.round(path.length / 5000));
      const offset = Math.random();
      for (let k = 0; k < count; k++) {
        express.add(
          path,
          path.length + consist,
          (k + offset) / count,
          timing.speed,
          cars,
          EXPRESS_PITCH,
          livery,
        );
      }
      continue;
    }
    const trains = Math.max(1, Math.round(path.length / TRAIN_SPACING));
    // Only single-train sections can dwell without a headway simulation.
    const service = trains === 1 && localRun(road, data.scale);
    if (service) {
      const consist = service.cars * CAR_LENGTH;
      const timing = trainTiming(service, path.length, consist, 0.9, 16);
      atlas.appendTiming(timing.distances);
      livery.setHex(service.stripe);
      local.add(
        path,
        -(path.length + consist),
        Math.random(),
        timing.speed,
        service.cars,
        CAR_LENGTH,
        livery,
      );
      continue;
    }
    // One track carries one direction, and one line keeps one livery.
    const direction = Math.random() < 0.5 ? 1 : -1;
    livery.setHex(LIVERIES[Math.floor(Math.random() * LIVERIES.length)]);
    // Share one speed and loop distance so a following train cannot catch
    // the one ahead. Reserve enough space for the longest consist to exit.
    let totalSpeed = 0;
    let longest = 0;
    const departures = Array.from({ length: trains }, (_, k) => {
      const phase = (k + Math.random() * 0.6) / trains;
      totalSpeed += 14 + Math.random() * 8;
      const cars = Math.min(8 + Math.floor(Math.random() * 4) * 2, Math.floor(path.length / 40));
      longest = Math.max(longest, cars);
      return { phase, cars };
    });
    const speed = direction * (totalSpeed / trains);
    const cycle = path.length + longest * CAR_LENGTH;
    for (const { phase, cars } of departures) {
      local.add(path, cycle, phase, speed, cars, CAR_LENGTH, livery);
    }
  }

  const paths = atlas.texture();
  const group = new THREE.Group();
  addTrainMeshes(group, local, paths, uniforms, false);
  addTrainMeshes(group, express, paths, uniforms, true);
  return group;
}

function addTrainMeshes(
  group: THREE.Group,
  batch: TrainBatch,
  paths: THREE.DataTexture,
  uniforms: SharedUniforms,
  express: boolean,
): void {
  const { pathAttr, carAttr, liveryAttr } = batch;
  if (!carAttr.length) return;
  // The body pass uses the original prefix. Append only a few extra strips
  // per leading cab to the glow pass so its beam can follow bends and grades.
  const bodyCount = carAttr.length / 4;
  const beam = new Array<number>(bodyCount).fill(0);
  for (let i = 0; i < bodyCount * 4; i += 4) {
    if (carAttr[i + 3] !== Math.sign(carAttr[i + 1])) continue;
    for (let j = 0; j < BEAM_SEGMENTS; j++) {
      pathAttr.push(pathAttr[i], pathAttr[i + 1], pathAttr[i + 2], pathAttr[i + 3]);
      carAttr.push(carAttr[i], carAttr[i + 1], carAttr[i + 2], carAttr[i + 3]);
      beam.push((j + 0.5) * BEAM_STEP);
    }
  }
  const bodyGeometry = new THREE.InstancedBufferGeometry();
  const glowGeometry = new THREE.InstancedBufferGeometry();
  const visible = createTrainVisibility(
    bodyGeometry,
    glowGeometry,
    paths,
    pathAttr,
    carAttr,
    new Uint8Array(liveryAttr),
    new Uint8Array(beam),
  );

  for (const glow of [true, false]) {
    const template = glow
      ? new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
      : new THREE.BoxGeometry(1, 1, 1, express ? 10 : 1, express ? 2 : 1, express ? 2 : 1);
    const geometry = glow ? glowGeometry : bodyGeometry;
    geometry.setIndex(template.getIndex());
    geometry.setAttribute('position', template.getAttribute('position'));
    geometry.setAttribute('normal', template.getAttribute('normal'));
    const material = new THREE.ShaderMaterial({
      vertexShader: trainVertex,
      fragmentShader: trainFragment,
      uniforms: {
        ...uniforms,
        uPaths: { value: paths },
      },
      defines: {
        ...(glow && { GLOW: '' }),
        ...(express && { SHINKANSEN: '' }),
        ...(!glow && {
          LIVERY_COUNT: batch.liveries.length,
          LIVERY_COLORS: batch.liveries
            .map(({ r, g, b }) => `vec3(${[r, g, b].map(glslFloat).join(', ')})`)
            .join(', '),
        }),
      },
      transparent: glow,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !glow,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.intersectsFrustum = (frustum) => (!glow || uniforms.uLights.value > 0) && visible(frustum);
    if (glow) mesh.renderOrder = 1;
    group.add(mesh);
  }
}
