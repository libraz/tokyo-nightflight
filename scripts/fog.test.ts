import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { createUniforms, Environment } from '../src/environment.ts';
import {
  ATMOSPHERE_GLSL,
  FOG_GLSL,
  GLOW_FADE,
  GLOW_GAIN,
  GROUND_GLSL,
  glowParam,
  HASH_GLSL,
  layerOpticalDepth,
  STREET_COLOR_GLSL,
  STREET_GLSL,
} from '../src/shader-chunks.ts';

function sources(dir: URL): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const name of readdirSync(dir)) {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) out.push(...sources(new URL(`${name}/`, dir)));
    else if (name.endsWith('.ts'))
      out.push({ path: url.pathname, text: readFileSync(url, 'utf8') });
  }
  return out;
}

const files = sources(new URL('../src/', import.meta.url));

test('no float signature of surfaceFog or lightFog remains', () => {
  for (const { path, text } of files) {
    assert.doesNotMatch(text, /\b(surfaceFog|lightFog)\(\s*float\b/, path);
  }
});

test('every chunk has an include guard and the dependent chunks are embedded', () => {
  const chunks = {
    HASH_GLSL,
    STREET_COLOR_GLSL,
    STREET_GLSL,
    ATMOSPHERE_GLSL,
    GROUND_GLSL,
    FOG_GLSL,
  };
  for (const [name, glsl] of Object.entries(chunks)) {
    assert.ok(glsl.includes(`#ifndef ${name}\n#define ${name}\n`), `${name} guard`);
    assert.ok(glsl.trimEnd().endsWith('#endif'), `${name} closes its guard`);
  }
  assert.ok(STREET_COLOR_GLSL.includes(HASH_GLSL));
  assert.ok(STREET_GLSL.includes(STREET_COLOR_GLSL));
  assert.ok(GROUND_GLSL.includes(ATMOSPHERE_GLSL));
  for (const dep of [HASH_GLSL, STREET_GLSL, ATMOSPHERE_GLSL]) assert.ok(FOG_GLSL.includes(dep));
});

test('the atmosphere chunk samples no textures and the fog chunk exposes the vec3 API', () => {
  assert.doesNotMatch(ATMOSPHERE_GLSL, /texture|sampler/);
  assert.ok(ATMOSPHERE_GLSL.includes('uniform vec2 uFogLayer;'));
  assert.ok(ATMOSPHERE_GLSL.includes('float surfaceFog(vec3 p)'));
  assert.ok(ATMOSPHERE_GLSL.includes('float lightFog(vec3 p)'));
  assert.ok(FOG_GLSL.includes('vec3 fogGlow(vec3 p)'));
  assert.ok(FOG_GLSL.includes('vec3 applyFog(vec3 color, vec3 p)'));
  assert.ok(FOG_GLSL.includes(`${GLOW_GAIN}`));
  assert.ok(FOG_GLSL.includes(`${GLOW_FADE[0]}.0, ${GLOW_FADE[1]}.0`));
});

test('fragments blend haze through applyFog, never a hand-written mix with surfaceFog', () => {
  for (const { path, text } of files) {
    if (path.endsWith('/shader-chunks.ts')) continue;
    assert.doesNotMatch(text, /mix\([^;]*surfaceFog\(/, path);
  }
});

test('fog calls take a position, never a distance variable', () => {
  for (const { path, text } of files) {
    if (path.endsWith('/shader-chunks.ts')) continue;
    assert.doesNotMatch(text, /\b(surfaceFog|lightFog)\((dist|vDistance|d)\)/, path);
  }
});

/** Midpoint rule over the ray, independent of the closed form. */
function integrate(a: number, H: number, cameraY: number, pointY: number, dist: number): number {
  const yc = Math.abs(cameraY);
  const yp = Math.max(pointY, 0);
  const n = 20000;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const y = yc + ((yp - yc) * (i + 0.5)) / n;
    sum += a * Math.exp(-y / H);
  }
  return (sum / n) * dist;
}

test('height-layer integral matches numeric integration within 1%', () => {
  const cases: [number, number, number, number, number][] = [
    [4.0e-4, 60, 500, 0, 3000],
    [4.0e-4, 60, 500, 0, 10000],
    [4.0e-4, 60, 380, 250, 900],
    [6.0e-5, 180, 600, 40, 2000],
    [4.0e-4, 60, 50, 400, 1500],
    [4.0e-4, 60, 120, 119.5, 4000],
  ];
  for (const [a, H, yc, yp, dist] of cases) {
    const want = integrate(a, H, yc, yp, dist);
    const got = layerOpticalDepth(a, H, yc, yp, dist);
    assert.ok(Math.abs(got - want) <= 0.01 * want, `${a} ${H} ${yc} ${yp}: ${got} vs ${want}`);
  }
});

test('night layer from 500 m gives the design optical depths', () => {
  const near = layerOpticalDepth(4.0e-4, 60, 500, 0, 3000);
  const far = layerOpticalDepth(4.0e-4, 60, 500, 0, 10000);
  assert.ok(Math.abs(near - 0.14) < 0.01, `${near}`);
  assert.ok(Math.abs(far - 0.48) < 0.02, `${far}`);
});

test('the layer depth is finite for level rays and a mirrored camera', () => {
  for (const dy of [0, 1e-12, 1e-6, 5e-3, 0.0099, 0.01, 0.02]) {
    const tau = layerOpticalDepth(4.0e-4, 60, 300, 300 + dy, 2000);
    assert.ok(Number.isFinite(tau) && tau > 0, `dy=${dy}`);
  }
  for (const cameraY of [-1, -50, -500, -1e-9]) {
    const tau = layerOpticalDepth(4.0e-4, 60, cameraY, 30, 800);
    assert.ok(Number.isFinite(tau) && tau > 0, `yc=${cameraY}`);
    assert.equal(tau, layerOpticalDepth(4.0e-4, 60, -cameraY, 30, 800));
  }
  assert.ok(Number.isFinite(layerOpticalDepth(4.0e-4, 60, 0, -20, 500)));
});

test('the glow sample parameter stays within 0..1', () => {
  for (const H of [60, 180]) {
    for (const yc of [-600, -5, 0, 1, 60, 380, 600, 5000]) {
      for (const yp of [-30, 0, 0.005, 20, 60, 250, 700, 9000]) {
        const t = glowParam(H, yc, yp);
        assert.ok(t >= 0 && t <= 1, `H=${H} yc=${yc} yp=${yp}: ${t}`);
      }
    }
  }
  assert.equal(glowParam(60, 300, 300.005), 0.5);
});

test('fog layer uniform interpolates between the night and day keyframes', () => {
  const night = createUniforms();
  new Environment(night, false);
  assert.equal(night.uFogLayer.value.x, 60);
  assert.equal(night.uFogLayer.value.y, 4.0e-4);
  const day = createUniforms();
  new Environment(day, true);
  assert.equal(day.uFogLayer.value.x, 180);
  assert.equal(day.uFogLayer.value.y, 6.0e-5);
});
