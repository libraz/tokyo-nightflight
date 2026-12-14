/**
 * @file Ground contact and street-canyon occlusion for facades. The canyon term reads the
 * openness map baked by `ground/openness.ts`; the contact and multi-bounce terms are analytic.
 * `OCCLUSION_GLSL` needs `STREET_GLSL` (for `uStreetBounds`) included before it.
 */

/** Distances in metres from the wall of the two openness taps. */
export const OPEN_TAPS = [6, 12] as const;

/** Open width assumed where the map is unknown: a typical back lane or gap between blocks. */
export const UNKNOWN_W = 8;

/** Open width reported for water, outside the map, or before the map exists. */
export const INFINITE_W = 1000;

/** Metres per stored step of the openness map. */
export const OPEN_STEP = 0.5;

/** Opposing facade height is capped: taller neighbours stop mattering above this, in metres. */
export const OPP_CAP = 45;

/** Lower bound of the canyon factor, so the darkest lane keeps some sky light. */
export const CANYON_FLOOR = 0.35;

/** Open widths in metres over which the canyon factor fades back to 1. */
export const CANYON_FADE = [40, 80] as const;

/** Mean reflectance of street surfaces, used for light bounced from the ground onto walls. */
export const GROUND_ALBEDO = [0.17, 0.16, 0.15] as const;

/** Darkening at the foot of a wall and the height in metres at which it ends. */
export const CONTACT = { floor: 0.6, height: 2.5 } as const;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Open width in metres for one openness-map byte. */
export function decodeOpenWidth(byte: number): number {
  if (byte <= 0) return UNKNOWN_W;
  if (byte >= 255) return INFINITE_W;
  return byte * OPEN_STEP;
}

/** Sky light reaching height `h` on a wall of a building `height` tall, `W` metres from the far side. */
export function canyonOpen(h: number, height: number, W: number): number {
  const opposite = Math.min(Math.min(height, 12 + 0.25 * height), OPP_CAP);
  if (h >= opposite) return 1;
  const theta = Math.atan((opposite - h) / Math.max(W, 2));
  const c = Math.max(1 - Math.sin(theta), CANYON_FLOOR);
  return c + (1 - c) * smoothstep(CANYON_FADE[0], CANYON_FADE[1], W);
}

/** Contact darkening at height `h` above the ground. */
export function contactShade(h: number): number {
  return CONTACT.floor + (1 - CONTACT.floor) * smoothstep(0, CONTACT.height, h);
}

/** Multi-bounce compensation of ambient occlusion `ao` for surface albedo `A`. */
export function multiBounce(ao: number, A: number): number {
  const a = 2.0404 * A - 0.3324;
  const b = -4.7951 * A + 0.6417;
  const c = 2.7552 * A + 0.6903;
  return Math.max(ao, ((ao * a + b) * ao + c) * ao);
}

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const v3 = (v: readonly number[]): string => `vec3(${v.map(f).join(', ')})`;

export const OCCLUSION_GLSL = /* glsl */ `
#ifndef OCCLUSION_GLSL
#define OCCLUSION_GLSL
uniform sampler2D uOpenMap;
uniform float uOpenMapReady;

const float UNKNOWN_W = ${f(UNKNOWN_W)};
const float INFINITE_W = ${f(INFINITE_W)};
const vec3 GROUND_ALBEDO = ${v3(GROUND_ALBEDO)};

float decodeOpenWidth(float v) {
  float b = floor(v * 255.0 + 0.5);
  if (b < 0.5) return UNKNOWN_W;
  if (b > 254.5) return INFINITE_W;
  return b * ${f(OPEN_STEP)};
}

// Widest opening ${OPEN_TAPS[0]} m and ${OPEN_TAPS[1]} m out from the wall along dir.
float openWidth(vec2 p, vec2 dir) {
  if (uOpenMapReady < 0.5) return INFINITE_W;
  vec2 d = dir / max(length(dir), 1e-4);
  float w = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 q = p + d * (i == 0 ? ${f(OPEN_TAPS[0])} : ${f(OPEN_TAPS[1])});
    vec2 uv = (q - uStreetBounds.xy) / (uStreetBounds.zw - uStreetBounds.xy);
    bool inside = all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
    w = max(w, inside ? decodeOpenWidth(textureLod(uOpenMap, uv, 0.0).r) : INFINITE_W);
  }
  return w;
}

float canyonOpen(float h, float height, float W) {
  float opposite = min(min(height, 12.0 + 0.25 * height), ${f(OPP_CAP)});
  if (h >= opposite) return 1.0;
  float c = max(1.0 - sin(atan((opposite - h) / max(W, 2.0))), ${f(CANYON_FLOOR)});
  return mix(c, 1.0, smoothstep(${f(CANYON_FADE[0])}, ${f(CANYON_FADE[1])}, W));
}

float contactShade(float h) {
  return mix(${f(CONTACT.floor)}, 1.0, smoothstep(0.0, ${f(CONTACT.height)}, h));
}

vec3 multiBounce(float ao, vec3 A) {
  vec3 a = 2.0404 * A - 0.3324;
  vec3 b = -4.7951 * A + 0.6417;
  vec3 c = 2.7552 * A + 0.6903;
  return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
}
#endif
`;
