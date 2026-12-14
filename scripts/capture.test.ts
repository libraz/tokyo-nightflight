import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CHECKPOINTS,
  compareAgainst,
  EXIT_FAILED,
  EXIT_MISMATCH,
  EXIT_OK,
  EXIT_SOFTWARE_RENDERER,
  hasNetworkFailure,
  judgeCosts,
  noiseWidth,
  readSummary,
  type Summary,
  shotMatrix,
  summaryPath,
  trimmedMean,
  validateSummary,
} from './capture-stats.ts';

function summary(label: string, cost: number, overrides: Partial<Summary> = {}): Summary {
  return {
    label,
    matrix: 'smoke',
    chrome: 'Chrome/140.0.0.0',
    renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max)',
    loads: [
      {
        id: 'shinjuku-west-night-desktop',
        url: 'http://localhost:5199/?probe',
        revealedBy: 'stable',
        info: {},
        photoShare: 0.8,
        lampMap: null,
        loadAverage: [1, 1, 1],
        shots: [
          { kind: 'static', frames: 240, meanCost: cost, image: 'a.png' },
          { kind: 'moving', frames: 240, meanCost: cost * 2, image: 'b.png' },
        ],
        errors: [],
      },
    ],
    ...overrides,
  };
}

function captureRoot(entries: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'capture-test-'));
  for (const [label, content] of Object.entries(entries)) {
    mkdirSync(join(root, label));
    writeFileSync(summaryPath(root, label), JSON.stringify(content));
  }
  return root;
}

test('the trimmed mean drops five percent from each end', () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  values[0] = -1000;
  values[99] = 1e6;
  // 6..95 remain after trimming five from each end.
  assert.equal(trimmedMean(values), 50.5);
  assert.equal(trimmedMean([4, 2, 3]), 3);
  assert.ok(Number.isNaN(trimmedMean([])));
});

test('noise width is the mean absolute log ratio, symmetric in direction', () => {
  assert.equal(noiseWidth([1, 1, 1]), 0);
  assert.ok(Math.abs(noiseWidth([1.1, 1 / 1.1]) - 0.1) < 1e-12);
  assert.ok(
    Math.abs(noiseWidth([1.02, 1.04]) - (Math.exp((Math.log(1.02) + Math.log(1.04)) / 2) - 1)) <
      1e-12,
  );
  assert.equal(noiseWidth([]), 0);
});

test('a uniform 1.21 cost ratio fails without noise and 1.20 passes', () => {
  assert.equal(judgeCosts([1.21, 1.21], 0).pass, false);
  assert.equal(judgeCosts([1.2, 1.2], 0).pass, true);
  // Noise widens the geometric-mean limit by twice its width.
  assert.equal(judgeCosts([1.21, 1.21], 0.01).pass, true);
});

test('a single shot above 1.35 fails even when the mean is low', () => {
  const judgement = judgeCosts([0.9, 0.9, 0.9, 1.36], 0);
  assert.ok(judgement.geometricMean < 1.2);
  assert.equal(judgement.pass, false);
  assert.equal(judgeCosts([], 0).pass, false);
});

test('comparing against a label with no capture fails', () => {
  const root = captureRoot({ base: summary('base', 10) });
  assert.equal(compareAgainst(root, summary('now', 10), 'missing').exitCode, EXIT_FAILED);
  assert.ok(readSummary(root, 'missing').error);
});

test('a summary containing NaN costs is rejected', () => {
  const broken = summary('nan', Number.NaN);
  assert.ok(validateSummary(broken).length > 0);
  // JSON turns NaN into null, which must be rejected the same way.
  const root = captureRoot({ nan: JSON.parse(JSON.stringify(broken)) });
  assert.ok(readSummary(root, 'nan').error);
  assert.equal(compareAgainst(root, summary('now', 10), 'nan').exitCode, EXIT_FAILED);
});

test('a summary with page errors or an unstable reveal is rejected', () => {
  const errored = summary('e', 10);
  errored.loads[0].errors.push('console.error: shader');
  assert.ok(validateSummary(errored).length > 0);
  const stalled = summary('s', 10);
  stalled.loads[0].revealedBy = 'stalled';
  assert.ok(validateSummary(stalled).length > 0);
  assert.deepEqual(validateSummary(summary('ok', 10)), []);
});

test('a different GPU or Chrome build exits 3', () => {
  const root = captureRoot({ base: summary('base', 10) });
  const otherGpu = summary('now', 10, { renderer: 'ANGLE (NVIDIA)' });
  assert.equal(compareAgainst(root, otherGpu, 'base').exitCode, EXIT_MISMATCH);
  const otherChrome = summary('now', 10, { chrome: 'Chrome/141.0.0.0' });
  assert.equal(compareAgainst(root, otherChrome, 'base').exitCode, EXIT_MISMATCH);
});

test('a software renderer exits 2 without a cost judgement', () => {
  const root = captureRoot({ base: summary('base', 10) });
  const software = summary('now', 10, { renderer: 'ANGLE (Google, SwiftShader Device)' });
  const result = compareAgainst(root, software, 'base');
  assert.equal(result.exitCode, EXIT_SOFTWARE_RENDERER);
  assert.equal(result.judgement, undefined);
});

test('comparison takes its noise from the baseline pair', () => {
  const root = captureRoot({
    baseline: summary('baseline', 10),
    baseline2: summary('baseline2', 11),
  });
  // 1.25 fails alone but passes with 10% noise widening the limit to 1.40.
  const result = compareAgainst(root, summary('now', 12.5), 'baseline');
  assert.ok(Math.abs((result.noise ?? 0) - 0.1) < 1e-12);
  assert.equal(result.exitCode, EXIT_OK);
  const quiet = captureRoot({ baseline: summary('baseline', 10) });
  assert.equal(compareAgainst(quiet, summary('now', 12.5), 'baseline').exitCode, EXIT_FAILED);
});

test('the matrices cover one, fourteen and twenty-eight page loads', () => {
  assert.deepEqual(
    shotMatrix('smoke').map((load) => load.id),
    ['shinjuku-west-night-desktop'],
  );
  assert.equal(shotMatrix('quick').length, 7);
  assert.ok(shotMatrix('quick').every((load) => load.time === 'night'));
  assert.ok(shotMatrix('quick').every((load) => load.profile === 'desktop'));
  assert.equal(shotMatrix('full').length, 28);
  assert.equal(new Set(shotMatrix('full').map((load) => load.id)).size, 28);
  assert.equal(CHECKPOINTS.length, 7);
  assert.ok(CHECKPOINTS.every((point) => point.at >= 0 && point.at < 1));
});

test('--only restricts a matrix to the named checkpoints and rejects unknown names', () => {
  assert.deepEqual(
    shotMatrix('quick', ['skytree', 'tokyo-tower']).map((load) => load.id),
    ['tokyo-tower-night-desktop', 'skytree-night-desktop'],
  );
  assert.equal(shotMatrix('full', ['skytree']).length, 4);
  assert.deepEqual(shotMatrix('smoke', ['skytree']), []);
  assert.throws(() => shotMatrix('quick', ['nowhere']), /unknown checkpoint nowhere/);
});

test('a failed tile fetch is retried, a shader error is not', () => {
  assert.equal(hasNetworkFailure(['console.error: TypeError: Failed to fetch']), true);
  assert.equal(
    hasNetworkFailure(['console.error: TilesRenderer : Failed to load tile at url "a.b3dm".']),
    true,
  );
  assert.equal(hasNetworkFailure(["ERROR: 0:76: 'color' : undeclared identifier"]), false);
  assert.equal(hasNetworkFailure([]), false);
});
