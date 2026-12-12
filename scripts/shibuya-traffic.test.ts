import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SharedUniforms } from '../src/environment.ts';
import { SIGNAL_PERIOD, WALK_END, WALK_START } from '../src/ground/shibuya-signal.ts';
import { START_DELAYS, shibuyaClock } from '../src/ground/shibuya-traffic.ts';
import { buildTraffic } from '../src/ground/traffic.ts';

test('Shibuya clock stops for the entire walk and resumes without jumping', () => {
  for (const group of START_DELAYS.keys()) {
    for (let t = WALK_START; t <= WALK_END; t += 0.25) {
      const { synced, brake } = shibuyaClock(t, group);
      assert.equal(synced, 0);
      assert.equal(brake, 1);
    }
    for (let i = 0; i < 1800; i++) {
      const time = i / 10;
      const first = shibuyaClock(time, group);
      const next = shibuyaClock(time + 0.1, group);
      assert.ok(next.synced >= first.synced && next.synced - first.synced < 0.2);
      assert.ok(
        Math.abs(first.synced + SIGNAL_PERIOD - shibuyaClock(time + SIGNAL_PERIOD, group).synced) <
          1e-8,
      );
    }
  }
});

test('all six mapped directions keep vehicles off the crossing through successive walks', () => {
  const data = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const { aPath, aStop, aRand } = buildTraffic(data, {} as SharedUniforms).geometry.attributes;
  const lanes = new Map<number, number>();
  for (let i = 0; i < aStop.count; i++) {
    const stop = aStop.getX(i);
    if (!stop) continue;
    const length = aPath.getZ(i);
    lanes.set(aPath.getX(i), aStop.getY(i));
    for (const t of [36, 49, 68, 126, 158]) {
      const { synced, correction } = shibuyaClock(t, aStop.getY(i));
      const speed = aRand.getY(i);
      const x = aRand.getX(i) * length + synced * speed - stop;
      const delta = x - Math.round(x / length) * length;
      const u = Math.min(1, Math.max(0, (Math.abs(delta) - 95) / 205));
      const along = delta + u * u * (3 - 2 * u) * correction * speed;
      // The widest arm pair fits within 85 m of the upstream stop.
      assert.ok(along < 0.002 || along > 85, `car ${i} entered at ${t}: ${along}`);
    }
  }
  assert.deepEqual([...lanes.values()].sort(), [0, 0, 1, 1, 2, 2]);
});

test('vehicle approaches resume in three separate stages after the walk', () => {
  for (const [i, seconds] of [2, 6, 10].entries()) {
    const moving = START_DELAYS.filter(
      (_, group) => shibuyaClock(WALK_END + seconds, group).synced > 0,
    );
    assert.equal(moving.length, i + 1);
  }
});
