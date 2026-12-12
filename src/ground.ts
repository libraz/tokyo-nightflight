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
  STREET_COLOR_GLSL,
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

// The same shops light both the pavement and the surrounding ground.
// Use world coordinates so the pools continue across road segment boundaries.
const SHOP_LIGHT_GLSL = /* glsl */ `
vec3 shopLight(vec2 p, vec3 street, float dist) {
  float level = street.g + street.b;
  if (level <= 0.025 || dist >= 4200.0) return vec3(0.0);
  float activeShops = smoothstep(0.025, 0.21, level);
  vec3 tint = mix(vec3(0.78, 0.86, 1.0), districtLight(street) / level, 0.58 * activeShops);
  float pattern = smoothstep(0.34, 0.72, valueNoise(p / vec2(15.0, 21.0) + 7.3));
  return tint * activeShops * pattern * (1.0 - smoothstep(1300.0, 4200.0, dist));
}
`;

const groundFragment = /* glsl */ `
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${GROUND_GLSL}
${STREET_GLSL}
${SHOP_LIGHT_GLSL}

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
    color += warmBounce * (0.36 + 0.52 * valueNoise(p / 9.0)) * uLights;
  }
  gl_FragColor = vec4(
    mix(color, hazeColor(vPos), surfaceFog(dist))
      + (outskirtLamps(p) + distantRoadGlow) * lightFog(dist), 1.0);
}
`;

const roadVertex = /* glsl */ `
attribute vec4 aRoad;
attribute float aLampSeed;
varying vec4 vRoad;
flat varying float vLampSeed;
varying vec3 vPos;
void main() {
  vRoad = aRoad;
  vLampSeed = aLampSeed;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Evaluate the same fixtures on asphalt and passing vehicles. Only the
// pavement shows the small, bright image of the lamp itself.
const ROAD_LIGHT_GLSL = /* glsl */ `
vec3 roadLight(vec3 pos, float cls, float along, float x, float halfWidth, bool divided,
               float seed, float alongPixel, float fwx, bool vehicle) {
  float isMotorway = 1.0 - step(0.5, cls);
  float isMajor = step(0.5, cls) * (1.0 - step(1.5, cls));
  float isMid = step(1.5, cls) * (1.0 - step(2.5, cls));
  float isMinor = step(2.5, cls);
  float wide = isMotorway + isMajor;

  float spacing = isMotorway * 38.0 + isMajor * 32.0 + isMid * 36.0 + isMinor * 44.0;
  // Roads stay mostly dark. The fixture pools provide the light visible from the air.
  float base = isMotorway * 0.072 + isMajor * 0.050 + isMid * 0.026 + isMinor * 0.007;
  float power = isMotorway * 0.40 + isMajor * 0.29 + isMid * 0.19 + isMinor * 0.10;
  float district = valueNoise(pos.xz / 720.0 + 17.3);
  vec3 neighborhood = mix(vec3(1.0, 0.60, 0.34), vec3(0.78, 0.87, 1.0), smoothstep(0.30, 0.76, district));
  vec3 lamp = SODIUM * isMotorway
    + vec3(0.78, 0.85, 1.0) * isMajor
    + streetLampColor(pos.xz) * isMid
    + neighborhood * isMinor;

  // Evaluate the two lights bracketing this piece of pavement. Each light
  // keeps its kerb and brightness as the nearest fixture changes.
  if (divided) spacing = mix(36.0, 38.0, isMotorway);
  float slot = along / spacing - 0.5;
  vec2 index = floor(slot) + vec2(0.0, 1.0);
  vec2 delta = slot - index;
  vec2 dAlong = delta * spacing;
  vec2 lampX = mix(vec2(0.8), (mod(index, 2.0) * 2.0 - 1.0) * 0.86, wide) * halfWidth;
  if (divided) lampX = vec2(-sign(seed) * mix(3.2, 4.5, isMotorway));
  vec2 dSide = x - lampX;
  vec2 d2 = dAlong * dAlong;
  vec2 side2 = dSide * dSide;
  float litChance = isMotorway * 0.82 + isMajor * 0.78 + isMid * 0.63 + isMinor * 0.38;
  vec2 rnd = vec2(hash21(vec2(index.x, seed)), hash21(vec2(index.y, seed)));
  vec2 strength = 0.55 + 0.8 * vec2(hash11(rnd.x * 91.7 + 0.31), hash11(rnd.y * 91.7 + 0.31));
  vec2 weight = (1.0 - smoothstep(0.72, 1.0, abs(delta))) * step(0.0, index);
  vec2 pool = exp(-d2 / (84.0 + 62.0 * wide) - side2 / (18.0 + 16.0 * wide));
  float alongVariance = 0.55 + alongPixel * alongPixel / 12.0;
  float sideVariance = 0.28 + fwx * fwx / 12.0;
  vec2 head = vehicle ? vec2(0.0) : exp(-d2 / alongVariance - side2 / sideVariance)
    * 2.8 * sqrt(0.55 * 0.28 / (alongVariance * sideVariance));
  float alias = smoothstep(0.45, 1.15, max(alongPixel / spacing, fwx / max(2.0, halfWidth * 0.9)));
  float average = litChance * mix(0.09, 0.15, wide + 0.5 * isMid);
  vec2 activeLamps = weight * step(1.0 - litChance, rnd) * strength;
  float lamps = mix(dot(activeLamps, pool * 0.68 + head), average, alias);
  float outputGain = 0.70 + 0.48 * valueNoise(pos.xz / 145.0 + 9.1);

  // The lower loop reflects amber fixtures from the nearby quay. Keep the
  // tint on the road surface and let the individual lamp pools set its rhythm.
  vec2 loopLocal = (pos.xz - vec2(390.0, 3850.0)) / vec2(150.0, 145.0);
  float loopMetres = (length(loopLocal) - 1.0) * 147.5;
  float loopRoad = exp(-0.5 * loopMetres * loopMetres / (31.0 * 31.0));
  lamp = mix(lamp, vec3(1.0, 0.47, 0.19), loopRoad * 0.68);
  power += loopRoad * 0.055;

  // Cool white luminaires follow the raised bridge deck across the bay.
  vec2 bridgeOffset = pos.xz - vec2(1009.0, 3930.0);
  float bridgeSpan = dot(bridgeOffset, vec2(0.9325, 0.3612));
  float bridgeAcross = dot(bridgeOffset, vec2(-0.3612, 0.9325));
  float bridgeDeck = (1.0 - smoothstep(12.0, 17.0, abs(bridgeAcross)))
    * (1.0 - smoothstep(400.0, 470.0, abs(bridgeSpan)))
    * smoothstep(38.0, 45.0, pos.y);
  float raisedMotorway = isMotorway * smoothstep(39.0, 54.0, pos.y);
  float coolDeck = max(bridgeDeck, raisedMotorway);
  lamp = mix(lamp, vec3(0.72, 0.81, 1.0), coolDeck);
  // Overlapping beams, with no gaps in the road lighting on the bridge.
  float approach = max(bridgeDeck, loopRoad) * (divided ? 1.0 : 0.0);
  if (approach > 0.0) {
    vec2 beam = exp(-d2 / 164.0 - side2 / 85.0);
    float deckLight = 0.14 + dot(weight * (0.39 + 0.21 * strength), beam);
    lamps = mix(lamps, mix(deckLight, 0.39, alias), approach);
  }
  vec3 roadbed = isMotorway * (1.0 - coolDeck) * vec3(0.023, 0.0075, 0.0018)
    + isMajor * vec3(0.003, 0.0045, 0.007)
    + isMid * vec3(0.0015, 0.0018, 0.0022);
  return (lamp * power * (base + lamps) + (vehicle ? vec3(0.0) : roadbed)) * outputGain;
}
`;

const roadFragment = /* glsl */ `
varying vec4 vRoad;
flat varying float vLampSeed;
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${STREET_GLSL}
${SHOP_LIGHT_GLSL}

${ROAD_LIGHT_GLSL}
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

  // Negative half-width marks a separate one-way carriageway.
  float halfWidth = abs(vRoad.w);
  float x = side * halfWidth;
  float fwx = fwidth(x);
  // Paint: a centre line, and dashed lane lines on the wider roads.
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
  float wear = 0.72 + 0.56 * valueNoise(vec2(along / 9.0, x / 2.2) + vLampSeed * 0.031);
  float kerb = smoothstep(0.88, 0.98, abs(side));
  float surface = (0.66 * wear + 0.22 * pavement + 0.52 * paint + 0.1 * kerb) * edge;

  float alongWidth = fwidth(along);
  vec3 illumination = roadLight(vPos, cls, along, x, halfWidth, vRoad.w < 0.0,
    vLampSeed, alongWidth, fwx, false);
  vec3 color = illumination * surface;
  // A shop window throws a short pool across the pavement and onto the kerb.
  // Elevated decks and motorways have no adjoining shopfronts.
  vec3 street = streetLightMap(vPos.xz);
  if (isMotorway < 0.5 && vPos.y < 2.0 && street.g + street.b > 0.025) {
    float frontage = (along + vLampSeed * 28.0) / 28.0;
    float seed = hash21(vec2(floor(frontage), vLampSeed + step(0.0, side) * 31.0));
    float aa = max(0.02, alongWidth / 28.0);
    float band = 1.0 - smoothstep(0.26 - aa, 0.26 + aa, abs(fract(frontage) - 0.5));
    float opening = mix(band * smoothstep(0.16, 0.45, seed), 0.36, smoothstep(0.12, 0.45, aa));
    float crossRoad = (abs(side) - 0.80) / 0.20;
    float spill = exp(-0.5 * crossRoad * crossRoad) * (0.12 + 0.23 * pavement);
    color += shopLight(vPos.xz, street, dist) * opening * spill * edge
      * (isMajor * 0.68 + isMid + isMinor * 0.48);
  }
  gl_FragColor = vec4(color * lightFog(dist) * uLights, 1.0);
}
`;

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

const PATH_GLSL = /* glsl */ `
uniform sampler2D uPaths;
// Path sample i as (x, deck height, z, original centreline distance).
vec4 pathSample(float index) {
  int i = int(index + 0.5);
  return texelFetch(uPaths, ivec2(i % ${PATH_TEXTURE_WIDTH}, i / ${PATH_TEXTURE_WIDTH}), 0);
}
vec3 pathPoint(float index) {
  return pathSample(index).xyz;
}
`;

const trafficVaryings = /* glsl */ `
// Projected metres along/across the lane, size/half-length/detail/fade,
// and front/rear intensity, paint seed and subpixel coverage.
varying vec4 vAxes;
varying vec4 vBody;
varying vec4 vLights;
varying vec3 vPaint;
varying float vBeam;
varying vec2 vLampOffset;
varying vec2 vBrake; // centre stop lamp intensity, half the rear spill length
`;

const trafficVertex = /* glsl */ `
attribute vec4 aPath;
attribute vec2 aRand;
// Lamp seed, signed lateral offset and signed road half-width (centimetres).
attribute vec3 aStreet;
uniform float uTime;
uniform float uTrafficScale;
${trafficVaryings}
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${PATH_GLSL}
${STREET_COLOR_GLSL}
${ROAD_LIGHT_GLSL}

void main() {
  // Compress the spacing around a slowdown, then ease back up to cruise
  // speed. The mapping is monotonic, so a queue never reverses or overtakes.
  float motorway = 1.0 - step(0.5, aPath.w);
  float zones = max(1.0, floor(aPath.z / mix(155.0, 420.0, motorway) + 0.5));
  float phase = fract(aRand.x + uTime * aRand.y / aPath.z);
  float zone = phase * zones;
  float demand = hash21(vec2(aPath.x, floor(zone)));
  // Each queue builds and clears on its own clock. While pressure is high
  // the braking point travels upstream, so following cars slow a little earlier.
  float rate = min(aRand.y * zones / aPath.z, 0.055);
  float wave = 1.90 * rate * uTime + 6.2831853 * hash11(demand * 53.7);
  float pressure = 0.60 + 0.40 * cos(wave);
  float t = fract(zone) + 0.10 * sin(wave);
  float loss = mix(0.09, 0.044, motorway) * smoothstep(0.12, 0.78, demand) * pressure;
  // Even at maximum drift the delay and its slope vanish at both seams.
  // Peak compression is 0.09 * 1.5 / 0.24, preserving lane order.
  float delay = smoothstep(0.22, 0.46, t) - smoothstep(0.46, 0.89, t);
  float travelled = (zone - loss * delay) / zones;
  float brake = smoothstep(0.21, 0.27, t) * (1.0 - smoothstep(0.34, 0.39, t))
    * smoothstep(0.012, 0.065, loss);
  float distanceAlong = travelled * aPath.z;
  float sampleIndex = travelled * aPath.y;
  float i0 = min(floor(sampleIndex), aPath.y - 1.0);
  vec4 sample0 = pathSample(aPath.x + i0);
  vec4 sample1 = pathSample(aPath.x + i0 + 1.0);
  vec3 p0 = sample0.xyz;
  vec3 p1 = sample1.xyz;
  float sampleT = sampleIndex - i0;
  float roadAlong = mix(sample0.w, sample1.w, sampleT);
  vec3 world = mix(p0, p1, sampleT) + vec3(0.0, 0.9, 0.0);
  vec3 eye = (viewMatrix * vec4(world, 1.0)).xyz;
  gl_Position = projectionMatrix * vec4(eye, 1.0);
  if (gl_Position.w <= 0.0 || any(greaterThan(abs(gl_Position.xy), vec2(gl_Position.w)))) {
    gl_PointSize = 1.0;
    return;
  }

  vec3 forward = normalize(p1 - p0 + vec3(1e-5, 0.0, 0.0));
  vec3 right = normalize(vec3(-forward.z, 0.0, forward.x));
  vec3 f = mat3(viewMatrix) * forward;
  vec3 r = mat3(viewMatrix) * right;
  // Screen-space displacement of one metre along and across the lane.
  float scale = uTrafficScale / gl_Position.w;
  vec2 forwardXY = f.xy - eye.xy * f.z / eye.z;
  vec2 axis = forwardXY * scale;
  vec2 side = (r.xy - eye.xy * r.z / eye.z) * scale;
  float seed = hash21(vec2(aRand.x, aPath.x));
  float halfLength = mix(1.93, 2.45, seed) + 0.55 * step(0.92, seed);
  float detail = smoothstep(0.35, 1.05, scale);
  // Keep the sprite centre and scale fixed as the brake lamps switch on.
  // Moving the centre would shift the headlights on the pixel grid.
  vBeam = uLights * smoothstep(0.85, 1.7, length(axis)) * detail;
  float shift = 2.1 * vBeam;
  vec2 extent = abs(axis) * (halfLength + shift) + abs(side) * 0.96;
  // The length of a car resolves before the width of a lamp pair. Separate
  // the ends in screen space without widening distant or end-on traffic.
  vLampOffset = vec2(0.0);
  float smallSize = 2.0;
  if (detail < 1.0 && uLights > 0.0) {
    vec2 nose = axis * (halfLength - 0.13);
    vLampOffset = nose * (uLights * smoothstep(0.43, 0.92, length(nose)));
    smallSize += 1.8 * max(abs(vLampOffset.x), abs(vLampOffset.y));
  }
  float size = mix(smallSize, 2.0 * max(extent.x, extent.y) + 4.0, detail);
  gl_PointSize = min(64.0, size);
  float fit = gl_PointSize / size;
  float rearWash = 1.15 * brake * uLights * detail;
  if (rearWash > 0.0) {
    // Use the existing border first, then grow in whole pixel pairs.
    rearWash *= smoothstep(0.55, 1.15, length(axis));
    float reach = 2.0 * max(abs(axis.x), abs(axis.y)) * fit;
    float extra = clamp(ceil(rearWash * reach - 1.5), 0.0, floor((64.0 - gl_PointSize) * 0.5));
    gl_PointSize += 2.0 * extra;
    rearWash = min(rearWash, (1.5 + extra) / max(0.01, reach));
  }
  float dist = length(eye);
  float facing = dot(forward, (cameraPosition - world) / dist);
  float fade = smoothstep(0.0, 14.0, min(distanceAlong, aPath.z - distanceAlong)) * lightFog(dist);
  // Keep both lamp pairs inside the sprite even on tall, high-DPI displays.
  gl_Position.xy += forwardXY * (shift * fit) * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vAxes = vec4(axis, side) * fit;
  vBody = vec4(gl_PointSize, halfLength, detail, fade);
  float paint = mix(0.055, 0.86, smoothstep(0.22, 0.91, hash11(seed * 45.8)));
  vPaint = paint * (0.64 * uAmbient + 0.42 * uKeyColor + vec3(0.065, 0.074, 0.092) * uLights);
  // Fade the roof reflection in just before the vehicle silhouette resolves.
  float roof = smoothstep(0.22, 0.65, scale);
  if (roof > 0.0 && uLights > 0.0) {
    vec3 spill = roadLight(world - vec3(0.0, 0.9, 0.0), aPath.w, roadAlong,
      aStreet.y * 0.01, abs(aStreet.z) * 0.01, aStreet.z < 0.0, aStreet.x,
      0.0, 0.0, true);
    vPaint += spill * (0.12 + 0.86 * paint) * roof * uLights;
  }
  float intensity = mix(0.74, 1.15, hash11(seed * 83.1));
  float head = (0.23 + 1.8 * smoothstep(-0.12, 0.63, facing)) * uLights;
  float frontView = smoothstep(-0.28, 0.44, facing);
  float tail = (0.045 + 0.78 * uLights + 3.2 * brake) * (1.0 - 0.95 * frontView);
  vBrake = vec2(brake * intensity * (1.0 - frontView), rearWash);
  vLights = vec4(head * intensity, tail * intensity, seed, min(1.0, scale * scale * 2.4));
}
`;

const trafficFragment = /* glsl */ `
uniform float uLights;
${trafficVaryings}

float pairGlow(vec2 p, vec2 offset) {
  vec2 a = p - offset;
  vec2 b = p + offset;
  return exp(-1.7 * dot(a, a)) + exp(-1.7 * dot(b, b));
}

void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(1.0, -1.0) * vBody.x;
  p += vAxes.xy * (2.1 * vBeam);
  vec3 white = mix(vec3(1.0, 0.83, 0.58), vec3(0.75, 0.87, 1.0), smoothstep(0.1, 0.5, vLights.z));
  vec3 head = white * vLights.x;
  vec3 tail = vec3(1.0, 0.021, 0.006) * vLights.y;
  vec4 car = vec4(0.0);
  if (vBody.z < 1.0) {
    float spot = exp(-2.5 * dot(p, p)) * vLights.w;
    float offsetSq = dot(vLampOffset, vLampOffset);
    if (offsetSq > 0.0) {
      // The larger sprite clips less of the glow. Ease down the gain
      // as the lamps separate, keeping the roof centred.
      vec2 front = p - vLampOffset;
      vec2 rear = p + vLampOffset;
      vec3 lamps = head * exp(-2.5 * dot(front, front)) + tail * exp(-2.5 * dot(rear, rear));
      float gain = 1.0 - 0.09 * smoothstep(0.0, 0.36, offsetSq);
      car = vec4(vPaint * spot + lamps * (vLights.w * gain), 0.55 * spot);
    } else {
      car = vec4(vPaint + head + tail, 0.55) * spot;
    }
  }
  if (vBody.z > 0.0) {
    vec2 axis = vAxes.xy;
    vec2 side = vAxes.zw;
    vec2 normal = vec2(-axis.y, axis.x) / max(length(axis), 0.001);
    float crossWidth = dot(normal, side);
    float lateral = dot(p, normal) / max(abs(crossWidth), 0.45) * sign(crossWidth);
    float along = dot(p - side * lateral, axis) / max(dot(axis, axis), 0.20);
    float end = vBody.y;
    vec2 edge = vec2(end - abs(along), 0.92 - abs(lateral))
      * vec2(length(axis), max(abs(crossWidth), 0.45));
    float corner = 0.28 * min(length(axis), abs(crossWidth));
    vec2 bevel = max(vec2(corner) - edge, 0.0);
    float inset = max(min(edge.x, edge.y), corner) - length(bevel);
    float body = smoothstep(-0.55, 0.55, inset);
    float glass = 1.0 - smoothstep(0.18, 0.42, abs(abs(along / end - 0.05) - 0.54));
    vec3 paint = (vPaint + vec3(0.005, 0.006, 0.008))
      * (1.0 - 0.76 * glass) * (1.0 - 0.38 * smoothstep(0.52, 0.9, abs(lateral)));
    paint += vec3(0.006, 0.010, 0.016) * glass;
    vec2 nose = axis * (end - 0.13);
    vec3 lights = head * pairGlow(p - nose, side * 0.64) + tail * pairGlow(p + nose, side * 0.64);
    // Soft spill on the pavement immediately around each pair of lamps.
    vec2 front = p - nose;
    vec2 rear = p + nose;
    lights += 0.075 * (head * exp(-0.30 * dot(front, front)) + tail * exp(-0.36 * dot(rear, rear)));
    // A narrow stop lamp at the rear window resolves only when the two
    // tail lights are far enough apart. Its width follows the projected car.
    if (vBrake.x > 0.0) {
      vec2 stop = p + axis * (end * 0.60);
      stop -= side * clamp(dot(stop, side) / max(dot(side, side), 0.01), -0.23, 0.23);
      float resolved = smoothstep(0.75, 1.65, abs(crossWidth));
      lights += vec3(1.45, 0.036, 0.008) * vBrake.x * resolved * exp(-2.6 * dot(stop, stop));
    }
    // The asphalt catches light from both brake lamps even when the car
    // faces the camera. Keep the reflection close to the bumper.
    float behind = -along - end;
    if (behind > 0.0 && vBrake.y > 0.0) {
      float across = (abs(lateral) - 0.62) / (0.36 + 0.22 * behind);
      float wash = smoothstep(0.0, 0.35, behind) * (1.0 - smoothstep(0.0, 2.0 * vBrake.y, behind));
      lights += vec3(0.135, 0.004, 0.001) * vBrake.y * wash * exp(-across * across);
    }
    // Two beams open out in front of the bumper. The pavement remains lit
    // even when the driver is facing away and the headlights are hidden.
    float ahead = along - end;
    if (ahead > 0.0 && vBeam > 0.0) {
      float width = 0.42 + 0.21 * ahead;
      float offAxis = (abs(lateral) - 0.65) / width;
      float beam = smoothstep(0.0, 0.65, ahead) * (1.0 - smoothstep(0.75, 4.2, ahead / vBeam));
      lights += white * 0.058 * vBeam * beam * exp(-offAxis * offAxis);
    }
    // Retain a little of the local street lighting on the roof and glazing.
    float opacity = body * (1.0 - uLights * (0.16 + 0.14 * glass));
    car = mix(car, vec4(paint * body + lights, opacity), vBody.z);
  }
  gl_FragColor = car * vBody.w;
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
varying vec4 vCabin;
${HASH_GLSL}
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
  float carSeed = hash21(vec2(aPath.x, aCar.z / (BODY_LENGTH + 0.6)));
  float tintSeed = hash21(vec2(aPath.x + 17.3, aCar.z / (BODY_LENGTH + 0.6)));
  vec3 cabinTint = mix(vec3(1.025, 0.997, 0.96), vec3(0.96, 0.985, 1.035), tintSeed);
  vCabin = vec4(cabinTint, mix(0.94, 1.06, carSeed));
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
varying vec4 vCabin;
${ATMOSPHERE_GLSL}

const vec3 CABIN = vec3(1.0, 0.95, 0.84);

void main() {
  float dist = distance(vPos, cameraPosition);
  float windowCoordinate = vLocal.x / 2.4;
  // Integrate the lit 80% of each bay over the pixel footprint. Smoothing
  // both edges inward would dim entire carriages at intermediate distances.
  float windowFw = max(fwidth(windowCoordinate), 0.001);
  vec2 bounds = windowCoordinate + vec2(-0.5, 0.5) * windowFw;
  vec2 covered = 0.8 * floor(bounds) + clamp(fract(bounds) - 0.1, 0.0, 0.8);
  float pane = clamp((covered.y - covered.x) / windowFw, 0.0, 1.0);
  pane = mix(pane, 0.8, smoothstep(0.6, 1.2, windowFw));
#ifdef GLOW
  float across = 1.0 - smoothstep(0.12, 0.5, abs(vLocal.z));
  float ends = 1.0 - smoothstep(8.0, 9.7, abs(vLocal.x));
  vec3 cabin = CABIN * vCabin.rgb * vCabin.a;
  gl_FragColor = vec4(cabin * 0.10 * across * ends * (pane / 0.8) * lightFog(dist) * uLights, 1.0);
#else
  vec3 n = normalize(vNormal);
  vec3 albedo = vec3(0.50, 0.52, 0.54);
  vec3 emissive = vec3(0.0);
  if (abs(vFace.z) > 0.5) {
    // Side: a livery stripe under a row of windows, broken by doors and pillars.
    float stripe = step(0.95, vLocal.y) * step(vLocal.y, 1.2);
    albedo = mix(albedo, vLivery, stripe);
    float bandFw = max(fwidth(vLocal.y), 0.001);
    float band = smoothstep(1.35 - bandFw * 0.5, 1.35 + bandFw * 0.5, vLocal.y)
      * (1.0 - smoothstep(2.35 - bandFw * 0.5, 2.35 + bandFw * 0.5, vLocal.y));
    band = mix(band, 1.0 / 3.0, smoothstep(0.5, 1.5, bandFw));
    albedo = mix(albedo, vec3(0.04), band * pane);
    emissive = CABIN * vCabin.rgb * (1.25 * vCabin.a) * band * pane;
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

function roadHalfWidth(path: Polyline, cls: number): number {
  return path.direction ? (cls === CLASS_MOTORWAY ? 5.2 : 4) : ROAD_WIDTH[cls] / 2;
}

// Stable across chunks. The sign selects the kerb on divided bridge decks.
function roadLampSeed(path: Polyline): number {
  return (
    (1 + (Math.abs(Math.round(path.xs[0] * 31 + path.zs[0] * 97)) % 32767)) * (path.direction ?? 1)
  );
}

/** Consecutive path segments assigned to the cell containing their midpoints. */
interface RoadRange {
  path: Polyline;
  cls: number;
  level: number;
  start: number;
  end: number;
}

interface TrafficRoadRange {
  start: number;
  end: number;
  cell: number;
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

function buildRoadChunk(ranges: RoadRange[], material: THREE.Material): THREE.Mesh {
  const pointCount = ranges.reduce((count, range) => count + range.end - range.start + 1, 0);

  const positions = new Float32Array(pointCount * 2 * 3);
  const attrs = new Float32Array(pointCount * 2 * 4);
  const lampSeeds = new Int16Array(pointCount * 2);
  // WebGL2 reserves 0xffff as the primitive-restart index, so keep the largest
  // vertex index below it when a chunk fits in 16 bits.
  const IndexArray = pointCount * 2 <= 0xffff ? Uint16Array : Uint32Array;
  const indices = new IndexArray(pointCount * 6);
  let v = 0;
  let t = 0;
  const offset = new THREE.Vector2();

  for (const { path, cls, start, end } of ranges) {
    const half = roadHalfWidth(path, cls);
    const { xs, ys, zs, along } = path;
    const seed = roadLampSeed(path);
    for (let i = start; i <= end; i++) {
      lampSeeds[v] = seed;
      lampSeeds[v + 1] = seed;
      miterOffset(path, i, half, offset);
      const position = v * 3;
      positions[position] = xs[i] - offset.x;
      positions[position + 1] = ys[i];
      positions[position + 2] = zs[i] - offset.y;
      positions[position + 3] = xs[i] + offset.x;
      positions[position + 4] = ys[i];
      positions[position + 5] = zs[i] + offset.y;
      const width = path.direction ? -half : half;
      const attribute = v * 4;
      attrs[attribute] = along[i];
      attrs[attribute + 1] = -1;
      attrs[attribute + 2] = cls;
      attrs[attribute + 3] = width;
      attrs[attribute + 4] = along[i];
      attrs[attribute + 5] = 1;
      attrs[attribute + 6] = cls;
      attrs[attribute + 7] = width;
      if (i > start) {
        indices[t] = v - 2;
        indices[t + 1] = v;
        indices[t + 2] = v - 1;
        indices[t + 3] = v - 1;
        indices[t + 4] = v;
        indices[t + 5] = v + 1;
        t += 6;
      }
      v += 2;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, v * 3), 3));
  geometry.setAttribute('aLampSeed', new THREE.BufferAttribute(lampSeeds.subarray(0, v), 1));
  geometry.setAttribute('aRoad', new THREE.BufferAttribute(attrs.subarray(0, v * 4), 4));
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, t), 1));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  return mesh;
}

/** Road and track ribbons, grouped by the midpoint of each consecutive path segment. */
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
  const chunks = new Map<string, RoadRange[]>();
  const bridgePaths: Polyline[] = [];
  const appendRange = (key: string, range: RoadRange): void => {
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = [];
      chunks.set(key, chunk);
    }
    chunk.push(range);
  };
  for (const road of data.roads) {
    const path = roadPoints(road, inv);
    if (path.direction) bridgePaths.push(path);
    if (path.xs.length < 2) continue;

    const keyAt = (segment: number): string => {
      const x = (path.xs[segment] + path.xs[segment + 1]) * 0.5;
      const z = (path.zs[segment] + path.zs[segment + 1]) * 0.5;
      return `${Math.floor(x / ROAD_CHUNK)},${Math.floor(z / ROAD_CHUNK)}`;
    };
    const cls = road[0];
    const level = road[1];
    let start = 0;
    let key = keyAt(start);
    for (let segment = 1; segment < path.xs.length - 1; segment++) {
      const nextKey = keyAt(segment);
      if (nextKey === key) continue;
      appendRange(key, { path, cls, level, start, end: segment });
      start = segment;
      key = nextKey;
    }
    appendRange(key, { path, cls, level, start, end: path.xs.length - 1 });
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
  for (const ranges of chunks.values()) {
    group.add(buildRoadChunk(ranges, material));
    const elevated = ranges.filter((range) => range.level > 0);
    if (elevated.length === 0) continue;
    const under = buildRoadChunk(elevated, deck);
    under.renderOrder = 0.5;
    group.add(under);
  }
  group.add(bridgeFixtures(bridgePaths, uniforms));
  return group;
}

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
          float dist = length(mv.xyz);
          float size = uPixelScale * 14.0 / max(dist, 1.0);
          float distanceFade = smoothstep(4000.0, 7000.0, dist);
          vLight = tint * uLights * lightFog(dist) * min(1.0, size * size)
            * distanceFade;
          gl_PointSize = clamp(size, 2.5, 3.5);
          if (cameraPosition.y < 0.0) {
            vLight = vec3(0.0);
            gl_PointSize = 1.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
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
  points.renderOrder = 2;
  return points;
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
  const groups = new Map<number, number[]>();
  for (let i = 0; i < parent.length; i++) {
    const id = root(i);
    const group = groups.get(id);
    if (group) group.push(i * 3);
    else groups.set(id, [i * 3]);
  }

  const local = new Float32Array(positions.length);
  for (const vertices of groups.values()) {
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
  }
  return new THREE.BufferAttribute(local, 3);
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
  private pathPoints = new Float64Array(0);
  private readonly previous = new THREE.Vector3();
  private readonly current = new THREE.Vector3();
  private readonly interpolated = new THREE.Vector3();
  private readonly normal = new THREE.Vector2();

  add(path: Polyline, laneOffset: number, reverse: boolean): PathSpan | null {
    const n = path.xs.length;
    if (n < 2) return null;

    const previous = this.previous;
    const current = this.current;
    const interpolated = this.interpolated;
    const normal = this.normal;
    const first = reverse ? n - 1 : 0;
    const stride = reverse ? -1 : 1;
    const required = n * 4;
    if (required > this.pathPoints.length) {
      let capacity = Math.max(96, this.pathPoints.length);
      while (capacity < required) capacity *= 2;
      this.pathPoints = new Float64Array(capacity);
    }
    lanePoint(path, first, laneOffset, previous, normal);
    this.pathPoints[0] = previous.x;
    this.pathPoints[1] = previous.y;
    this.pathPoints[2] = previous.z;
    this.pathPoints[3] = path.along[first];
    let totalLength = 0;
    let point = 1;
    for (let i = first + stride; i >= 0 && i < n; i += stride) {
      lanePoint(path, i, laneOffset, current, normal);
      const pointOffset = point * 4;
      this.pathPoints[pointOffset] = current.x;
      this.pathPoints[pointOffset + 1] = current.y;
      this.pathPoints[pointOffset + 2] = current.z;
      this.pathPoints[pointOffset + 3] = path.along[i];
      point++;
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
    previous.fromArray(this.pathPoints, 0);
    let previousAlong = this.pathPoints[3];
    this.push(previous, previousAlong);
    let distance = 0;
    let sample = 1;
    for (let i = 1; i < n; i++) {
      const pointOffset = i * 4;
      current.fromArray(this.pathPoints, pointOffset);
      const currentAlong = this.pathPoints[pointOffset + 3];
      const length = current.distanceTo(previous);
      const edge = distance + length;
      while (sample < segments && sample * spacing <= edge + 1e-5) {
        const t = length > 0 ? (sample * spacing - distance) / length : 0;
        this.push(
          interpolated.copy(previous).lerp(current, t),
          previousAlong + (currentAlong - previousAlong) * t,
        );
        sample++;
      }
      distance = edge;
      previousAlong = currentAlong;
      previous.copy(current);
    }
    this.push(previous, previousAlong);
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

  private push(point: THREE.Vector3, roadAlong: number): void {
    this.samples[this.used++] = point.x;
    this.samples[this.used++] = point.y;
    this.samples[this.used++] = point.z;
    this.samples[this.used++] = roadAlong;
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
  const streetAttr: number[] = [];
  const trafficRoads: TrafficRoadRange[] = [];
  const trafficCells: THREE.Box3[] = [];
  const roadBounds = new THREE.Box3();
  const point = new THREE.Vector3();
  const trafficCellByKey = new Map<string, number>();

  for (const road of data.roads) {
    const cls = road[0];
    if (cls >= TRAFFIC.length) continue;
    const centre = roadPoints(road, inv);
    if (centre.xs.length < 2) continue;
    const roadLength = centre.along[centre.along.length - 1];
    if (roadLength < 60) continue;

    const seed = roadLampSeed(centre);
    const widthCm = Math.round(roadHalfWidth(centre, cls) * 100) * (centre.direction ? -1 : 1);
    const firstCar = pathAttr.length / 4;
    const { gap, speed, lanes } = TRAFFIC[cls];
    const perDirection = roadLength / gap;
    for (const direction of centre.direction ? [centre.direction] : [1, -1]) {
      const count = Math.floor(perDirection) + (Math.random() < perDirection % 1 ? 1 : 0);
      if (!count) continue;
      const directionPaths: (PathSpan & { offsetCm: number })[] = [];
      // The bridge data already separates the two carriageways.
      const offsets = centre.direction ? (cls === CLASS_MOTORWAY ? [-1.65, 1.65] : [0]) : lanes;
      for (const offset of offsets) {
        // (−z, x) is the right-hand normal in this east/south coordinate frame.
        const signedOffset = -direction * offset;
        const lanePath = atlas.add(centre, signedOffset, direction < 0);
        if (lanePath)
          directionPaths.push({ ...lanePath, offsetCm: Math.round(signedOffset * 100) });
      }
      if (directionPaths.length === 0) continue;
      const firstLane = Math.floor(Math.random() * directionPaths.length);
      // Keep the flow ordered within a lane, with a little variation in headway.
      for (let i = 0; i < directionPaths.length; i++) {
        const lane = directionPaths[(i + firstLane) % directionPaths.length];
        const cars = Math.ceil((count - i) / directionPaths.length);
        const cruise = speed * (0.85 + Math.random() * 0.3);
        for (let rank = 0; rank < cars; rank++) {
          const phase = (rank + 0.5 + (Math.random() - 0.5) * 0.36) / cars;
          pathAttr.push(lane.start, lane.segments, lane.length, cls);
          randAttr.push(phase, cruise);
          streetAttr.push(seed, lane.offsetCm, widthCm);
        }
      }
    }

    const endCar = pathAttr.length / 4;
    if (endCar === firstCar) continue;

    // Keep the source road's cars contiguous, and group roads by the cell
    // containing each expanded centre-line box's midpoint. Longer roads use
    // a coarser power-of-two cell so one range never needs to be split.
    roadBounds.makeEmpty();
    for (let i = 0; i < centre.xs.length; i++) {
      roadBounds.expandByPoint(point.set(centre.xs[i], centre.ys[i], centre.zs[i]));
    }
    // Allow for lane miters, lamp height and the sprite's forward shift.
    roadBounds.expandByScalar(16);
    const { min, max } = roadBounds;
    // Symmetry about sea level lets the reflected view reuse the same index.
    max.y = Math.max(-min.y, max.y);
    min.y = -max.y;

    let cellSize = 1000;
    while (max.x - min.x > cellSize || max.z - min.z > cellSize) cellSize *= 2;
    const cellX = Math.floor((min.x + max.x) / (2 * cellSize));
    const cellZ = Math.floor((min.z + max.z) / (2 * cellSize));
    const key = `${cellSize}:${cellX}:${cellZ}`;
    let cell = trafficCellByKey.get(key);
    if (cell === undefined) {
      cell = trafficCells.length;
      trafficCellByKey.set(key, cell);
      trafficCells.push(new THREE.Box3());
    }
    trafficCells[cell].union(roadBounds);
    trafficRoads.push({ start: firstCar, end: endCar, cell });
  }

  const count = pathAttr.length / 4;
  const geometry = new THREE.BufferGeometry();
  // Three uses this placeholder for the point count. Actual positions come
  // from the path texture, so keep the unused coordinates byte-sized.
  geometry.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(count * 3), 3));
  geometry.setAttribute('aPath', new THREE.Float32BufferAttribute(pathAttr, 4));
  geometry.setAttribute('aRand', new THREE.Float32BufferAttribute(randAttr, 2));
  geometry.setAttribute('aStreet', new THREE.Int16BufferAttribute(streetAttr, 3));
  const indexArray = new Uint32Array(count);
  const index = new THREE.BufferAttribute(indexArray, 1);
  index.setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);
  const visibleCells = new Uint8Array(trafficCells.length);
  visibleCells.fill(0xff);
  const frustum = new THREE.Frustum();
  const projectionView = new THREE.Matrix4();
  // The water mirror has its own viewport. Keep vehicle dimensions in metres
  // in both passes without changing the shared scale for the main camera.
  const scale = { value: 1 };
  const material = new THREE.ShaderMaterial({
    vertexShader: trafficVertex,
    fragmentShader: trafficFragment,
    uniforms: { ...uniforms, uPaths: { value: atlas.texture() }, uTrafficScale: scale },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.onBeforeRender = (renderer, _scene, camera) => {
    const height = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
    scale.value = height * camera.projectionMatrix.elements[5] * 0.5;

    projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projectionView);
    let maskChanged = false;
    for (let i = 0; i < trafficCells.length; i++) {
      const visible = frustum.intersectsBox(trafficCells[i]) ? 1 : 0;
      if (visibleCells[i] !== visible) {
        visibleCells[i] = visible;
        maskChanged = true;
      }
    }
    if (!maskChanged) return;

    // Retain the original blending order even where roads overlap.
    let visibleCount = 0;
    for (const road of trafficRoads) {
      if (visibleCells[road.cell] === 0) continue;
      for (let car = road.start; car < road.end; car++) indexArray[visibleCount++] = car;
    }
    if (visibleCount > 0) {
      index.clearUpdateRanges();
      index.addUpdateRange(0, visibleCount);
      index.needsUpdate = true;
    }
    geometry.setDrawRange(0, visibleCount);
  };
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

/** Loads the pre-built ground data and builds the street-level layers. */
export async function createGround(uniforms: SharedUniforms): Promise<Ground> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/ground.json`);
  const data = (await response.json()) as GroundData;
  const detailBounds = roadBounds(data);
  uniforms.uStreetBounds.value.copy(detailBounds);
  uniforms.uStreetMap.value = streetMap(data, detailBounds);
  const roads = buildRoads(data, uniforms);
  roads.add(buildPlatforms(data, uniforms));
  roads.add(buildDistantLights(detailBounds, uniforms));
  return {
    roads,
    traffic: buildTraffic(data, uniforms),
    trains: buildTrains(data, uniforms),
    plane: buildGroundPlane(uniforms, detailBounds),
    water: new Water(data, uniforms),
    detailBounds,
  };
}
