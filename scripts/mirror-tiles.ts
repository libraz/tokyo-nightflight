/**
 * @file Copies the PLATEAU tilesets listed in `src/datasets.ts` to storage of your own, so
 * the page does not load them from the publisher on every visit.
 *
 *   node scripts/mirror-tiles.ts list                  print every file below the source root
 *   node scripts/mirror-tiles.ts fetch <dir>           download them into <dir>
 *   node scripts/mirror-tiles.ts pack <dir> <packed>   gzip every file of <dir> into <packed>
 *   node scripts/mirror-tiles.ts push <packed> <remote>   upload <packed> to an rclone path
 *
 * `fetch` and `push` run rclone, and a rerun of any step skips what is already there.
 * `<remote>` is `name:bucket/prefix`; its credentials live in the rclone config and nowhere
 * in this repository. `fetch` is rate limited because the source is a public service.
 *
 * `pack` also scales every texture down to `MAX_TEXTURE_SIDE`, the size `src/city.ts` draws
 * them at, so the packed tiles are a modified copy of the source data. Objects are stored
 * gzipped under their original names with `Content-Encoding: gzip`, and a browser decodes
 * them itself.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import sharp from 'sharp';
import { ASSET_PATHS, SOURCE_ASSETS } from '../src/datasets.ts';

const SOURCE_ROOT = `${SOURCE_ASSETS}/`;
/** Requests per second against the source, and how many run at once. */
const FETCH_RATE = 6;
const FETCH_TRANSFERS = 4;
const PUSH_TRANSFERS = 8;
const PACK_WORKERS = 4;
/** Longest texture side kept, in pixels; matches `MAX_ATLAS_SIDE` in `src/city.ts`. */
const MAX_TEXTURE_SIDE = 512;
const TEXTURE_QUALITY = 80;
/** Byte sizes of the b3dm header, the glb header and a glb chunk header. */
const B3DM_HEADER = 28;
const GLB_HEADER = 12;
const CHUNK_HEADER = 8;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
// One libvips thread per image; the workers below are the parallelism.
sharp.concurrency(1);
const gzipBuffer = promisify(gzip);
/** A tile never changes under its path; a new dataset year gets a new prefix. */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

type TileNode = { content?: { uri?: string; url?: string }; children?: TileNode[] };

function contentUrls(node: TileNode, base: string, out: string[]): void {
  const uri = node.content?.uri ?? node.content?.url;
  if (uri) out.push(new URL(uri, base).href);
  for (const child of node.children ?? []) contentUrls(child, base, out);
}

/** Every file of one tileset, the `tileset.json` first, as paths below the source root. */
async function tilesetFiles(asset: string): Promise<string[]> {
  const pending = [`${SOURCE_ROOT}${asset}/tileset.json`];
  const files: string[] = [];
  for (let url = pending.pop(); url; url = pending.pop()) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const found: string[] = [];
    contentUrls(((await response.json()) as { root: TileNode }).root, url, found);
    for (const file of [url, ...found]) {
      const { origin, pathname, search } = new URL(file);
      const plain = `${origin}${pathname}`;
      if (search || !plain.startsWith(SOURCE_ROOT)) throw new Error(`Unexpected tile URL: ${file}`);
      files.push(decodeURIComponent(plain.slice(SOURCE_ROOT.length)));
    }
    // A tile whose content is another tileset continues the tree there.
    pending.push(...found.filter((file) => file.endsWith('.json')));
  }
  return files;
}

async function listFiles(): Promise<string[]> {
  const files: string[] = [];
  for (const asset of ASSET_PATHS) files.push(...(await tilesetFiles(asset)));
  return [...new Set(files)];
}

function rclone(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('rclone', [...args, '--stats', '30s', '--stats-one-line', '-v'], {
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`rclone exited with ${code}`)),
    );
  });
}

async function fetchTiles(dir: string): Promise<void> {
  const files = await listFiles();
  const list = join(await mkdtemp(join(tmpdir(), 'mirror-tiles-')), 'files.txt');
  await writeFile(list, `${files.join('\n')}\n`);
  console.log(`${files.length} files`);
  await rclone([
    'copy',
    ':http:',
    dir,
    '--http-url',
    SOURCE_ROOT,
    '--files-from',
    list,
    '--no-traverse',
    // The list is the tileset's own, so no request is spent asking whether a file exists.
    '--http-no-head',
    '--ignore-existing',
    '--transfers',
    String(FETCH_TRANSFERS),
    '--checkers',
    String(FETCH_TRANSFERS),
    '--tpslimit',
    String(FETCH_RATE),
  ]);
}

type Gltf = {
  images?: { bufferView?: number }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[];
  buffers: { byteLength: number }[];
};

function chunk(type: number, data: Buffer, fill: number): Buffer {
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4, fill);
  data.copy(padded);
  const header = Buffer.alloc(CHUNK_HEADER);
  header.writeUInt32LE(padded.length, 0);
  header.writeUInt32LE(type, 4);
  return Buffer.concat([header, padded]);
}

/**
 * Returns the b3dm with its oversized textures scaled down, or the input when none is.
 * The tile's single binary buffer is laid out again around the smaller images.
 */
async function shrinkTextures(b3dm: Buffer): Promise<Buffer> {
  const tables = [12, 16, 20, 24].reduce((sum, at) => sum + b3dm.readUInt32LE(at), 0);
  const glbStart = B3DM_HEADER + tables;
  const jsonLength = b3dm.readUInt32LE(glbStart + GLB_HEADER);
  const jsonStart = glbStart + GLB_HEADER + CHUNK_HEADER;
  const gltf = JSON.parse(b3dm.toString('utf8', jsonStart, jsonStart + jsonLength)) as Gltf;
  const views = gltf.bufferViews ?? [];
  const imageViews = new Set((gltf.images ?? []).map((image) => image.bufferView));
  const binStart = jsonStart + jsonLength + CHUNK_HEADER;
  if (gltf.buffers.length !== 1 || views.some((view) => view.buffer !== 0)) {
    throw new Error('Expected a tile with one binary buffer');
  }

  let changed = false;
  const parts: Buffer[] = [];
  let offset = 0;
  for (const [index, view] of views.entries()) {
    const start = binStart + (view.byteOffset ?? 0);
    let data = b3dm.subarray(start, start + view.byteLength);
    if (imageViews.has(index)) {
      const { width = 0, height = 0 } = await sharp(data).metadata();
      if (Math.max(width, height) > MAX_TEXTURE_SIDE) {
        data = await sharp(data)
          .resize(MAX_TEXTURE_SIDE, MAX_TEXTURE_SIDE, { fit: 'inside' })
          .webp({ quality: TEXTURE_QUALITY })
          .toBuffer();
        changed = true;
      }
    }
    const padding = Buffer.alloc((4 - (offset % 4)) % 4);
    view.byteOffset = offset + padding.length;
    view.byteLength = data.length;
    parts.push(padding, data);
    offset = view.byteOffset + data.length;
  }
  if (!changed) return b3dm;

  gltf.buffers[0].byteLength = offset;
  const chunks = Buffer.concat([
    chunk(CHUNK_JSON, Buffer.from(JSON.stringify(gltf)), 0x20),
    chunk(CHUNK_BIN, Buffer.concat(parts), 0),
  ]);
  const head = Buffer.from(b3dm.subarray(0, glbStart + GLB_HEADER));
  head.writeUInt32LE(glbStart + GLB_HEADER + chunks.length, 8);
  head.writeUInt32LE(GLB_HEADER + chunks.length, glbStart + 8);
  return Buffer.concat([head, chunks]);
}

async function packTiles(dir: string, packed: string): Promise<void> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
  let before = 0;
  let after = 0;
  const worker = async (): Promise<void> => {
    for (let file = files.pop(); file; file = files.pop()) {
      const target = join(packed, file);
      const raw = await readFile(join(dir, file));
      before += raw.length;
      const existing = await stat(target).catch(() => null);
      if (existing) {
        after += existing.size;
        continue;
      }
      const tile = file.endsWith('.b3dm') ? await shrinkTextures(raw) : raw;
      const zipped = await gzipBuffer(tile, { level: 9 });
      after += zipped.length;
      await mkdir(dirname(target), { recursive: true });
      // Written under another name first, so an interrupted run leaves no short file behind.
      await writeFile(`${target}.partial`, zipped);
      await rename(`${target}.partial`, target);
    }
  };
  await Promise.all(Array.from({ length: PACK_WORKERS }, worker));
  const mb = (bytes: number): string => (bytes / 1e6).toFixed(0);
  console.log(`${mb(before)} MB -> ${mb(after)} MB`);
}

async function pushTiles(dir: string, remote: string): Promise<void> {
  await rclone([
    'copy',
    dir,
    remote,
    '--transfers',
    String(PUSH_TRANSFERS),
    '--checkers',
    String(PUSH_TRANSFERS),
    // A token scoped to one bucket may not create or probe buckets.
    '--s3-no-check-bucket',
    '--header-upload',
    `Cache-Control: ${CACHE_CONTROL}`,
    '--header-upload',
    'Content-Encoding: gzip',
    '--exclude',
    '*.partial',
  ]);
}

const [command, dir, target] = process.argv.slice(2);
if (command === 'list') {
  console.log((await listFiles()).join('\n'));
} else if (command === 'fetch' && dir) {
  await fetchTiles(dir);
} else if (command === 'pack' && dir && target) {
  await packTiles(dir, target);
} else if (command === 'push' && dir && target) {
  await pushTiles(dir, target);
} else {
  console.error(
    'Usage: mirror-tiles.ts list | fetch <dir> | pack <dir> <packed> | push <packed> <remote>',
  );
  process.exitCode = 1;
}
