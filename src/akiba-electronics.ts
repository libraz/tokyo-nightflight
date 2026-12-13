import type { BufferGeometry } from 'three';
import { electronicsPoint as at } from './akiba-fronts.ts';
import { type Color, DetailGeometry } from './landmark-detail.ts';

const BLUE: Color = [0.045, 0.13, 0.27];
const BLUE_NIGHT: Color = [0.005, 0.014, 0.036];
const GLASS: Color = [0.12, 0.27, 0.39];
const GLASS_NIGHT: Color = [0.009, 0.023, 0.04];
const LIGHT_GLASS: Color = [0.28, 0.43, 0.49];
const GLASS_LIT: Color = [0.31, 0.23, 0.14];
const YELLOW: Color = [0.86, 0.58, 0.095];
const YELLOW_NIGHT: Color = [0.43, 0.23, 0.018];
const IVORY: Color = [0.68, 0.71, 0.65];
const IVORY_NIGHT: Color = [0.027, 0.03, 0.028];
const RED: Color = [0.65, 0.13, 0.095];
const RED_NIGHT: Color = [0.12, 0.009, 0.006];
const BLACK: Color = [0.023, 0.039, 0.058];
const BLACK_NIGHT: Color = [0.003, 0.009, 0.018];

function front(
  mesh: DetailGeometry,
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
      at(left, bottom, depth),
      at(right, bottom, depth),
      at(left, top, depth),
      at(right, top, depth),
    ],
    day,
    night,
  );
}

function edge(
  mesh: DetailGeometry,
  x1: number,
  y1: number,
  d1: number,
  x2: number,
  y2: number,
  d2: number,
  width: number,
  day: Color,
  night: Color,
): void {
  mesh.beam(at(x1, y1, d1), at(x2, y2, d2), width, day, night);
}

// The east end of this frontage chamfers back toward the building side. Keep
// the corner detail on the measured facade instead of projecting onto air.
function corner(s: number, y: number, outside = 0) {
  const dx = 5.04;
  const dd = -4.54;
  const length = Math.hypot(dx, dd);
  return at(7.3 + dx * s - (dd / length) * outside, y, -0.45 + dd * s + (dx / length) * outside);
}

function chamferFace(
  mesh: DetailGeometry,
  start: number,
  end: number,
  bottom: number,
  top: number,
  outside: number,
  day: Color,
  night: Color,
): void {
  mesh.quad(
    [
      corner(start, bottom, outside),
      corner(end, bottom, outside),
      corner(start, top, outside),
      corner(end, top, outside),
    ],
    day,
    night,
  );
}

function addFrontage(mesh: DetailGeometry): void {
  // The shop base is a row of individual display windows, with a recessed
  // double-door entrance and bright metal dividers.
  front(mesh, -7.12, 7.12, 0.18, 4.12, 0.28, BLACK, BLACK_NIGHT);
  for (let i = 0; i < 8; i++) {
    const left = -6.88 + i * 1.74;
    const right = left + 1.58;
    const door = i === 3 || i === 4;
    front(
      mesh,
      left,
      right,
      0.34,
      door ? 3.7 : 3.95,
      0.38,
      door ? GLASS : LIGHT_GLASS,
      door ? [0.12, 0.073, 0.034] : GLASS_LIT,
    );
    edge(mesh, left - 0.07, 0.32, 0.46, left - 0.07, 4.05, 0.46, 0.13, IVORY, IVORY_NIGHT);
  }
  edge(mesh, 0, 0.5, 0.52, 0, 3.76, 0.52, 0.1, IVORY, IVORY_NIGHT);
  edge(mesh, -7.14, 4.05, 0.48, 7.14, 4.05, 0.48, 0.2, YELLOW, YELLOW_NIGHT);

  // Camera and computer departments sit behind a pale yellow sign plinth.
  // Its narrow rails frame the printed panel added by the shared sign atlas.
  front(mesh, -6.92, 6.92, 4.82, 8.18, 0.48, BLUE, BLUE_NIGHT);
  for (const x of [-7.04, 7.04]) {
    edge(mesh, x, 4.65, 0.58, x, 8.34, 0.58, 0.22, YELLOW, YELLOW_NIGHT);
  }
  edge(mesh, -7.04, 4.63, 0.55, 7.04, 4.63, 0.55, 0.18, IVORY, IVORY_NIGHT);
  edge(mesh, -7.04, 8.35, 0.55, 7.04, 8.35, 0.55, 0.18, IVORY, IVORY_NIGHT);

  // A blue display curtain is broken into glazed bays and open story bands.
  // The tall price board at the right stays unobstructed for its lettering.
  const stories = [
    [9.7, 15.0],
    [15.8, 21.1],
    [21.9, 27.2],
    [28.0, 33.35],
  ] as const;
  for (const [bottom, top] of stories) {
    front(mesh, -6.9, 3.82, bottom, top, 0.31, BLUE, BLUE_NIGHT);
    for (let bay = 0; bay < 5; bay++) {
      const x = -6.63 + bay * 2.05;
      const height = top - bottom;
      const lit = (bay + Math.round(bottom)) % 4 === 1;
      front(
        mesh,
        x,
        x + 1.48,
        bottom + 0.28,
        top - 0.38,
        0.39,
        bay % 2 ? GLASS : LIGHT_GLASS,
        lit ? GLASS_LIT : GLASS_NIGHT,
      );
      edge(
        mesh,
        x - 0.06,
        bottom + 0.14,
        0.46,
        x - 0.06,
        top - 0.08,
        0.46,
        0.11,
        IVORY,
        IVORY_NIGHT,
      );
      for (const y of [bottom + 0.55, bottom + height * 0.54]) {
        edge(mesh, x + 0.06, y, 0.48, x + 1.42, y, 0.48, 0.055, YELLOW, YELLOW_NIGHT);
      }
    }
    edge(mesh, -7.1, bottom, 0.49, 3.88, bottom, 0.49, 0.12, IVORY, IVORY_NIGHT);
  }

  // A simple circuit-board motif picks out this store among the neighbouring
  // window grids. Short tracks lead to square terminals at each branch.
  for (const [x1, y1, x2, y2] of [
    [-2.4, 16.25, -2.4, 19.55],
    [-2.4, 17.0, -0.15, 17.0],
    [-2.4, 18.65, 0.55, 18.65],
    [0.55, 18.65, 0.55, 20.25],
    [-0.15, 17.0, -0.15, 15.85],
  ] as const) {
    edge(mesh, x1, y1, 0.57, x2, y2, 0.57, 0.075, YELLOW, [0.47, 0.2, 0.018]);
  }
  for (const [x, y] of [
    [-2.4, 16.25],
    [-0.15, 15.85],
    [0.55, 20.25],
  ] as const) {
    front(mesh, x - 0.13, x + 0.13, y - 0.13, y + 0.13, 0.6, YELLOW, [0.55, 0.25, 0.025]);
  }

  // A slim tax-free board uses the full measured vertical opening on the
  // right, with its own bright edging and dark support plate.
  front(mesh, 4.04, 6.91, 9.9, 34.12, 0.49, BLUE, BLUE_NIGHT);
  for (const x of [3.98, 6.97]) {
    edge(mesh, x, 9.75, 0.58, x, 34.25, 0.58, 0.22, YELLOW, YELLOW_NIGHT);
  }
  for (const y of [9.75, 34.25]) {
    edge(mesh, 3.98, y, 0.57, 6.97, y, 0.57, 0.2, IVORY, IVORY_NIGHT);
  }

  // Department floors carry alternating cream and yellow ledges.
  for (const y of [9.15, 15.42, 21.62, 27.84, 34.02]) {
    edge(
      mesh,
      -7.12,
      y,
      0.45,
      3.9,
      y,
      0.45,
      y === 9.15 || y === 34.02 ? 0.2 : 0.11,
      y === 21.62 ? YELLOW : IVORY,
      y === 21.62 ? YELLOW_NIGHT : IVORY_NIGHT,
    );
  }

  // The upper shop sign sits inside a larger blue and white crown frame.
  front(mesh, -6.92, 6.92, 38.92, 45.9, 0.48, BLUE, BLUE_NIGHT);
  for (const x of [-7.05, 7.05]) {
    edge(mesh, x, 38.65, 0.58, x, 46.12, 0.58, 0.25, YELLOW, YELLOW_NIGHT);
  }
  for (const y of [38.65, 46.12]) {
    edge(mesh, -7.05, y, 0.56, 7.05, y, 0.56, 0.2, IVORY, IVORY_NIGHT);
  }
  front(mesh, -7.15, 7.15, 35.02, 36.1, 0.37, YELLOW, YELLOW_NIGHT);
  for (let x = -7.05; x < 7.0; x += 0.42) {
    const isBlue = Math.round((x + 7.05) / 0.42) % 2 === 0;
    front(
      mesh,
      x,
      x + 0.19,
      35.15,
      35.96,
      0.43,
      isBlue ? BLUE : RED,
      isBlue ? BLUE_NIGHT : RED_NIGHT,
    );
  }
  edge(mesh, -7.18, 37.0, 0.45, 7.18, 37.0, 0.45, 0.15, IVORY, IVORY_NIGHT);

  // A narrow top-floor window row and the blue parapet finish the measured
  // 53 m elevation without hiding the host building's roof equipment.
  front(mesh, -7.05, 7.05, 46.45, 50.4, 0.3, BLUE, BLUE_NIGHT);
  for (let x = -6.72; x < 6.6; x += 1.78) {
    front(
      mesh,
      x,
      x + 1.33,
      46.75,
      50.02,
      0.38,
      LIGHT_GLASS,
      Math.round(x * 10) % 3 === 0 ? GLASS_LIT : GLASS_NIGHT,
    );
    edge(mesh, x - 0.05, 46.65, 0.43, x - 0.05, 50.14, 0.43, 0.11, IVORY, IVORY_NIGHT);
  }
  edge(mesh, -7.2, 50.62, 0.46, 7.2, 50.62, 0.46, 0.42, YELLOW, YELLOW_NIGHT);
  edge(mesh, -7.2, 51.12, 0.4, 7.2, 51.12, 0.4, 0.42, BLUE, BLUE_NIGHT);
}

function addChamfer(mesh: DetailGeometry): void {
  // The clipped east corner continues the yellow and blue shop bands around
  // the block. Separate blue panes keep the bevel readable from oblique views.
  for (let i = 0; i < 3; i++) {
    const left = i / 3 + 0.035;
    const right = (i + 1) / 3 - 0.035;
    for (const [bottom, top] of [
      [10.05, 15.0],
      [16.0, 21.0],
      [22.0, 27.0],
      [28.0, 33.0],
      [46.75, 50.0],
    ] as const) {
      chamferFace(
        mesh,
        left,
        right,
        bottom,
        top,
        0.28,
        i % 2 ? LIGHT_GLASS : GLASS,
        i === 1 ? GLASS_LIT : GLASS_NIGHT,
      );
      chamferFace(
        mesh,
        left + 0.045,
        right - 0.045,
        bottom + 0.19,
        bottom + 0.27,
        0.34,
        YELLOW,
        YELLOW_NIGHT,
      );
    }
  }

  for (const y of [4.45, 8.55, 9.15, 15.42, 21.62, 27.84, 34.02, 36.1, 37.0, 38.65, 46.12, 50.62]) {
    const accent = [8.55, 36.1, 38.65].includes(y) ? YELLOW : IVORY;
    const emit = accent === YELLOW ? YELLOW_NIGHT : IVORY_NIGHT;
    mesh.beam(
      corner(0, y, 0.44),
      corner(1, y, 0.44),
      y === 8.55 || y === 38.65 ? 0.24 : 0.12,
      accent,
      emit,
    );
  }

  for (const s of [0.02, 0.33, 0.66, 0.98]) {
    mesh.beam(corner(s, 9.5, 0.43), corner(s, 34.0, 0.43), 0.1, IVORY, IVORY_NIGHT);
  }
  mesh.beam(corner(0, 0.35, 0.4), corner(0, 4.35, 0.4), 0.2, IVORY, IVORY_NIGHT);
  mesh.beam(corner(1, 0.35, 0.4), corner(1, 4.35, 0.4), 0.2, YELLOW, YELLOW_NIGHT);
}

export function buildAkibaElectronics(): BufferGeometry {
  const mesh = new DetailGeometry();
  front(mesh, -7.3, 7.3, 0.18, 51.2, -0.18, BLUE, BLUE_NIGHT);
  chamferFace(mesh, 0, 1, 0.18, 51.2, 0.18, BLUE, BLUE_NIGHT);
  addFrontage(mesh);
  addChamfer(mesh);
  return mesh.build();
}
