import { curvedFront, frontage } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

export const MITSUKOSHI_ID = 'bldg_7de66f35-b725-44e5-bbf5-0925ba25142e';
export const MATSUYA_ID = 'bldg_0831aa2a-3a2d-4fae-a537-4a3d585396f4';

// Surveyed from the Chuo-dori edges of the PLATEAU footprints. The frontage
// functions use signed metres from each store's centre, with depth facing out.
export const MITSUKOSHI_FRONT = frontage(1245.68, 31.62, 1208.19, 74.63);
export const MATSUYA_FRONT = frontage(1350.12, -91.39, 1273.5, -2.22);

const STONE: Color = [0.67, 0.64, 0.57];
const STONE_LIGHT: Color = [0.83, 0.79, 0.7];
const STONE_SHADE: Color = [0.39, 0.39, 0.37];
const GLASS: Color = [0.055, 0.083, 0.1];
const GLASS_NIGHT: Color = [0.46, 0.31, 0.17];
const BRONZE: Color = [0.44, 0.31, 0.18];
const BRONZE_NIGHT: Color = [0.18, 0.095, 0.035];

function quad(
  g: DetailGeometry,
  at: (s: number, y: number, d: number) => Point,
  l: number,
  r: number,
  b: number,
  t: number,
  d: number,
  day: Color,
  night: Color,
) {
  g.quad([at(l, b, d), at(r, b, d), at(l, t, d), at(r, t, d)], day, night);
}

function rail(
  g: DetailGeometry,
  at: (s: number, y: number, d: number) => Point,
  l: number,
  r: number,
  y: number,
  d: number,
  width: number,
  day: Color,
  night: Color,
) {
  g.beam(at(l, y, d), at(r, y, d), width, day, night);
}

function post(
  g: DetailGeometry,
  at: (s: number, y: number, d: number) => Point,
  s: number,
  b: number,
  t: number,
  d: number,
  width: number,
  day: Color,
  night: Color,
) {
  g.beam(at(s, b, d), at(s, t, d), width, day, night);
}

/** The pale art-deco stonework and deep window bays of Ginza Mitsukoshi. */
export function buildMitsukoshiDetails() {
  const g = new DetailGeometry();
  const at = MITSUKOSHI_FRONT;
  const half = Math.hypot(1208.19 - 1245.68, 74.63 - 31.62) / 2;

  // A continuous pale stone backing hides the generic window shader on this
  // prominent elevation. The separate bays below restore the deeper glazing.
  quad(g, at, -half + 0.15, half - 0.15, 0.4, 29.0, 0.22, STONE, [0.14, 0.106, 0.076]);

  // A dark, recessed shopfront band. The central entrance remains clear for
  // the separately printed Mitsukoshi name.
  for (let i = 0; i < 8; i++) {
    const l = -half + 0.7 + (i * (2 * half - 1.4)) / 8;
    const r = -half + 0.7 + ((i + 1) * (2 * half - 1.4)) / 8;
    if (r > -10 && l < 10) continue;
    quad(g, at, l, r, 1.1, 5.4, 0.44, GLASS, GLASS_NIGHT);
    rail(g, at, l, r, 5.55, 0.58, 0.19, STONE_LIGHT, BRONZE_NIGHT);
  }

  quad(g, at, -10, 10, 0.45, 4.65, 0.45, GLASS, GLASS_NIGHT);
  for (let s = -10; s <= 10; s += 2) post(g, at, s, 0.45, 4.65, 0.61, 0.16, BRONZE, BRONZE_NIGHT);

  // Eight narrow limestone piers, laid over generous, regularly spaced bays.
  for (let i = 0; i <= 8; i++) {
    const s = -half + i * ((2 * half) / 8);
    if (s > -6.1 && s < 2.1) continue;
    quad(g, at, s - 0.48, s + 0.48, 7.5, 28.7, 0.42, STONE_LIGHT, STONE_SHADE);
    post(g, at, s - 0.13, 7.6, 28.1, 0.72, 0.12, STONE, STONE_SHADE);
    post(g, at, s + 0.13, 7.6, 28.1, 0.72, 0.12, STONE, STONE_SHADE);
    // Fine bronze capitals and bases pick out the restrained vertical rhythm.
    rail(g, at, s - 0.72, s + 0.72, 7.4, 0.64, 0.32, BRONZE, BRONZE_NIGHT);
    rail(g, at, s - 0.72, s + 0.72, 27.6, 0.64, 0.32, BRONZE, BRONZE_NIGHT);
  }

  // Repeated tall windows with warm interior light, divided by pale stone
  // spandrels. The upper central section is left open for the roundel.
  for (let floor = 0; floor < 5; floor++) {
    const b = 8.1 + floor * 3.75;
    const t = b + 2.95;
    for (let bay = 0; bay < 8; bay++) {
      const l = -half + 0.85 + (bay * (2 * half - 1.7)) / 8;
      const r = -half + 0.85 + ((bay + 1) * (2 * half - 1.7)) / 8;
      const center = (l + r) / 2;
      if (floor === 4 && center > -8 && center < 5) continue;
      const glow: Color = (bay + floor * 3) % 4 === 0 ? [0.36, 0.24, 0.15] : [0.044, 0.049, 0.052];
      quad(g, at, l, r, b, t, 0.36, GLASS, glow);
      rail(g, at, l, r, b, 0.62, 0.14, STONE, STONE_SHADE);
      rail(g, at, l, r, t, 0.62, 0.14, STONE_LIGHT, STONE_SHADE);
      post(g, at, center, b + 0.22, t - 0.22, 0.63, 0.12, STONE, STONE_SHADE);
    }
  }

  // Deep store canopy with a lit lower edge, ending either side of the entry.
  for (const [l, r] of [
    [-half, -10],
    [10, half],
  ] as const) {
    rail(g, at, l, r, 6.25, 1.35, 0.72, STONE_SHADE, BRONZE_NIGHT);
    rail(g, at, l, r, 5.9, 1.45, 0.12, STONE_LIGHT, [0.45, 0.2, 0.07]);
  }

  // Upper cornice and stepped parapet below the inset roof.
  for (const [y, d, width, color] of [
    [29.2, 0.72, 0.58, STONE_LIGHT],
    [30.05, 0.68, 0.24, BRONZE],
    [31.1, 0.62, 0.82, STONE_LIGHT],
  ] as const) {
    rail(g, at, -half + 1.2, half - 1.2, y, d, width, color, STONE_SHADE);
  }

  // Wrap the crossing entrance around the chamfer facing Wako.
  const corner = curvedFront([
    [1208.19, 74.63],
    [1208.9, 85.94],
    [1216.18, 92.57],
  ]);
  const end = corner.length;
  corner.panel(g, 0, end, 0.4, 30.1, 0.24, STONE, [0.17, 0.13, 0.095]);
  corner.panel(g, 0, end, 0.45, 5.6, 0.35, GLASS, GLASS_NIGHT);
  for (let i = 0; i < 6; i++) {
    const s = ((i + 0.5) * end) / 6;
    corner.panel(g, s - 1.17, s + 1.17, 7.6, 27.8, 0.38, GLASS, [0.046, 0.055, 0.065]);
    g.beam(corner.at(s, 0.6, 0.51), corner.at(s, 27.8, 0.51), 0.14, BRONZE, BRONZE_NIGHT);
  }
  for (let y = 7.6; y < 28; y += 3.75) corner.rail(g, 0, end, y, 0.5, 0.34, STONE, BRONZE_NIGHT);
  corner.rail(g, 0, end, 6.25, 1.35, 0.72, STONE_SHADE, BRONZE_NIGHT);
  corner.rail(g, 0, end, 5.9, 1.45, 0.12, STONE_LIGHT, [0.45, 0.2, 0.07]);
  corner.rail(g, 0, end, 29.2, 0.72, 0.58, STONE_LIGHT, STONE_SHADE);
  return g.build();
}

/** Matsuya Ginza's long stone-and-metal frontage, canopy and roof crown. */
export function buildMatsuyaDetails() {
  const g = new DetailGeometry();
  const at = MATSUYA_FRONT;
  const half = Math.hypot(1350.12 - 1273.5, -91.39 + 2.22) / 2;
  const bays = 14;
  const bayWidth = (2 * half) / bays;

  // The long lower gallery has warm glass vitrines and a clear centre for its
  // printed name. Narrow lit reveals divide the shop windows.
  for (let i = 0; i < bays; i++) {
    const l = -half + i * bayWidth + 0.48;
    const r = -half + (i + 1) * bayWidth - 0.48;
    if (r > -13 && l < 13) continue;
    quad(g, at, l, r, 1.15, 5.65, 0.42, GLASS, GLASS_NIGHT);
    rail(g, at, l, r, 5.82, 0.58, 0.2, STONE_LIGHT, BRONZE_NIGHT);
    post(g, at, l, 1.25, 5.55, 0.62, 0.13, STONE_LIGHT, STONE_SHADE);
    post(g, at, r, 1.25, 5.55, 0.62, 0.13, STONE_LIGHT, STONE_SHADE);
  }

  quad(g, at, -half, half, 0.35, 7.95, 0.21, GLASS, [0.07, 0.065, 0.055]);
  quad(g, at, -13, 13, 0.4, 5, 0.44, GLASS, GLASS_NIGHT);
  for (let s = -12; s <= 12; s += 2) post(g, at, s, 0.4, 5, 0.58, 0.15, STONE, BRONZE_NIGHT);

  // Matsuya's glazed curtain wall is a field of pale, broad panels. Each bay
  // carries a continuous vertical gradient, while narrow joints keep the long
  // white elevation legible at a distance.
  const pearl: Color = [0.72, 0.76, 0.76];
  const pearlNightLow: Color = [0.018, 0.024, 0.03];
  const pearlNightHigh: Color = [0.27, 0.33, 0.36];
  quad(g, at, -half + 0.2, half - 0.2, 7.9, 29.4, 0.24, STONE_SHADE, STONE_SHADE);
  for (let i = 0; i < bays; i++) {
    const l = -half + i * bayWidth + 0.62;
    const r = -half + (i + 1) * bayWidth - 0.62;
    const panelWidth = r - l;
    for (let split = 0; split < 2; split++) {
      const a = l + split * panelWidth * 0.5 + 0.16;
      const b = l + (split + 1) * panelWidth * 0.5 - 0.16;
      const glow = [pearlNightLow, pearlNightLow, pearlNightHigh, pearlNightHigh] as const;
      g.quad(
        [at(a, 8.2, 0.36), at(b, 8.2, 0.36), at(a, 29.0, 0.36), at(b, 29.0, 0.36)],
        pearl,
        pearlNightLow,
        glow,
      );
    }
  }
  // Slim bronze mullions and horizontal expansion joints divide the glazing.
  for (let i = 0; i <= bays; i++) {
    const s = -half + i * bayWidth;
    post(g, at, s, 8.0, 29.2, 0.62, 0.24, STONE_LIGHT, BRONZE_NIGHT);
  }
  for (let y = 8.2; y <= 29.0; y += 3.0) {
    rail(g, at, -half + 0.5, half - 0.5, y, 0.58, 0.13, STONE_LIGHT, [0.06, 0.075, 0.08]);
  }

  for (let i = 0; i <= bays; i++) {
    const s = -half + i * bayWidth;
    // Leave the central entrance bay clear for the separately rendered name.
    if (Math.abs(s) < 14) continue;
    const width = i === 0 || i === bays ? 0.95 : 0.52;
    quad(g, at, s - width / 2, s + width / 2, 6.3, 29.2, 0.43, STONE_LIGHT, STONE_SHADE);
    post(g, at, s - 0.19, 6.8, 29.0, 0.68, 0.1, BRONZE, BRONZE_NIGHT);
    post(g, at, s + 0.19, 6.8, 29.0, 0.68, 0.1, BRONZE, BRONZE_NIGHT);
  }

  // A continuous broad canopy and a finer illuminated lip emphasize the
  // street-level arcade without crossing the sign panel.
  for (const [l, r] of [
    [-half, -14],
    [14, half],
  ] as const) {
    rail(g, at, l, r, 6.4, 1.18, 0.64, STONE_SHADE, BRONZE_NIGHT);
    rail(g, at, l, r, 6.03, 1.3, 0.12, STONE_LIGHT, [0.45, 0.2, 0.07]);
  }

  // The taller top floors step back from the main roof. A crisp crown band
  // visually ties the full length together.
  for (const [y, d, width, color] of [
    [29.6, 0.58, 0.48, STONE_LIGHT],
    [30.5, 0.62, 0.22, BRONZE],
    [31.45, 0.58, 0.72, STONE_LIGHT],
  ] as const) {
    rail(g, at, -half + 1.5, half - 1.5, y, d, width, color, STONE_SHADE);
  }

  // Fine raised ribs on the parapet create the distinctive rhythm visible
  // from above while staying below the smaller rooftop plant rooms.
  for (let i = 1; i < bays; i++) {
    const s = -half + i * bayWidth;
    if (Math.abs(s) < 14) continue;
    post(g, at, s, 31.25, 32.0, 0.52, 0.18, BRONZE, BRONZE_NIGHT);
  }

  return g.build();
}
