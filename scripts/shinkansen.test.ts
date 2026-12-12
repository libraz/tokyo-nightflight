import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXPRESS_PITCH, expressRun, expressTiming, TIMING_STEPS } from '../src/shinkansen.ts';

test('Shinkansen stop at six platforms and keep moving on truncated approaches', () => {
  const ground: { scale: number; roads: number[][] } = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const counts: Record<string, number[]> = { tokaido: [], tohoku: [] };
  for (const road of ground.roads) {
    if (road[0] !== 4) continue; // CLASS_RAIL
    const run = expressRun(road, ground.scale);
    if (!run) continue;
    let length = 0;
    for (let i = 2; i + 3 < road.length; i += 2) {
      length += Math.hypot(road[i + 2] - road[i], road[i + 3] - road[i + 1]) / ground.scale;
    }
    const consist = EXPRESS_PITCH * (run.line === 'tokaido' ? 16 : 10);
    const cycle = length + consist;
    const { distances, speed } = expressTiming(run, length, consist);
    assert.ok(speed < 0);
    const tick = cycle / -speed / TIMING_STEPS;
    assert.equal(distances[0], 0);
    assert.equal(distances[TIMING_STEPS], Math.fround(cycle));

    // Equal consecutive samples mean the interpolated train stays still.
    const holds = new Map<number, number>();
    for (let i = 1; i <= TIMING_STEPS; i++) {
      const d = distances[i];
      assert.ok(d >= distances[i - 1]);
      if (d === distances[i - 1]) holds.set(d, (holds.get(d) ?? 0) + tick);
    }
    for (const [position, seconds] of holds) {
      assert.ok(position >= consist && position <= length);
      assert.ok(run.stations.some((s) => Math.abs(position - consist / 2 - s) < 0.01));
      assert.ok(seconds >= 20 - 2 * tick && seconds <= 20);
    }
    counts[run.line].push(holds.size);
  }
  assert.deepEqual(counts.tokaido.sort(), [0, 0, 2, 2]);
  assert.deepEqual(counts.tohoku.sort(), [0, 0, 1, 1]);
});
