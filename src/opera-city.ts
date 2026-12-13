import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Local axes along the four broad walls of the Shibuya tile. Coordinates
// are measured at the parapet, with a small shift towards ground level.
function point(u: number, h: number, v: number): Point {
  return [
    -5895.91 + 0.6 * u - 0.8 * v - 0.00092 * (h - 239),
    h,
    -1210.79 + 0.8 * u + 0.6 * v - 0.00019 * (h - 239),
  ];
}

const limestone: Color = [0.64, 0.65, 0.64];
const edge: Color = [0.018, 0.021, 0.027];

export function buildOperaDetails() {
  const g = new DetailGeometry();
  // The glass chamfers finish below the four projecting stone walls.
  for (const [u0, v0, u1, v1, top] of [
    [19.95, -28.41, 27.98, -20.5, 227.82],
    [28.38, 19.79, 20.55, 27.99, 228.49],
    [-19.78, 28.37, -27.74, 20.25, 228.36],
    [-27.97, -20.15, -20.13, -28.28, 228.48],
  ]) {
    const mullion = (t: number, y: number) =>
      point(
        u0 + (u1 - u0) * t + Math.sign(u0) * 0.05,
        y,
        v0 + (v1 - v0) * t + Math.sign(v0) * 0.05,
      );
    for (let i = 0; i <= 6; i++) {
      g.beam(
        mullion(i / 6, 33),
        mullion(i / 6, top),
        0.115,
        [0.19, 0.26, 0.32],
        [0.006, 0.014, 0.024],
      );
    }
    g.beam(mullion(0, top), mullion(1, top), 0.32, limestone, edge);
  }
  // The slight skew of each wall matters for the projecting restaurant piers.
  for (const [alongU, start, end, depth0, depth1] of [
    [1, -20.13, 19.94, -29.94, -30.09],
    [1, -19.78, 20.56, 30.21, 30.26],
    [0, -20.51, 19.79, 29.37, 29.52],
    [0, -20.14, 20.25, -29.26, -29.11],
  ]) {
    const wall = (s: number, y: number, d: number) => {
      const depth =
        depth0 + ((depth1 - depth0) * (s - start)) / (end - start) + Math.sign(depth0) * d;
      return alongU ? point(s, y, depth) : point(depth, y, s);
    };
    for (let i = 0; i <= 10; i++) {
      const s = -16.5 + i * 3.3;
      g.beam(wall(s, 218, 0.24), wall(s, 227.5, 0.24), 0.62, limestone, edge);
    }
    for (const y of [218, 227.5]) {
      g.beam(wall(-16.8, y, 0.23), wall(16.8, y, 0.23), 0.68, limestone, edge);
    }
    g.beam(
      wall(-16.5, 222.5, 0.09),
      wall(16.5, 222.5, 0.09),
      0.23,
      [0.17, 0.21, 0.23],
      [0.02, 0.016, 0.012],
    );
    g.beam(wall(start, 239, 0), wall(end, 239, 0), 0.38, limestone, edge);
    for (const s of [start, end]) {
      g.beam(wall(s, 33, 0), wall(s, 239, 0), 0.34, limestone, edge);
    }
  }
  return g.build();
}

export const OPERA_FACADE = /* glsl */ `
  mat2 axes = mat2(0.6,-0.8,0.8,0.6);
  vec2 local = axes*(vPos.xz-vec2(-5895.91,-1210.79)+vec2(0.00092,0.00019)*(h-239.0));
  vec2 facing = abs(axes*n.xz);
  bool alongU = facing.y > facing.x;
  float run = alongU ? local.x : local.y;
  float depth = alongU ? local.y : local.x;
  float front = step(28.9,abs(depth))*step(0.96,max(facing.x,facing.y));
  float corner = step(0.56,min(facing.x,facing.y))*step(46.0,abs(local.x)+abs(local.y))
    *(1.0-step(228.6,h));
  // Ten punched windows across each face. Two taller rows share the
  // projecting stone frame under the solid crown.
  float dining = step(218.0,h);
  float row = mix((h-214.0)/4.05,(h-218.0)/4.5,dining);
  vec2 grid = vec2((run+16.5)/3.3,row);
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  vec2 uv = fract(grid);
  float fade = smoothstep(0.3,0.95,max(pixel.x,pixel.y));
  float bank = front*step(40.0,h)*step(abs(run),16.5)*(1.0-step(214.0,h)+dining)*(1.0-step(227.0,h));
  vec2 lo = mix(vec2(0.185,0.24),vec2(0.083,0.05),dining);
  vec2 pane = paneCoverage(uv,pixel,lo,1.0-lo);
  vec2 reveal = paneCoverage(uv,pixel,lo-0.044,1.044-lo);
  float glass = pane.x*pane.y*bank;
  vec2 cell = floor(grid)+vec2((alongU ? 0.0 : 27.0)+step(0.0,depth)*53.0,0.0);
  vec2 suite = vec2(floor(cell.x/3.0),cell.y);
  float blind = mix(smoothstep(0.44,0.49,uv.y-0.34*hash21(cell+7.0)),0.26,fade)*(1.0-dining);
  float joint = max(skyLine(h/2.025,0.012),skyLine(run/1.65,0.012));
  vec3 stone = vec3(0.62,0.635,0.63)*(1.0-0.23*joint);
  stone *= 1.0-0.57*bank*reveal.x*reveal.y;
  vec3 finish = mix(stone,mix(vec3(0.026,0.053,0.082),vec3(0.19,0.23,0.26),blind),glass);
  float rail = skyLine((h-214.0)/4.05,0.031);
  vec3 blue = mix(vec3(0.019,0.055,0.088),vec3(0.077,0.188,0.285),smoothstep(35.0,228.0,h));
  finish = mix(finish,blue*(1.0-0.58*rail),corner);
  float vent = step(239.05,h);
  finish = mix(finish,vec3(0.26,0.28,0.29)*(1.0-0.46*skyLine(h/0.49,0.17)),vent);
  float lamp = step(0.58-0.3*dining,hash21(suite))*(0.57+0.43*hash21(cell+3.7));
  lamp = mix(lamp,0.33+0.23*dining,fade);
  vec3 light = mix(vec3(0.79,0.89,1.0),vec3(1.0,0.67,0.36),dining);
  vec3 glow = light*glass*lamp*(0.4-0.19*blind)+finish*0.022;
  glow += corner*vec3(0.004,0.012,0.023)*(1.0-0.7*rail);
  // The cultural complex shares the tower ID. Keep its original materials.
  float tower = smoothstep(32.75,34.0,h)*step(max(abs(local.x),abs(local.y)),31.0);
  albedo = mix(albedo,finish,tower*wall);
  reflection *= mix(1.0,0.17*glass,tower);
  emissive = mix(emissive,glow*wall*uLights,tower);
`;
