import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';

const emptySurface = { positions: [], indices: [] };

function ground(roads: number[][]): GroundData {
  return { scale: 2, roads, platforms: emptySurface, water: emptySurface };
}

test('marks a T-junction at an interior vertex and a road endpoint', () => {
  const eastWest = [1, 0, -20, 0, 0, 0, 20, 0];
  const south = [2, 0, 0, 0, 0, 20];
  const found = junctions(ground([eastWest, south]));

  assert.equal(found.get(eastWest)?.get(1), 13);
  assert.equal(found.get(south)?.get(0), 13);
  assert.equal(found.get(eastWest)?.has(0), false);
  assert.equal(found.get(south)?.has(1), false);
});

test('marks a crossing when both roads meet at interior vertices', () => {
  const eastWest = [2, 0, -20, 0, 0, 0, 20, 0];
  const northSouth = [1, 0, 0, -20, 0, 0, 0, 20];
  const found = junctions(ground([eastWest, northSouth]));

  assert.equal(found.get(eastWest)?.get(1), 13);
  assert.equal(found.get(northSouth)?.get(1), 13);
});

test('uses exact same-level nodes and excludes motorways, rails, and minor-only junctions', () => {
  const trunk = [1, 0, -20, 0, 20, 0];
  const minor = [3, 0, 0, 0, 0, 20];
  const separated = [2, 1, 0, 0, 0, -20];
  const near = [2, 0, 1, 0, 1, -20];
  const motorway = [0, 0, 0, 0, -20, 0];
  const rail = [4, 0, 0, 0, 0, -20];

  assert.equal(junctions(ground([trunk, minor])).size, 0);
  assert.equal(junctions(ground([trunk, separated])).size, 0);
  assert.equal(junctions(ground([trunk, near])).size, 0);
  assert.equal(junctions(ground([trunk, motorway, rail])).size, 0);
});

test('ignores self-crossings and deduplicates overlapping arms', () => {
  const selfCrossing = [1, 0, -20, 0, 20, 0, 0, 0, 0, -20];
  assert.equal(junctions(ground([selfCrossing])).size, 0);

  const first = [1, 0, -20, 0, 0, 0, 20, 0];
  const duplicate = [2, 0, -20, 0, 0, 0, 20, 0];
  const branch = [3, 0, 0, 0, 0, 20];
  const found = junctions(ground([first, duplicate, branch]));
  assert.equal(found.get(first)?.get(1), 13);
  assert.equal(found.get(duplicate)?.get(1), 13);
  assert.equal(found.get(branch)?.get(0), 13);
});

test('uses the minimum radius for the narrowest eligible roads', () => {
  const minor = [2, 0, -20, 0, 0, 0, 20, 0];
  const branchA = [3, 0, 0, 0, 0, 20];
  const branchB = [3, 0, 0, 0, 20, 20];
  const found = junctions(ground([minor, branchA, branchB]));
  assert.equal(found.get(minor)?.get(1), 7.5);
  assert.equal(found.get(branchA)?.get(0), 7.5);
  assert.equal(found.get(branchB)?.get(0), 7.5);
});
