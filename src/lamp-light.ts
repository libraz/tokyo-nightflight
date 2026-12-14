/**
 * @file Sampling side of the lamp map rendered by `lamp-map.ts`: street-lamp pool luminance in
 * red and sign intensity in green, over a square window ahead of the camera.
 *
 * `uLampWindow` is (centre x, centre z, half-width, enabled). Texture u runs along +x and
 * v along -z: v = 0 is the window's +z edge, as seen by the overhead camera with up = -z.
 * Independent of the road graph, so facade shaders can include it without pulling it in.
 * `LAMP_GLSL` needs `STREET_GLSL` (for `streetLampColor`) included before it.
 */

/** Mip level sampled, spreading each pool over a box of about 5.7 m (high) or 8.5 m (low). */
export const LAMP_LOD = 1.5;

/** Share of the window, at each edge, over which the weight fades to zero. */
export const LAMP_EDGE = 0.1;

/** Scale from raw pool luminance to `street.r` units, at the weight of the city-shader bounce. */
export const LAMP_GAIN = 48.06;

/** Tint of sign light on walls. */
export const SIGN_COLOR = [0.85, 0.62, 1.0] as const;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);

/** Texture coordinates of world point (x, z) in window (cx, cz, half-width); mirrors the GLSL. */
export function lampUv(x: number, z: number, window: readonly number[]): [number, number] {
  const [cx, cz, half] = window;
  return [0.5 + (x - cx) / (2 * half), 0.5 - (z - cz) / (2 * half)];
}

export const LAMP_GLSL = /* glsl */ `
#ifndef LAMP_GLSL
#define LAMP_GLSL
uniform sampler2D uLampMap;
uniform vec4 uLampWindow;
uniform float uLampFade;

vec2 lampUv(vec2 p) {
  return vec2(0.5) + (p - uLampWindow.xy) * vec2(1.0, -1.0) / (2.0 * uLampWindow.z);
}

// Weight of the lamp map at p: edge fade times uLampFade, zero outside or while disabled.
float lampWeight(vec2 p) {
  if (uLampWindow.w < 0.5) return 0.0;
  vec2 uv = lampUv(p);
  vec2 edge = min(uv, 1.0 - uv);
  return smoothstep(0.0, ${f(LAMP_EDGE)}, min(edge.x, edge.y)) * uLampFade;
}

// Raw (pool luminance, sign intensity) at p; zero while the window is disabled.
vec2 lampLight(vec2 p) {
  if (uLampWindow.w < 0.5) return vec2(0.0);
  return textureLod(uLampMap, lampUv(p), ${f(LAMP_LOD)}).rg;
}

const float LAMP_GAIN = ${LAMP_GAIN};
const vec3 SIGN_COLOR = vec3(${SIGN_COLOR.map(f).join(', ')});

// Street light on a wall at p (normal n, height h), in street.r units; legacy outside the window.
vec3 lampBounce(vec3 p, vec3 n, float h, vec3 legacy) {
  vec2 l = lampLight(p.xz + n.xz * 3.0);
  float heightPool = h <= 8.0 ? 1.0 : exp(-(h - 8.0) / 18.0);
  vec3 pool = LAMP_GAIN * l.x * streetLampColor(p.xz) * heightPool;
  vec3 sign = SIGN_COLOR * l.y * exp(-max(h, 0.0) / 25.0);
  return mix(legacy, pool + sign, lampWeight(p.xz));
}
#endif
`;
