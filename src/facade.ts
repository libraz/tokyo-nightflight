/**
 * @file Exterior wall palette and material detail for generic (non-landmark) buildings.
 * Detail terms are `1 + a * (f - meanF)` so their mean is 1.0 and night brightness is kept.
 * Every procedural pattern goes through `filtered()`, which fades it to its mean when
 * the pixel footprint approaches the pattern period.
 * `FACADE_GLSL` needs `HASH_GLSL` and `ATMOSPHERE_GLSL` (for `uKeyDir`) included before it.
 */

/** Rec.709 luma of a linear colour. */
export const luminance = (c: readonly number[]): number =>
  0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Mean luminance of the previous wall albedo; each palette table is held to within 5% of it. */
export const REFERENCE_LUMINANCE = 0.4278;

/** Daytime linear albedo per material class, in the column order of `FACADE_TABLES`. */
export const PALETTE = [
  { name: 'white', albedo: [0.62, 0.61, 0.58] },
  { name: 'beige', albedo: [0.55, 0.5, 0.42] },
  { name: 'gray', albedo: [0.4, 0.4, 0.38] },
  { name: 'dark', albedo: [0.18, 0.19, 0.2] },
  { name: 'brown', albedo: [0.33, 0.24, 0.18] },
  { name: 'metal', albedo: [0.45, 0.48, 0.52] },
  { name: 'warm', albedo: [0.5, 0.33, 0.22] },
] as const;

export const CLASS_DARK = 3;
export const CLASS_METAL = 5;

/** Buildings at or above this height in metres use the high weight tables. */
export const HIGH_RISE = 45;

/** Class weights (sum 100), indexed `kind * 2 + (height >= HIGH_RISE ? 1 : 0)` for kind 0..4. */
export const FACADE_TABLES: readonly (readonly number[])[] = [
  [22, 24, 26, 6, 12, 5, 5],
  [22, 18, 26, 10, 8, 12, 4],
  [20, 18, 30, 10, 8, 10, 4],
  [24, 12, 24, 16, 4, 18, 2],
  [22, 18, 20, 12, 10, 8, 10],
  [24, 16, 22, 14, 6, 12, 6],
  [24, 26, 18, 8, 14, 4, 6],
  [26, 22, 20, 12, 8, 8, 4],
  [28, 26, 16, 8, 16, 2, 4],
  [28, 24, 20, 12, 12, 2, 2],
];

/** Weighted mean luminance of one weight table. */
export const tableMeanLuminance = (table: readonly number[]): number =>
  table.reduce((s, w, i) => s + w * luminance(PALETTE[i].albedo), 0) / 100;

/** Per-building jitter: lightness is linear, saturation mixes against luminance. */
export const JITTER = { lightness: 0.12, saturation: 0.3 } as const;

/** Detail amplitudes `a` and pattern geometry in metres. */
export const DETAIL = {
  slab: { a: -0.1, width: 0.6 },
  panel: { a: -0.08, period: 4.5, width: 0.3 },
  drip: { a: -0.12, period: 1.7, decay: 6, mean: 0.5 },
  grime: { a: -0.16, periods: [23, 61], mean: 0.25 },
} as const;

/** Fraction of a period covered by a band of the given width. */
export const dutyCycle = (width: number, period: number): number => width / period;

/** Mean of `1 + a * (f - meanF)` when f has mean `fMean`. */
export const modulationMean = (a: number, meanF: number, fMean: number): number =>
  1 + a * (fMean - meanF);

const glf = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const vec3 = (c: readonly number[]): string => `vec3(${c.map(glf).join(', ')})`;

// Cumulative weights of the first six classes per table; the seventh is the remainder.
const cumulative = FACADE_TABLES.flatMap((t) => {
  let sum = 0;
  return t.slice(0, 6).map((w) => (sum += w));
});

export const FILTER_GLSL = /* glsl */ `
#ifndef FILTER_GLSL
#define FILTER_GLSL
// Fades a pattern to its mean as the pixel footprint fw nears the pattern period.
float filtered(float value, float meanValue, float fw, float period) {
  return mix(value, meanValue, smoothstep(0.25, 0.5, fw / period));
}
#endif
`;

const PANEL_DUTY = dutyCycle(DETAIL.panel.width, DETAIL.panel.period);

export const FACADE_GLSL = /* glsl */ `
#ifndef FACADE_GLSL
#define FACADE_GLSL
${FILTER_GLSL}
uniform float uDetailFar;
const vec3 FACADE_PALETTE[7] = vec3[7](${PALETTE.map((p) => vec3(p.albedo)).join(', ')});
const float FACADE_CUM[60] = float[60](${cumulative.map(glf).join(', ')});

// Material class 0..6 from the per-building weight table.
int facadeClass(float kind, float height, float seed) {
  float k = kind < 4.5 ? floor(kind + 0.5) : 0.0;
  int t = int(k) * 2 + (height >= ${glf(HIGH_RISE)} ? 1 : 0);
  float u = hash11(seed * 47.9 + 11.3) * 100.0;
  int cls = 0;
  for (int i = 0; i < 6; i++) {
    if (u >= FACADE_CUM[t * 6 + i]) cls = i + 1;
  }
  return cls;
}

// Palette albedo with a per-building lightness and saturation jitter.
vec3 facadePalette(int cls, float seed) {
  float lightness = 1.0 + ${glf(JITTER.lightness)} * (2.0 * hash11(seed * 13.1 + 5.7) - 1.0);
  float saturation = 1.0 + ${glf(JITTER.saturation)} * (2.0 * hash11(seed * 13.1 + 6.9) - 1.0);
  vec3 c = FACADE_PALETTE[cls] * lightness;
  return max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, saturation), 0.0);
}

// Low-frequency stains at two scales; also used on photographed walls.
float facadeGrime(vec2 uh, vec2 fwuh, float seed) {
  float f = valueNoise(uh / ${glf(DETAIL.grime.periods[0])} + seed * 5.3)
    * valueNoise(uh / ${glf(DETAIL.grime.periods[1])} + seed * 3.1);
  f = filtered(f, ${glf(DETAIL.grime.mean)}, max(fwuh.x, fwuh.y), ${glf(DETAIL.grime.periods[0])});
  return 1.0 + ${glf(DETAIL.grime.a)} * (f - ${glf(DETAIL.grime.mean)});
}

// Slab bands, panel joints and rain streaks for a painted wall. uh is (along-wall, height) in
// metres, fy the position in the floor cell and sill the window sill in that cell.
float facadeDetail(int cls, vec2 uh, vec2 fwuh, float floorH, float fy, float sill, float seed) {
  float slabMean = ${glf(DETAIL.slab.width)} / floorH;
  float slab = 1.0 - smoothstep(slabMean, slabMean + fwuh.y / floorH, fy);
  float m = 1.0 + ${glf(DETAIL.slab.a)} * (filtered(slab, slabMean, fwuh.y, floorH) - slabMean);
  if (cls == ${CLASS_DARK} || cls == ${CLASS_METAL}) {
    float d = abs(fract(uh.x / ${glf(DETAIL.panel.period)} + 0.5) - 0.5) * ${glf(DETAIL.panel.period)};
    float joint = 1.0 - smoothstep(${glf(DETAIL.panel.width / 2)}, ${glf(DETAIL.panel.width / 2)} + fwuh.x, d);
    m *= 1.0 + ${glf(DETAIL.panel.a)} * (filtered(joint, ${glf(PANEL_DUTY)}, fwuh.x, ${glf(DETAIL.panel.period)}) - ${glf(PANEL_DUTY)});
  } else {
    float below = fract(sill - fy) * floorH;
    float streak = mix(${glf(DETAIL.drip.mean)}, valueNoise(vec2(uh.x / ${glf(DETAIL.drip.period)}, seed * 7.0)),
      exp(-below / ${glf(DETAIL.drip.decay)}));
    m *= 1.0 + ${glf(DETAIL.drip.a)} * (filtered(streak, ${glf(DETAIL.drip.mean)}, fwuh.x, ${glf(DETAIL.drip.period)}) - ${glf(DETAIL.drip.mean)});
  }
  return m * facadeGrime(uh, fwuh, seed);
}

// Dull sun glint on metal panels.
vec3 facadeMetalGlint(vec3 refl) {
  return pow(max(dot(refl, uKeyDir), 0.0), 24.0) * 0.08 * uKeyColor;
}
#endif
`;
