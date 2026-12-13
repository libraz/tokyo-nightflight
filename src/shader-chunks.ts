/**
 * @file GLSL shared by every material so haze, sky and light stay one consistent model.
 * The uniforms declared here are the ones `Environment` drives.
 */

// After the sky, water and then opaque imagery (finest first) mark covered
// MSAA samples with stencil 1. Ground, park and fading imagery skip those
// samples. During fades photos blend coarse to fine over the ground instead.
// All layers test at far depth without writing it so city occlusion and
// transparent street lighting still use the original scene depth.
// Use LessEqualDepth: interpolation can round a far sample just below 1.
export const BACKGROUND_ORDER = {
  sky: 10,
  water: 10.25,
  ground: 11,
  park: 11.5,
  imagery: 12,
};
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
  vec3 horizon = uSkyHorizon;
  if (uHorizonFocus > 0.0) {
    float toward = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz));
    horizon = mix(horizon, mix(uSkyLow, horizon, toward * toward), uHorizonFocus);
  }
  vec3 c = mix(horizon, uSkyLow, smoothstep(0.0, 0.07, e));
  c = mix(c, uSkyMid, smoothstep(0.04, 0.26, e));
  c = mix(c, uSkyZenith, smoothstep(0.18, 0.85, e));
  if (all(equal(uSunGlow, vec3(0.0)))) return c;
  float s = max(dot(d, uSunDir), 0.0);
  return c + uSunGlow * (0.30 * pow(s, 5.0) + 0.55 * pow(s, 40.0));
}

// Surfaces dissolve into haze faster than light sources do.
float surfaceFog(float dist) {
  float x = dist * uFogDensity;
  // Lift dark silhouettes in the middle distance only after twilight.
  // Keep nearby shadows and let the original curve take over at the horizon.
  float night = smoothstep(0.16, 0.2079, -uSunDir.y);
  float layer = smoothstep(0.06, 0.25, x) * (1.0 - smoothstep(0.45, 1.2, x));
  return 1.0 - exp(-x * (x + 0.72 * night * layer));
}
float lightFog(float dist) {
  float x = dist * uFogDensity * 0.55;
  return exp(-x * x);
}
vec3 hazeColor(vec3 worldPos) {
  // At night the entire lower hemisphere shares the same horizon colour.
  if (worldPos.y <= cameraPosition.y && uHorizonFocus == 0.0 && all(equal(uSunGlow, vec3(0.0)))) {
    return uSkyHorizon;
  }
  vec3 dir = normalize(worldPos - cameraPosition);
  return skyGradient(vec3(dir.x, max(dir.y, 0.0) * 0.5, dir.z));
}
`;

/** Lamp hues are also used in the traffic vertex shader, without the street map. */
export const STREET_COLOR_GLSL = /* glsl */ `
const vec3 SODIUM = vec3(1.0, 0.47, 0.12);
const vec3 WARM_LED = vec3(1.0, 0.84, 0.65);

// Sodium orange shading into warm LED from one neighbourhood to the next.
vec3 streetLampColor(vec2 p) {
  return mix(SODIUM, WARM_LED, smoothstep(0.35, 0.65, valueNoise(p / 520.0 + 31.0)));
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

${STREET_COLOR_GLSL}
`;

/** Unlit ground and the lamps of the metropolis beyond the mapped streets. */
export const GROUND_GLSL = /* glsl */ `
uniform vec4 uDetailBounds;

// Blend across the limits of the road data. Beyond the water mesh, reserve
// the broad expanse of Tokyo Bay between the two distant shores (metres).
vec3 outskirtLamps(vec2 p) {
  if (uLights <= 0.0) return vec3(0.0);
  // Derivatives must be evaluated before the per-fragment coverage branch.
  vec2 dpdx = dFdx(p);
  vec2 dpdy = dFdy(p);
  vec2 inside = smoothstep(uDetailBounds.xy - 850.0, uDetailBounds.xy + 850.0, p)
    * (1.0 - smoothstep(uDetailBounds.zw - 850.0, uDetailBounds.zw + 850.0, p));
  float bay = smoothstep(4700.0, 9500.0, p.y) * smoothstep(-3200.0, 500.0, p.x + 0.22 * (p.y - 10000.0))
    * (1.0 - smoothstep(16600.0, 20500.0, p.x));
  float outskirts = (1.0 - inside.x * inside.y) * (1.0 - bay);
  if (outskirts <= 0.0) return vec3(0.0);
  float urban = smoothstep(0.30, 0.62, fbm(p / 4200.0 + 13.0)) * (0.45 + 0.55 * fbm(p / 900.0));
  urban = 0.24 + 0.76 * urban;
  urban *= 1.0 - smoothstep(26000.0, 52000.0, length(p)) * 0.75;
  // At grazing angles a pixel covers a long, narrow patch. World X/Z
  // bounds would turn that patch into a broad smear when looking diagonally.
  vec2 radial = normalize(p - cameraPosition.xz + 1e-5);
  mat2 axes = mat2(vec2(-radial.y, radial.x), radial);
  vec2 dx = dpdx * axes;
  vec2 dy = dpdy * axes;
  vec2 footprint = sqrt(dx * dx + dy * dy);
  float span = max(footprint.x, footprint.y);
  // Broad, rotated noise fields form neighborhoods instead of isolated lamps.
  // The stretched first field makes warm arterial chains through larger blocks.
  mat2 turn45 = mat2(0.819, 0.574, -0.574, 0.819);
  mat2 turn120 = mat2(0.454, -0.891, 0.891, 0.454);
  mat2 turn310 = mat2(-0.809, -0.588, 0.588, -0.809);
  // Once a field has faded to its mean, the noise no longer contributes.
  float arterial = 0.30;
  if (span < 68.0) {
    float field = valueNoise(turn45 * (p / 45.0) * vec2(0.42, 1.28) + vec2(4.3, 17.1));
    arterial = mix(smoothstep(0.47, 0.72, field), arterial, smoothstep(24.0, 68.0, span));
  }
  float blocks = 0.39;
  if (span < 180.0) {
    float field = valueNoise(turn120 * (p / 120.0) + vec2(23.7, 5.2));
    blocks = mix(smoothstep(0.39, 0.70, field), blocks, smoothstep(70.0, 180.0, span));
  }
  float districts = 0.44;
  if (span < 440.0) {
    float field = valueNoise(turn310 * (p / 310.0) + vec2(11.9, 31.4));
    districts = mix(smoothstep(0.36, 0.68, field), districts, smoothstep(180.0, 440.0, span));
  }

  // Keep a dim floor beneath the separate point lights. At the horizon a
  // single pixel covers many blocks, so colour must converge with brightness.
  vec3 warm = vec3(1.0, 0.55, 0.31);
  vec3 cool = mix(vec3(0.56, 0.70, 1.0), vec3(0.80, 0.88, 1.0), districts);
  vec3 neighborhood = cool * (0.004 + blocks * 0.023 + districts * 0.038)
    + warm * (arterial * 0.042 + blocks * 0.004);
  return neighborhood * urban * outskirts * uLights;
}
`;
