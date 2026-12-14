import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BufferGeometry, Mesh, MeshBasicMaterial, type ShaderMaterial, Vector3 } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import {
  buildRoads,
  LAMP_FOOTPRINT,
  LAMP_MAX_Y,
  lampDefines,
  roadLampMaterial,
  roadSurfaces,
} from '../src/ground/roads.ts';
import { LAMP_EDGE, LAMP_GLSL, LAMP_LOD, lampUv } from '../src/lamp-light.ts';
import {
  CALIB_SCALE,
  calibration,
  createLampCamera,
  LAMP_FADE_SECONDS,
  LAMP_LEAD,
  lampCenter,
  needsRedraw,
  openDrawRanges,
  placeLampCamera,
  planLampFrame,
  restoreDrawRanges,
  roadSideNormal,
  SIGN_RADIUS,
  signSplat,
  smallestMipLevel,
  snapToTexel,
  stepFade,
  streetMean,
} from '../src/lamp-map.ts';
import { tierSettings } from '../src/quality.ts';

const roadsSource = readFileSync(new URL('../src/ground/roads.ts', import.meta.url), 'utf8');

test('high and low tiers size the target and texel', () => {
  const high = tierSettings('high');
  const low = tierSettings('low');
  assert.deepEqual([high.lampSize, high.lampSpan], [2048, 4096]);
  assert.deepEqual([low.lampSize, low.lampSpan], [1024, 3072]);
  assert.equal(high.lampSpan / high.lampSize, 2);
  assert.equal(low.lampSpan / low.lampSize, 3);
  assert.equal(smallestMipLevel(high.lampSize), 11);
  assert.equal(smallestMipLevel(low.lampSize), 10);
});

test('window centre lies 1000 m ahead along the horizontal view, snapped to texels', () => {
  const [x, z] = lampCenter(100, 200, 0.6, -0.8, 2);
  assert.equal(x, snapToTexel(100 + 0.6 * LAMP_LEAD, 2));
  assert.equal(z, snapToTexel(200 - 0.8 * LAMP_LEAD, 2));
  // A short horizontal component is normalised, not scaled.
  const [sx, sz] = lampCenter(0, 0, 0.06, 0, 2);
  assert.deepEqual([sx, sz], [LAMP_LEAD, 0]);
  const [qx, qz] = lampCenter(10.9, -7.4, 0, 0.3, 3);
  assert.equal(qx % 3, 0);
  assert.equal(Math.abs(qz % 3), 0);
  assert.equal(qx, 12);
});

test('looking nearly straight down or up centres the window on the camera', () => {
  assert.deepEqual(lampCenter(100.9, 203, 0.03, 0.03, 2), [100, 204]);
  assert.deepEqual(lampCenter(100.9, 203, 0, 0, 2), [100, 204]);
});

test('redraw happens first, then once the centre moves an eighth of the span', () => {
  const span = 4096;
  assert.ok(needsRedraw(null, [0, 0], span));
  assert.ok(!needsRedraw([0, 0], [span / 8 - 2, 0], span));
  assert.ok(needsRedraw([0, 0], [span / 8, 0], span));
  assert.ok(needsRedraw([0, 0], [400, 400], span));
});

test('disabled by day and before the first draw; fade ramps over two seconds', () => {
  const span = 4096;
  const day = planLampFrame(null, 0, false, [0, 0], span, 0.1);
  assert.deepEqual(day, { redraw: false, fade: 0, enabled: false });

  let state = planLampFrame(null, 0, true, [0, 0], span, 0.5);
  assert.ok(state.redraw && state.enabled);
  assert.equal(state.fade, 0.5 / LAMP_FADE_SECONDS);
  let fade = state.fade;
  for (let t = 0.5; t < LAMP_FADE_SECONDS; t += 0.5) {
    state = planLampFrame([0, 0], fade, true, [0, 0], span, 0.5);
    assert.equal(state.redraw, false);
    fade = state.fade;
  }
  assert.equal(fade, 1);

  // Daylight neither redraws nor holds the map; it fades out, then disables.
  state = planLampFrame([0, 0], 1, false, [3000, 0], span, 1);
  assert.deepEqual(state, { redraw: false, fade: 0.5, enabled: true });
  state = planLampFrame([0, 0], state.fade, false, [3000, 0], span, 1);
  assert.deepEqual(state, { redraw: false, fade: 0, enabled: false });

  assert.equal(stepFade(0.9, true, 1), 1);
  assert.equal(stepFade(0.1, false, 1), 0);
});

test('draw ranges are opened for the pass and restored afterwards', () => {
  const a = new BufferGeometry();
  const b = new BufferGeometry();
  a.setDrawRange(768, 1536);
  b.setDrawRange(0, 0);
  const saved = openDrawRanges([a, b]);
  assert.deepEqual(a.drawRange, { start: 0, count: Infinity });
  assert.deepEqual(b.drawRange, { start: 0, count: Infinity });
  restoreDrawRanges([a, b], saved);
  assert.deepEqual(a.drawRange, { start: 768, count: 1536 });
  assert.deepEqual(b.drawRange, { start: 0, count: 0 });
});

test('the overhead camera maps world x/z to the uv that LAMP_GLSL samples', () => {
  const span = 4096;
  const camera = createLampCamera(span);
  const center = [1200, -800] as const;
  placeLampCamera(camera, center);
  const window = [center[0], center[1], span / 2];
  for (const [x, z] of [
    [1200, -800],
    [1200 + 1500, -800 + 300],
    [1200 - 700, -800 - 1900],
  ]) {
    const ndc = new Vector3(x, 0.3, z).project(camera);
    const [u, v] = lampUv(x, z, window);
    assert.ok(Math.abs(ndc.x * 0.5 + 0.5 - u) < 1e-9, `u at ${x},${z}`);
    assert.ok(Math.abs(ndc.y * 0.5 + 0.5 - v) < 1e-9, `v at ${x},${z}`);
    assert.ok(ndc.z > -1 && ndc.z < 1);
  }
});

test('sign splats sit on the road side of a left-to-right wall path', () => {
  // Wall along +x seen from the street at +z: the passer-by faces -z.
  assert.deepEqual(
    roadSideNormal([
      [0, 0],
      [10, 0],
    ]).map((c) => c + 0),
    [0, 1],
  );
  // Wall along -z seen from the street at +x.
  assert.deepEqual(
    roadSideNormal([
      [0, 10],
      [0, 0],
    ]).map((c) => c + 0),
    [1, 0],
  );
  const splat = signSplat({
    building: 'b',
    district: 'shibuya',
    path: [
      [0, 0],
      [10, 0],
    ],
    bottom: 3.2,
    height: 70,
  });
  assert.deepEqual(splat, { x: 5, z: 4, intensity: 1 });
  const low = signSplat({
    building: 'b',
    district: 'shibuya',
    path: [
      [0, 0],
      [10, 0],
    ],
    bottom: 3.2,
    height: 7,
  });
  assert.equal(low.intensity, 0.3);
  assert.equal(SIGN_RADIUS, 15);
});

test('calib is 0.40 times the street-map mean over the lamp mean', () => {
  assert.equal(CALIB_SCALE, 0.4);
  assert.equal(calibration(0.3, 0.06), (0.4 * 0.3) / 0.06);
  assert.equal(calibration(0.3, 0), null);
});

test('street mean averages red over the window and counts the outside as zero', () => {
  // 4×4 image over x, z in [0, 40]: 10 m texels, red 255 in the x < 20 half.
  const pixels = new Uint8Array(4 * 4 * 4);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) pixels[(j * 4 + i) * 4] = 255;
  const bounds = [0, 0, 40, 40];
  assert.equal(streetMean(pixels, 4, 4, bounds, [20, 20], 20), 0.5);
  assert.equal(streetMean(pixels, 4, 4, bounds, [10, 20], 10), 1);
  // Half of this window lies beyond minX.
  assert.equal(streetMean(pixels, 4, 4, bounds, [0, 20], 20), 0.5);
});

test('lamp materials follow the three road variants of each chunk', () => {
  assert.deepEqual(lampDefines({ NO_BRIDGE_LIGHTS: 1 }), { NO_BRIDGE_LIGHTS: 1, LAMP_MAP: 1 });
  assert.deepEqual(lampDefines({}), { LAMP_MAP: 1 });
  assert.deepEqual(lampDefines({ SHIBUYA_CROSSING: 1 }), { SHIBUYA_CROSSING: 1, LAMP_MAP: 1 });

  const empty = { positions: [], indices: [] };
  const group = buildRoads(
    {
      scale: 2,
      roads: [
        // Far from the bridge and the crossing.
        [2, 0, 10000, 10000, 10200, 10000],
        // Inside the Rainbow Bridge lighting bounds.
        [2, 0, 1000, 7800, 1200, 7800],
        // Through the Shibuya scramble.
        [2, 0, -9340, 2775, -9314, 2775, -9290, 2775],
        [3, 0, -9314, 2700, -9314, 2775, -9314, 2850],
      ],
      platforms: empty,
      water: empty,
    },
    {} as SharedUniforms,
  );
  const surfaces = roadSurfaces(group);
  const variants = surfaces.map((mesh) => {
    const lamp = roadLampMaterial(mesh);
    assert.ok(lamp);
    assert.equal(lamp, roadLampMaterial(mesh));
    assert.equal(lamp.defines.LAMP_MAP, 1);
    const source = (mesh.material as ShaderMaterial).defines;
    assert.deepEqual(lamp.defines, lampDefines(source));
    return Object.keys(source).join() || 'default';
  });
  assert.deepEqual(new Set(variants), new Set(['NO_BRIDGE_LIGHTS', 'default', 'SHIBUYA_CROSSING']));
  assert.equal(roadLampMaterial(new Mesh(new BufferGeometry(), new MeshBasicMaterial())), null);
});

test('roadLight branches on LAMP_MAP inside with its signature unchanged', () => {
  const signature =
    'vec3 roadLight(vec3 pos, float cls, float along, float x, float halfWidth, bool divided,\n' +
    '               float seed, float alongPixel, float fwx, bool vehicle) {';
  const start = roadsSource.indexOf(signature);
  assert.ok(start > 0);
  const body = roadsSource.slice(start, roadsSource.indexOf('\n}\n', start));
  assert.ok(body.includes('#ifdef LAMP_MAP'));
  assert.ok(body.includes('return lamp * power * (base + lamps) * outputGain;'));
  assert.equal(LAMP_FOOTPRINT, 0.25);
  assert.equal(LAMP_MAX_Y, 9);
  assert.match(
    roadsSource,
    /vLampSeed, \$\{LAMP_FOOTPRINT\.toFixed\(2\)\}, \$\{LAMP_FOOTPRINT\.toFixed\(2\)\}, false\);/,
  );
  assert.match(
    roadsSource,
    /if \(cls > 3\.5 \|\| vPos\.y > \$\{LAMP_MAX_Y\.toFixed\(1\)\}\) discard;/,
  );
});

test('LAMP_GLSL samples the LOD and edge fade it declares', () => {
  assert.ok(LAMP_GLSL.includes('#ifndef LAMP_GLSL'));
  assert.ok(LAMP_GLSL.includes(`textureLod(uLampMap, lampUv(p), ${LAMP_LOD})`));
  assert.ok(LAMP_GLSL.includes(`smoothstep(0.0, ${LAMP_EDGE}, min(edge.x, edge.y)) * uLampFade`));
  assert.ok(LAMP_GLSL.includes('vec2 lampLight(vec2 p)'));
  assert.ok(LAMP_GLSL.includes('float lampWeight(vec2 p)'));
  assert.deepEqual(lampUv(0, 0, [0, 0, 100]), [0.5, 0.5]);
  assert.deepEqual(lampUv(100, 100, [0, 0, 100]), [1, 0]);
});
