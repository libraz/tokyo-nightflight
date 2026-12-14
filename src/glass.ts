/**
 * @file Glass reflection of the facade across the street, for generic buildings. A reflected ray
 * that meets the opposite wall before the ground picks up that wall's lit windows (night) or
 * a flat grey (day). `GLASS_GLSL` needs `OCCLUSION_GLSL` (`openWidth`), `FILTER_GLSL` and
 * `STREET_GLSL` (`streetLightMap`, `districtLight`) included before it.
 */
import { FILTER_GLSL } from './facade.ts';
import { OPP_CAP } from './occlusion.ts';

/** Open widths in metres where the opposite wall can be hit: ramps up over `near`, down over `far`. */
export const HIT_WIDTH = { near: [3, 6], far: [30, 60] } as const;

/** Rays flatter than this horizontal length (unit ray) are treated as vertical. */
export const MIN_RXZ = 0.05;

/** Opposite wall grid in metres: floor height and bay width. */
export const GRID = { floor: 3.4, bay: 3.0 } as const;

/** Share of grid cells lit at night, matching the generic window mean. */
export const LIT_SHARE = 0.42;

/** Grey of the opposite wall by day, as a fraction of ambient light. */
export const DAY_GREY = 0.42;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Weight of the opposite-wall hit: `W` open width, `hHit` height of the hit point,
 * `Hopp` opposite wall height, `rxz` horizontal length of the reflected ray.
 */
export function glassHit(W: number, hHit: number, Hopp: number, rxz: number): number {
  if (rxz < MIN_RXZ) return 0;
  return (
    smoothstep(HIT_WIDTH.near[0], HIT_WIDTH.near[1], W) *
    (1 - smoothstep(HIT_WIDTH.far[0], HIT_WIDTH.far[1], W)) *
    smoothstep(0, 2, hHit) *
    (1 - smoothstep(Hopp - 2, Hopp, hHit))
  );
}

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const GLASS_GLSL = /* glsl */ `
#ifndef GLASS_GLSL
#define GLASS_GLSL
${FILTER_GLSL}
// Returns the colour seen on the opposite wall; hit is its weight in 0..1.
vec3 glassReflection(vec3 refl, vec2 p, float h, float height, out float hit) {
  hit = 0.0;
  float rxz = length(refl.xz);
  if (rxz < ${f(MIN_RXZ)}) return vec3(0.0);
  vec2 dir = refl.xz / rxz;
  float W = openWidth(p, dir);
  float hHit = h - W * (-refl.y) / rxz;
  float Hopp = min(min(height, 12.0 + 0.25 * height), ${f(OPP_CAP)});
  hit = smoothstep(${f(HIT_WIDTH.near[0])}, ${f(HIT_WIDTH.near[1])}, W)
    * (1.0 - smoothstep(${f(HIT_WIDTH.far[0])}, ${f(HIT_WIDTH.far[1])}, W))
    * smoothstep(0.0, 2.0, hHit)
    * (1.0 - smoothstep(Hopp - 2.0, Hopp, hHit));
  if (hit <= 0.0) return vec3(0.0);
  vec2 q = p + dir * W;
  vec2 grid = vec2(dot(q, vec2(-dir.y, dir.x)) / ${f(GRID.bay)}, hHit / ${f(GRID.floor)});
  float lit = 1.0 - step(${f(LIT_SHARE)}, hash21(floor(grid)));
  lit = filtered(lit, ${f(LIT_SHARE)}, max(fwidth(grid.x), fwidth(grid.y)), 1.0);
  vec3 street = streetLightMap(q);
  vec3 tint = districtLight(street);
  tint /= max(max(tint.r, max(tint.g, tint.b)), 0.001);
  vec3 window = mix(vec3(1.0, 0.86, 0.66), tint, 0.25 * step(0.001, street.g + street.b)) * 0.55;
  return window * lit * uLights + uAmbient * ${f(DAY_GREY)} * (1.0 - uLights);
}
#endif
`;
