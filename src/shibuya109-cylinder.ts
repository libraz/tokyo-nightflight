import type { BufferGeometry } from 'three';
import { type Color, DetailGeometry } from './landmark-detail.ts';
import { towerPoint as at, RADIUS } from './shibuya109.ts';
import { add109Logo } from './shibuya109-logo.ts';

const STEEL: Color = [0.42, 0.45, 0.46];
const STEEL_NIGHT: Color = [0.042, 0.051, 0.061];
const FRAME: Color = [0.53, 0.56, 0.56];
const FRAME_NIGHT: Color = [0.07, 0.082, 0.094];
const GLASS: Color = [0.035, 0.061, 0.075];
const GOLD: Color = [0.72, 0.43, 0.13];
const GOLD_NIGHT: Color = [0.46, 0.16, 0.022];
const PINK: Color = [0.86, 0.08, 0.27];
const PINK_NIGHT: Color = [0.9, 0.024, 0.13];

const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_STEP = 0.67;

function slices(left: number, right: number, draw: (a: number, b: number) => void): void {
  const count = Math.ceil((right - left) / ARC_STEP);
  for (let i = 0; i < count; i++) {
    draw(left + ((right - left) * i) / count, left + ((right - left) * (i + 1)) / count);
  }
}

function curvedPanel(
  g: DetailGeometry,
  left: number,
  right: number,
  bottom: number,
  top: number,
  depth: number,
  day: Color,
  night: Color,
): void {
  slices(left, right, (a, b) =>
    g.quad(
      [at(a, bottom, depth), at(b, bottom, depth), at(a, top, depth), at(b, top, depth)],
      day,
      night,
    ),
  );
}

function curvedBeam(
  g: DetailGeometry,
  left: number,
  right: number,
  y: number,
  depth: number,
  width: number,
  day: Color,
  night: Color,
): void {
  slices(left, right, (a, b) => g.beam(at(a, y, depth), at(b, y, depth), width, day, night));
}

// A broad cool highlight rolls around the silver cladding.
function floodlight(s: number): Color {
  const lit = Math.max(0, Math.cos(s / RADIUS + 0.38)) ** 3;
  return [0.047 + lit * 0.155, 0.058 + lit * 0.162, 0.076 + lit * 0.185];
}

function makeCrown(g: DetailGeometry): void {
  const left = -CIRCUMFERENCE / 2;
  const right = CIRCUMFERENCE / 2;

  // The upper drum is a continuous silver skin, uninterrupted behind the logo.
  slices(left, right, (a, b) => {
    for (const [bottom, top] of [
      [33.45, 41.9],
      [42.45, 49.62],
    ]) {
      const l = floodlight(a),
        r = floodlight(b);
      g.quad(
        [at(a, bottom, 0), at(b, bottom, 0), at(a, top, 0), at(b, top, 0)],
        STEEL,
        STEEL_NIGHT,
        [l, r, l, r],
      );
    }
    // Close the lip down to the surveyed inner rooftop.
    g.quad(
      [at(a, 49.74, 0.1), at(b, 49.74, 0.1), at(a, 49.74, -0.58), at(b, 49.74, -0.58)],
      FRAME,
      FRAME_NIGHT,
    );
    g.quad(
      [at(a, 49.74, -0.58), at(b, 49.74, -0.58), at(a, 46.1, -0.58), at(b, 46.1, -0.58)],
      STEEL,
      STEEL_NIGHT,
    );
  });
  for (let y = 34.4; y < 41.8; y += 1.34)
    curvedPanel(g, left, right, y, y + 0.035, 0.03, FRAME, FRAME_NIGHT);
  // A narrow rolled edge closes the smooth roof above the raised nameplate.
  curvedPanel(g, left, right, 49.62, 49.76, 0.08, FRAME, FRAME_NIGHT);
  curvedBeam(g, left, right, 49.76, 0.1, 0.12, FRAME, FRAME_NIGHT);
}

function makeLowerDrum(g: DetailGeometry): void {
  const left = -11.2;
  const right = 11.2;
  curvedPanel(g, left, right, 0.12, 33.48, -0.1, STEEL, STEEL_NIGHT);

  // Narrow aluminium plates catch the daylight while keeping the round profile.
  const tileWidth = 0.68;
  const tileHeight = 1.34;
  for (let s = left; s < right; s += tileWidth) {
    const panelLeft = s + 0.025;
    const panelRight = Math.min(s + tileWidth - 0.025, right);
    if (panelRight <= panelLeft) continue;
    const night = floodlight(s + tileWidth / 2);
    for (let y = 0.18; y < 33.42; y += tileHeight) {
      const bottom = y + 0.025;
      const top = Math.min(y + tileHeight - 0.04, 33.42);

      curvedPanel(g, panelLeft, panelRight, bottom, top, 0.005, STEEL, night);
    }
  }

  for (const y of [0.42, 4.7, 8.85, 13.05, 17.25, 21.45, 25.65, 29.85, 33.34]) {
    curvedPanel(g, left, right, y, y + 0.055, 0.09, FRAME, FRAME_NIGHT);
  }
  // Fine vertical joints give the curved metal skin a panelled rhythm.
  for (let s = left + 0.75; s < right; s += 1.36) {
    curvedPanel(g, s, s + 0.035, 0.55, 33.24, 0.095, FRAME, FRAME_NIGHT);
  }
}

function makeSlitWindows(g: DetailGeometry): void {
  // Six short horizontal recesses are cut into the metal drum.
  for (const y of [9.2, 13.3, 17.4, 21.5, 25.6, 29.7]) {
    curvedPanel(g, -2.25, 2.25, y, y + 0.34, 0.13, GLASS, [0.014, 0.031, 0.05]);
    curvedBeam(g, -2.34, 2.34, y - 0.12, 0.3, 0.14, FRAME, FRAME_NIGHT);
    curvedBeam(g, -2.34, 2.34, y + 0.46, 0.3, 0.14, FRAME, FRAME_NIGHT);
    for (const s of [-2.28, 2.28]) {
      g.beam(at(s, y - 0.1, 0.3), at(s, y + 0.44, 0.3), 0.1, FRAME, FRAME_NIGHT);
    }
  }
}

function makeEntry(g: DetailGeometry): void {
  // Recessed glass doors sit below the entry canopy.
  curvedPanel(g, -3.15, 3.15, 0.32, 5.42, 0.2, GLASS, [0.18, 0.045, 0.075]);
  curvedPanel(g, -2.28, 2.28, 0.38, 4.95, 0.27, [0.055, 0.07, 0.08], [0.13, 0.04, 0.065]);

  for (const s of [-1.95, 0, 1.95]) {
    g.beam(at(s, 0.35, 0.32), at(s, 4.95, 0.32), 0.12, FRAME, FRAME_NIGHT);
  }
  for (const s of [-4.2, -3.12, 3.12, 4.2]) {
    g.beam(at(s, 0.3, 0.36), at(s, 6.85, 0.36), 0.16, GOLD, GOLD_NIGHT);
  }
  curvedPanel(g, -4.35, 4.35, 5.75, 6.85, 0.34, PINK, PINK_NIGHT);
  curvedBeam(g, -4.42, 4.42, 5.7, 0.42, 0.16, GOLD, GOLD_NIGHT);
  curvedBeam(g, -4.42, 4.42, 6.9, 0.42, 0.12, FRAME, FRAME_NIGHT);

  for (let s = -3.85; s < 4; s += 0.52) {
    curvedPanel(g, s, Math.min(s + 0.23, 4.25), 6.0, 6.66, 0.43, GOLD, [0.64, 0.22, 0.045]);
  }
}

/** Smooth aluminium cylinder, slit windows, and the illuminated street entrance. */
export function build109Cylinder(): BufferGeometry {
  const g = new DetailGeometry();
  makeLowerDrum(g);
  makeEntry(g);
  makeSlitWindows(g);

  // A dark circumferential break separates the public floors from the crown.
  curvedPanel(
    g,
    -CIRCUMFERENCE / 2,
    CIRCUMFERENCE / 2,
    41.88,
    42.45,
    0.035,
    [0.12, 0.14, 0.16],
    [0.022, 0.028, 0.034],
  );
  curvedBeam(g, -CIRCUMFERENCE / 2, CIRCUMFERENCE / 2, 41.88, 0.1, 0.12, FRAME, FRAME_NIGHT);
  curvedBeam(g, -CIRCUMFERENCE / 2, CIRCUMFERENCE / 2, 42.45, 0.1, 0.1, FRAME, FRAME_NIGHT);

  makeCrown(g);
  add109Logo(g);
  return g.build();
}
