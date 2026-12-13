import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// In the tower axes, the two end walls are at -27 and +26.43 m.
// Include the slight shift between the ground and roof in the city tile.
function point(x: number, h: number, z: number): Point {
  return [
    -5126.308 + 0.94268 * x - 0.33284 * z - 0.0008 * h,
    h,
    -2331.805 + 0.33284 * x + 0.94268 * z - 0.00034 * h,
  ];
}

const porcelain: Color = [0.66, 0.68, 0.68];
const rim: Color = [0.016, 0.019, 0.024];
export function buildNomuraDetails() {
  const g = new DetailGeometry();
  for (const side of [-1, 1]) {
    const positive = side > 0;
    const x = positive ? 17.9 : -17.53;
    for (let i = 0; i <= 24; i++) {
      const z = -25.6 + (i * 51.2) / 24;
      g.beam(
        point(x + side * 0.105, 6, z),
        point(x + side * 0.105, 211.9, z),
        0.26,
        porcelain,
        rim,
      );
    }
    for (const y of [6, 194, 199, 211.9]) {
      g.beam(point(x, y, -25.7), point(x, y, 25.7), 0.48, porcelain, rim);
    }
    const end = positive ? 26.43 : -27;
    const center = positive ? 0.14 : 0.52;
    const front = positive ? 29.02 : -29.8;
    for (const wing of [-1, 1]) {
      for (let i = 0; i <= 6; i++) {
        const u = center + wing * (5.2 + i * 1.85);
        g.beam(
          point(u, 6, end + side * 0.12),
          point(u, 211.9, end + side * 0.12),
          0.28,
          porcelain,
          rim,
        );
      }
      // A recessed grille between two projecting edges on the service core.
      const vent = center + wing * 1.74;
      for (const offset of [-0.48, 0.48]) {
        const u = vent + offset;
        g.beam(
          point(u, 0.3, front + side * 0.16),
          point(u, 189, front + side * 0.16),
          0.34,
          porcelain,
          rim,
        );
      }
      const a = center + wing * 5.2,
        b = center + wing * 16.3;
      for (const y of [6, 194, 199, 211.9]) {
        g.beam(point(a, y, end), point(b, y, end), 0.54, porcelain, rim);
      }
    }
    g.beam(
      point(center - 4.97, 189, front),
      point(center + 4.97, 189, front),
      0.44,
      porcelain,
      rim,
    );
  }
  return g.build();
}

export const NOMURA_FACADE = /* glsl */ `
  mat2 axes = mat2(0.9433,-0.3331,0.3331,0.9433);
  vec2 local = axes*(vPos.xz-vec2(-5126.308,-2331.805)+h*vec2(0.0008,0.00034));
  vec2 facing = abs(axes*n.xz);
  float side = step(0.96,facing.x)*step(17.0,abs(local.x))*step(abs(local.y),25.6);
  float end = step(0.96,facing.y);
  float across = abs(local.x - (local.y>0.0 ? 0.14 : 0.52));
  float bank = side + end*step(5.2,across)*step(across,16.3)*step(25.9,abs(local.y));
  float dining = step(199.0,h);
  float run = mix((across-5.2)/1.85,(local.y+25.6)*24.0/51.2,side);
  float row = mix((h-194.0)/4.0,(h-199.0)/5.25,dining);
  vec2 grid = vec2(run,row);
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  vec2 uv = fract(grid);
  vec2 pane = paneCoverage(uv,pixel,vec2(0.095,0.17-0.10*dining),vec2(0.905,0.80+0.12*dining));
  float glazing = bank*pane.x*pane.y*(1.0-step(194.0,h)+dining)*(1.0-step(209.5,h));
  float fade = smoothstep(0.32,0.95,max(pixel.x,pixel.y));
  vec2 cell = floor(grid)+vec2(53.0*step(0.0,local.x)+97.0*step(0.0,local.y)*(1.0-side),0.0);
  float blind = mix(smoothstep(0.46,0.51,uv.y-0.44*hash21(cell+1.0)),0.23,fade)*(1.0-dining);
  vec3 glass = mix(vec3(0.032,0.134,0.183),vec3(0.25,0.35,0.37),blind);
  float joint = max(skyLine(run,0.018)*bank,skyLine(row,0.012));
  vec3 finish = mix(vec3(0.62,0.64,0.64)*(1.0-0.28*joint),glass,glazing);
  float grille = end*step(28.5,abs(local.y))*step(abs(across-1.74),0.37)*(1.0-step(189.0,h));
  float plant = step(211.9,h);
  float slat = skyLine(h/0.48,0.15);
  finish = mix(finish,vec3(0.36,0.39,0.40)*(1.0-0.38*slat),plant);
  finish = mix(finish,vec3(0.046,0.059,0.07)*(1.0+1.8*slat),grille);
  float tower = smoothstep(5.0,6.0,h);
  albedo = mix(albedo,finish,tower*wall);
  reflection *= mix(1.0,0.28*glazing,tower);
  vec2 suite = vec2(floor(cell.x/4.0),cell.y);
  float on = step(0.61-0.28*dining,hash21(suite));
  float lamp = mix(on*(0.55+0.45*hash21(cell+2.0)),0.30+0.22*dining,fade);
  vec3 light = mix(vec3(0.82,0.92,1.0),vec3(1.0,0.63,0.31),dining);
  vec3 glow = light*glazing*lamp*(0.36-0.19*blind)+finish*0.023;
  emissive = emissive*(1.0-tower)+glow*tower*wall*uLights;
`;
