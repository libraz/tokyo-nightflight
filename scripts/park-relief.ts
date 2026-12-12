/**
 * @file Builds GSI-based, low-contrast night relief for the surveyed park surfaces.
 * Run with `node scripts/park-relief.ts`. Heights come from GSI's DEM5A PNG
 * tiles at zoom 15. They shade the existing ground plane and never move it.
 * See https://maps.gsi.go.jp/development/demtile.html for the signed-centimetre
 * RGB encoding and the GSI tile list for the source layer and coverage.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { unprojectLonLat } from '../src/geo.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE_ZOOM = 15;
const TILE_SIZE = 256;
const TILE_COUNT = 2 ** SOURCE_ZOOM;
const TILE_URL = `https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/${SOURCE_ZOOM}`;
const SURFACE_FILE = join(ROOT, 'public/data/parks.json');
const OUTPUT_FILE = join(ROOT, 'public/data/park-relief.json');
const MOON_DIRECTION = [-0.5, 0.15, -0.75] as const;
const MOON_LENGTH = Math.hypot(...MOON_DIRECTION);
const OUTPUT_SPACING_METRES = 10;
const SLOPE_RADIUS_METRES = 5;
const CURVATURE_RADIUS_METRES = 30;
const HALO_METRES = 42;
const NEUTRAL = 128;
const surfaces = JSON.parse(await readFile(SURFACE_FILE, 'utf8')) as {
  surfaces: { x: number; z: number; size: number; step: number }[];
};

type DemTile = { data: Buffer; width: number; height: number; channels: number };
const tiles = new Map<string, DemTile>();

function worldPixel(east: number, south: number): [number, number] {
  const [lon, lat] = unprojectLonLat(east, -south);
  const latRad = (lat * Math.PI) / 180;
  return [
    ((lon + 180) / 360) * TILE_COUNT * TILE_SIZE,
    ((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * TILE_COUNT * TILE_SIZE,
  ];
}

function tileRange(surface: (typeof surfaces.surfaces)[number]): [number, number, number, number] {
  const { x, z, size, step } = surface;
  const west = x - HALO_METRES;
  const east = x + size * step + HALO_METRES;
  const north = z - HALO_METRES;
  const south = z + size * step + HALO_METRES;
  const corners = [
    worldPixel(west, north),
    worldPixel(east, north),
    worldPixel(west, south),
    worldPixel(east, south),
  ];
  const xs = corners.map(([px]) => Math.floor(px / TILE_SIZE));
  const ys = corners.map(([, py]) => Math.floor(py / TILE_SIZE));
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

async function loadTile(tx: number, ty: number): Promise<void> {
  const key = `${tx},${ty}`;
  if (tiles.has(key)) return;
  const url = `${TILE_URL}/${tx}/${ty}.png`;
  let failure: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'tokyo-nightflight terrain shading' },
      });
      if (!response.ok) throw new Error(`GSI tile ${response.status} at ${tx}/${ty}`);
      const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (info.width !== TILE_SIZE || info.height !== TILE_SIZE || info.channels < 3) {
        throw new Error(`Unexpected GSI tile dimensions at ${tx}/${ty}`);
      }
      tiles.set(key, { data, width: info.width, height: info.height, channels: info.channels });
      return;
    } catch (error) {
      failure = error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw failure;
}

function decodeHeight(tx: number, ty: number, px: number, py: number): number | null {
  if (tx < 0 || tx >= TILE_COUNT || ty < 0 || ty >= TILE_COUNT) return null;
  const tile = tiles.get(`${tx},${ty}`);
  if (!tile || px < 0 || py < 0 || px >= tile.width || py >= tile.height) return null;
  const offset = (py * tile.width + px) * tile.channels;
  let encoded = tile.data[offset] * 65536 + tile.data[offset + 1] * 256 + tile.data[offset + 2];
  if (encoded === 0x800000) return null;
  if (encoded > 0x800000) encoded -= 0x1000000;
  const metres = encoded * 0.01;
  return Number.isFinite(metres) ? metres : null;
}

function heightAt(east: number, south: number): number | null {
  // DEM values are at PNG pixel centres, while worldPixel returns the tile-grid
  // coordinate on its upper-left edge.
  const [worldX, worldY] = worldPixel(east, south);
  const wx = worldX - 0.5;
  const wy = worldY - 0.5;
  const x0 = Math.floor(wx);
  const y0 = Math.floor(wy);
  const fx = wx - x0;
  const fy = wy - y0;
  let total = 0;
  let weight = 0;
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = 0; dx <= 1; dx++) {
      const gx = x0 + dx;
      const gy = y0 + dy;
      const tx = Math.floor(gx / TILE_SIZE);
      const ty = Math.floor(gy / TILE_SIZE);
      const h = decodeHeight(tx, ty, gx - tx * TILE_SIZE, gy - ty * TILE_SIZE);
      if (h === null) continue;
      const w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
      total += h * w;
      weight += w;
    }
  }
  return weight > 0.5 ? total / weight : null;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

const uniqueTiles = new Set<string>();
for (const surface of surfaces.surfaces) {
  const [x0, x1, y0, y1] = tileRange(surface);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) uniqueTiles.add(`${x},${y}`);
  }
}
const requested = [...uniqueTiles].map((key) => key.split(',').map(Number) as [number, number]);
for (let start = 0; start < requested.length; start += 4) {
  await Promise.all(requested.slice(start, start + 4).map(([x, y]) => loadTile(x, y)));
}

const relief: Record<string, number[]> = {};
let missing = 0;
let samples = 0;
let min = 255;
let max = 0;
let sum = 0;
const moonX = MOON_DIRECTION[0] / MOON_LENGTH;
const moonZ = MOON_DIRECTION[2] / MOON_LENGTH;
for (const surface of surfaces.surfaces) {
  const { x, z, size, step } = surface;
  const segments = Math.ceil((size * step) / OUTPUT_SPACING_METRES);
  const spacing = (size * step) / segments;
  const values: number[] = [];
  for (let j = 0; j <= segments; j++) {
    const south = z - step / 2 + j * spacing;
    for (let i = 0; i <= segments; i++) {
      const east = x - step / 2 + i * spacing;
      const center = heightAt(east, south);
      let factor = 1;
      if (center === null) {
        missing++;
      } else {
        const west = heightAt(east - SLOPE_RADIUS_METRES, south);
        const eastHeight = heightAt(east + SLOPE_RADIUS_METRES, south);
        const north = heightAt(east, south - SLOPE_RADIUS_METRES);
        const southHeight = heightAt(east, south + SLOPE_RADIUS_METRES);
        if (west !== null && eastHeight !== null && north !== null && southHeight !== null) {
          const gradeEast = (eastHeight - west) / (2 * SLOPE_RADIUS_METRES);
          const gradeSouth = (southHeight - north) / (2 * SLOPE_RADIUS_METRES);
          const moonFacingGrade = -moonX * gradeEast - moonZ * gradeSouth;
          factor += clamp(moonFacingGrade * 1.6, -0.25, 0.25);
        }
        const radius = CURVATURE_RADIUS_METRES;
        const surrounding = [
          heightAt(east - radius, south),
          heightAt(east + radius, south),
          heightAt(east, south - radius),
          heightAt(east, south + radius),
        ];
        if (surrounding.every((value) => value !== null)) {
          const mean = (surrounding as number[]).reduce((a, b) => a + b, 0) / surrounding.length;
          factor += clamp((center - mean) * 0.06, -0.12, 0.12);
        }
      }
      const value = center === null ? NEUTRAL : Math.round(NEUTRAL * clamp(factor, 0.62, 1.3));
      values.push(value);
      min = Math.min(min, value);
      max = Math.max(max, value);
      sum += value;
      samples++;
    }
  }
  relief[[x, z, size, step].join(',')] = values;
}

await writeFile(OUTPUT_FILE, `${JSON.stringify(relief)}\n`);
console.log(
  `Wrote ${samples} relief samples from ${tiles.size} GSI DEM5A tiles. ` +
    `Factors ${(min / NEUTRAL).toFixed(2)}–${(max / NEUTRAL).toFixed(2)}, ` +
    `mean ${(sum / samples / NEUTRAL).toFixed(3)}, neutral missing ${missing}.`,
);
