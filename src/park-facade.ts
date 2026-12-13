import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Surveyed stepped elevations. The broad office faces retreat once at
// the hotel and again at the glazing under the roof trusses.
const elevations = [
  // Along east, centre, half span, office depth, first setback height,
  // upper depth, second setback height, atrium depth, parapet height, screen centre.
  [0, 0.05, 10.24, 23.39, 155.6, 20.2, 205.2, 17, 216.7, 0],
  [0, 0.09, 10.33, -22.96, 155.6, -19.76, 204.9, -16.55, 216.7, 0],
  [0, -37.92, 10.01, 9.48, 139.7, 7.37, 184.15, 4.26, 195.5, -38.2],
  [0, -38.44, 10.57, -36.08, 139.3, -32.76, 183.3, -29.52, 195.5, -38.2],
  [0, -76.8, 10.38, -2.15, 124.1, -5.82, 160.2, -8.59, 173.5, -76.75],
  [0, -76.61, 10.36, -48.77, 124.1, -45.48, 160.2, -42.19, 173.5, -76.75],
  [1, 0.71, 10.49, 23.07, 157.4, 20, 205.45, 17, 216.7, 0.2],
  [1, -25.25, 10.2, -99.69, 123.8, -96.6, 161.1, -93.52, 173.5, -25.4],
];
const stone: Color = [0.43, 0.437, 0.44];
const trim: Color = [0.016, 0.019, 0.024];
const steel: Color = [0.19, 0.24, 0.29];
const pitch = 4.1;

export function buildParkFacade() {
  const g = new DetailGeometry();
  for (const [
    alongEast,
    centre,
    half,
    outer,
    first,
    inner,
    second,
    atrium,
    roof,
    mid,
  ] of elevations) {
    const sign = Math.sign(outer - inner);
    const point = (run: number, y: number, depth: number): Point => {
      const x = alongEast ? run : depth,
        z = alongEast ? depth : run;
      const scale = 1 / (0.981 ** 2 + 0.194 ** 2);
      return [
        -5524.3 + scale * (0.981 * x + 0.194 * z) - 0.00085 * y,
        y,
        -1463.4 + scale * (-0.194 * x + 0.981 * z) - 0.000305 * y,
      ];
    };
    for (const [base, top, d] of [
      [28, first, outer],
      [first, second, inner],
    ]) {
      const edge = (y: number, offset: number) =>
        [
          point(centre - half, y, d + sign * offset),
          point(centre + half, y, d + sign * offset),
        ] as const;
      for (let y = 28 + Math.ceil((base - 28) / pitch) * pitch; y < top - 0.6; y += pitch) {
        g.quad([...edge(y, 0.48), ...edge(y + 0.32, 0.48)], stone, trim);
        g.quad([...edge(y + 0.32, -0.12), ...edge(y + 0.32, 0.48)], stone, trim);
        g.quad([...edge(y, -0.12), ...edge(y, 0.48)], steel, [0.004, 0.005, 0.007]);
      }
      g.beam(...edge(top, 0.1), 0.48, stone, trim);
    }
    // The glazed screens lie on the innermost step. Keep the uprights
    // short of the projecting hotel volume on the floors below.
    const screen = (x: number, below: number, lift = 0.15) =>
      point(mid + x, roof - below, atrium + sign * lift);
    const bottom = roof - second - 0.18;
    for (let i = -5; i <= 5; i++) {
      g.beam(screen(i * 2.05, 0.5), screen(i * 2.05, bottom), 0.13, steel, trim);
    }
    for (let y = 0.6; y < bottom; y += 2.4) {
      g.beam(screen(-10.25, y), screen(10.25, y), 0.13, steel, trim);
    }
    for (const x of [-10.25, 10.25]) {
      g.beam(screen(0, 2, 0.3), screen(x, 9.38, 0.3), 0.32, stone, [0.065, 0.066, 0.065]);
    }
    g.beam(screen(-10.25, 9.38, 0.3), screen(10.25, 9.38, 0.3), 0.28, stone, trim);
  }
  return g.build();
}

// The glazing spans 11–13 m depending on the setback. Exclude the
// inward-facing connections between towers, which have no steel frame.
const screens = elevations
  .map(([alongEast, , , , , , second, atrium, roof, mid]) => {
    const normal = alongEast ? 'y' : 'x';
    const along = alongEast ? 'x' : 'y';
    return `
  if(abs(q.${normal} - (${atrium.toFixed(2)}))<0.28 && abs(q.${along} - (${mid.toFixed(2)}))<10.27
     && abs(facing.${normal})>0.95 && h>=${second.toFixed(2)} && h<=${roof.toFixed(2)}) {
    screen=1.0;
    across=q.${along} - (${mid.toFixed(2)});
  }`;
  })
  .join('\n');

// A section is selected in the tower axes, not by latitude alone. At
// the two exposed ends the facade extends past the nominal block width.
export const PARK_FACADE = /* glsl */ `
  mat2 axes = mat2(0.981,0.194,-0.194,0.981);
  vec2 q = axes*(vPos.xz-vec2(-5524.3,-1463.4)+h*vec2(0.00085,0.000305));
  float block = clamp(floor(-q.y/38.4+0.5),0.0,2.0);
  float roof = block<0.5 ? 216.7 : (block<1.5 ? 195.5 : 173.5);
  vec2 local = q+vec2(12.7,38.4)*block;
  vec2 facing = axes*n.xz;
  bool side = abs(facing.x)>0.7;
  float run = side ? local.y : local.x;
  float depth = roof-h;
  vec2 grid = vec2(run/3.48,(h-28.0)/${pitch});
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  float fade = smoothstep(0.3,0.93,max(pixel.x,pixel.y));
  float hotel = step(159.0,h);
  float strip = step(abs(run),10.42);
  vec2 lo = mix(vec2(0.165,0.21),vec2(0.04,0.19),strip);
  vec2 pane = paneCoverage(fract(grid),pixel,lo,vec2(1.0)-lo);
  float frame = skyLine(grid.x-0.5,0.018);
  float glass = pane.x*pane.y*(1.0-frame);
  vec2 cell = floor(grid)+vec2(41.0*block+17.0*step(0.0,side?local.x:local.y)+(side?0.0:11.0),0.0);
  float blind = mix(smoothstep(0.46,0.51,fract(grid.y)-0.4*hash21(cell+7.0)),0.24,fade);
  float seam = max(skyLine(grid.x*2.0,0.02),skyLine(grid.y*2.0,0.018));
  vec3 wallStone = vec3(0.405,0.417,0.425)*(1.0-0.23*seam);
  vec3 finish = mix(wallStone,mix(vec3(0.026,0.053,0.084),vec3(0.19,0.22,0.23),blind),glass);
  vec2 suite = vec2(mix(floor(cell.x/3.0),cell.x,hotel),cell.y);
  float lit = step(0.62,hash21(suite))*(0.49+0.51*hash21(cell+2.0));
  vec3 warm = vec3(1.0,0.68,0.36);
  vec3 light = mix(vec3(0.76,0.86,1.0),warm,hotel);
  vec3 glow = light*glass*mix(lit,0.28,fade)*(0.36-0.20*blind)+0.028*finish;
  float screen = 0.0;
  float across = 0.0;
  ${screens}
  float aa = max(0.12,pixel.y*4.1+pixel.x*2.5);
  float triangle = smoothstep(-aa,aa,depth-2.0-abs(across)*0.72)*(1.0-smoothstep(9.2,9.6,depth));
  finish = mix(finish,mix(vec3(0.052,0.133,0.19),vec3(0.16,0.26,0.31),triangle),screen);
  glow = mix(glow,vec3(0.009,0.018,0.028)+warm*0.135*triangle,screen);
  // Keep the cool backlight on the sloping glass above the warm atrium.
  float ribs = max(skyLine(dot(vPos.xz,tangent)/2.05,0.078),skyLine(depth/2.4,0.062));
  float lantern = smoothstep(-0.6,1.0,-depth)*exp(min(depth,0.0)/11.0)
    *(1.0-smoothstep(0.78,0.97,abs(n.y)));
  vec3 truss = vec3(0.68,0.78,0.89)*lantern*(0.18-0.145*ribs)*(0.64+0.36*abs(n.x));
  float tower = smoothstep(26.0,28.0,h);
  albedo = mix(albedo,finish,tower*wall*step(0.0,depth));
  reflection *= mix(1.0,0.17*glass*(1.0-screen),tower);
  emissive = mix(emissive*0.68,(glow*wall*step(0.0,depth)+truss)*uLights,tower);
`;
