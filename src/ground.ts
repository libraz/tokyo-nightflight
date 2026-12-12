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
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  GROUND_GLSL,
  HASH_GLSL,
  STREET_GLSL,
} from './shader-chunks.ts';
import { Water } from './water.ts';

interface Mesh2d {
  positions: number[];
  indices: number[];
}

interface GroundData {
  scale: number;
  /** `[class, level, x0, z0, x1, z1, ...]` in units of `1 / scale` metres. */
  roads: number[][];
  platforms: Mesh2d;
  water: Mesh2d;
}

const CLASS_MOTORWAY = 0;
const CLASS_RAIL = 4;
/** Offset of the first coordinate in a road record. */
const HEADER = 2;

/** Lit width in metres per class: kerb to kerb plus pavements, or one track bed. */
const ROAD_WIDTH = [19, 25, 14, 6.5, 4.4, 4.4];
const ROAD_Y = 0.3;

/** Deck height of an elevated motorway on OSM layer `level`. */
function deckHeight(level: number): number {
  return level > 0 ? 6 + 3.5 * level : ROAD_Y;
}

/** Traffic per class: metres between vehicles in one direction, and cruise speed in m/s. */
const TRAFFIC = [
  { gap: 24, speed: 14, lanes: [1.65, 4.95] },
  { gap: 30, speed: 7, lanes: [1.65, 4.95] },
  { gap: 70, speed: 5, lanes: [1.65] },
];
const PATH_STEP = 12;
const TRAFFIC_PATH_STEP = 3.5;
const PATH_TEXTURE_WIDTH = 2048;
const GROUND_RADIUS = 70000;
/** Roads are grouped into square chunks of this side so those out of view are culled. */
const ROAD_CHUNK = 2500;

const CAR_LENGTH = 20;
/** Metres of running track per train. */
const TRAIN_SPACING = 2600;
const MIN_TRAIN_PATH = 500;
const PLATFORM_Y = 1.3;
/** Livery stripe colours of the lines that cross the area. */
const LIVERIES = [0x86c440, 0x00a7e3, 0xf15a22, 0xffd400, 0x00b48d, 0xe0e0e0];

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

const groundFragment = /* glsl */ `
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${GROUND_GLSL}
${STREET_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  vec2 p = vPos.xz;
  // Built-up land seen from far off: grey with a green cast where it thins out.
  vec3 albedo = mix(vec3(0.20, 0.23, 0.17), vec3(0.34, 0.34, 0.33), fbm(p / 2600.0 + 4.0))
    * (0.8 + 0.4 * fbm(p / 45.0));
  vec3 color = albedo * (uAmbient + uKeyColor * max(uKeyDir.y, 0.0));
  if (uLights > 0.0) {
    vec3 lamp = streetLampColor(p);
    vec3 street = streetLightMap(p);
    vec3 local = districtLight(street);
    color += albedo * (lamp * street.r * 0.052
      + local * (0.035 + 0.24 * street.r)) * uLights;
    // The road mask carries the real street layout beyond the detailed building
    // range. Let its lamps resolve as soft city highlights at aerial distances,
    // fading across the edge of the mapped area into the wider light field.
    float mappedEdge = min(min(p.x - uDetailBounds.x, p.y - uDetailBounds.y),
      min(uDetailBounds.z - p.x, uDetailBounds.w - p.y));
    float mappedFade = smoothstep(-700.0, 700.0, mappedEdge);
    float distantRoads = smoothstep(2500.0, 6000.0, dist) * mappedFade * street.r;
    color += (lamp * 0.027 + local * 0.052) * distantRoads * uLights;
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
    color += warmBounce * (0.36 + 0.52 * valueNoise(p / 9.0)) * uLights;
  }
  gl_FragColor = vec4(
    mix(color, hazeColor(vPos), surfaceFog(dist)) + outskirtLamps(p) * lightFog(dist), 1.0);
}
`;

const roadVertex = /* glsl */ `
attribute vec4 aRoad;
varying vec4 vRoad;
varying vec3 vPos;
void main() {
  vRoad = aRoad;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const roadFragment = /* glsl */ `
varying vec4 vRoad;
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${STREET_GLSL}

const float RAIL_HALF_WIDTH = ${(ROAD_WIDTH[CLASS_RAIL] / 2).toFixed(2)};

// Dark ballast, timber sleepers and two narrow rails that catch a cool glint.
vec3 track(float along, float side) {
  float x = side * RAIL_HALF_WIDTH;
  float footprint = max(fwidth(along), 0.02);
  float rail = 1.0 - smoothstep(0.09, 0.09 + fwidth(x), abs(abs(x) - 0.72));
  rail = mix(rail, 0.13, smoothstep(0.35, 1.0, fwidth(x) * 2.0));
  float bed = 1.0 - smoothstep(0.72, 1.0, abs(side));

  // Timber cross-ties remain dark, with a subdued repeating rhythm under the steel.
  float sleeperDistance = abs(mod(along + 0.31, 0.62) - 0.31);
  float sleeper = 1.0 - smoothstep(0.13, 0.13 + footprint * 0.5, sleeperDistance);
  sleeper = mix(sleeper, 0.32, smoothstep(0.22, 0.8, footprint));
  float sleeperBed = (1.0 - smoothstep(0.62, 0.78, abs(side))) * sleeper;
  vec3 color = vec3(0.004, 0.006, 0.009) * bed
    + vec3(0.020, 0.018, 0.015) * sleeperBed
    + vec3(0.075, 0.087, 0.10) * rail;

  // Signals are sparse along the right-of-way, mostly red, with occasional green.
  float slot = floor(along / 230.0);
  float pick = hash11(slot * 7.3 + floor(vPos.x / 900.0));
  float dAlong = mod(along + 115.0, 230.0) - 115.0;
  float dSide = x - 1.9;
  float lamp = exp(-(dAlong * dAlong + dSide * dSide) / 0.34) * step(0.73, pick);
  vec3 signal = pick > 0.94 ? vec3(0.035, 0.30, 0.10) : vec3(0.5, 0.025, 0.009);
  return color + signal * lamp * 0.95;
}

void main() {
  float along = vRoad.x;
  float side = vRoad.y;
  float cls = vRoad.z;
  float dist = distance(vPos, cameraPosition);

  if (cls > 3.5) {
    gl_FragColor = vec4(track(along, side) * lightFog(dist) * uLights, 1.0);
    return;
  }

  float isMotorway = 1.0 - step(0.5, cls);
  float isMajor = step(0.5, cls) * (1.0 - step(1.5, cls));
  float isMid = step(1.5, cls) * (1.0 - step(2.5, cls));
  float isMinor = step(2.5, cls);
  float wide = isMotorway + isMajor;

  // Negative half-width marks a separate one-way carriageway.
  float halfWidth = abs(vRoad.w);
  float x = side * halfWidth;
  float spacing = isMotorway * 38.0 + isMajor * 32.0 + isMid * 36.0 + isMinor * 44.0;
  // Roads stay mostly dark. The fixture pools provide the light visible from the air.
  float base = isMotorway * 0.062 + isMajor * 0.050 + isMid * 0.030 + isMinor * 0.009;
  float power = isMotorway * 0.37 + isMajor * 0.29 + isMid * 0.21 + isMinor * 0.12;
  float district = hash21(floor(vPos.xz / 720.0) + 17.3);
  vec3 neighborhood = mix(vec3(1.0, 0.60, 0.34), vec3(0.78, 0.87, 1.0), smoothstep(0.30, 0.76, district));
  vec3 lamp = SODIUM * isMotorway
    + vec3(0.78, 0.85, 1.0) * isMajor
    + streetLampColor(vPos.xz) * isMid
    + neighborhood * isMinor;

  // Lamps stand on both kerbs of a wide road, staggered, and along one kerb otherwise.
  float slot = along / spacing;
  float fixtureIndex = floor(slot);
  float fixtureRandom = hash21(vec2(fixtureIndex, floor(vPos.x / 700.0) + floor(vPos.z / 900.0) * 13.0));
  float litChance = isMotorway * 0.82 + isMajor * 0.78 + isMid * 0.63 + isMinor * 0.38;
  float fixtureOn = step(1.0 - litChance, fixtureRandom);
  float fixturePower = 0.55 + 0.8 * hash11(fixtureRandom * 91.7 + 0.31);
  float lampSide = mix(0.8, (mod(fixtureIndex, 2.0) * 2.0 - 1.0) * 0.86, wide);
  if (vRoad.w < 0.0) lampSide = 0.84;
  float dAlong = (fract(slot) - 0.5) * spacing;
  float dSide = (side - lampSide) * halfWidth;
  // The pool runs along the road and falls off across the carriageway.
  float pool = exp(-dAlong * dAlong / (68.0 + 52.0 * wide) - dSide * dSide / (15.0 + 14.0 * wide));
  float head = exp(-dAlong * dAlong / 0.55 - dSide * dSide / 0.28) * 2.8;
  float alias = smoothstep(0.45, 1.15, fwidth(slot));
  float average = litChance * mix(0.09, 0.15, wide + 0.5 * isMid);
  float lamps = mix(fixtureOn * fixturePower * (pool * 0.72 + head), average, alias);
  float outputGain = 0.70 + 0.48 * valueNoise(vPos.xz / 145.0 + 9.1);

  // The lower loop reflects amber fixtures from the nearby quay. Keep the
  // tint on the road surface and let the individual lamp pools set its rhythm.
  vec2 loopLocal = (vPos.xz - vec2(390.0, 3850.0)) / vec2(150.0, 145.0);
  float loopMetres = (length(loopLocal) - 1.0) * 147.5;
  float loopRoad = exp(-0.5 * loopMetres * loopMetres / (31.0 * 31.0));
  lamp = mix(lamp, vec3(1.0, 0.47, 0.19), loopRoad * 0.68);
  power += loopRoad * 0.055;

  // Paint: a centre line, and dashed lane lines on the wider roads.
  float fwx = fwidth(x);
  float centre = 1.0 - smoothstep(0.10, 0.10 + fwx, abs(x));
  float laneX = abs(fract(x / 3.3 + 0.5) - 0.5) * 3.3;
  float lanes = (1.0 - smoothstep(0.08, 0.08 + fwx, laneX)) * step(0.55, fract(along / 11.0))
    * (1.0 - isMinor) * step(abs(x), halfWidth * 0.72);
  if (vRoad.w < 0.0) {
    centre = 0.0;
    lanes *= isMotorway * (1.0 - step(1.65, abs(x)));
  }
  float paint = max(centre * (1.0 - isMinor), lanes) * (1.0 - smoothstep(0.15, 0.6, fwx));

  // The carriageway, with pavements a little brighter under the lamps.
  float edge = 1.0 - smoothstep(0.82, 1.0, abs(side));
  float pavement = smoothstep(0.70, 0.78, abs(side)) * (1.0 - isMotorway);
  // Worn asphalt: patches and tyre tracks keep the surface from reading as a flat band.
  float wear = 0.72 + 0.56 * valueNoise(vec2(along / 9.0, x / 2.2) + floor(vPos.xz / 500.0));
  // Cool white luminaires follow the raised bridge deck across the bay.
  vec2 bridgeOffset = vPos.xz - vec2(1009.0, 3930.0);
  float bridgeSpan = dot(bridgeOffset, vec2(0.9325, 0.3612));
  float bridgeAcross = dot(bridgeOffset, vec2(-0.3612, 0.9325));
  float bridgeDeck = (1.0 - smoothstep(12.0, 17.0, abs(bridgeAcross)))
    * (1.0 - smoothstep(400.0, 470.0, abs(bridgeSpan)))
    * smoothstep(38.0, 45.0, vPos.y);
  lamp = mix(lamp, vec3(0.72, 0.81, 1.0), max(bridgeDeck, isMotorway * smoothstep(39.0, 54.0, vPos.y)));
  float kerb = smoothstep(0.88, 0.98, abs(side));
  float surface = (0.66 * wear + 0.22 * pavement + 0.52 * paint + 0.1 * kerb) * edge;

  // Overlapping beams, with no gaps in the road lighting on the bridge.
  float approach = max(bridgeDeck, loopRoad) * (vRoad.w < 0.0 ? 1.0 : 0.0);
  float beam = exp(-dAlong*dAlong/164.0 - dSide*dSide/85.0);
  lamps = mix(lamps, 0.14 + (0.39 + 0.21*fixturePower)*beam, approach);
  vec3 color = lamp * power * outputGain * (base + lamps) * surface;
  gl_FragColor = vec4(color * lightFog(dist) * uLights, 1.0);
}
`;

const platformFragment = /* glsl */ `
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  // Fluorescent fittings under the canopy, seen as rows of points from above.
  vec2 cell = floor(vPos.xz / 7.0);
  vec2 local = fract(vPos.xz / 7.0);
  float rnd = hash21(cell + 43.7);
  float angle = rnd * 6.2831853;
  vec2 axis = vec2(cos(angle), sin(angle));
  vec2 offset = vec2(0.5 + 0.26 * (hash21(cell + 2.1) - 0.5),
                     0.5 + 0.26 * (hash21(cell + 8.3) - 0.5));
  vec2 delta = (local - offset) * 7.0;
  float along = dot(delta, axis);
  float across = dot(delta, vec2(-axis.y, axis.x));
  float fw = max(fwidth(vPos.x), fwidth(vPos.z));
  float tube = exp(-along * along / 2.4 - across * across / 0.11);
  float density = step(0.28, rnd) * 0.75;
  float ambient = 0.12 + 0.08 * valueNoise(vPos.xz / 18.0);
  float light = ambient + tube * density * 1.65;
  light = mix(light, 0.21, smoothstep(2.0, 9.0, fw));
  vec3 lamp = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.72, 0.42), step(0.68, rnd));
  gl_FragColor = vec4(lamp * light * lightFog(dist) * uLights, 1.0);
}
`;

const PATH_GLSL = /* glsl */ `
uniform sampler2D uPaths;
// Path sample i as (x, deck height, z).
vec3 pathPoint(float index) {
  int i = int(index + 0.5);
  return texelFetch(uPaths, ivec2(i % ${PATH_TEXTURE_WIDTH}, i / ${PATH_TEXTURE_WIDTH}), 0).xyz;
}
`;

const trafficVertex = /* glsl */ `
attribute vec4 aPath;
attribute vec2 aRand;
uniform float uTime;
uniform float uPixelScale;
varying vec3 vColor;
${ATMOSPHERE_GLSL}
${PATH_GLSL}

void main() {
  float segments = aPath.y;
  float distanceAlong = fract(aRand.x + uTime * aRand.y / aPath.z) * aPath.z;
  float travelled = distanceAlong / aPath.z * segments;
  float i0 = min(floor(travelled), segments - 1.0);
  vec3 p0 = pathPoint(aPath.x + i0);
  vec3 p1 = pathPoint(aPath.x + i0 + 1.0);
  vec2 heading = normalize(p1.xz - p0.xz + 1e-4);
  vec3 centre = mix(p0, p1, travelled - i0);
  vec3 world = centre + vec3(0.0, 0.9, 0.0);

  vec3 toCamera = cameraPosition - world;
  float dist = length(toCamera);
  float facing = dot(vec3(heading.x, 0.0, heading.y), toCamera / dist);
  vec3 head = vec3(0.78, 0.88, 1.0) * 2.0;
  vec3 tail = vec3(1.0, 0.025, 0.008) * 1.7;
  float px = uPixelScale * 2.0 / dist;
  float shrink = clamp(px / 1.3, 0.0, 1.0);
  float fade = shrink * shrink;
  float endpointFade = smoothstep(0.0, 14.0, min(distanceAlong, aPath.z - distanceAlong));
  // By day a car is a speck of paint in the sun rather than a pair of lamps.
  vec3 paint = mix(vec3(0.01), vec3(0.12), aRand.x) * (uAmbient + uKeyColor);
  vec3 lamps = mix(tail, head, smoothstep(-0.15, 0.15, facing));
  vColor = mix(paint, lamps, uLights) * fade * endpointFade * lightFog(dist);
  gl_PointSize = clamp(px, 1.15, 5.5);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const trafficFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(1.0, 1.35);
  float d = length(p);
  float a = 1.0 - smoothstep(0.34, 0.5, d);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/**
 * One instance is one car; its box is bent along the track by placing every vertex at
 * its own distance along the path. With `GLOW` the same instances draw the light the
 * windows throw on the track bed instead.
 */
const trainVertex = /* glsl */ `
attribute vec3 aPath;
attribute vec4 aCar;
attribute vec3 aLivery;
uniform float uTime;
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec3 vLivery;
varying vec2 vEnd;
${PATH_GLSL}

const float BODY_LENGTH = ${(CAR_LENGTH - 0.6).toFixed(1)};
const float BODY_WIDTH = 2.9;
const float BODY_HEIGHT = 3.0;
const float FLOOR_HEIGHT = 1.1;

void main() {
  float pathLength = aPath.z;
  float front = fract(aCar.x + uTime * aCar.y / pathLength) * pathLength;
  float centre = front + aCar.z;
  float s = clamp(centre + position.x * BODY_LENGTH, 0.0, pathLength);
  float f = s / pathLength * aPath.y;
  float i0 = min(floor(f), aPath.y - 1.0);
  vec3 p0 = pathPoint(aPath.x + i0);
  vec3 p1 = pathPoint(aPath.x + i0 + 1.0);
  vec2 heading = normalize(p1.xz - p0.xz + 1e-4);
  vec3 along = vec3(heading.x, 0.0, heading.y);
  vec3 across = vec3(-heading.y, 0.0, heading.x);
  vec3 world = mix(p0, p1, f - i0);
#ifdef GLOW
  world += across * position.z * 9.0;
  world.y += 0.45;
#else
  world += across * position.z * BODY_WIDTH;
  world.y += FLOOR_HEIGHT + (position.y + 0.5) * BODY_HEIGHT;
#endif
  vPos = world;
  vLocal = vec3(position.x * BODY_LENGTH, (position.y + 0.5) * BODY_HEIGHT, position.z);
  vFace = normal;
  vNormal = along * normal.x + vec3(0.0, normal.y, 0.0) + across * normal.z;
  vLivery = aLivery;
  // Which end of the train this car is (-1, 0, 1), and which way the train runs.
  vEnd = vec2(aCar.w, sign(aCar.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  // A car that would hang off the end of its path is dropped.
  if (centre < BODY_LENGTH * 0.5 || centre > pathLength - BODY_LENGTH * 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
}
`;

const trainFragment = /* glsl */ `
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec3 vLivery;
varying vec2 vEnd;
${ATMOSPHERE_GLSL}

const vec3 CABIN = vec3(1.0, 0.95, 0.84);

void main() {
  float dist = distance(vPos, cameraPosition);
#ifdef GLOW
  float across = 1.0 - smoothstep(0.12, 0.5, abs(vLocal.z));
  float ends = 1.0 - smoothstep(8.0, 9.7, abs(vLocal.x));
  gl_FragColor = vec4(CABIN * 0.10 * across * ends * lightFog(dist) * uLights, 1.0);
#else
  vec3 n = normalize(vNormal);
  vec3 albedo = vec3(0.50, 0.52, 0.54);
  vec3 emissive = vec3(0.0);
  if (abs(vFace.z) > 0.5) {
    // Side: a livery stripe under a row of windows, broken by doors and pillars.
    float stripe = step(0.95, vLocal.y) * step(vLocal.y, 1.2);
    albedo = mix(albedo, vLivery, stripe);
    float fw = fwidth(vLocal.x);
    float bay = fract(vLocal.x / 2.4);
    float pane = smoothstep(0.10, 0.10 + fw, bay) * (1.0 - smoothstep(0.90 - fw, 0.90, bay));
    pane = mix(pane, 0.8, smoothstep(0.4, 1.2, fw));
    float band = step(1.35, vLocal.y) * step(vLocal.y, 2.35);
    albedo = mix(albedo, vec3(0.04), band * pane);
    emissive = CABIN * 1.25 * band * pane;
  } else if (abs(vFace.x) > 0.5) {
    // End of a car: lamps on the two ends of the train, white ahead and red behind.
    float outer = step(0.5, vFace.x * vEnd.x);
    float lampRow = step(0.55, vLocal.y) * step(vLocal.y, 0.95) * step(0.22, abs(vLocal.z));
    vec3 lamp = vFace.x * vEnd.y > 0.0 ? vec3(1.0, 0.95, 0.85) * 6.0 : vec3(1.0, 0.05, 0.03) * 3.0;
    emissive = lamp * lampRow * outer;
  } else {
    albedo = vec3(0.30, 0.31, 0.33);
  }
  vec3 lighting = uAmbient * (0.5 + 0.5 * max(n.y, 0.0)) + uKeyColor * max(dot(n, uKeyDir), 0.0);
  vec3 color = mix(albedo * lighting, hazeColor(vPos), surfaceFog(dist))
    + emissive * mix(0.15, 1.0, uLights) * lightFog(dist);
  gl_FragColor = vec4(color, 1.0);
#endif
}
`;

interface Polyline {
  xs: number[];
  zs: number[];
  /** Distance from the first point, in metres. */
  along: number[];
  ys: number[];
  /** Travel direction when a divided carriageway has its own record. */
  direction?: number;
}

/** Points of a road record in metres, without repeats. */
function roadPoints(road: number[], inv: number): Polyline {
  const xs: number[] = [];
  const zs: number[] = [];
  const along: number[] = [];
  for (let i = HEADER; i + 1 < road.length; i += 2) {
    const x = road[i] * inv;
    const z = road[i + 1] * inv;
    const n = xs.length;
    if (n > 0 && x === xs[n - 1] && z === zs[n - 1]) continue;
    along.push(n === 0 ? 0 : along[n - 1] + Math.hypot(x - xs[n - 1], z - zs[n - 1]));
    xs.push(x);
    zs.push(z);
  }
  const y = deckHeight(road[1]);
  const path: Polyline = { xs, ys: xs.map(() => y), zs, along };
  fitRainbowBridge(path, road[0], y);
  return path;
}

// Approximate PLATEAU deck heights by distance along each approach, in metres.
// A single X/Z height field cannot represent the Shibaura loop crossing itself.
// Heights sampled on the PLATEAU pavement, not the higher rail parapet.
const LOOP_PROFILE = [
  [0, 46],
  [110, 40.5],
  [275, 34.5],
  [490, 28],
  [700, 21.4],
  [910, 15.4],
  [1110, 11],
  [1340, 5],
];
// Yurikamome runs between the two ramps on a separate elevated structure.
const RAIL_PROFILE = [
  [0, 46],
  [110, 43],
  [275, 38],
  [490, 32],
  [700, 28],
  [930, 26],
  [1120, 23],
  [1400, 12],
];
const EXPRESS_PROFILE = [
  [0, 54.5],
  [85, 52.4],
  [230, 47],
  [520, 34],
];
// Distance along the suspended span from its centre, and upper road altitude.
// The source polylines skip the crest entirely, hiding cars inside the mesh.
const DECK_PROFILE = [
  [-350, 54.6],
  [-300, 56.3],
  [-250, 58.7],
  [-150, 62.6],
  [-75, 64.7],
  [0, 65.8],
  [75, 65.4],
  [150, 63.7],
  [225, 60.8],
  [300, 58],
  [350, 56.1],
];
function approachHeight(profile: number[][], distance: number, end: number, base: number): number {
  let [start, height] = profile[0];
  for (let i = 1; i < profile.length; i++) {
    const [next, y] = profile[i];
    if (distance <= next) return THREE.MathUtils.mapLinear(distance, start, next, height, y);
    start = next;
    height = y;
  }
  return THREE.MathUtils.lerp(height, base, Math.min(1, (distance - start) / (end - start)));
}

const ODAIBA_JOINS = [
  [1745.5, 4068, 38.7],
  [1723.5, 4109, 40.5],
];

function fitRainbowBridge(path: Polyline, cls: number, base: number): void {
  const { xs, zs, along, ys } = path;
  // The six through routes all have a long straight segment between anchorages.
  const i = xs.findIndex(
    (x, j) =>
      j > 0 &&
      Math.abs(x - xs[j - 1]) > 550 &&
      Math.abs(x - 1010) < 450 &&
      Math.abs(zs[j] - 3540 - 0.387 * x) < 25 &&
      Math.abs(zs[j - 1] - 3540 - 0.387 * xs[j - 1]) < 25,
  );
  if (i < 0) {
    // The Odaiba descent continues across an OSM layer boundary. Match
    // both carriageways at the shared vertices before easing back to grade.
    if (cls === CLASS_MOTORWAY && xs.length > 1) {
      for (const end of [0, xs.length - 1]) {
        const join = ODAIBA_JOINS.find(([x, z]) => Math.hypot(xs[end] - x, zs[end] - z) < 1);
        if (!join) continue;
        for (let j = 0; j < xs.length; j++) {
          const distance = Math.abs(along[j] - along[end]);
          ys[j] = THREE.MathUtils.lerp(join[2], base, Math.min(distance / 490, 1));
        }
      }
    }
    return;
  }
  const east = xs[i] > xs[i - 1] ? i : i - 1;
  const west = east === i ? i - 1 : i;
  const sign = east - west;
  const express = cls === CLASS_MOTORWAY;
  // The northern carriageway carries eastbound traffic. Rail directions are unchanged.
  const north = zs[east] < 3540 + 0.387 * xs[east];
  if (cls < CLASS_RAIL) path.direction = north ? sign : -sign;
  const westStart = along[west] + (sign * (645 - xs[west])) / 0.9325;
  const eastStart = along[east] + (sign * (1375 - xs[east])) / 0.9325;
  const eastEnd = sign > 0 ? xs.length - 1 : 0;
  const join = ODAIBA_JOINS.find(([x, z]) => Math.hypot(xs[eastEnd] - x, zs[eastEnd] - z) < 1);
  const grade = express && join ? (54.5 - join[2]) / Math.abs(along[eastEnd] - eastStart) : 0.039;
  // Interpolate the original plan coordinates and chainage at each new profile point.
  const cuts = express ? DECK_PROFILE.map(([span]) => 1009 + span * 0.9325) : [645];
  for (const x of sign > 0 ? cuts.reverse() : cuts) {
    const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
    if (t <= 0 || t >= 1) continue;
    zs.splice(i, 0, THREE.MathUtils.lerp(zs[i - 1], zs[i], t));
    xs.splice(i, 0, x);
    along.splice(i, 0, THREE.MathUtils.lerp(along[i - 1], along[i], t));
    ys.splice(i, 0, base);
  }
  for (let j = 0; j < xs.length; j++) {
    const toWest = (westStart - along[j]) * sign;
    const toEast = (along[j] - eastStart) * sign;
    if (cls >= CLASS_RAIL) {
      ys[j] =
        toWest > 0
          ? approachHeight(RAIL_PROFILE, toWest, 1690, base)
          : THREE.MathUtils.lerp(46, base, THREE.MathUtils.clamp(toEast / 880, 0, 1));
    } else if (toWest > 0) {
      // Outer lane travels farther round the same turn before reaching the quay.
      const run = north ? toWest * 0.93 : toWest;
      ys[j] = express
        ? approachHeight(EXPRESS_PROFILE, toWest, 710, base)
        : approachHeight(LOOP_PROFILE, run, 1590, base);
    } else if (toEast > 0) {
      const deck = express ? 54.5 : 45;
      ys[j] = Math.max(base, deck - toEast * grade);
    } else {
      const span = (xs[j] - 1009) / 0.9325;
      ys[j] = express
        ? approachHeight(DECK_PROFILE, Math.max(-350, span), 395, 54.5)
        : 46 + 3.5 * (1 - Math.abs(span) / 400);
    }
  }
}

/** Shared road-edge/lane offset at a polyline join. Tight bends use a bounded miter. */
function miterOffset(
  path: Polyline,
  index: number,
  distance: number,
  target: THREE.Vector2,
  miterLimit = 2,
): THREE.Vector2 {
  const { xs, zs } = path;
  const n = xs.length;
  const a = Math.max(index - 1, 0);
  const b = Math.min(index + 1, n - 1);
  const inLength = Math.hypot(xs[index] - xs[a], zs[index] - zs[a]) || 1;
  const outLength = Math.hypot(xs[b] - xs[index], zs[b] - zs[index]) || 1;
  const outX = (xs[b] - xs[index]) / outLength;
  const outZ = (zs[b] - zs[index]) / outLength;
  const inX = index > 0 ? (xs[index] - xs[a]) / inLength : outX;
  const inZ = index > 0 ? (zs[index] - zs[a]) / inLength : outZ;
  let tx = index < n - 1 ? inX + outX : inX;
  let tz = index < n - 1 ? inZ + outZ : inZ;
  const tangentLength = Math.hypot(tx, tz);
  if (tangentLength < 1e-3) {
    tx = inX;
    tz = inZ;
  } else {
    tx /= tangentLength;
    tz /= tangentLength;
  }
  const stretch = distance / Math.max(tx * inX + tz * inZ, 1 / miterLimit);
  return target.set(-tz * stretch, tx * stretch);
}

function lanePoint(
  path: Polyline,
  index: number,
  distance: number,
  target: THREE.Vector3,
  normal = new THREE.Vector2(),
): THREE.Vector3 {
  miterOffset(path, index, distance, normal, 1.5);
  return target.set(path.xs[index] + normal.x, path.ys[index], path.zs[index] + normal.y);
}

/** Streetlights follow the same chainage, kerb and elevation as the pavement pools. */
function bridgeFixtures(paths: Polyline[], uniforms: SharedUniforms): THREE.Group {
  const posts: number[] = [];
  const bulbs: number[] = [];
  const colors: number[] = [];
  function fixture(x: number, y: number, z: number, height: number, warm: boolean) {
    posts.push(x, y, z, x, y + height, z);
    bulbs.push(x, y + height, z);
    if (warm) colors.push(1.4, 0.73, 0.29);
    else colors.push(1.1, 1.22, 1.48);
  }
  for (const path of paths) {
    const { ys, along, direction } = path;
    if (!direction) continue;
    const upper = Math.max(...ys) > 55;
    const spacing = upper ? 38 : 36;
    const offset = -direction * (upper ? 4.5 : 3.2);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const normal = new THREE.Vector2();
    let i = 1;
    for (let s = spacing / 2; s < along[along.length - 1]; s += spacing) {
      while (along[i] < s) i++;
      lanePoint(path, i - 1, offset, a, normal);
      lanePoint(path, i, offset, b, normal);
      a.lerp(b, (s - along[i - 1]) / (along[i] - along[i - 1]));
      if (a.z < 3610 || a.x > (upper ? 1640 : 550)) continue;
      fixture(a.x, a.y, a.z, upper ? 7 : 5.5, !upper);
    }
  }
  for (const [x, z] of [
    [475, 3710],
    [568, 3760],
    [693, 3850],
    [750, 3880],
  ])
    fixture(x, 0, z, 11, true);
  const group = new THREE.Group();
  const poles = new THREE.BufferGeometry();
  poles.setAttribute('position', new THREE.Float32BufferAttribute(posts, 3));
  group.add(
    new THREE.LineSegments(
      poles,
      new THREE.LineBasicMaterial({
        color: 0x758092,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    ),
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
  const lights = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
      ${ATMOSPHERE_GLSL}
      attribute vec3 tint;
      uniform float uPixelScale;
      varying vec3 vLamp;
      void main(){
        vec4 mv = viewMatrix * vec4(position,1.0);
        float dist = length(mv.xyz);
        float size = uPixelScale * 2.8 / dist;
        vLamp = tint * uLights * lightFog(dist) * min(1.0,size*size*0.34);
        gl_PointSize = clamp(size, 2.8, 6.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
      fragmentShader: /* glsl */ `
      varying vec3 vLamp;
      void main(){
        vec2 d = gl_PointCoord - 0.5;
        gl_FragColor = vec4(vLamp * exp(-dot(d,d)*19.0), 1.0);
      }
    `,
    }),
  );
  lights.renderOrder = 2;
  group.add(lights);
  return group;
}

function buildRoadChunk(
  roads: number[][],
  inv: number,
  material: THREE.Material,
  bridgePaths?: Polyline[],
): THREE.Mesh {
  const paths = roads.map((road) => roadPoints(road, inv));
  const pointCount = paths.reduce((count, path) => count + path.xs.length, 0);

  const positions = new Float32Array(pointCount * 2 * 3);
  const attrs = new Float32Array(pointCount * 2 * 4);
  const indices = new Uint32Array(pointCount * 6);
  let v = 0;
  let t = 0;

  for (const [index, path] of paths.entries()) {
    const cls = roads[index][0];
    if (path.direction) bridgePaths?.push(path);
    const half = path.direction ? (cls === CLASS_MOTORWAY ? 5.2 : 4) : ROAD_WIDTH[cls] / 2;
    const { xs, ys, zs, along } = path;
    const n = xs.length;
    if (n < 2) continue;
    const offset = new THREE.Vector2();
    for (let i = 0; i < n; i++) {
      miterOffset(path, i, half, offset);
      positions.set(
        [xs[i] - offset.x, ys[i], zs[i] - offset.y, xs[i] + offset.x, ys[i], zs[i] + offset.y],
        v * 3,
      );
      const width = path.direction ? -half : half;
      attrs.set([along[i], -1, cls, width, along[i], 1, cls, width], v * 4);
      if (i > 0) {
        indices.set([v - 2, v, v - 1, v - 1, v, v + 1], t);
        t += 6;
      }
      v += 2;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, v * 3), 3));
  geometry.setAttribute('aRoad', new THREE.BufferAttribute(attrs.subarray(0, v * 4), 4));
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, t), 1));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  return mesh;
}

/** Road and track ribbons, one mesh per chunk of the map; a line belongs to the chunk it starts in. */
function buildRoads(data: GroundData, uniforms: SharedUniforms): THREE.Group {
  const inv = 1 / data.scale;
  const material = new THREE.ShaderMaterial({
    vertexShader: roadVertex,
    fragmentShader: roadFragment,
    uniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const chunks = new Map<string, number[][]>();
  for (const road of data.roads) {
    const key = `${Math.floor((road[HEADER] * inv) / ROAD_CHUNK)},${Math.floor((road[HEADER + 1] * inv) / ROAD_CHUNK)}`;
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = [];
      chunks.set(key, chunk);
    }
    chunk.push(road);
  }
  // An elevated deck hides what runs beneath it: an unlit copy goes down first.
  const deck = new THREE.MeshBasicMaterial({
    color: 0x000000,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  });
  const group = new THREE.Group();
  const bridgePaths: Polyline[] = [];
  for (const roads of chunks.values()) {
    group.add(buildRoadChunk(roads, inv, material, bridgePaths));
    const elevated = roads.filter((road) => road[1] > 0);
    if (elevated.length === 0) continue;
    const under = buildRoadChunk(elevated, inv, deck);
    under.renderOrder = 0.5;
    group.add(under);
  }
  group.add(bridgeFixtures(bridgePaths, uniforms));
  return group;
}

function buildPlatforms(data: GroundData, uniforms: SharedUniforms): THREE.Mesh {
  const inv = 1 / data.scale;
  const source = data.platforms.positions;
  const positions = new Float32Array((source.length / 2) * 3);
  for (let i = 0; i < source.length / 2; i++) {
    positions.set([source[i * 2] * inv, PLATFORM_Y, source[i * 2 + 1] * inv], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(data.platforms.indices);
  const material = new THREE.ShaderMaterial({
    vertexShader: flatVertex,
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

interface PathSpan {
  /** Index of the first sample in the atlas. */
  start: number;
  segments: number;
  /** Length in metres. */
  length: number;
}

/** Lines resampled at a uniform step into one float texture a vertex shader can walk. */
class PathAtlas {
  private readonly samples: number[] = [];

  add(road: number[], inv: number): PathSpan | null {
    const { xs, ys, zs, along } = roadPoints(road, inv);
    if (xs.length < 2) return null;
    const length = along[along.length - 1];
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
    return { start, segments, length };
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

/** Higher-resolution offset lane paths used by the moving cars. */
class TrafficPathAtlas {
  private samples = new Float32Array(16384);
  private used = 0;

  add(path: Polyline, laneOffset: number, reverse: boolean): PathSpan | null {
    const n = path.xs.length;
    if (n < 2) return null;

    const previous = new THREE.Vector3();
    const current = new THREE.Vector3();
    const interpolated = new THREE.Vector3();
    const normal = new THREE.Vector2();
    const first = reverse ? n - 1 : 0;
    const stride = reverse ? -1 : 1;
    lanePoint(path, first, laneOffset, previous, normal);
    let totalLength = 0;
    for (let i = first + stride; i >= 0 && i < n; i += stride) {
      lanePoint(path, i, laneOffset, current, normal);
      const laneX = current.x - previous.x;
      const laneZ = current.z - previous.z;
      const centreX = path.xs[i] - path.xs[i - stride];
      const centreZ = path.zs[i] - path.zs[i - stride];
      const centreLengthSq = centreX * centreX + centreZ * centreZ;
      const laneLength = Math.hypot(laneX, laneZ);
      if (
        centreLengthSq > 1e-4 &&
        (laneX * centreX + laneZ * centreZ <= centreLengthSq * 0.08 ||
          laneLength < Math.sqrt(centreLengthSq) * 0.2)
      ) {
        return null;
      }
      totalLength += previous.distanceTo(current);
      previous.copy(current);
    }
    if (totalLength < 60) return null;

    const segments = Math.max(1, Math.ceil(totalLength / TRAFFIC_PATH_STEP));
    this.reserve((segments + 1) * 4);
    const start = this.used / 4;
    const spacing = totalLength / segments;
    lanePoint(path, first, laneOffset, previous, normal);
    this.push(previous);
    let distance = 0;
    let sample = 1;
    for (let i = first + stride; i >= 0 && i < n; i += stride) {
      lanePoint(path, i, laneOffset, current, normal);
      const length = current.distanceTo(previous);
      const edge = distance + length;
      while (sample < segments && sample * spacing <= edge + 1e-5) {
        const t = length > 0 ? (sample * spacing - distance) / length : 0;
        this.push(interpolated.copy(previous).lerp(current, t));
        sample++;
      }
      distance = edge;
      previous.copy(current);
    }
    this.push(previous);
    return { start, segments, length: totalLength };
  }

  texture(): THREE.DataTexture {
    const samples = this.used / 4;
    const rows = Math.max(1, Math.ceil(samples / PATH_TEXTURE_WIDTH));
    const texels = new Float32Array(PATH_TEXTURE_WIDTH * rows * 4);
    texels.set(this.samples.subarray(0, this.used));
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

  private push(point: THREE.Vector3): void {
    this.samples[this.used++] = point.x;
    this.samples[this.used++] = point.y;
    this.samples[this.used++] = point.z;
    this.samples[this.used++] = 0;
  }

  private reserve(additional: number): void {
    const required = this.used + additional;
    if (required <= this.samples.length) return;
    let capacity = this.samples.length;
    while (capacity < required) capacity *= 2;
    const samples = new Float32Array(capacity);
    samples.set(this.samples.subarray(0, this.used));
    this.samples = samples;
  }
}

function buildTraffic(data: GroundData, uniforms: SharedUniforms): THREE.Points {
  const inv = 1 / data.scale;
  const atlas = new TrafficPathAtlas();
  const pathAttr: number[] = [];
  const randAttr: number[] = [];

  for (const road of data.roads) {
    const cls = road[0];
    if (cls >= TRAFFIC.length) continue;
    const centre = roadPoints(road, inv);
    if (centre.xs.length < 2) continue;
    const roadLength = centre.along[centre.along.length - 1];
    if (roadLength < 60) continue;

    const { gap, speed, lanes } = TRAFFIC[cls];
    const perDirection = roadLength / gap;
    for (const direction of centre.direction ? [centre.direction] : [1, -1]) {
      const count = Math.floor(perDirection) + (Math.random() < perDirection % 1 ? 1 : 0);
      if (!count) continue;
      const directionPaths: PathSpan[] = [];
      // The bridge data already separates the two carriageways.
      const offsets = centre.direction ? (cls === CLASS_MOTORWAY ? [-1.65, 1.65] : [0]) : lanes;
      for (const offset of offsets) {
        // (−z, x) is the right-hand normal in this east/south coordinate frame.
        const signedOffset = -direction * offset;
        const lanePath = atlas.add(centre, signedOffset, direction < 0);
        if (lanePath) directionPaths.push(lanePath);
      }
      if (directionPaths.length === 0) continue;
      const firstLane = Math.floor(Math.random() * directionPaths.length);
      for (let c = 0; c < count; c++) {
        const lanePath = directionPaths[(c + firstLane) % directionPaths.length];
        pathAttr.push(lanePath.start, lanePath.segments, lanePath.length, cls);
        randAttr.push(Math.random(), speed * (0.85 + Math.random() * 0.3));
      }
    }
  }

  const count = pathAttr.length / 4;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aPath', new THREE.Float32BufferAttribute(pathAttr, 4));
  geometry.setAttribute('aRand', new THREE.Float32BufferAttribute(randAttr, 2));
  const material = new THREE.ShaderMaterial({
    vertexShader: trafficVertex,
    fragmentShader: trafficFragment,
    uniforms: { ...uniforms, uPaths: { value: atlas.texture() } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}

/** Trains on the running lines: instanced cars, and the light they throw on the track. */
function buildTrains(data: GroundData, uniforms: SharedUniforms): THREE.Group {
  const inv = 1 / data.scale;
  const atlas = new PathAtlas();
  const pathAttr: number[] = [];
  const carAttr: number[] = [];
  const liveryAttr: number[] = [];
  const livery = new THREE.Color();

  for (const road of data.roads) {
    if (road[0] !== CLASS_RAIL) continue;
    const path = atlas.add(road, inv);
    if (!path || path.length < MIN_TRAIN_PATH) continue;
    // One track carries one direction, and one line keeps one livery.
    const direction = Math.random() < 0.5 ? 1 : -1;
    livery.setHex(LIVERIES[Math.floor(Math.random() * LIVERIES.length)]);
    const trains = Math.max(1, Math.round(path.length / TRAIN_SPACING));
    for (let k = 0; k < trains; k++) {
      const phase = (k + Math.random() * 0.6) / trains;
      const speed = direction * (14 + Math.random() * 8);
      const cars = Math.min(8 + Math.floor(Math.random() * 4) * 2, Math.floor(path.length / 40));
      for (let c = 0; c < cars; c++) {
        pathAttr.push(path.start, path.segments, path.length);
        const end = c === 0 ? 1 : c === cars - 1 ? -1 : 0;
        carAttr.push(phase, speed, -(c + 0.5) * CAR_LENGTH, end);
        liveryAttr.push(livery.r, livery.g, livery.b);
      }
    }
  }

  const paths = atlas.texture();
  const group = new THREE.Group();
  for (const glow of [true, false]) {
    const template = glow
      ? new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
      : new THREE.BoxGeometry(1, 1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(template.getIndex());
    geometry.setAttribute('position', template.getAttribute('position'));
    geometry.setAttribute('normal', template.getAttribute('normal'));
    geometry.setAttribute(
      'aPath',
      new THREE.InstancedBufferAttribute(new Float32Array(pathAttr), 3),
    );
    geometry.setAttribute('aCar', new THREE.InstancedBufferAttribute(new Float32Array(carAttr), 4));
    geometry.setAttribute(
      'aLivery',
      new THREE.InstancedBufferAttribute(new Float32Array(liveryAttr), 3),
    );
    geometry.instanceCount = pathAttr.length / 3;
    const material = new THREE.ShaderMaterial({
      vertexShader: trainVertex,
      fragmentShader: trainFragment,
      uniforms: { ...uniforms, uPaths: { value: paths } },
      defines: glow ? { GLOW: '' } : {},
      transparent: glow,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !glow,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    if (glow) mesh.renderOrder = 1;
    group.add(mesh);
  }
  return group;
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
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKGROUND_ORDER.ground;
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
  traffic: THREE.Points;
  trains: THREE.Group;
  /** The ground plane; it lies in the water plane and stays out of reflections. */
  plane: THREE.Mesh;
  water: Water;
  /** Extent of the mapped streets as `(minX, minZ, maxX, maxZ)` in metres. */
  detailBounds: THREE.Vector4;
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
  ctx.globalCompositeOperation = 'lighter';
  const centres = [
    [139.7005, 35.6598, 520, 'blue'], // Shibuya crossing
    [139.7004, 35.6906, 640, 'blue'], // Shinjuku station
    [139.7671, 35.6812, 760, 'gold'], // Marunouchi
    [139.763, 35.675, 430, 'gold'], // Yurakucho
    [139.765, 35.6715, 480, 'blue'], // Ginza
    [139.74543, 35.65858, 160, 'gold'], // Tokyo Tower floodlights
    [139.7292, 35.6601, 400, 'gold'], // Roppongi
  ] as const;
  for (const [lon, lat, radius, hue] of centres) {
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
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

/** Loads the pre-built ground data and builds the street-level layers. */
export async function createGround(uniforms: SharedUniforms): Promise<Ground> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/ground.json`);
  const data = (await response.json()) as GroundData;
  const detailBounds = roadBounds(data);
  uniforms.uStreetBounds.value.copy(detailBounds);
  uniforms.uStreetMap.value = streetMap(data, detailBounds);
  const roads = buildRoads(data, uniforms);
  roads.add(buildPlatforms(data, uniforms));
  return {
    roads,
    traffic: buildTraffic(data, uniforms),
    trains: buildTrains(data, uniforms),
    plane: buildGroundPlane(uniforms, detailBounds),
    water: new Water(data, uniforms),
    detailBounds,
  };
}
