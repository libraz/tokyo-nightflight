import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// Metres along the two axes of Sunshine City, measured from the office tower.
// The aquarium and planetarium share that tower's PLATEAU ground datum.
function point(x: number, y: number, z: number): Point {
  return [-3061.42 + 0.83125 * x - 0.5559 * z, y, -6369.97 + 0.5559 * x + 0.83125 * z];
}

const pearl: Color = [0.72, 0.76, 0.79];
const shade: Color = [0.044, 0.055, 0.069];
const water: Color = [0.023, 0.37, 0.47];
const aqua: Color = [0.015, 0.34, 0.49];
const rim: Color = [0.12, 0.29, 0.36];

// Ring sections with independent radii allow both the stepped pools and the
// dome to follow the roof without a degenerate triangle at either pole.
function band(
  g: DetailGeometry,
  x: number,
  z: number,
  r0: number,
  y0: number,
  r1: number,
  y1: number,
  day: Color,
  night: Color,
  aspect = 1,
) {
  function vertex(i: number, r: number, y: number) {
    const a = (i * Math.PI) / 12;
    return point(x + Math.cos(a) * r, y, z + aspect * Math.sin(a) * r);
  }
  for (let i = 0; i < 24; i++) {
    g.quad(
      [vertex(i, r0, y0), vertex(i + 1, r0, y0), vertex(i, r1, y1), vertex(i + 1, r1, y1)],
      day,
      night,
    );
  }
}

export function buildSunshineRoofDetails() {
  const g = new DetailGeometry();
  // The planetarium rises out of the square drum next to the marine garden.
  const cx = 168.1,
    cz = -22.3;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 16;
    const b = ((i + 1) * Math.PI) / 16;
    band(
      g,
      cx,
      cz,
      8.95 * Math.cos(a),
      47.65 + 8.55 * Math.sin(a),
      Math.max(0.18, 8.95 * Math.cos(b)),
      47.65 + 8.55 * Math.sin(b),
      pearl,
      [0.065 + i * 0.013, 0.092 + i * 0.015, 0.15 + i * 0.017],
    );
  }
  g.beam(point(cx - 0.23, 56.08, cz), point(cx + 0.23, 56.08, cz), 0.45, pearl, shade);
  band(g, cx, cz, 9.05, 47.6, 9.05, 48.05, pearl, rim);

  // Timber promenades through the open-air exhibits. Recess the paving
  // under the raised pools, above the 42.1 m walkable roof of the mall.
  const paving: Color = [0.45, 0.34, 0.21];
  const amber: Color = [0.12, 0.079, 0.039];
  for (const [x0, z0, x1, z1] of [
    [162, -102, 191, -93],
    [163, -93, 185, -76],
    [165, -76, 192, -46],
  ]) {
    g.quad(
      [point(x0, 42.34, z0), point(x0, 42.34, z1), point(x1, 42.34, z0), point(x1, 42.34, z1)],
      paving,
      [0.045, 0.033, 0.025],
    );
    for (const side of [x0, x1]) {
      g.beam(point(side, 42.53, z0), point(side, 42.53, z1), 0.32, pearl, amber);
      for (let z = z0 + 1; z < z1; z += 3.5) {
        g.beam(point(side, 42.5, z), point(side, 43.3, z), 0.21, pearl, [0.85, 0.5, 0.18]);
      }
    }
  }

  // Raised acrylic loop on four piers. Leave the path below the centre open.
  const x = 182.5,
    z = -50.9;
  for (const dx of [-2.2, 2.2]) {
    for (const dz of [-2.2, 2.2]) {
      g.beam(point(x + dx, 42, z + dz), point(x + dx, 47.25, z + dz), 0.32, pearl, shade);
    }
  }
  band(g, x, z, 4.15, 47.2, 4.15, 48.6, water, rim);
  band(g, x, z, 2.1, 47.2, 2.1, 48.6, water, rim);
  band(g, x, z, 4.15, 48.6, 2.1, 48.6, water, aqua);
  band(g, x, z, 4.15, 47.2, 2.1, 47.2, pearl, rim);
  for (const [px, pz, r, h, aspect] of [
    [178, -63, 4.8, 46.1, 1.25],
    [171.8, -85.2, 3.5, 45.15, 1.18],
    [166.8, -98.5, 5.5, 45.65, 0.56],
  ]) {
    band(g, px, pz, r + 1.3, 42.41, r + 0.36, h - 1.2, [0.34, 0.32, 0.26], shade, aspect);
    band(g, px, pz, r + 0.36, h - 1.2, r, h - 1.2, pearl, amber, aspect);
    band(g, px, pz, r, h - 1.2, r, h, water, rim, aspect);
    band(g, px, pz, r, h, r - 0.36, h + 0.08, pearl, shade, aspect);
    band(g, px, pz, r - 0.36, h + 0.08, r * 0.8, h - 0.09, water, aqua, aspect);
    band(
      g,
      px,
      pz,
      r * 0.8,
      h - 0.09,
      0.08,
      h - 0.09,
      [0.019, 0.24, 0.34],
      [0.012, 0.18, 0.28],
      aspect,
    );
  }

  // Low planted islands frame the water and the warm deck lighting.
  for (const [px, pz] of [
    [167, -60],
    [187, -57],
    [189, -69],
    [166, -81],
    [176, -91],
    [185, -82],
    [173, -54],
  ]) {
    band(g, px, pz, 2.65, 42.38, 2.25, 43.04, [0.29, 0.31, 0.24], shade, 1.25);
    band(g, px, pz, 2.25, 43.04, 0.13, 43.68, [0.085, 0.23, 0.09], [0.012, 0.047, 0.019], 1.25);
    g.beam(point(px, 42, pz), point(px, 46.7, pz), 0.3, [0.22, 0.15, 0.08], shade);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const leaf = (r: number, offset: number, y: number) =>
        point(
          px + r * Math.cos(a) - offset * Math.sin(a),
          y,
          pz + r * Math.sin(a) + offset * Math.cos(a),
        );
      g.quad(
        [leaf(0, -0.2, 46.7), leaf(0, 0.2, 46.7), leaf(1.7, -0.55, 47.2), leaf(1.7, 0.55, 47.2)],
        [0.12, 0.31, 0.1],
        [0.023, 0.076, 0.025],
      );
    }
    g.beam(point(px - 0.4, 44.8, pz), point(px + 0.4, 44.8, pz), 0.28, pearl, [0.72, 0.44, 0.16]);
  }
  return g.build();
}
