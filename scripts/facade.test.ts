import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DETAIL,
  dutyCycle,
  FACADE_GLSL,
  FACADE_TABLES,
  FILTER_GLSL,
  modulationMean,
  PALETTE,
  REFERENCE_LUMINANCE,
  tableMeanLuminance,
} from '../src/facade.ts';

const srcDir = new URL('../src/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const city = read('../src/city-shaders.ts');

/** Source text of a GLSL function body, from its signature to the matching closing brace. */
function glslBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, signature);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated ${signature}`);
}

test('palette tables keep the mean luminance of the previous wall albedo', () => {
  assert.equal(FACADE_TABLES.length, 10);
  for (const [i, table] of FACADE_TABLES.entries()) {
    assert.equal(table.length, PALETTE.length, `table ${i}`);
    assert.equal(
      table.reduce((a, b) => a + b, 0),
      100,
      `table ${i} weights`,
    );
    const ratio = tableMeanLuminance(table) / REFERENCE_LUMINANCE;
    assert.ok(ratio >= 0.95 && ratio <= 1.05, `table ${i}: ${ratio}`);
  }
});

/** Mean of a rectangular pulse of the given width over one period, by sampling. */
function sampledDuty(width: number, period: number): number {
  const n = 10000;
  let hit = 0;
  for (let i = 0; i < n; i++) if ((i / n) * period < width) hit++;
  return hit / n;
}

test('every detail modulation has mean 1.0', () => {
  for (const floorH of [2.9, 3.3, 3.6, 4.3, 4.5]) {
    const meanF = sampledDuty(DETAIL.slab.width, floorH);
    const mean = modulationMean(DETAIL.slab.a, dutyCycle(DETAIL.slab.width, floorH), meanF);
    assert.ok(Math.abs(mean - 1) <= 0.01, `slab ${floorH}: ${mean}`);
  }
  const panelMean = sampledDuty(DETAIL.panel.width, DETAIL.panel.period);
  const panel = modulationMean(
    DETAIL.panel.a,
    dutyCycle(DETAIL.panel.width, DETAIL.panel.period),
    panelMean,
  );
  assert.ok(Math.abs(panel - 1) <= 0.01, `panel ${panel}`);
  // Value noise averages 0.5; drip blends it toward 0.5, grime multiplies two fields.
  const drip = modulationMean(DETAIL.drip.a, DETAIL.drip.mean, 0.5);
  assert.ok(Math.abs(drip - 1) <= 0.01, `drip ${drip}`);
  const grime = modulationMean(DETAIL.grime.a, DETAIL.grime.mean, 0.5 * 0.5);
  assert.ok(Math.abs(grime - 1) <= 0.01, `grime ${grime}`);
  for (const a of [DETAIL.slab.a, DETAIL.panel.a, DETAIL.drip.a, DETAIL.grime.a]) {
    assert.ok(a < 0 && a > -0.2);
  }
});

test('new patterns go through filtered() and it is defined once', () => {
  for (const sig of ['float facadeGrime(', 'float facadeDetail(']) {
    assert.ok(glslBody(FACADE_GLSL, sig).includes('filtered('), sig);
  }
  const defs = readdirSync(srcDir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.ts'))
    .filter((f) => /export const FILTER_GLSL\b/.test(readFileSync(new URL(f, srcDir), 'utf8')));
  assert.deepEqual(defs, ['facade.ts']);
  assert.equal(FILTER_GLSL.match(/float filtered\(/g)?.length, 1);
  assert.equal(FACADE_GLSL.match(/float filtered\(/g)?.length, 1);
});

test('GLSL embeds the TS constants', () => {
  const lit = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
  for (const p of PALETTE) {
    assert.ok(FACADE_GLSL.includes(`vec3(${p.albedo.map(lit).join(', ')})`), p.name);
  }
  for (const a of [DETAIL.slab.a, DETAIL.panel.a, DETAIL.drip.a, DETAIL.grime.a]) {
    assert.ok(FACADE_GLSL.includes(lit(a)), String(a));
  }
  for (const n of [DETAIL.slab.width, DETAIL.panel.period, DETAIL.drip.period, 23, 61]) {
    assert.ok(FACADE_GLSL.includes(lit(n)), String(n));
  }
  const cum = FACADE_TABLES.flatMap((t) => {
    let sum = 0;
    return t.slice(0, 6).map((w) => (sum += w));
  });
  assert.ok(FACADE_GLSL.includes(`float[60](${cum.map(lit).join(', ')})`));
  assert.ok(FACADE_GLSL.includes('hash11(seed * 47.9 + 11.3)'));
  assert.ok(FACADE_GLSL.includes('hash11(seed * 13.1 + 5.7)'));
});

test('palette, detail and grime apply only inside if (genericFacade)', () => {
  const block = (start: number): string => {
    let depth = 0;
    for (let i = city.indexOf('{', start); i < city.length; i++) {
      if (city[i] === '{') depth++;
      if (city[i] === '}' && --depth === 0) return city.slice(start, i + 1);
    }
    throw new Error('unterminated block');
  };
  const blocks = [...city.matchAll(/if \(genericFacade[^)]*\) \{/g)].map((m) => block(m.index));
  const inside = blocks.join('\n');
  for (const call of ['facadePalette(', 'facadeDetail(', 'facadeGrime(', 'facadeMetalGlint(']) {
    const total = city.match(new RegExp(call.replace('(', '\\('), 'g'))?.length ?? 0;
    const within = inside.match(new RegExp(call.replace('(', '\\('), 'g'))?.length ?? 0;
    assert.ok(total > 0, call);
    assert.equal(within, total, call);
  }
  // Photo walls get grime only.
  const photoBlock = blocks.find((b) => b.includes('facadeGrime('));
  assert.ok(photoBlock && !photoBlock.includes('facadePalette('));
});

test('wall palette replaces the multiBounce albedo input before it is used', () => {
  assert.ok(city.indexOf('facadePalette(') < city.indexOf('multiBounce('));
  assert.ok(city.includes(`\${${'FACADE_GLSL'}}`));
});
