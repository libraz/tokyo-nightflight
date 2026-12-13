import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

const iron: Color = [0.028, 0.036, 0.045];
const edge: Color = [0.13, 0.15, 0.17];
const shade: Color = [0.002, 0.003, 0.005];
const reflected: Color = [0.018, 0.024, 0.033];

/** Exposed frames on the short elevations of the Shinjuku Mitsui Building. */
export function buildMitsuiDetails() {
  const g = new DetailGeometry();
  for (const side of [-1, 1]) {
    // The measured roof is offset 16 cm west and 10 cm north of the foot.
    function at(z: number, y: number, offset: number): Point {
      const t = y / 208.15;
      const x = 0.13 - 0.16 * t + 0.0009 * z + side * (29.69 + offset);
      const across = z + 0.15 - 0.1 * t;
      return [-5259 + 0.9814 * x + 0.192 * across, y, -2211.1 - 0.192 * x + 0.9814 * across];
    }

    // Return the flanges to the facade. Keeping front and web separate
    // makes the black steel readable in reflected light at grazing angles.
    function rail(z: number, width: number, depth: number) {
      const a = z - width / 2,
        b = z + width / 2;
      const strip = (l: number, r: number, d: number, e: number, day: Color, night: Color) => {
        g.quad([at(l, 12.4, d), at(r, 12.4, e), at(l, 207.6, d), at(r, 207.6, e)], day, night);
      };
      strip(a, b, depth, depth, iron, shade);
      strip(a, a, -0.08, depth, edge, reflected);
      strip(b, b, -0.08, depth, edge, reflected);
      g.beam(at(a, 12.4, depth), at(a, 207.6, depth), 0.12, edge, reflected);
    }
    for (const sign of [-1, 1]) {
      rail(sign * 10.8, 1.12, 1.25);
      rail(sign * 22.42, 0.6, 0.38);
    }
    // Six storeys between landings. The diagonals meet under a raised
    // splice plate rather than placing two coplanar beams through each other.
    for (let i = 0; i <= 9; i++) {
      const y = 12.6 + 21.6 * i;
      g.beam(at(-11.2, y, 0.56), at(11.2, y, 0.56), 0.94, iron, shade);
      g.beam(at(-11.2, y + 0.42, 1.05), at(11.2, y + 0.42, 1.05), 0.16, edge, reflected);
      if (i === 9) break;
      const center = y + 10.8;
      for (const sign of [-1, 1]) {
        for (const up of [-1, 1]) {
          g.beam(
            at(sign * 10.8, center + up * 10.8, 0.66),
            at(sign * 0.36, center + up * 0.36, 0.66),
            1.06,
            iron,
            shade,
          );
          g.beam(
            at(sign * 10.5, center + up * 10.5 + 0.56, 1.15),
            at(sign * 0.4, center + up * 0.4 + 0.56, 1.15),
            0.15,
            edge,
            reflected,
          );
        }
      }
      g.beam(at(0, center, 0.45), at(0, center, 1.41), 2.02, iron, shade);
      for (const z of [-0.69, 0.69]) {
        g.beam(at(z, center - 0.75, 1.45), at(z, center + 0.75, 1.45), 0.11, edge, reflected);
      }
    }
  }
  return g.build();
}

// Shared day and night mask. Keep the service slots and the plant screens
// free of the random office windows, including on tiles with photo textures.
export const MITSUI_FACADE = /* glsl */ `
    // Dark curtain wall and the recessed service bays behind the steel.
    vec2 offset = vPos.xz - vec2(-5259.0, -2211.1);
    vec2 axis = vec2(0.9814, -0.192);
    float endFace = smoothstep(0.90, 0.98, abs(dot(n.xz, axis)));
    float across = dot(offset, vec2(-axis.y, axis.x));
    float plant = smoothstep(206.9, 207.5, h);
    float backing = (1.0 - plant) * endFace * (1.0 - smoothstep(10.4, 11.0, abs(across)));
    float along = mix(dot(offset, axis), across, endFace);
    float storey = (h - 207.0) / 3.60;
    float spandrel = skyLine(storey, 0.18);
    float frame = max(skyLine(along / 1.52, 0.047), skyLine(storey - 0.18, 0.025));
    vec3 finish = mix(vec3(0.048, 0.082, 0.113), vec3(0.022, 0.032, 0.046), spandrel);
    finish = mix(finish, vec3(0.125, 0.15, 0.17), frame);
    // The rooftop plant has horizontal screens rather than office windows.
    float screen = skyLine(h / 0.55, 0.17);
    finish = mix(finish, vec3(0.085, 0.10, 0.12) * (0.68 + 0.64 * screen), plant);
    float joint = max(skyLine(across / 2.7, 0.015), skyLine(storey, 0.016));
    float landing = skyLine((storey + 0.36) / 6.0, 0.024);
    float slot = skyLine(across / 2.7, 0.29) * landing;
    float reveal = 1.0 - smoothstep(8.2, 10.8, abs(across));
    vec3 panel = vec3(0.21, 0.235, 0.26) * (0.66 + 0.34 * reveal)
      * (1.0 - 0.26 * joint) * (1.0 - 0.18 * spandrel);
    finish = mix(finish, mix(panel, vec3(0.025, 0.033, 0.05), slot), backing);
    float facade = wall * smoothstep(11.6, 12.6, h);
    albedo = mix(albedo, finish, facade);
    reflection *= 1.0 - facade * max(max(plant, backing), 0.76 * max(spandrel, frame));
    vec3 wash = vec3(0.021, 0.026, 0.036) * (0.48 + 0.52 * reveal)
      * (1.0 - 0.22 * joint) * (1.0 - 0.70 * slot);
    emissive = mix(emissive, wash * uLights, facade * backing);
    emissive *= 1.0 - facade * plant;
`;
