import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { StartupSettlement } from '../src/startup.ts';

function camera(): PerspectiveCamera {
  const result = new PerspectiveCamera(55, 16 / 9, 5, 90000);
  result.updateMatrixWorld(true);
  return result;
}

function settleToPreview(settlement: StartupSettlement, view: PerspectiveCamera): void {
  settlement.update(0, 0, true, true, view);
  near(settlement.update(0.6, 2, false, true, view), 0.75);
  assert.equal(settlement.warmingPreview, true);
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should be close to ${expected}`);
}

test('preview warms after two quiet traversal cycles without extending reveal', () => {
  const settlement = new StartupSettlement();
  const view = camera();
  assert.equal(settlement.update(0, 0, true, true, view), 0);
  assert.equal(settlement.update(0.2, 1, false, true, view), 0.25);
  near(settlement.update(0.6, 2, false, true, view), 0.75);
  assert.equal(settlement.warmingPreview, true);
  assert.equal(settlement.update(0.8, 2, true, true, view), 1);
  assert.equal(settlement.warmingPreview, true, 'preview work does not extend the quiet deadline');
});

test('busy tile loading resets the quiet clock before preview warming', () => {
  const settlement = new StartupSettlement();
  const view = camera();
  settlement.update(0, 0, true, true, view);
  assert.equal(settlement.update(0.3, 1, true, true, view), 0);
  near(settlement.update(0.7, 2, false, true, view), 0.5);
  assert.equal(settlement.warmingPreview, false);
  near(settlement.update(0.9, 3, false, true, view), 0.75);
  assert.equal(settlement.warmingPreview, true);
});

test('a paused or daylight startup does not arm the route preview', () => {
  const settlement = new StartupSettlement();
  const view = camera();
  settlement.update(0, 0, true, false, view);
  near(settlement.update(0.6, 2, false, false, view), 0.75);
  assert.equal(settlement.warmingPreview, false);
  assert.equal(settlement.update(0.8, 3, false, false, view), 1);
  assert.equal(settlement.warmingPreview, false, 'paused or daylight startup can reveal on time');
  near(settlement.update(0.9, 4, false, true, view), 1.125);
  assert.equal(settlement.warmingPreview, false);
});

test('pausing or switching to daylight cancels an armed preview and resets settling', () => {
  const settlement = new StartupSettlement();
  const view = camera();
  settleToPreview(settlement, view);
  assert.equal(settlement.update(0.7, 3, false, false, view), 0);
  assert.equal(settlement.warmingPreview, false);
  near(settlement.update(0.8, 4, false, true, view), 0.125);
  assert.equal(settlement.warmingPreview, false);
});

test('camera movement or projection changes cancel warming for that frame', () => {
  for (const change of [
    (view: PerspectiveCamera) => {
      view.position.x = 10;
      view.updateMatrixWorld(true);
    },
    (view: PerspectiveCamera) => {
      view.fov = 60;
      view.updateProjectionMatrix();
    },
  ]) {
    const settlement = new StartupSettlement();
    const view = camera();
    settleToPreview(settlement, view);
    change(view);
    assert.equal(settlement.update(0.65, 3, false, true, view), 0);
    assert.equal(settlement.warmingPreview, false);
    near(settlement.update(0.75, 4, false, true, view), 0.125);
    assert.equal(settlement.warmingPreview, false, 'cancellation frame cannot immediately rearm');
  }
});

test('slow frames preserve the original reveal deadline without late warm-up', () => {
  const settlement = new StartupSettlement();
  const view = camera();
  settlement.update(4, 8, true, true, view);
  assert.equal(settlement.update(4.9, 10, false, true, view), 1);
  assert.equal(settlement.warmingPreview, false, 'settled startup can reveal immediately');
  assert.ok(settlement.update(5.5, 13, false, true, view) > 1);
});
