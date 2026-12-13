import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, Vector2 } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { ROAD_WIDTH } from '../src/ground/data.ts';
import { miterOffset } from '../src/ground/roads.ts';
import { buildViaducts } from '../src/ground/viaducts.ts';

function path(xs: number[], zs: number[], ys: number[]) {
  const along = [0];
  for (let i = 1; i < xs.length; i++) {
    along.push(along[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  }
  return { xs, zs, ys, along };
}

function getMesh(group: ReturnType<typeof buildViaducts>, name: string): Mesh {
  const object = group.children.find((child) => child.name.startsWith(name));
  assert.ok(object instanceof Mesh);
  return object;
}

const uniforms = {} as SharedUniforms;

test('raised roads receive an opaque slab and parapets with road clear piers', () => {
  const bridge = {
    path: path([0, 30, 60, 90, 120], [0, 0, 0, 0, 0], [0.3, 4.2, 9.5, 9.5, 9.5]),
    cls: 1,
  };
  const crossing = { path: path([48, 48], [-30, 30], [0.3, 0.3]), cls: 2 };
  const group = buildViaducts([bridge], [bridge, crossing], uniforms);
  const deck = getMesh(group, 'Viaduct deck');
  const deckY = deck.geometry.getAttribute('position');
  const heights = Array.from({ length: deckY.count }, (_, i) => deckY.getY(i));
  assert.ok(Math.min(...heights) >= 0.039);
  assert.ok(Math.max(...heights) > 10, 'parapets rise above the deck surface');

  const supports = getMesh(group, 'Viaduct supports');
  assert.equal(supports.userData.pierCount, 2, 'the ramp and crossing stay clear below the bridge');
  const positions = supports.geometry.getAttribute('position');
  const pierX = Array.from({ length: positions.count }, (_, i) => positions.getX(i));
  assert.ok(
    pierX.every((x) => Math.abs(x - 48) > 2),
    'the crossing stays clear below the bridge',
  );
});

test('special Rainbow Bridge paths and bridges above the local-city range are skipped', () => {
  const rainbow = {
    path: { ...path([0, 40], [0, 0], [40, 41]), direction: 1 },
    cls: 0,
  };
  const high = { path: path([0, 40], [30, 30], [32, 32]), cls: 4 };
  const group = buildViaducts([rainbow, high], [rainbow, high], uniforms);
  assert.equal(group.children.length, 0);
});

test('ground-level routes do not generate bridge geometry', () => {
  const road = { path: path([0, 100], [0, 0], [0.3, 0.3]), cls: 2 };
  const group = buildViaducts([road], [road], uniforms);
  assert.equal(group.children.length, 0);
});

test('parapets end at mapped junction clearance while the deck remains continuous', () => {
  const routePath = {
    ...path([0, 30, 60], [0, 0, 0], [8, 8, 8]),
    approaches: new Float32Array([0, 100, 40, 50, 40, 50]),
  };
  const bridge = { path: routePath, cls: 1 };
  const group = buildViaducts([bridge], [bridge], uniforms);
  const deck = getMesh(group, 'Viaduct deck');
  const positions = deck.geometry.getAttribute('position');
  const highest = Math.max(
    ...Array.from({ length: positions.count }, (_, index) => positions.getY(index)),
  );
  assert.ok(highest < 8.05, 'the parapet and reflectors stop before the junction approach');
  assert.ok(positions.count > 24, 'the deck remains continuous through the omitted barrier');
});

test('upper deck piers avoid intermediate railway decks', () => {
  const upper = { path: path([0, 96], [0, 0], [13.3, 13.3]), cls: 1 };
  const lower = { path: path([48, 48], [-50, 50], [6.8, 6.8]), cls: 4 };
  const group = buildViaducts([upper], [upper, lower], uniforms);
  assert.equal(getMesh(group, 'Viaduct supports').userData.pierCount, 2);
});

test('the slab edge uses the same bounded miter as the road ribbon', () => {
  const routePath = path([0, 0, 40], [0, 40, 40], [8, 8, 8]);
  const group = buildViaducts([{ path: routePath, cls: 1 }], [], uniforms);
  const positions = getMesh(group, 'Viaduct deck').geometry.getAttribute('position');
  const offset = miterOffset(routePath, 0, ROAD_WIDTH[1] / 2 + 0.7, new Vector2());
  assert.ok(Math.abs(positions.getX(1) - offset.x) < 1e-6);
  assert.ok(Math.abs(positions.getZ(1) - offset.y) < 1e-6);
});

test('road barriers and reflectors stop at the Shinagawa level crossing', () => {
  const crossing = {
    path: path([-1205, -1165, -1125], [5297.5, 5297.5, 5297.5], [6.8, 6.8, 6.8]),
    cls: 1,
  };
  const group = buildViaducts([crossing], [], uniforms);
  const positions = getMesh(group, 'Viaduct deck').geometry.getAttribute('position');
  const highest = Math.max(
    ...Array.from({ length: positions.count }, (_, index) => positions.getY(index)),
  );
  assert.ok(highest < 6.73, 'the crossing deck keeps vehicle and train sight lines clear');
});
