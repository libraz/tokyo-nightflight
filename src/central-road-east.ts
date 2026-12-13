import type { BufferGeometry } from 'three';
import { east } from './central-road.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

const CHARCOAL: Color = [0.035, 0.047, 0.06];
const CHARCOAL_NIGHT: Color = [0.011, 0.018, 0.027];
const GLASS: Color = [0.12, 0.19, 0.23];
const GLASS_NIGHT: Color = [0.02, 0.045, 0.067];
const SILVER: Color = [0.48, 0.53, 0.55];
const SILVER_NIGHT: Color = [0.065, 0.078, 0.09];
const CREAM: Color = [0.78, 0.7, 0.49];
const CREAM_NIGHT: Color = [0.45, 0.31, 0.11];
const YELLOW: Color = [0.95, 0.57, 0.035];
const YELLOW_NIGHT: Color = [1.05, 0.31, 0.018];
const RED: Color = [0.82, 0.035, 0.075];
const RED_NIGHT: Color = [0.9, 0.008, 0.025];
const WARM: Color = [0.53, 0.34, 0.17];
const WARM_NIGHT: Color = [0.42, 0.19, 0.045];

const panel = east.panel;

function rail(
  g: DetailGeometry,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color = SILVER,
  night: Color = SILVER_NIGHT,
): void {
  east.rail(g, left, right, y, depth, width, day, night);
}

function addUpperBillboard(g: DetailGeometry): void {
  // The measured sign casing runs down both streets from the 34 m roof.
  panel(g, 2.4, east.length, 34, 43.55, 0.23, CREAM, [0.44, 0.45, 0.42]);
  panel(g, 16.97, 27.15, 34.65, 43.49, 0.58, CHARCOAL, CHARCOAL_NIGHT);
  for (const [start, end, count] of [
    [2.44, 16.95, 5],
    [27.18, 33.6, 2],
  ]) {
    const pitch = (end - start) / count;
    for (let i = 0; i < count; i++) {
      const s = start + i * pitch;
      panel(g, s, s + pitch - 0.06, 34.45, 43.28, 0.37, CREAM, [0.62, 0.6, 0.51]);
      for (const y of [37.9, 39.35, 40.8]) {
        panel(g, s, s + pitch - 0.06, y, y + 0.32, 0.45, YELLOW, [0.93, 0.53, 0.015]);
      }
      g.beam(east.at(s, 34.48, 0.42), east.at(s, 43.36, 0.42), 0.08, SILVER, SILVER_NIGHT);
    }
  }
  rail(g, 2.4, 33.6, 43.32, 0.47, 0.22, RED, RED_NIGHT);
  rail(g, 2.4, 33.6, 34.22, 0.47, 0.32, RED, RED_NIGHT);
  for (const s of [16.85, 27.27]) {
    g.beam(east.at(s, 34.25, 0.56), east.at(s, 43.3, 0.56), 0.16, YELLOW, YELLOW_NIGHT);
    rail(g, s - 0.26, s + 0.26, 34.25, 0.58, 0.1, RED, RED_NIGHT);
  }

  // Flood lamps and braces sit along the top edge, angled down to the face.
  for (const s of [16.95, 20.2, 23.5, 27.05]) {
    g.beam(east.at(s, 42.82, 0.24), east.at(s, 43.55, 0.85), 0.16, SILVER, SILVER_NIGHT);
    g.beam(east.at(s, 43.55, 0.85), east.at(s, 43.26, 1.04), 0.11, YELLOW, YELLOW_NIGHT);
    panel(g, s - 0.19, s + 0.19, 43.15, 43.36, 1.08, YELLOW, [1.2, 0.36, 0.03]);
  }
}

function addStorefront(g: DetailGeometry): void {
  // Dark metal cladding keeps the older mixed-use block distinct from the
  // lit shops packed around it.
  panel(g, 0.12, east.length - 0.12, 9.25, 33.7, 0.08, CHARCOAL, CHARCOAL_NIGHT);
  for (const y of [9.1, 14.1, 19.15, 24.2, 29.2, 33.55]) {
    rail(g, 0.08, east.length - 0.08, y, 0.24, y === 33.55 ? 0.26 : 0.14);
  }

  // Four rows of warm display windows alternate with the dark ribbon bands.
  for (let row = 0; row < 4; row++) {
    const bottom = 10 + row * 5.03;
    const top = bottom + 2.75;
    for (let s = 0.34; s < east.length - 0.25; s += 1.62) {
      const end = Math.min(s + 1.3, east.length - 0.18);
      const lit =
        (s > 5 && s < 14 && row === 2) ||
        (s > 20 && s < 30 && row === 1) ||
        (Math.floor(s * 0.71) + row * 5) % 11 < 2;
      const wash: Color = row === 2 ? [0.28, 0.32, 0.3] : [0.29, 0.19, 0.085];
      panel(g, s, end, bottom, top, 0.18, GLASS, lit ? wash : GLASS_NIGHT);
      g.beam(
        east.at(s - 0.045, bottom - 0.06, 0.3),
        east.at(s - 0.045, top + 0.06, 0.3),
        0.085,
        SILVER,
        SILVER_NIGHT,
      );
      if (lit) {
        panel(g, s + 0.1, end - 0.1, bottom, bottom + 0.76, 0.27, CHARCOAL, CHARCOAL_NIGHT);
        panel(g, s + 0.12, end - 0.12, top - 0.27, top - 0.13, 0.33, CREAM, [0.75, 0.38, 0.08]);
      }
    }
  }

  for (const y of [13.2, 18.23, 23.26, 28.29, 32.7]) {
    panel(g, 0.12, east.length - 0.12, y, y + 0.62, 0.2, SILVER, [0.055, 0.061, 0.072]);
  }
  // Dense ground-floor shop glazing is broken into illuminated bays beneath
  // the reserved printed panels and red horizontal banner.
  panel(g, 0.08, east.length - 0.08, 0.2, 9.05, 0.12, CHARCOAL, CHARCOAL_NIGHT);
  for (let s = 0.28; s < east.length - 0.15; s += 1.28) {
    const end = Math.min(s + 1.06, east.length - 0.12);
    const bright = Math.floor(s * 2.7) % 5 !== 1;
    panel(g, s, end, 0.55, 3.05, 0.25, bright ? WARM : GLASS, bright ? WARM_NIGHT : GLASS_NIGHT);
    g.beam(
      east.at(s - 0.07, 0.48, 0.36),
      east.at(s - 0.07, 3.12, 0.36),
      0.09,
      SILVER,
      SILVER_NIGHT,
    );
  }

  // The display windows above the individual tenant boards carry a thin
  // gold line that also wraps the rounded corner.
  for (const y of [4.86, 9.12]) rail(g, 0.1, east.length - 0.1, y, 0.44, 0.12, CREAM, CREAM_NIGHT);
  for (let s = 0.25; s < east.length - 0.2; s += 2.4) {
    g.beam(east.at(s, 0.45, 0.3), east.at(s, 8.85, 0.3), 0.07, SILVER, SILVER_NIGHT);
  }
}

function addEntrance(g: DetailGeometry): void {
  // A deep glass entrance and slim lit jambs anchor the long retail frontage.
  panel(g, 16.25, 21.9, 0.35, 3.05, 0.43, CHARCOAL, [0.14, 0.043, 0.055]);
  for (const s of [16.3, 19.075, 21.85]) {
    g.beam(east.at(s, 0.36, 0.48), east.at(s, 3.02, 0.48), 0.12, YELLOW, YELLOW_NIGHT);
  }
  rail(g, 15.95, 22.2, 3.13, 0.58, 0.2, RED, RED_NIGHT);
  rail(g, 15.95, 22.2, 8.98, 0.44, 0.16, YELLOW, YELLOW_NIGHT);

  // Small exposed bulbs are spaced across the canopy edge.
  for (let s = 16.1; s <= 22.1; s += 0.38) {
    panel(g, s, s + 0.12, 3.06, 3.22, 0.73, YELLOW, [1.45, 0.43, 0.025]);
  }
}

/** Curved corner shop facade with illuminated roof signage and retail glazing. */
export function buildCentralEast(): BufferGeometry {
  const g = new DetailGeometry();
  addStorefront(g);
  addEntrance(g);
  addUpperBillboard(g);
  return g.build();
}
