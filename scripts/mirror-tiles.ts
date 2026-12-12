/**
 * @file Copies the PLATEAU tilesets listed in `src/datasets.ts` to storage of your own, so
 * the page does not load them from the publisher on every visit.
 *
 *   node scripts/mirror-tiles.ts list                  print every file below the source root
 *   node scripts/mirror-tiles.ts fetch <dir>           download them into <dir>
 *   node scripts/mirror-tiles.ts pack <dir> <packed>   repack every file of <dir> into <packed>
 *   node scripts/mirror-tiles.ts push <packed> <remote>   upload <packed> to an rclone path
 *
 * `fetch` and `push` run rclone, and a rerun of any step skips what is already there.
 * `<remote>` is `name:bucket/prefix`; its credentials live in the rclone config and nowhere
 * in this repository. `fetch` is rate limited because the source is a public service.
 *
 * `pack` writes the tiles the page needs rather than the published ones: geometry is
 * re-encoded so triangles share vertices, every texture is scaled down to
 * `MAX_TEXTURE_SIDE`, the size `src/city.ts` draws them at, and batch attributes the page
 * never reads are dropped. The packed tiles are therefore a modified copy of the source
 * data. Objects are stored gzipped under their original names with
 * `Content-Encoding: gzip`, and a browser decodes them itself.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import sharp from 'sharp';
import { ASSET_PATHS, SOURCE_ASSETS } from '../src/datasets.ts';
import { recompress } from './draco.ts';

const SOURCE_ROOT = `${SOURCE_ASSETS}/`;
/** Requests per second against the source, and how many run at once. */
const FETCH_RATE = 6;
const FETCH_TRANSFERS = 4;
const PUSH_TRANSFERS = 8;
const PACK_WORKERS = 4;
/** Longest texture side kept, in pixels; matches `MAX_ATLAS_SIDE` in `src/city.ts`. */
const MAX_TEXTURE_SIDE = 512;
const TEXTURE_QUALITY = 80;
/** Batch table attributes `src/city.ts` reads; the rest are dropped. */
const BATCH_ATTRIBUTES = ['gml_id', 'bldg:usage'];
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

type DracoExtension = { bufferView: number; attributes: Record<string, number> };
type Gltf = {
  accessors?: { count: number; componentType: number }[];
  meshes?: {
    primitives: {
      attributes: Record<string, number>;
      indices?: number;
      extensions?: { KHR_draco_mesh_compression?: DracoExtension };
    }[];
  }[];
  images?: { bufferView?: number }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[];
  buffers: { byteLength: number }[];
  extensions?: {
    EXT_structural_metadata?: {
      schema?: { classes?: Record<string, { properties?: Record<string, unknown> }> };
      propertyTables?: { class: string; properties?: Record<string, Record<string, unknown>> }[];
    };
  };
};
/** Keys of a property table column that name the buffer views holding its data. */
const COLUMN_VIEWS = ['values', 'stringOffsets', 'arrayOffsets'];

function chunk(type: number, data: Buffer, fill: number): Buffer {
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4, fill);
  data.copy(padded);
  const header = Buffer.alloc(CHUNK_HEADER);
  header.writeUInt32LE(padded.length, 0);
  header.writeUInt32LE(type, 4);
  return Buffer.concat([header, padded]);
}

/** The image scaled down to `MAX_TEXTURE_SIDE`, or null when it already fits. */
async function shrinkTexture(image: Buffer): Promise<Buffer | null> {
  const { width = 0, height = 0, format } = await sharp(image).metadata();
  if (Math.max(width, height) <= MAX_TEXTURE_SIDE) return null;
  const small = sharp(image).resize(MAX_TEXTURE_SIDE, MAX_TEXTURE_SIDE, { fit: 'inside' });
  // The glTF names each image's format, so a JPEG stays one.
  const encoded =
    format === 'jpeg'
      ? small.jpeg({ quality: TEXTURE_QUALITY })
      : small.webp({ quality: TEXTURE_QUALITY });
  return encoded.toBuffer();
}

/**
 * The batch table with only `BATCH_ATTRIBUTES`, padded so the glb after it starts on an
 * eight-byte boundary. A table whose kept attributes live in its binary body is left alone.
 */
function trimBatchTable(json: Buffer, binary: Buffer, start: number): Buffer {
  if (json.length === 0) return Buffer.concat([json, binary]);
  const table = JSON.parse(json.toString('utf8')) as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const name of BATCH_ATTRIBUTES) {
    if (!(name in table)) continue;
    if (!Array.isArray(table[name])) return Buffer.concat([json, binary]);
    kept[name] = table[name];
  }
  const text = Buffer.from(JSON.stringify(kept));
  return Buffer.concat([text, Buffer.alloc((8 - ((start + text.length) % 8)) % 8, 0x20)]);
}

/**
 * Drops every property table column but `BATCH_ATTRIBUTES`, in tiles that carry their
 * attributes as glTF structural metadata. Returns the buffer views left without a reader.
 */
function trimPropertyTables(gltf: Gltf): Set<number> {
  const metadata = gltf.extensions?.EXT_structural_metadata;
  const classes = metadata?.schema?.classes;
  const dropped = new Set<number>();
  const kept = new Set<number>();
  if (!metadata || !classes) return dropped;
  for (const table of metadata.propertyTables ?? []) {
    for (const [name, column] of Object.entries(table.properties ?? {})) {
      const keep = BATCH_ATTRIBUTES.includes(name);
      for (const key of COLUMN_VIEWS) {
        if (typeof column[key] === 'number') (keep ? kept : dropped).add(column[key]);
      }
      if (keep) continue;
      delete table.properties?.[name];
      delete classes[table.class]?.properties?.[name];
    }
  }
  for (const view of kept) dropped.delete(view);
  return dropped;
}

/** Rewrites every buffer view index in the document after views were removed. */
function renumberViews(gltf: Gltf, moved: Map<number, number>): void {
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'bufferView' && typeof value === 'number') {
        (node as Record<string, unknown>)[key] = moved.get(value);
      } else visit(value);
    }
  };
  visit(gltf);
  // Property table columns name their views by other keys.
  for (const table of gltf.extensions?.EXT_structural_metadata?.propertyTables ?? []) {
    for (const column of Object.values(table.properties ?? {})) {
      for (const key of COLUMN_VIEWS) {
        if (typeof column[key] === 'number') column[key] = moved.get(column[key]);
      }
    }
  }
}

/**
 * Returns the glb with its geometry re-encoded with shared vertices, its oversized textures
 * scaled down and its unread attributes dropped. Its single binary buffer is laid out again around the smaller parts.
 */
async function repackGlb(glb: Buffer): Promise<Buffer> {
  const jsonLength = glb.readUInt32LE(GLB_HEADER);
  const jsonStart = GLB_HEADER + CHUNK_HEADER;
  const gltf = JSON.parse(glb.toString('utf8', jsonStart, jsonStart + jsonLength)) as Gltf;
  const views = gltf.bufferViews ?? [];
  const accessors = gltf.accessors ?? [];
  const binStart = jsonStart + jsonLength + CHUNK_HEADER;
  if (gltf.buffers.length !== 1 || views.some((view) => view.buffer !== 0)) {
    throw new Error('Expected a tile with one binary buffer');
  }
  const viewData = (index: number): Buffer => {
    const start = binStart + (views[index].byteOffset ?? 0);
    return glb.subarray(start, start + views[index].byteLength);
  };

  const replaced = new Map<number, Buffer>();
  for (const { bufferView } of gltf.images ?? []) {
    if (bufferView === undefined) continue;
    const small = await shrinkTexture(viewData(bufferView));
    if (small) replaced.set(bufferView, small);
  }
  const seen = new Set<number>();
  for (const primitive of (gltf.meshes ?? []).flatMap((mesh) => mesh.primitives)) {
    const draco = primitive.extensions?.KHR_draco_mesh_compression;
    if (!draco) continue;
    if (seen.has(draco.bufferView)) throw new Error('Expected one primitive per Draco mesh');
    seen.add(draco.bufferView);
    const attributes = Object.entries(draco.attributes).map(([name, id]) => ({
      name,
      id,
      componentType: accessors[primitive.attributes[name]].componentType,
    }));
    const mesh = recompress(viewData(draco.bufferView), attributes);
    if (!mesh) continue;
    replaced.set(draco.bufferView, mesh.stream);
    draco.attributes = mesh.ids;
    for (const name of Object.keys(mesh.ids)) {
      accessors[primitive.attributes[name]].count = mesh.points;
    }
    if (primitive.indices !== undefined) accessors[primitive.indices].count = mesh.indices;
  }

  const dropped = trimPropertyTables(gltf);
  const parts: Buffer[] = [];
  const kept: typeof views = [];
  const moved = new Map<number, number>();
  let offset = 0;
  for (const [index, view] of views.entries()) {
    if (dropped.has(index)) continue;
    moved.set(index, kept.length);
    kept.push(view);
    const data = replaced.get(index) ?? viewData(index);
    const padding = Buffer.alloc((4 - (offset % 4)) % 4);
    view.byteOffset = offset + padding.length;
    view.byteLength = data.length;
    parts.push(padding, data);
    offset = view.byteOffset + data.length;
  }
  gltf.buffers[0].byteLength = offset;
  if (dropped.size > 0) {
    gltf.bufferViews = kept;
    renumberViews(gltf, moved);
  }
  const chunks = Buffer.concat([
    chunk(CHUNK_JSON, Buffer.from(JSON.stringify(gltf)), 0x20),
    chunk(CHUNK_BIN, Buffer.concat(parts), 0),
  ]);
  const header = Buffer.from(glb.subarray(0, GLB_HEADER));
  header.writeUInt32LE(GLB_HEADER + chunks.length, 8);
  return Buffer.concat([header, chunks]);
}

/** Returns the b3dm with its glb repacked and the batch attributes the page never reads dropped. */
async function repackB3dm(b3dm: Buffer): Promise<Buffer> {
  const [featureJson, featureBinary, batchJson, batchBinary] = [12, 16, 20, 24].map((at) =>
    b3dm.readUInt32LE(at),
  );
  const batchStart = B3DM_HEADER + featureJson + featureBinary;
  const glbStart = batchStart + batchJson + batchBinary;
  const glb = await repackGlb(b3dm.subarray(glbStart));
  const batch = trimBatchTable(
    b3dm.subarray(batchStart, batchStart + batchJson),
    b3dm.subarray(batchStart + batchJson, glbStart),
    batchStart,
  );
  const head = Buffer.from(b3dm.subarray(0, batchStart));
  if (batch.length !== batchJson + batchBinary) {
    head.writeUInt32LE(batch.length, 20);
    head.writeUInt32LE(0, 24);
  }
  head.writeUInt32LE(head.length + batch.length + glb.length, 8);
  return Buffer.concat([head, batch, glb]);
}

/** Tile formats that are repacked; every other file is stored as published. */
const REPACKERS: Record<string, (tile: Buffer) => Promise<Buffer>> = {
  '.b3dm': repackB3dm,
  '.glb': repackGlb,
};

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
      const repack = REPACKERS[extname(file)];
      const tile = repack
        ? await repack(raw).catch((cause) => {
            throw new Error(`${file}: repacking failed`, { cause });
          })
        : raw;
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
