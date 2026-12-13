import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Frustum, Matrix4, Mesh, OrthographicCamera, Vector2 } from 'three';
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

test('isolated pier boxes share eight vertices and retain face winding and colors', () => {
  const bridge = { path: path([0, 32], [0, 0], [10, 10]), cls: 1 };
  const supports = getMesh(buildViaducts([bridge], [], uniforms), 'Viaduct supports');
  const position = supports.geometry.getAttribute('position');
  const color = supports.geometry.getAttribute('color');
  const index = supports.geometry.getIndex();

  assert.equal(supports.userData.pierCount, 1);
  assert.ok(index);
  assert.equal(position.count, 16, 'one pier and one cap use eight vertices each');
  assert.equal(index.count / 3, 24, 'the pier and cap retain twelve triangles each');
  assert.deepEqual(
    Array.from(index.array),
    [
      4, 5, 6, 4, 6, 7, 0, 3, 2, 0, 2, 1, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3,
      0, 4, 3, 4, 7, 12, 13, 14, 12, 14, 15, 8, 11, 10, 8, 10, 9, 8, 9, 13, 8, 13, 12, 9, 10, 14, 9,
      14, 13, 10, 11, 15, 10, 15, 14, 11, 8, 12, 11, 12, 15,
    ],
  );

  const firstColor = [color.getX(0), color.getY(0), color.getZ(0)];
  const secondColor = [color.getX(8), color.getY(8), color.getZ(8)];
  assert.notDeepEqual(firstColor, secondColor, 'pier and cap retain their distinct colors');
  for (let vertex = 0; vertex < 8; vertex++) {
    assert.deepEqual(
      [color.getX(vertex), color.getY(vertex), color.getZ(vertex)],
      firstColor,
      'each pier vertex retains the pier color',
    );
    assert.deepEqual(
      [color.getX(vertex + 8), color.getY(vertex + 8), color.getZ(vertex + 8)],
      secondColor,
      'each cap vertex retains the cap color',
    );
  }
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

test('adjacent slabs share a section only within an uninterrupted elevated span', () => {
  const xs = [0, 10, 20, 30, 40];
  const route = {
    path: path(
      xs,
      xs.map(() => 20),
      [2, 2, 0.3, 0.3, 2],
    ),
    cls: 1,
  };
  const deck = getMesh(buildViaducts([route], [], uniforms), 'Viaduct deck');
  const positions = deck.geometry.getAttribute('position');
  const indices = deck.geometry.getIndex();
  assert.ok(indices);
  // Three raised segments separated by one gap make five cross-sections.
  assert.equal(positions.count, 5 * 6 + 5 * 8);
  const perSegment = indices.count / 3;
  assert.equal(indices.getX(5), indices.getX(perSegment));
  assert.equal(positions.getX(indices.getX(2 * perSegment)), 30);

  // The last quad of the second segment is the top of the sloping parapet.
  const top = indices.array.slice(2 * perSegment - 6, 2 * perSegment);
  assert.deepEqual(
    Array.from(top, (v) => positions.getX(v)),
    [10, 10, 20, 10, 20, 20],
  );
  assert.deepEqual(
    Array.from(top, (v) => Math.round(positions.getY(v) * 100)),
    [271, 271, 101, 271, 101, 101],
  );
});

test('continuous girders and parapets share vertices while retaining color seams', () => {
  const xs = [0, 10, 20, 30];
  const route = {
    path: path(
      xs,
      xs.map(() => 20),
      xs.map(() => 8),
    ),
    cls: 1,
  };
  const deck = getMesh(buildViaducts([route], [], uniforms), 'Viaduct deck');
  const positions = deck.geometry.getAttribute('position');
  const colors = deck.geometry.getAttribute('color');
  const indices = deck.geometry.getIndex();
  assert.ok(indices);

  // Each section has six slab, eight girder and eight parapet vertices.
  // The first segment also has a diaphragm and two reflectors.
  assert.equal(positions.count, 4 * (6 + 8 + 8) + 8 + 8);
  assert.equal(indices.count, 240, 'sharing vertices keeps every surface triangle');

  // At the lower outer corner the girder wall and underside meet, but
  // their colors must remain independent even at a shared cross-section.
  const seam = new Set<number>();
  for (let i = 0; i < positions.count; i++) {
    if (positions.getX(i) === 10 && Math.abs(positions.getY(i) - 6.42) < 1e-4) {
      seam.add(colors.getX(i));
    }
  }
  assert.equal(seam.size, 2);
});

test('the draw range follows the visible span within one viaduct chunk', () => {
  const xs = Array.from({ length: 81 }, (_, i) => i * 16);
  const routes = [50, 1600].map((z) => ({
    path: path(
      xs,
      xs.map(() => z),
      xs.map(() => 8),
    ),
    cls: 1,
  }));
  const group = buildViaducts(routes, [], uniforms);
  const camera = new OrthographicCamera(-800, 800, 100, -100, 1, 500);
  camera.up.set(0, 0, -1);
  for (const z of [50, 1600, 50]) {
    camera.position.set(640, 100, z);
    camera.lookAt(640, 0, z);
    camera.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const name of ['Viaduct deck', 'Viaduct supports']) {
      const mesh = getMesh(group, name);
      assert.ok(mesh.intersectsFrustum(view));
      const { start, count } = mesh.geometry.drawRange;
      const total = mesh.geometry.getIndex()?.count ?? 0;
      assert.ok(count >= total / 2 && count < total);
      assert.equal(z === 50 ? start : start + count, z === 50 ? 0 : total);
      assert.equal(count % 3, 0);
    }
  }
});

test('the first slab in another chunk owns both boundary sections', () => {
  const route = { path: path([2480, 2490, 2500, 2510], [10, 10, 10, 10], [2, 2, 2, 2]), cls: 1 };
  const group = buildViaducts([route], [], uniforms);
  assert.equal(group.children.length, 2);
  for (const child of group.children) {
    assert.ok(child instanceof Mesh);
    const positions = child.geometry.getAttribute('position');
    const indices = child.geometry.getIndex();
    assert.ok(indices);
    for (const index of indices.array) assert.ok(index < positions.count);
    const xs = Array.from(indices.array, (index) => positions.getX(index));
    assert.ok(xs.includes(2500));
    assert.ok(Math.max(...xs) <= 2500 || Math.min(...xs) >= 2500);
  }
});
