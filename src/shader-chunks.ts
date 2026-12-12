/**
 * @file GLSL shared by every material so haze, sky and light stay one consistent model.
 * The uniforms declared here are the ones `Environment` drives.
 */

// Render these opaque-list layers after the city, in painter's order. Setting
// z to w tests against the cleared far depth without writing it. Covered MSAA
// samples keep the city, and transparent streets still test against its depth.
// Use LessEqualDepth: interpolation can round a far sample just below 1.
export const BACKGROUND_ORDER = { sky: 10, ground: 11, imagery: 12, water: 13 };
export const BACKGROUND_DEPTH_GLSL = 'gl_Position.z = gl_Position.w;';

export const HASH_GLSL = /* glsl */ `
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float sum = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amplitude * valueNoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 19.7;
    amplitude *= 0.5;
  }
  return sum / 0.96875;
}
`;

export const ATMOSPHERE_GLSL = /* glsl */ `
uniform vec3 uTokyo;
uniform float uFogDensity;
uniform vec3 uSunDir;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uAmbient;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyLow;
uniform vec3 uSkyHorizon;
uniform vec3 uSunGlow;
uniform float uHorizonFocus;
uniform float uLights;

// Clear-sky colour for a direction. Around sunset the warm horizon belongs to the
// sun's side of the sky only; the far side keeps the cooler colour above it.
vec3 skyGradient(vec3 dir) {
  vec3 d = normalize(dir);
  float e = clamp(d.y, 0.0, 1.0);
  float toward = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz));
  vec3 horizon = mix(uSkyHorizon, mix(uSkyLow, uSkyHorizon, toward * toward), uHorizonFocus);
  vec3 c = mix(horizon, uSkyLow, smoothstep(0.0, 0.07, e));
  c = mix(c, uSkyMid, smoothstep(0.04, 0.26, e));
  c = mix(c, uSkyZenith, smoothstep(0.18, 0.85, e));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uSunGlow * (0.30 * pow(s, 5.0) + 0.55 * pow(s, 40.0));
}

// Surfaces dissolve into haze faster than light sources do.
float surfaceFog(float dist) {
  float x = dist * uFogDensity;
  return 1.0 - exp(-x * x);
}
float lightFog(float dist) {
  float x = dist * uFogDensity * 0.55;
  return exp(-x * x);
}
vec3 hazeColor(vec3 worldPos) {
  vec3 dir = normalize(worldPos - cameraPosition);
  return skyGradient(vec3(dir.x, max(dir.y, 0.0) * 0.5, dir.z));
}
`;

/** Street lighting shared by the road surface and the walls it spills onto; needs `HASH_GLSL`. */
export const STREET_GLSL = /* glsl */ `
uniform sampler2D uStreetMap;
uniform vec4 uStreetBounds;

vec3 streetLightMap(vec2 p) {
  vec2 uv = (p - uStreetBounds.xy) / (uStreetBounds.zw - uStreetBounds.xy);
  vec2 edge = min(uv, 1.0 - uv);
  return texture2D(uStreetMap, uv, 0.8).rgb * smoothstep(0.0, 0.005, min(edge.x, edge.y));
}

// Red is the road network. Green and blue encode warm and cool districts.
vec3 districtLight(vec3 street) {
  return street.g * vec3(1.0, 0.65, 0.29) + street.b * vec3(0.47, 0.58, 1.0);
}

const vec3 SODIUM = vec3(1.0, 0.47, 0.12);
const vec3 WARM_LED = vec3(1.0, 0.84, 0.65);

// Sodium orange shading into warm LED from one neighbourhood to the next.
vec3 streetLampColor(vec2 p) {
  return mix(SODIUM, WARM_LED, smoothstep(0.35, 0.65, valueNoise(p / 520.0 + 31.0)));
}
`;

/** Unlit ground and the lamps of the metropolis beyond the mapped streets. */
export const GROUND_GLSL = /* glsl */ `
uniform vec4 uDetailBounds;

// A world-anchored point cluster. The Gaussian keeps each lamp the same energy
// as its footprint grows, then resolves to the cluster's local average once the
// pixel covers several cells. This avoids flickering and empty bands at the horizon.
float lampGrid(vec2 p, float cellSize, float probability, float seed, vec2 footprint, mat2 axes) {
  vec2 g = p / cellSize;
  vec2 cell = floor(g);
  vec2 lamp = 0.2 + 0.6 * vec2(hash21(cell + seed + 7.1), hash21(cell + seed + 3.7));
  vec2 radius = max(vec2(1.6), footprint * 0.46);
  vec2 d = ((fract(g) - lamp) * cellSize) * axes;
  float spot = exp(-0.5 * dot(d / radius, d / radius))
    / max(6.28318 * radius.x * radius.y, 1.0);
  float level = hash21(cell * 1.3 + seed);
  float energy = cellSize * cellSize * 0.025 * (0.55 + 0.9 * level);
  float point = step(1.0 - probability, hash21(cell + seed)) * spot * energy;
  float mean = probability * 0.025;
  return mix(point, mean, smoothstep(0.52, 1.35, max(footprint.x, footprint.y) / cellSize));
}

// Blend across the limits of the road data. Beyond the water mesh, reserve
// the broad expanse of Tokyo Bay between the two distant shores (metres).
vec3 outskirtLamps(vec2 p) {
  if (uLights <= 0.0) return vec3(0.0);
  // At grazing angles a pixel covers a long, narrow patch. World X/Z
  // bounds would turn that patch into a broad smear when looking diagonally.
  vec2 radial = normalize(p - cameraPosition.xz + 1e-5);
  mat2 axes = mat2(vec2(-radial.y, radial.x), radial);
  vec2 dx = dFdx(p) * axes;
  vec2 dy = dFdy(p) * axes;
  vec2 footprint = sqrt(dx * dx + dy * dy);
  vec2 inside = smoothstep(uDetailBounds.xy - 850.0, uDetailBounds.xy + 850.0, p)
    * (1.0 - smoothstep(uDetailBounds.zw - 850.0, uDetailBounds.zw + 850.0, p));
  float bay = smoothstep(4700.0, 9500.0, p.y) * smoothstep(-3200.0, 500.0, p.x + 0.22 * (p.y - 10000.0))
    * (1.0 - smoothstep(16600.0, 20500.0, p.x));
  float outskirts = (1.0 - inside.x * inside.y) * (1.0 - bay);
  if (outskirts <= 0.0) return vec3(0.0);
  float urban = smoothstep(0.30, 0.62, fbm(p / 4200.0 + 13.0)) * (0.45 + 0.55 * fbm(p / 900.0));
  urban *= 1.0 - smoothstep(26000.0, 52000.0, length(p)) * 0.75;
  float span = max(footprint.x, footprint.y);
  float near = span < 48.0 ? lampGrid(p, 34.0, 0.55 * urban, 1.0, footprint, axes) : 0.0;
  float mid = span > 21.0 && span < 143.0 ? lampGrid(p, 95.0, 0.6 * urban, 2.0, footprint, axes) : 0.0;
  float far = span > 66.0 ? lampGrid(p, 220.0, 0.7 * urban, 3.0, footprint, axes) : 0.0;
  float lamps = mix(mix(near, mid, smoothstep(21.0, 48.0, span)),
    far, smoothstep(66.0, 143.0, span));
  float hue = mix(hash21(floor(p / 110.0) + 5.0), 0.62, smoothstep(55.0, 165.0, span));
  vec3 lampColor = mix(vec3(1.0, 0.64, 0.32), vec3(0.68, 0.80, 1.0), hue);
  return lampColor * (lamps * 2.2 + urban * 0.004) * outskirts * uLights;
}
`;
