import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GLASS_GLSL, glassHit } from '../src/glass.ts';

const city = readFileSync(new URL('../src/city-shaders.ts', import.meta.url), 'utf8');
const HOPP = 30;

test('hit weight is zero outside the 3..60 m opening band', () => {
  for (const W of [0, 2, 1000]) assert.equal(glassHit(W, HOPP / 2, HOPP, 1), 0, `W=${W}`);
});

test('hit weight is zero for near-vertical rays', () => {
  assert.equal(glassHit(15, HOPP / 2, HOPP, 0.049), 0);
});

test('hit weight is zero below the ground and above the opposite roof', () => {
  assert.equal(glassHit(15, 0, HOPP, 1), 0);
  assert.equal(glassHit(15, -3, HOPP, 1), 0);
  assert.equal(glassHit(15, HOPP, HOPP, 1), 0);
  assert.equal(glassHit(15, HOPP + 5, HOPP, 1), 0);
});

test('hit weight is one in the middle of the band', () => {
  assert.equal(glassHit(15, HOPP / 2, HOPP, 1), 1);
});

test('glass chunk uses the openness and filter helpers', () => {
  assert.ok(GLASS_GLSL.includes('openWidth('));
  assert.ok(GLASS_GLSL.includes('filtered('));
  assert.ok(GLASS_GLSL.includes('#ifndef GLASS_GLSL'));
});

test('city shader calls the glass reflection only inside if (genericFacade)', () => {
  const block = (start: number): string => {
    let depth = 0;
    for (let i = city.indexOf('{', start); i < city.length; i++) {
      if (city[i] === '{') depth++;
      if (city[i] === '}' && --depth === 0) return city.slice(start, i + 1);
    }
    throw new Error('unterminated block');
  };
  const inside = [...city.matchAll(/if \(genericFacade[^)]*\) \{/g)]
    .map((m) => block(m.index))
    .join('\n');
  const total = city.match(/glassReflection\(/g)?.length ?? 0;
  assert.ok(total > 0);
  assert.equal(inside.match(/glassReflection\(/g)?.length ?? 0, total);
  const at = (name: string) => city.indexOf(`\${${name}}`);
  assert.ok(at('GLASS_GLSL') > 0);
  assert.ok(at('OCCLUSION_GLSL') < at('GLASS_GLSL'));
  assert.ok(at('FACADE_GLSL') < at('GLASS_GLSL'));
});
