import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LAMP_GAIN, LAMP_GLSL, SIGN_COLOR } from '../src/lamp-light.ts';

const read = (name: string): string =>
  readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

const consumers = ['city-shaders.ts', 'landmark-detail-material.ts'];
const others = ['park.ts', 'tokyo-dome.ts', 'national-stadium.ts'];

test('street-lit walls call lampBounce', () => {
  for (const file of consumers) assert.ok(read(file).includes('lampBounce('), file);
});

test('parks, the dome and the stadium keep their own bounce', () => {
  for (const file of others) assert.ok(!read(file).includes('lampBounce('), file);
});

test('lamp-light.ts holds the calibrated gain literal and the sign colour', () => {
  assert.equal(LAMP_GAIN, 48.06);
  assert.ok(read('lamp-light.ts').includes('48.06'));
  assert.deepEqual(SIGN_COLOR, [0.85, 0.62, 1.0]);
  assert.ok(LAMP_GLSL.includes('vec3 lampBounce(vec3 p, vec3 n, float h, vec3 legacy)'));
  assert.ok(LAMP_GLSL.includes('mix(legacy, pool + sign, lampWeight(p.xz))'));
});

test('lampLight returns the raw texture value without the weight', () => {
  const body = LAMP_GLSL.slice(LAMP_GLSL.indexOf('vec2 lampLight(vec2 p)'));
  const fn = body.slice(0, body.indexOf('\n}'));
  assert.ok(fn.includes('uLampWindow.w < 0.5'));
  assert.ok(!fn.includes('lampWeight'));
  assert.ok(!/\*\s*weight/.test(fn));
});

test('LAMP_GLSL is included after STREET_GLSL in each consumer', () => {
  for (const file of consumers) {
    const src = read(file);
    const street = src.indexOf(`\${STREET_GLSL}`);
    const lamp = src.indexOf(`\${LAMP_GLSL}`);
    assert.ok(street >= 0 && lamp > street, file);
  }
});
