/** Approximate the planted strips and paired drives visible in GSI aerial imagery. */
import { DIET_X, DIET_YAW, DIET_Z } from './national-diet.ts';

const cos = Math.cos(DIET_YAW);
const sin = Math.sin(DIET_YAW);
const trees: number[] = [];
const lamps: number[] = [];

function place(points: number[], x: number, z: number) {
  points.push(DIET_X + cos * x + sin * z, DIET_Z - sin * x + cos * z);
}

function plant(x: number, z: number) {
  place(trees, x, z);
}

let seed = 721;
function jitter() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 0x100000000 - 0.5;
}

// Keep the east-west approach and the open space in front of the steps clear.
for (const side of [-1, 1]) {
  for (let i = 0; i < 15; i++) {
    const z = 32 + i * 9.7;
    plant(131 + jitter(), side * z);
    plant(143 + jitter(), side * z);
    plant(-66 + jitter() * 6, side * (4 + i * 6.8));
  }
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 19; j++) {
      const z = 29 + j * 8;
      if (i > 0 && jitter() < -0.21) continue;
      plant(156 + 8 * i + jitter() * 5 - Math.max(0, z - 138) * 0.42, side * (z + jitter() * 6));
    }
  }
  for (const x of [76, 103, 130, 157, 184]) place(lamps, x, side * 21);
  for (const z of [53, 88, 127, 164]) place(lamps, 122, side * z);
  for (const z of [46, 77, 102]) place(lamps, 58, side * z);
  for (const z of [31, 89]) place(lamps, -56, side * z);
  for (const z of [41, 54, 66, 79]) plant(107, side * z);
}

// Outside the precinct, the two parts of the National Diet Front Garden
// flank the avenue. Leave gaps at the crossings and around the garden paths.
function surroundingTrees(plant: (x: number, z: number) => void) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < 16; i++) {
      plant(233 + Math.sin(i), side * (32 + 9 * i));
      plant(243 + Math.cos(i), side * (36 + 9 * i));
      plant(252 + 8 * i, side * (27 + Math.sin(i)));
    }
    // Small groups, with open lawns between them. The southern boundary
    // follows the diagonal street, the northern one the curved approach.
    for (let i = 0; i < 14; i++) {
      for (let j = 0; j < 15; j++) {
        const x = 255 + i * 9 + 3 * Math.sin(i * 5 + j * 8);
        const depth = 39 + j * 9 + 3 * Math.cos(i * 4 - j * 7);
        if (side < 0 ? x > 380 - depth * 0.37 : x > 419 - depth * 0.87) continue;
        if (Math.sin(i * 0.72 + side * j * 0.3) + Math.cos(j * 0.94) < 0.12) continue;
        if (side < 0 && depth > 106 && x < 320) continue;
        if (Math.hypot(x - 312, depth - 88) < 20) continue;
        plant(x, side * depth);
      }
    }
  }
  // The members' offices have planted setbacks on the west side of the road.
  for (const z of [-185, -59, 85]) {
    for (let i = 0; i < 9; i++) plant(-116, z + i * 10);
  }
}

surroundingTrees(plant);
export const DIET_PATH_PATCHES: [number, number, number][] = [[0, 0, 1200]];

// Encode the same turf, canopy and paving classes as the other park surfaces.
function cover(x: number, z: number): number {
  const depth = Math.abs(z);
  if (x >= 226 && depth >= 24 && depth < 174) {
    const boundary = z < 0 ? 390 - depth * 0.37 : 430 - depth * 0.87;
    if (x < boundary) return x < 250 || depth < 34 ? 2 : 1;
  }
  if (x < -76 || x > 193 || depth > 183) return 0;
  if (x < 73 && depth > 106) return 0;
  if (x < -49) return x < -58 ? 2 : 3;
  if (x < 49 || (x < 67 && depth < 19)) return 0;
  if (depth < 25) return 3;
  if (x >= 128) return 2;
  const drive = Math.hypot(x - 65, depth - 18);
  if (drive < 16) return 1;
  if (drive < 25 || x > 114 || x < 68 || depth > 97) return 3;
  const island = Math.hypot(x - 83, depth - 77);
  return island < 8 ? 2 : island < 15 ? 3 : 1;
}

function surface() {
  const step = 3;
  const size = 192;
  const x = Math.round(DIET_X) - 132;
  const z = Math.round(DIET_Z) - 288;
  const runs: number[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const east = x + i * step - DIET_X;
      const south = z + j * step - DIET_Z;
      const kind = cover(cos * east - sin * south, sin * east + cos * south);
      const last = runs.length - 1;
      if (last >= 0 && runs[last] % 4 === kind) runs[last] += 4;
      else runs.push(4 + kind);
    }
  }
  return { x, z, step, size, runs };
}

export const DIET_GROUNDS = { trees, lamps, surfaces: [surface()] };
