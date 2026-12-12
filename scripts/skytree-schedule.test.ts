import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  birthstoneColor,
  jstDaySerial,
  SKYTREE_IKI,
  SKYTREE_LATE,
  SKYTREE_MIYABI,
  SKYTREE_NOBORI,
  SKYTREE_OPENING,
  skytreeDemoMode,
  skytreeMode,
} from '../src/skytree-schedule.ts';

const openingHour = [16.5, 17, 17.5, 18, 18.5, 18.75, 18.75, 18.25, 17.5, 17, 16.5, 16.5];

test('regular Skytree themes rotate once per JST calendar day', () => {
  assert.equal(skytreeMode(0, 1, 20 * 3600), SKYTREE_IKI);
  assert.equal(skytreeMode(1, 1, 20 * 3600), SKYTREE_MIYABI);
  assert.equal(skytreeMode(2, 1, 20 * 3600), SKYTREE_NOBORI);
  assert.equal(skytreeMode(3, 1, 20 * 3600), SKYTREE_IKI);
});

test('the approximate opening display follows monthly sunset hours', () => {
  openingHour.forEach((hour, index) => {
    const month = index + 1;
    const start = hour * 3600;
    assert.equal(skytreeMode(12, month, start), SKYTREE_OPENING);
    assert.equal(skytreeMode(12, month, start + 3599), SKYTREE_OPENING);
    assert.equal(skytreeMode(12, month, start + 3600), 0);
  });
  assert.equal(skytreeMode(12, 12, 16.5 * 3600 - 1), 0);
});

test('late hours select the monthly birthstone color and end at six', () => {
  assert.equal(skytreeMode(42, 8, 0), SKYTREE_LATE);
  assert.equal(skytreeMode(42, 8, 5.999 * 3600), SKYTREE_LATE);
  assert.equal(skytreeMode(42, 8, 6 * 3600), SKYTREE_IKI);
  assert.deepEqual(birthstoneColor(1), [0.62, 0.018, 0.045]);
  assert.deepEqual(birthstoneColor(2), [0.22, 0.065, 0.48]);
  assert.deepEqual(birthstoneColor(12), [0.4, 0.24, 0.7]);
});

test('JST day serial changes at midnight JST', () => {
  assert.equal(
    jstDaySerial(Date.UTC(2026, 11, 12, 14, 59, 59)),
    jstDaySerial(Date.UTC(2026, 11, 12, 15, 0, 0)) - 1,
  );
  assert.equal(
    jstDaySerial(Date.UTC(2026, 11, 12, 15, 0, 0)),
    Math.floor(Date.UTC(2026, 11, 12, 15, 0, 0) / 86_400_000) + 1,
  );
});

test('demo keeps a full theme after midnight unless the viewer selects the JST schedule', () => {
  const midnight = Date.UTC(2026, 11, 12, 15);
  for (let i = 0; i < 3; i++) {
    const now = midnight + i * 86400000;
    assert.equal(
      skytreeDemoMode(SKYTREE_LATE, null, now),
      skytreeMode(jstDaySerial(now), 12, 72000),
    );
    assert.equal(skytreeDemoMode(SKYTREE_LATE, 'auto', now), SKYTREE_LATE);
  }
  assert.equal(skytreeDemoMode(SKYTREE_OPENING, null, midnight), SKYTREE_OPENING);
  assert.equal(skytreeDemoMode(SKYTREE_LATE, 'nobori', midnight), SKYTREE_NOBORI);
  assert.equal(skytreeDemoMode(SKYTREE_IKI, 'late', midnight), SKYTREE_LATE);
});
