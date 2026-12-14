import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CANYON_FLOOR,
  CONTACT,
  canyonOpen,
  contactShade,
  decodeOpenWidth,
  GROUND_ALBEDO,
  multiBounce,
  OCCLUSION_GLSL,
  UNKNOWN_W,
} from '../src/occlusion.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const city = read('../src/city-shaders.ts');
const detail = read('../src/landmark-detail-material.ts');

test('city shader calls the occlusion terms and drops the old formulas', () => {
  for (const call of ['contactShade(', 'canyonOpen(', 'openWidth(', 'multiBounce(']) {
    assert.ok(city.includes(call), call);
  }
  assert.ok(!city.includes('mix(0.4, 1.0, smoothstep(0.0, 24.0, h))'));
  assert.ok(!city.includes('0.07 * wall'));
});

test('canyon applies only to walls of ordinary kinds', () => {
  assert.match(city, /wall > 0\.0 && kind < 9\.5\)\s*\{?\s*canyon = canyonOpen\(/);
});

test('genericFacade is defined once, split by variant', () => {
  assert.equal(city.match(/bool genericFacade/g)?.length, 2);
  assert.match(city, /#ifdef STANDARD_BUILDING[\s\S]*bool genericFacade = kind < 9\.5;/);
  assert.match(
    city,
    /bool genericFacade = profile == 0\.0 && !cityHall && !docomo && kind < 9\.5;/,
  );
});

test('detail material applies contact shade', () => {
  assert.ok(detail.includes('contactShade(vWorld.y)'));
});

test('GLSL embeds the TS constants and guards its uniforms', () => {
  assert.ok(OCCLUSION_GLSL.includes(`UNKNOWN_W = ${UNKNOWN_W}.0`));
  assert.ok(OCCLUSION_GLSL.includes(`${CANYON_FLOOR}`));
  assert.ok(OCCLUSION_GLSL.includes(`vec3(${GROUND_ALBEDO.join(', ')})`));
  assert.ok(
    OCCLUSION_GLSL.includes(`mix(${CONTACT.floor}, 1.0, smoothstep(0.0, ${CONTACT.height}`),
  );
  assert.ok(OCCLUSION_GLSL.includes('#ifndef OCCLUSION_GLSL'));
  assert.equal(OCCLUSION_GLSL.match(/uniform sampler2D uOpenMap;/g)?.length, 1);
  assert.equal(OCCLUSION_GLSL.match(/uniform float uOpenMapReady;/g)?.length, 1);
  assert.ok(!OCCLUSION_GLSL.includes('uniform vec4 uStreetBounds'));
});

test('multiBounce never lowers ao', () => {
  for (let ao = 0; ao <= 1.0001; ao += 0.05) {
    for (let A = 0; A <= 1.0001; A += 0.1) {
      assert.ok(multiBounce(ao, A) >= ao - 1e-12, `${ao} ${A}`);
    }
  }
});

test('canyonOpen is 1 at or above the opposite roofline and for wide openings', () => {
  assert.equal(canyonOpen(20, 30, 8), 1); // Hopp = 19.5
  assert.equal(canyonOpen(0, 30, 80), 1);
  assert.equal(canyonOpen(0, 30, 500), 1);
});

test('canyonOpen is monotonic in h and W', () => {
  let prev = 0;
  for (let h = 0; h <= 30; h += 1) {
    const v = canyonOpen(h, 60, 10);
    assert.ok(v >= prev - 1e-12);
    prev = v;
  }
  prev = 0;
  for (let W = 0; W <= 120; W += 2) {
    const v = canyonOpen(3, 60, W);
    assert.ok(v >= prev - 1e-12);
    prev = v;
  }
});

test('a narrow lane at street level is clearly shaded but not black', () => {
  const v = canyonOpen(0, 30, 8);
  assert.ok(v >= 0.35 && v <= 0.6, String(v));
});

test('open width decoding', () => {
  assert.equal(decodeOpenWidth(0), UNKNOWN_W);
  assert.equal(decodeOpenWidth(1), 0.5);
  assert.equal(decodeOpenWidth(32), 16);
  assert.equal(decodeOpenWidth(254), 127);
  assert.equal(decodeOpenWidth(255), 1000);
});

test('contactShade rises from the floor to 1', () => {
  assert.equal(contactShade(0), CONTACT.floor);
  assert.equal(contactShade(CONTACT.height), 1);
});
