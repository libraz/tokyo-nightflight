/**
 * @file Re-encodes one Draco mesh so it compresses. The published tiles store three
 * separate vertices per triangle, which leaves the encoder nothing to predict from;
 * merging identical vertices first lets it share them across triangles.
 */
import draco3d, { type DecoderModule, type EncoderModule } from 'draco3d';

const decoderModule: DecoderModule = await draco3d.createDecoderModule({});
const encoderModule: EncoderModule = await draco3d.createEncoderModule({});

/** Largest position step in metres; a pixel covers over ten times as much at flight altitude. */
const POSITION_STEP = 0.02;
const MAX_POSITION_BITS = 19;
const NORMAL_BITS = 8;
/** A quarter of a texel on the largest texture kept. */
const TEXCOORD_BITS = 11;
const COLOR_BITS = 8;
/** Draco speed 0 to 10; lower is smaller and slower to decode in the browser. */
const SPEED = 3;

type Typed = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
type ComponentType = {
  array: new (buffer: ArrayBuffer) => Typed;
  bytes: number;
  dataType: 'DT_FLOAT32' | 'DT_INT8' | 'DT_UINT8' | 'DT_INT16' | 'DT_UINT16' | 'DT_UINT32';
  add:
    | 'AddFloatAttribute'
    | 'AddInt8Attribute'
    | 'AddUInt8Attribute'
    | 'AddInt16Attribute'
    | 'AddUInt16Attribute'
    | 'AddUInt32Attribute';
};

/** glTF accessor component types and their Draco counterparts. */
const COMPONENT_TYPES: Record<number, ComponentType> = {
  5120: { array: Int8Array, bytes: 1, dataType: 'DT_INT8', add: 'AddInt8Attribute' },
  5121: { array: Uint8Array, bytes: 1, dataType: 'DT_UINT8', add: 'AddUInt8Attribute' },
  5122: { array: Int16Array, bytes: 2, dataType: 'DT_INT16', add: 'AddInt16Attribute' },
  5123: { array: Uint16Array, bytes: 2, dataType: 'DT_UINT16', add: 'AddUInt16Attribute' },
  5125: { array: Uint32Array, bytes: 4, dataType: 'DT_UINT32', add: 'AddUInt32Attribute' },
  5126: { array: Float32Array, bytes: 4, dataType: 'DT_FLOAT32', add: 'AddFloatAttribute' },
};

/** One vertex attribute of a primitive: its glTF name, Draco id and accessor component type. */
export type MeshAttribute = { name: string; id: number; componentType: number };
type AttributeData = { attribute: MeshAttribute; components: number; data: Typed };
type MeshData = { indices: Uint32Array; points: number; attributes: AttributeData[] };

function decode(stream: Buffer, attributes: MeshAttribute[]): MeshData {
  const draco = decoderModule;
  const decoder = new draco.Decoder();
  const buffer = new draco.DecoderBuffer();
  buffer.Init(new Int8Array(stream.buffer, stream.byteOffset, stream.length), stream.length);
  const mesh = new draco.Mesh();
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  if (!status.ok()) throw new Error(`Draco decode failed: ${status.error_msg()}`);

  const points = mesh.num_points();
  const indexBytes = mesh.num_faces() * 3 * 4;
  const indexPointer = draco._malloc(indexBytes);
  decoder.GetTrianglesUInt32Array(mesh, indexBytes, indexPointer);
  const indices = new Uint32Array(
    draco.HEAPU8.slice(indexPointer, indexPointer + indexBytes).buffer,
  );
  draco._free(indexPointer);

  const decoded = attributes.map((attribute) => {
    const type = COMPONENT_TYPES[attribute.componentType];
    const source = decoder.GetAttributeByUniqueId(mesh, attribute.id);
    const components = source.num_components();
    const bytes = points * components * type.bytes;
    const pointer = draco._malloc(bytes);
    decoder.GetAttributeDataArrayForAllPoints(mesh, source, draco[type.dataType], bytes, pointer);
    const data = new type.array(draco.HEAPU8.slice(pointer, pointer + bytes).buffer);
    draco._free(pointer);
    return { attribute, components, data };
  });
  draco.destroy(mesh);
  draco.destroy(buffer);
  draco.destroy(decoder);
  return { indices, points, attributes: decoded };
}

/** Merges vertices whose every attribute is bit-identical. */
function weld({ indices, points, attributes }: MeshData): MeshData {
  const views = attributes.map(({ components, data }) => ({
    stride: components * data.BYTES_PER_ELEMENT,
    bytes: Buffer.from(data.buffer, data.byteOffset, data.byteLength),
  }));
  const first = new Map<string, number>();
  const remap = new Uint32Array(points);
  const kept: number[] = [];
  for (let i = 0; i < points; i++) {
    let key = '';
    for (const { stride, bytes } of views)
      key += bytes.toString('latin1', i * stride, (i + 1) * stride);
    let id = first.get(key);
    if (id === undefined) {
      id = kept.length;
      first.set(key, id);
      kept.push(i);
    }
    remap[i] = id;
  }
  const merged = attributes.map(({ attribute, components, data }) => {
    const out = new (data.constructor as new (length: number) => Typed)(kept.length * components);
    kept.forEach((from, to) => {
      for (let c = 0; c < components; c++) out[to * components + c] = data[from * components + c];
    });
    return { attribute, components, data: out };
  });
  return { indices: indices.map((i) => remap[i]), points: kept.length, attributes: merged };
}

function attributeKind(name: string): number {
  const draco = encoderModule;
  if (name === 'POSITION') return draco.POSITION;
  if (name === 'NORMAL') return draco.NORMAL;
  if (name.startsWith('TEXCOORD')) return draco.TEX_COORD;
  if (name.startsWith('COLOR')) return draco.COLOR;
  return draco.GENERIC;
}

/** Bits that keep the position step within `POSITION_STEP` across the mesh's longest side. */
function positionBits(attributes: AttributeData[]): number {
  const position = attributes.find(({ attribute }) => attribute.name === 'POSITION');
  if (!position) return MAX_POSITION_BITS;
  let extent = 0;
  for (let axis = 0; axis < position.components; axis++) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (let i = axis; i < position.data.length; i += position.components) {
      min = Math.min(min, position.data[i]);
      max = Math.max(max, position.data[i]);
    }
    extent = Math.max(extent, max - min);
  }
  return Math.min(MAX_POSITION_BITS, Math.max(1, Math.ceil(Math.log2(extent / POSITION_STEP))));
}

function encode({ indices, points, attributes }: MeshData): {
  stream: Buffer;
  ids: Record<string, number>;
} {
  const draco = encoderModule;
  const encoder = new draco.Encoder();
  const builder = new draco.MeshBuilder();
  const mesh = new draco.Mesh();
  builder.AddFacesToMesh(mesh, indices.length / 3, indices);
  const ids: Record<string, number> = {};
  for (const { attribute, components, data } of attributes) {
    const add = COMPONENT_TYPES[attribute.componentType].add;
    ids[attribute.name] = builder[add](
      mesh,
      attributeKind(attribute.name),
      points,
      components,
      data,
    );
  }
  encoder.SetAttributeQuantization(draco.POSITION, positionBits(attributes));
  encoder.SetAttributeQuantization(draco.NORMAL, NORMAL_BITS);
  encoder.SetAttributeQuantization(draco.TEX_COORD, TEXCOORD_BITS);
  encoder.SetAttributeQuantization(draco.COLOR, COLOR_BITS);
  encoder.SetEncodingMethod(draco.MESH_EDGEBREAKER_ENCODING);
  encoder.SetSpeedOptions(SPEED, SPEED);
  const out = new draco.DracoInt8Array();
  const length = encoder.EncodeMeshToDracoBuffer(mesh, out);
  if (length <= 0) throw new Error('Draco encode failed');
  const stream = Buffer.alloc(length);
  for (let i = 0; i < length; i++) stream[i] = out.GetValue(i);
  draco.destroy(out);
  draco.destroy(mesh);
  draco.destroy(builder);
  draco.destroy(encoder);
  return { stream, ids };
}

/**
 * Returns the mesh re-encoded with shared vertices, the new Draco attribute ids by name and
 * its vertex and index counts, or null when the mesh has to stay as published.
 */
export function recompress(
  stream: Buffer,
  attributes: MeshAttribute[],
): { stream: Buffer; ids: Record<string, number>; points: number; indices: number } | null {
  const mesh = decode(stream, attributes);
  for (const { attribute, data } of mesh.attributes) {
    // Some published texture coordinates are not numbers, and those cannot be quantized.
    if (data instanceof Float32Array && !data.every(Number.isFinite)) return null;
    if (attribute.name !== 'NORMAL') continue;
    // A zero normal has no direction to quantize, and the shader treats it as its own case.
    for (let i = 0; i < data.length; i += 3) {
      if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0) return null;
    }
  }
  const encoded = encode(weld(mesh));
  // The encoder drops triangles that welding left without area, so the counts are its own.
  const result = decode(encoded.stream, []);
  return { ...encoded, points: result.points, indices: result.indices.length };
}
