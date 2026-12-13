import { frontage } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const GINZA_SIX_ID = 'bldg_58ff3629-5005-4c97-973d-10fea38840f4';

const ROOF_Y = 56.4;

// The four main corners follow the surveyed PLATEAU footprint. The first long
// face is the Chuo-dori elevation and gives shop signs a shared local axis.
const FOOTPRINT = [
  [1098.06, 202.72],
  [1023.7, 289.22],
  [1077.56, 335.31],
  [1160.9, 256.98],
] as const;

/** Local frontage coordinates for GINZA SIX signs and storefront panels. */
export const ginzaSixPoint = frontage(...FOOTPRINT[0], ...FOOTPRINT[1]);

type Edge = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  length: number;
  nx: number;
  nz: number;
};

const EDGES: Edge[] = FOOTPRINT.map(([ax, az], index) => {
  const [bx, bz] = FOOTPRINT[(index + 1) % FOOTPRINT.length];
  const dx = bx - ax;
  const dz = bz - az;
  const length = Math.hypot(dx, dz);
  return { ax, az, bx, bz, length, nx: -dz / length, nz: dx / length };
});

function onEdge(edge: Edge, u: number, y: number, depth = 0): Point {
  return [
    edge.ax + (edge.bx - edge.ax) * u + edge.nx * depth,
    y,
    edge.az + (edge.bz - edge.az) * u + edge.nz * depth,
  ];
}

function frontOnEdge(edge: Edge, distance: number, y: number, depth = 0): Point {
  return onEdge(edge, distance / edge.length, y, depth);
}

function panel(
  mesh: DetailGeometry,
  edge: Edge,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  mesh.quad(
    [
      frontOnEdge(edge, left, bottom, depth),
      frontOnEdge(edge, right, bottom, depth),
      frontOnEdge(edge, left, top, depth),
      frontOnEdge(edge, right, top, depth),
    ],
    day,
    night,
  );
}

const BRONZE: Color = [0.53, 0.39, 0.25];
const BRONZE_NIGHT: Color = [0.12, 0.065, 0.025];
const CHAMPAGNE: Color = [0.72, 0.62, 0.43];
const CHAMPAGNE_NIGHT: Color = [0.21, 0.125, 0.044];
const SOFFIT: Color = [0.39, 0.35, 0.3];
const SOFFIT_NIGHT: Color = [0.025, 0.022, 0.018];
const GLASS: Color = [0.09, 0.145, 0.17];
const GLASS_NIGHT: Color = [0.024, 0.052, 0.065];

function addEave(mesh: DetailGeometry, y: number, overhang: number, width: number): void {
  for (const edge of EDGES) {
    const inner = 0.24;
    const outer = overhang;
    // Broad soffit and a crisp metal fascia give each terrace a deep shadow line.
    mesh.quad(
      [
        frontOnEdge(edge, 0, y - width * 0.42, inner),
        frontOnEdge(edge, edge.length, y - width * 0.42, inner),
        frontOnEdge(edge, 0, y - width * 0.42, outer),
        frontOnEdge(edge, edge.length, y - width * 0.42, outer),
      ],
      SOFFIT,
      SOFFIT_NIGHT,
    );
    mesh.beam(
      frontOnEdge(edge, 0, y, outer),
      frontOnEdge(edge, edge.length, y, outer),
      width,
      BRONZE,
      BRONZE_NIGHT,
    );
    mesh.beam(
      frontOnEdge(edge, 0, y - width * 0.48, inner),
      frontOnEdge(edge, edge.length, y - width * 0.48, inner),
      0.16,
      CHAMPAGNE,
      CHAMPAGNE_NIGHT,
    );
  }
}

function addStorefronts(mesh: DetailGeometry): void {
  const fabrics: readonly [Color, Color][] = [
    [
      [0.46, 0.31, 0.2],
      [0.12, 0.045, 0.018],
    ],
    [
      [0.56, 0.52, 0.42],
      [0.11, 0.075, 0.038],
    ],
    [
      [0.2, 0.25, 0.29],
      [0.025, 0.045, 0.065],
    ],
    [
      [0.42, 0.4, 0.33],
      [0.075, 0.055, 0.026],
    ],
  ];
  for (const edge of EDGES) {
    const bays = Math.max(8, Math.round(edge.length / 5.8));
    const pitch = edge.length / bays;
    for (let bay = 0; bay < bays; bay++) {
      const left = bay * pitch + 0.32;
      const right = (bay + 1) * pitch - 0.32;
      const depth = 0.34;
      // A dark recessed shop window sits behind the stone piers.
      panel(mesh, edge, left, right, 1.1, 7.5, depth, GLASS, GLASS_NIGHT);
      panel(mesh, edge, left + 0.17, right - 0.17, 7.55, 8.05, depth + 0.04, BRONZE, BRONZE_NIGHT);
      mesh.beam(
        frontOnEdge(edge, left, 1.05, depth + 0.06),
        frontOnEdge(edge, right, 1.05, depth + 0.06),
        0.3,
        CHAMPAGNE,
        CHAMPAGNE_NIGHT,
      );
      mesh.beam(
        frontOnEdge(edge, left, 1.15, depth + 0.08),
        frontOnEdge(edge, left, 7.48, depth + 0.08),
        0.2,
        BRONZE,
        BRONZE_NIGHT,
      );
      mesh.beam(
        frontOnEdge(edge, right, 1.15, depth + 0.08),
        frontOnEdge(edge, right, 7.48, depth + 0.08),
        0.2,
        BRONZE,
        BRONZE_NIGHT,
      );

      // Individual luxury-house noren hang beneath the continuous canopy.
      const clothWidth = pitch * 0.53;
      const clothLeft = (left + right - clothWidth) / 2;
      const clothRight = clothLeft + clothWidth;
      const [clothDay, clothNight] = fabrics[(bay + Math.round(edge.length)) % fabrics.length];
      panel(mesh, edge, clothLeft, clothRight, 5.28, 7.46, depth + 0.14, clothDay, clothNight);
      const split = (clothLeft + clothRight) / 2;
      mesh.beam(
        frontOnEdge(edge, split, 5.35, depth + 0.19),
        frontOnEdge(edge, split, 7.45, depth + 0.19),
        0.08,
        CHAMPAGNE,
        CHAMPAGNE_NIGHT,
      );
      mesh.beam(
        frontOnEdge(edge, left - 0.12, 8.38, 0.72),
        frontOnEdge(edge, right + 0.12, 8.38, 0.72),
        0.3,
        BRONZE,
        BRONZE_NIGHT,
      );
    }
  }
}

function addFacade(mesh: DetailGeometry): void {
  for (const edge of EDGES) {
    // The continuous stainless canopies sit above a darker glazing band.
    panel(mesh, edge, 0, edge.length, 8.8, 55.9, 0.12, GLASS, GLASS_NIGHT);
    // Fine bronze fins and shallow floor ribbons articulate the upper glass.
    const fins = Math.round(edge.length / 3.2);
    for (let i = 1; i < fins; i++) {
      const distance = (edge.length * i) / fins;
      mesh.beam(
        frontOnEdge(edge, distance, 19.5, 0.24),
        frontOnEdge(edge, distance, 48.2, 0.24),
        0.18,
        BRONZE,
        BRONZE_NIGHT,
      );
    }
    for (let floor = 0; floor < 8; floor++) {
      const y = 20 + floor * 4.15;
      for (let bay = 0; bay < fins; bay++) {
        const left = (edge.length * bay) / fins;
        const right = (edge.length * (bay + 1)) / fins;
        const light: Color =
          (bay * 7 + floor * 13) % 17 < 5 ? [0.24, 0.22, 0.17] : [0.045, 0.068, 0.079];
        panel(mesh, edge, left + 0.12, right - 0.12, y + 0.35, y + 3.5, 0.2, GLASS, light);
      }
      mesh.beam(
        frontOnEdge(edge, 0, y, 0.57),
        frontOnEdge(edge, edge.length, y, 0.57),
        0.58,
        [0.65, 0.67, 0.68],
        [0.25, 0.23, 0.19],
      );
    }
  }

  // These broad terraces read as long eaves from the approach flight.
  addEave(mesh, 19.5, 2.4, 0.82);
  // Full-height boutique screens flank the central entrance on Chuo-dori.
  const front = EDGES[0];
  panel(mesh, front, 39, front.length - 39, 0.3, 19.2, 0.63, GLASS, [0.07, 0.085, 0.095]);
  for (let i = -5; i <= 5; i++) {
    const x = front.length / 2 + i * 3.35;
    mesh.beam(
      frontOnEdge(front, x, 0.4, 0.84),
      frontOnEdge(front, x, 19.3, 0.84),
      0.19,
      CHAMPAGNE,
      CHAMPAGNE_NIGHT,
    );
    if (i < 5) panel(mesh, front, x + 0.16, x + 3.19, 0.42, 6.75, 0.71, GLASS, [0.4, 0.27, 0.14]);
  }
  for (const [i, tone] of [0.78, 0.26, 0.6, 0.39, 0.81, 0.47].entries()) {
    const l = (i < 3 ? i * 13 : front.length - (6 - i) * 13) + 0.3;
    const day: Color = [tone, tone * 0.9, tone * 0.76];
    const night: Color = [tone * 0.46, tone * 0.33, tone * 0.2];
    panel(mesh, front, l, l + 12.4, 4.8, 18.9, 0.83, day, night);
    for (let j = 1; j < 12; j++) {
      const x = l + (j * 12.4) / 12;
      if (i % 2) panel(mesh, front, x, x + 0.22, 4.8, 18.9, 0.9, BRONZE, BRONZE_NIGHT);
      else
        panel(mesh, front, l, l + 12.4, 4.8 + j * 1.15, 4.88 + j * 1.15, 0.9, BRONZE, BRONZE_NIGHT);
    }
    panel(mesh, front, l + 2, l + 10.4, 5.2, 9.5, 0.98, GLASS, [0.07, 0.064, 0.052]);
    panel(mesh, front, l + 1.2, l + 11.2, 1.1, 4.5, 0.86, GLASS, [0.5, 0.32, 0.15]);
  }
  addEave(mesh, 49.6, 2.6, 1.05);
  addEave(mesh, 53.9, 3.25, 1.28);
}

function addGardenPath(mesh: DetailGeometry, points: readonly Point[], width: number): void {
  for (let index = 0; index < points.length - 1; index++) {
    const a = points[index];
    const b = points[index + 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    const nx = -dz / length;
    const nz = dx / length;
    mesh.quad(
      [
        [a[0] + (nx * width) / 2, a[1], a[2] + (nz * width) / 2],
        [b[0] + (nx * width) / 2, b[1], b[2] + (nz * width) / 2],
        [a[0] - (nx * width) / 2, a[1], a[2] - (nz * width) / 2],
        [b[0] - (nx * width) / 2, b[1], b[2] - (nz * width) / 2],
      ],
      [0.51, 0.48, 0.4],
      [0.035, 0.029, 0.018],
    );
  }
}

function addTree(mesh: DetailGeometry, x: number, z: number, size: number): void {
  const y = ROOF_Y + 0.08;
  const trunkTop = y + size * 0.64;
  const trunk: Color = [0.31, 0.2, 0.12];
  const trunkNight: Color = [0.025, 0.012, 0.006];
  mesh.beam([x, y, z], [x, trunkTop, z], 0.32, trunk, trunkNight);
  const foliage: readonly [Color, Color][] = [
    [
      [0.18, 0.32, 0.19],
      [0.012, 0.055, 0.018],
    ],
    [
      [0.24, 0.35, 0.2],
      [0.018, 0.058, 0.018],
    ],
    [
      [0.33, 0.35, 0.2],
      [0.035, 0.052, 0.014],
    ],
  ];
  const [leafDay, leafNight] =
    foliage[Math.floor(((x * 7 + z * 11) % foliage.length) + foliage.length) % foliage.length];
  const crownY = trunkTop + size * 0.1;
  const radius = size * 0.48;
  // Keep both triangles in a canopy on the same plane and in the same winding.
  mesh.quad(
    [
      [x, crownY + radius, z],
      [x + radius, crownY, z],
      [x - radius, crownY, z],
      [x, crownY - radius, z],
    ],
    leafDay,
    leafNight,
  );
  mesh.quad(
    [
      [x, crownY + radius * 0.88, z],
      [x, crownY, z + radius],
      [x, crownY, z - radius],
      [x, crownY - radius * 0.88, z],
    ],
    leafDay,
    leafNight,
  );
  mesh.quad(
    [
      [x - radius * 0.7, crownY + radius * 0.45, z - radius * 0.22],
      [x + radius * 0.7, crownY + radius * 0.45, z + radius * 0.22],
      [x - radius * 0.7, crownY - radius * 0.45, z - radius * 0.22],
      [x + radius * 0.7, crownY - radius * 0.45, z + radius * 0.22],
    ],
    leafDay,
    leafNight,
  );
  mesh.quad(
    [
      [x, crownY, z - radius],
      [x + radius, crownY, z],
      [x - radius, crownY, z],
      [x, crownY, z + radius],
    ],
    leafDay,
    leafNight,
  );
}

function addRooftopGarden(mesh: DetailGeometry): void {
  const y = ROOF_Y + 0.08;
  const left = -53;
  const right = 53;
  const near = 3.4;
  const far = 10.9;

  // The PLATEAU penthouses leave a clear roof terrace beside this measured edge.
  mesh.quad(
    [
      ginzaSixPoint(left, y, -near),
      ginzaSixPoint(right, y, -near),
      ginzaSixPoint(left, y, -far),
      ginzaSixPoint(right, y, -far),
    ],
    [0.13, 0.22, 0.14],
    [0.006, 0.025, 0.008],
  );

  const pathY = y + 0.04;
  addGardenPath(
    mesh,
    [ginzaSixPoint(left + 1, pathY, -7.3), ginzaSixPoint(right - 1, pathY, -7.3)],
    1.75,
  );

  // Staggered rows span most of the long rooftop strip at the surveyed roof level.
  for (let row = 0; row < 2; row++) {
    const depth = row === 0 ? -4.8 : -9.7;
    for (let tree = 0; tree < 10; tree++) {
      const x = -47 + tree * 10.4 + row * 4.8;
      const [worldX, , worldZ] = ginzaSixPoint(x, y + 0.05, depth);
      addTree(mesh, worldX, worldZ, 2.65 + ((tree + row) % 3) * 0.22);
    }
  }

  // Short warm path lights guide the promenade after dark.
  for (const x of [-51, -41, -31, -21, -11, -1, 9, 19, 29, 39, 49]) {
    const a = ginzaSixPoint(x, pathY + 0.05, -6.12);
    const b = ginzaSixPoint(x, pathY + 0.05, -8.48);
    mesh.beam(a, b, 0.075, CHAMPAGNE, [0.21, 0.095, 0.026]);
  }
}

/** GINZA SIX's layered eaves, luxury shopfronts and planted rooftop garden. */
export function buildGinzaSixDetails() {
  const mesh = new DetailGeometry();
  addStorefronts(mesh);
  addFacade(mesh);
  addRooftopGarden(mesh);
  return mesh.build();
}
