import { addSouthWing } from './keio-south.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// The two wings share a feature ID. Sections are measured at 120 m from
// the Shinjuku tile, in axes parallel to the hotel's street front.
function point(x: number, y: number, z: number): Point {
  const east = x - (y - 120) * 0.00075;
  const south = z - (y - 120) * 0.0005;
  const scale = 1 / (0.981 ** 2 + 0.196 ** 2);
  return [
    -5230 + scale * (0.981 * east + 0.196 * south),
    y,
    -2015 + scale * (-0.196 * east + 0.981 * south),
  ];
}

const ivory: Color = [0.62, 0.61, 0.56];
const rim: Color = [0.034, 0.032, 0.029];
const shadow: Color = [0.006, 0.008, 0.012];

export function buildKeioDetails() {
  const g = new DetailGeometry();
  // The long elevations step in opposite directions. Keep the piers on
  // the same 16-room grid as the curtains and the lights.
  for (const side of [-1, 1]) {
    const east = side > 0;
    const start = east ? -39.16 : -16.68;
    const edge = (z: number, y: number, depth: number) => {
      const x = east ? 14.26 - (z + 40.05) * 0.0142 : -13.72 + (z + 17.28) * 0.0076;
      return point(x + side * depth, y, z);
    };
    for (let i = 0; i <= 16; i++) {
      const z = start + 3.55 * i;
      g.beam(edge(z, 39, 0.1), edge(z, 144.6, 0.1), 0.24, ivory, rim);
    }
    for (const y of [39, 144.6, 156, 160, 166.5]) {
      g.beam(edge(start - 0.48, y, 0.16), edge(start + 57.28, y, 0.16), 0.39, ivory, rim);
    }
  }
  // Stacked projecting landings on the narrow north face. Closed slab
  // edges and shaded soffits stay visible when flying past from below.
  const landing = (x: number, y: number, d: number) => point(x, y, -40.23 + 0.013 * x - d);
  g.quad(
    [landing(1, 38, 0.05), landing(8, 38, 0.05), landing(1, 166, 0.05), landing(8, 166, 0.05)],
    [0.048, 0.065, 0.086],
    shadow,
  );
  for (let i = 0; i < 39; i++) {
    const y = 39 + i * 3.3;
    for (const h of [y - 0.25, y]) {
      g.quad(
        [landing(1, h, -0.1), landing(8, h, -0.1), landing(1, h, 1.86), landing(8, h, 1.86)],
        ivory,
        shadow,
      );
    }
    g.beam(landing(1, y + 0.21, 1.72), landing(8, y + 0.21, 1.72), 0.93, ivory, rim);
    for (const x of [1, 8])
      g.beam(landing(x, y + 0.21, 0), landing(x, y + 0.21, 1.73), 0.92, ivory, rim);
  }
  addSouthWing(g, point);
  return g.build();
}

// One switch for both panes of each guest room, with curtains drawn to
// different positions. The banquet and lounge floors use wider light banks.
export const KEIO_FACADE = /* glsl */ `
  vec2 q = vPos.xz - vec2(-5230.0, -2015.0);
  vec2 axis = vec2(0.981, -0.196);
  vec2 local = vec2(dot(q,axis), dot(q,vec2(-axis.y,axis.x)))
    + (h - 120.0) * vec2(0.00075,0.0005);
  float facing = dot(n.xz, axis);
  float longFace = smoothstep(0.9,0.98,abs(facing));
  bool mainWing = local.y < 44.5;
  float first = mainWing ? 39.0 : 43.0;
  float last = mainWing ? 144.6 : 129.4;
  float pitch = mainWing ? 3.30 : 3.60;
  float width = mainWing ? 3.55 : 3.80;
  float start = mainWing ? (facing > 0.0 ? -39.16 : -16.68) : 48.55;
  // The two short returns on the main wing have six more rooms each.
  bool inset = mainWing && (facing < 0.0 ? local.x > -8.0 : local.x < 9.0);
  if (inset) start = facing < 0.0 ? -39.5 : 19.74;
  float count = mainWing ? (inset ? 6.0 : 16.0) : 10.0;
  float roomFace = mainWing ? longFace : longFace * step(12.0,abs(local.x - 26.4));
  vec2 grid = vec2((local.y-start)/width, (h-first)/pitch);
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  vec2 cell = floor(grid) + vec2(facing > 0.0 ? 31.0 : 71.0, mainWing ? (inset ? 83.0 : 0.0) : 57.0);
  vec2 uv = fract(grid);
  float rooms = roomFace * step(first,h) * (1.0-step(last,h))
    * step(0.0,grid.x) * (1.0-step(count,grid.x));
  vec2 opening = paneCoverage(uv,pixel,vec2(0.089,0.22),vec2(0.911,0.84));
  float glass = opening.x * opening.y * (1.0-skyLine(grid.x-0.5,0.018)) * rooms;
  float distant = smoothstep(0.30,0.95,max(pixel.x,pixel.y));
  float gap = 0.04 + 0.42 * hash21(cell+2.5);
  float curtains = smoothstep(gap-0.035,gap+0.035,abs(uv.x-0.5));
  curtains = mix(curtains,0.45,distant);
  float on = step(0.63,hash21(cell));
  float roomLight = mix(on * (0.22 + 0.78 * hash21(cell+4.1)),0.225,distant);
  float panels = max(skyLine(grid.y,0.017),skyLine(grid.x,0.012));
  vec3 stone = vec3(0.57,0.56,0.51) * (1.0 - 0.26 * panels);
  vec3 window = mix(vec3(0.044,0.081,0.116),vec3(0.21,0.23,0.24),curtains);
  vec3 finish = mix(stone,window,glass);
  vec3 warm = vec3(1.0,0.72,0.45);
  vec3 glow = mix(warm,vec3(0.69,0.82,1.0),0.47 * mix(hash21(cell+9.2),0.5,distant))
    * roomLight * glass * (0.53 - 0.32 * curtains);
  // Three bands of tall glass with solid mechanical floors between them.
  float events = mainWing ? longFace * (floorZone(h,145.0,155.6)
    + floorZone(h,156.4,159.8) + floorZone(h,163.0,166.5)) : 0.0;
  float bays = events * (1.0 - skyLine(local.y / 2.2,0.058))
    * (1.0 - skyLine((h-145.0)/3.62,0.075));
  finish = mix(finish,vec3(0.056,0.093,0.125),bays);
  glow += warm * bays * (0.065 + 0.24 * roomBank(vec2(local.y,h-145.0),
    pixel*vec2(width,pitch),vec2(2.2,3.62),5.0,0.58));
  float plant = smoothstep(last+0.2,last+1.1,h) * (1.0 - events) * longFace;
  finish = mix(finish,vec3(0.32,0.33,0.32) * (1.0 - 0.37 * skyLine(h/0.62,0.16)),plant);
  float tower = smoothstep(first-3.0,first,h);
  albedo = mix(albedo,finish,tower * wall);
  reflection *= 1.0 - tower * (1.0 - 0.22 * max(glass,bays));
  float podium = floorZone(h,3.0,26.0);
  vec3 foyer = warm * podium * 0.22 * roomBank(vec2(dot(vPos.xz,tangent),h),
    max(fwidth(vec2(dot(vPos.xz,tangent),h)),vec2(0.06)),vec2(2.5,5.0),4.0,0.52);
  emissive = emissive * (0.045 + 0.30 * podium) * (1.0 - tower)
    + (foyer + tower * (glow + vec3(0.008,0.010,0.015) * (1.0 - 0.38 * panels))) * wall * uLights;
`;
