import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentQuality, probeRequested, resolveQuality, tierSettings } from '../src/quality.ts';

test('an absent quality parameter follows the device', () => {
  assert.equal(resolveQuality('', false), 'high');
  assert.equal(resolveQuality('', true), 'low');
  assert.equal(resolveQuality('?time=day', true), 'low');
});

test('an empty quality parameter counts as absent', () => {
  assert.equal(resolveQuality('?quality=', false), 'high');
  assert.equal(resolveQuality('?quality=', true), 'low');
  assert.equal(resolveQuality('?quality', true), 'low');
});

test('low and high select their tier on any device', () => {
  for (const touch of [false, true]) {
    assert.equal(resolveQuality('?quality=low', touch), 'low');
    assert.equal(resolveQuality('?quality=high', touch), 'high');
  }
});

test('upper-case, unknown and numeric values count as absent', () => {
  for (const value of ['LOW', 'High', 'medium', '2', '0', 'low ']) {
    const search = `?quality=${encodeURIComponent(value)}`;
    assert.equal(resolveQuality(search, false), 'high', value);
    assert.equal(resolveQuality(search, true), 'low', value);
  }
});

test('a repeated quality parameter takes its first value', () => {
  assert.equal(resolveQuality('?quality=low&quality=high', false), 'low');
  assert.equal(resolveQuality('?quality=high&quality=low', true), 'high');
});

test('non-ASCII and lone-surrogate values count as absent', () => {
  for (const search of [
    '?quality=%E4%BD%8E',
    '?quality=l%C3%B6w',
    '?quality=%ED%A0%80',
    '?quality=low\uD800',
  ]) {
    assert.equal(resolveQuality(search, false), 'high', search);
    assert.equal(resolveQuality(search, true), 'low', search);
  }
});

test('the probe is on whenever the parameter is present, whatever its value', () => {
  assert.equal(probeRequested(''), false);
  assert.equal(probeRequested('?time=day&quality=low'), false);
  assert.equal(probeRequested('?probeX=1'), false);
  for (const search of [
    '?probe',
    '?probe=',
    '?probe=1&probe=0',
    '?probe=%E4%BD%8E',
    '?probe=\uD800',
  ]) {
    assert.equal(probeRequested(search), true, search);
  }
});

test('tier settings carry the agreed sizes', () => {
  assert.deepEqual(tierSettings('high'), {
    detailFar: 1800,
    lampSize: 2048,
    lampSpan: 4096,
    openSize: 4096,
    hazeScale: 1,
  });
  assert.deepEqual(tierSettings('low'), {
    detailFar: 1200,
    lampSize: 1024,
    lampSpan: 3072,
    openSize: 2048,
    hazeScale: 3.8,
  });
});

test('tier settings are copies callers cannot corrupt', () => {
  tierSettings('high').detailFar = 0;
  assert.equal(tierSettings('high').detailFar, 1800);
});

test('outside a browser the tier is high', () => {
  assert.equal(currentQuality(), 'high');
});
