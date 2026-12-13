import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Main elevations clockwise in the local street axes. The gaps are the
// chamfers in the Shinjuku tile, each with a recessed stack of landings.
const faces = [
  [-29.03, -23.7, 32.48, -20.11, 19],
  [34.26, -17.96, 31.51, 22.62, 13],
  [29.93, 23.98, -31.61, 20.34, 19],
  [-33.19, 18.51, -31.08, -21.7, 13],
].map(([u, v, x, z, bays]) => {
  const length = Math.hypot(x - u, z - v);
  return { u, v, du: (x - u) / length, dv: (z - v) / length, bays, pitch: length / bays };
});

function point(face: (typeof faces)[number], run: number, h: number, depth: number): Point {
  // The upper ring shifts a little relative to the footprint.
  const { u, v, du, dv } = face;
  const scale = 1 / (0.981 ** 2 + 0.196 ** 2);
  const a = u + du * run + dv * depth - (0.155 * h) / 215.73;
  const b = v + dv * run - du * depth - (0.105 * h) / 215.73;
  return [-5118.5 + scale * (0.981 * a + 0.196 * b), h, -2188.9 + scale * (-0.196 * a + 0.981 * b)];
}

export function buildCenterDetails() {
  const g = new DetailGeometry();
  const brick: Color = [0.43, 0.303, 0.234];
  const rim: Color = [0.022, 0.016, 0.013];
  faces.forEach((face, i) => {
    const next = faces[(i + 1) % faces.length];
    const length = face.pitch * face.bays;
    for (let column = 0; column <= face.bays; column++) {
      const run = column * face.pitch;
      for (const sign of [-1, 1]) {
        const edge = run + sign * 0.58;
        g.quad(
          [
            point(face, edge, 13, -0.05),
            point(face, run, 13, 0.48),
            point(face, edge, 215.73, -0.05),
            point(face, run, 215.73, 0.48),
          ],
          brick,
          sign > 0 ? rim : [0.011, 0.009, 0.009],
        );
      }
    }
    const corner = (h: number, d: number) =>
      [point(face, length, h, d), point(next, 0, h, d)] as const;
    for (let floor = 1; floor <= 52; floor++) {
      const y = 212.5 - (52 - floor) * 3.84;
      g.quad([...corner(y - 0.68, 0.28), ...corner(y, 0.28)], brick, rim);
      g.quad([...corner(y, -0.08), ...corner(y, 0.28)], [0.28, 0.22, 0.18], [0, 0, 0]);
    }
    for (const h of [13, 215.73]) {
      g.beam(point(face, 0, h, 0.22), point(face, length, h, 0.22), 0.62, brick, rim);
      g.beam(...corner(h, 0.22), 0.62, brick, rim);
    }
  });
  return g.build();
}

// Generate the inverse projection from the same axes as the physical piers.
const elevations = faces
  .map(
    ({ u, v, du, dv, pitch }, i) => `
  if (dot(faceNormal,vec2(${dv.toFixed(7)},${(-du).toFixed(7)})) > 0.96) {
    bay = dot(local-vec2(${u},${v}),vec2(${(du / pitch).toFixed(7)},${(dv / pitch).toFixed(7)}));
    side = ${i}.0;
  }`,
  )
  .join('\n');

export const CENTER_FACADE = /* glsl */ `
  mat2 axes = mat2(0.981,0.196,-0.196,0.981);
  vec2 local = axes * (vPos.xz - vec2(-5118.5,-2188.9)) + vec2(0.155,0.105)*h/215.73;
  vec2 faceNormal = axes * n.xz;
  float bay = 0.0;
  float side = -1.0;
  ${elevations}
  vec2 grid = vec2(bay,(h-212.5)/3.84);
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  vec2 uv = fract(grid);
  vec2 cell = floor(grid);
  float distant = smoothstep(0.3,0.95,max(pixel.x,pixel.y));
  float corner = 1.0-step(0.0,side);
  float offices = (1.0-corner)*step(13.0,h)*(1.0-step(212.5,h));
  // Three pairs of floors with narrow, unlit vertical openings.
  float slot = step(0.0,cell.y+39.0)*step(cell.y,-12.0)*step(mod(cell.y,13.0),1.0);
  vec2 pane = paneCoverage(uv,pixel,vec2(0.224+0.19*slot,0.19-0.19*slot),
    vec2(0.776-0.19*slot,0.87+0.13*slot));
  float glass = pane.x*pane.y*offices;
  vec2 bank = vec2(floor((cell.x+1.0)/4.0)+side*17.0,cell.y);
  float blind = smoothstep(0.51,0.56,uv.y-0.36*hash21(cell+side*7.0));
  blind = mix(blind,0.23,distant)*(1.0-slot);
  float transom = skyLine(grid.y-0.65,0.014)*(1.0-slot);
  vec3 window = mix(vec3(0.038,0.064,0.091),vec3(0.22,0.23,0.23),blind);
  float seam = skyLine(grid.y*4.0,0.019);
  vec3 tile = vec3(0.40,0.283,0.219)*(1.0-0.19*seam);
  vec3 finish = mix(tile,window*(1.0-0.84*slot-0.64*transom),glass);
  finish = mix(finish,vec3(0.032,0.037,0.044),corner);
  float plant = step(215.73,h);
  finish = mix(finish,vec3(0.29,0.275,0.26)*(1.0-0.42*skyLine(h/0.64,0.18)),plant);
  float tower = smoothstep(12.0,13.0,h);
  albedo = mix(albedo,finish,tower*wall);
  reflection *= mix(1.0,0.19*glass*(1.0-slot),tower);
  float on = step(0.58,hash21(bank))*(0.42+0.58*hash21(cell+11.0));
  vec3 lamps = mix(vec3(1.0,0.75,0.50),vec3(0.77,0.88,1.0),mix(hash21(bank+3.0),0.5,distant));
  vec3 glow = lamps*mix(on,0.30,distant)*glass*(1.0-slot)*(0.41-0.24*blind)*(1.0-0.88*transom);
  glow += vec3(0.006,0.010,0.018)*glass*(1.0-slot)*(1.0-transom);
  emissive = emissive*(1.0-tower) + (glow + 0.039*finish)*tower*wall*uLights;
`;
