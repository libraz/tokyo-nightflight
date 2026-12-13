import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Outer walls measured in the Shinjuku tile, north to south. Each side
// steps back twice, before the central roof of the same section.
const wings = [
  [-24.05, -38.73, -24.1, -18.13, -35.57, -21.51, 72.6, 96.1],
  [-23.88, -13.47, -23.74, 7.09, -9.68, 4.25, 92.7, 117.21],
  [-23.58, 11.52, -23.26, 33.2, 19.46, 29.73, 112.71, 136.71],
  [24.52, -38.86, 24.49, -18.16, -35.27, -21.48, 72.33, 97.02],
  [24.65, -12.9, 24.67, 7.86, -9.95, 4.11, 92.14, 117.24],
  [24.71, 11.96, 24.51, 33.8, 15.74, 29.62, 112.75, 136.75],
].map(([x0, start, x1, end, left, right, ledge, top]) => ({
  x0,
  start,
  x1,
  end,
  left,
  right,
  ledge,
  top,
  bays: Math.round((right - left) / 3.5),
}));

const granite: Color = [0.43, 0.421, 0.405];
const edge: Color = [0.02, 0.023, 0.029];

function project(east: number, h: number, south: number): Point {
  const scale = 1 / (0.981 ** 2 + 0.196 ** 2);
  return [
    -5424 + (0.981 * east + 0.196 * south) * scale - 0.00085 * h,
    h,
    -1773 + (-0.196 * east + 0.981 * south) * scale - 0.00028 * h,
  ];
}

export function buildCityHallTwoDetails() {
  const g = new DetailGeometry();
  for (const { x0, start, x1, end, left, right, ledge, top, bays } of wings) {
    const point = (south: number, h: number, depth: number): Point => {
      const east = x0 + ((x1 - x0) * (south - start)) / (end - start) + Math.sign(x0) * depth;
      return project(east, h, south);
    };
    for (let i = 0; i <= bays; i++) {
      const s = left + ((right - left) * i) / bays;
      const outer = i === 0 || i === bays;
      g.beam(point(s, 10, 0.14), point(s, top, 0.14), outer ? 0.54 : 0.32, granite, edge);
    }
    for (const s of [start, end])
      g.beam(point(s, 10, 0.16), point(s, ledge, 0.16), 0.52, granite, edge);
    for (const [from, to, h] of [
      [start, end, ledge],
      [left, right, top],
      [start, end, 10],
    ]) {
      g.beam(point(from, h, 0.18), point(to, h, 0.18), 0.6, granite, edge);
    }
    // A darker lintel ties every five storeys together.
    for (let h = 30.5; h < top - 2; h += 20.5) {
      if (Math.abs(h - ledge) < 2) continue;
      g.beam(
        point(h < ledge ? start : left, h, 0.1),
        point(h < ledge ? end : right, h, 0.1),
        0.34,
        [0.23, 0.25, 0.27],
        [0.006, 0.008, 0.012],
      );
    }
  }
  // The highest screen folds inward at the middle of all four sides.
  const crown = [
    [-2.6, 0.2],
    [0.6, 3.3],
    [3.6, 0.2],
    [23, 19.4],
    [19.5, 22.9],
    [22.7, 26],
    [3.7, 45.1],
    [0.5, 41.9],
    [-2.6, 45],
    [-22, 25.9],
    [-18.7, 22.6],
    [-21.8, 19.6],
  ];
  for (const [i, [x, z]] of crown.entries()) {
    const [u, v] = crown[(i + 1) % crown.length];
    g.beam(project(x, 156.9, z), project(u, 156.9, v), 0.42, granite, [0.037, 0.041, 0.049]);
  }
  return g.build();
}

// Reuse the measured grid so the punched windows stay inside the piers.
const sections = wings
  .map(
    ({ x0, start, end, left, right, ledge, top, bays }, i) => `
  if (local.x*${Math.sign(x0)}.0>23.0 && local.y>=${start} && local.y<=${end}) {
    section = ${i}.0;
    float s = clamp(local.y,${left},${right});
    bay = (s - (${left}))*${bays}.0/${(right - left).toFixed(3)};
    if(local.y<${left}) bay = (local.y - (${left}))/${(left - start).toFixed(3)};
    if(local.y>${right}) bay += (local.y - (${right}))/${(end - right).toFixed(3)};
    ceiling = s==local.y ? ${top} : ${ledge};
  }`,
  )
  .join('\n');

export const CITY_HALL_TWO_FACADE = /* glsl */ `
  mat2 axes = mat2(0.981,0.196,-0.196,0.981);
  vec2 local = axes*(vPos.xz-vec2(-5424.0,-1773.0)+h*vec2(0.00085,0.00028));
  vec2 facing = axes*n.xz;
  float ceiling = local.y < -19.5 ? 112.0 : (local.y < 6.0 ? 133.0 : 148.0);
  float section = floor(0.5+4.0*facing.x+8.0*facing.y)+10.0;
  float bay = dot(local,vec2(-facing.y,facing.x))/3.45;
  if (abs(facing.x)>0.96) {
    ${sections}
  }
  vec2 grid = vec2(bay,(h-10.0)/4.1);
  vec2 pixel = max(fwidth(grid),vec2(0.001));
  vec2 uv = fract(grid);
  float fade = smoothstep(0.30,0.92,max(pixel.x,pixel.y));
  // Keep the final row of windows whole below each coping.
  float offices = step(10.0,h)*step(10.0+(floor(grid.y)+0.9)*4.1,ceiling-0.4);
  vec2 pane = paneCoverage(uv,pixel,vec2(0.135,0.22),vec2(0.865,0.81));
  float frame = max(skyLine(bay-0.5,0.019),skyLine(grid.y-0.65,0.016));
  float glass = pane.x*pane.y*(1.0-frame)*offices;
  vec2 cell = floor(grid)+vec2(19.0*section,0.0);
  float shade = mix(smoothstep(0.49,0.53,uv.y-0.3*hash21(cell+4.2)),0.25,fade);
  float joint = max(skyLine(bay*4.0,0.032),skyLine(grid.y*4.0,0.03));
  float stripe = skyLine(bay,0.085);
  vec3 stone = mix(vec3(0.39,0.39,0.38),vec3(0.20,0.22,0.245),stripe);
  stone *= (1.0-0.29*joint)*(1.0-0.29*skyLine(grid.y/5.0,0.021));
  vec3 window = mix(vec3(0.033,0.062,0.092),vec3(0.16,0.19,0.213),shade);
  vec3 finish = mix(stone,window,glass);
  float plant = smoothstep(ceiling,ceiling+1.0,h);
  finish = mix(finish,vec3(0.24,0.255,0.27)*(1.0-0.44*skyLine(h/0.56,0.16)),plant);
  float on = step(0.69,hash21(vec2(floor(cell.x/2.0),cell.y)));
  float power = mix(on*(0.39+0.61*hash21(cell+5.1)),0.215,fade);
  vec3 glow = vec3(0.87,0.92,1.0)*glass*power*(0.32-0.19*shade)+0.042*finish;
  float tower = smoothstep(9.0,10.0,h);
  albedo = mix(albedo,finish,tower*wall);
  reflection *= mix(1.0,0.19*glass,tower);
  float foyer = floorZone(h,2.0,9.0);
  vec2 pos = vec2(dot(vPos.xz,tangent),h);
  float lobby = roomBank(pos,max(fwidth(pos),vec2(0.06)),vec2(2.4,4.6),4.0,0.51);
  vec3 base = emissive*(0.045+0.16*foyer)+vec3(1.0,0.68,0.36)*foyer*0.15*lobby*wall*uLights;
  emissive = mix(base,glow*wall*uLights,tower);
`;
