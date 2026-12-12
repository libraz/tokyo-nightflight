import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIET_GROUNDS } from '../src/diet-grounds.ts';
import { createUniforms } from '../src/environment.ts';
import { DIET_X, DIET_YAW, DIET_Z } from '../src/national-diet.ts';
import { createPark } from '../src/park.ts';

const cos = Math.cos(DIET_YAW);
const sin = Math.sin(DIET_YAW);

function local(x: number, z: number): [number, number] {
  const east = x - DIET_X;
  const south = z - DIET_Z;
  return [cos * east - sin * south, sin * east + cos * south];
}

test('Diet grounds trees and lamps are bounded around the compound', () => {
  const { trees, lamps } = DIET_GROUNDS;
  assert.ok(trees.length > 0 && trees.length % 2 === 0);
  assert.ok(lamps.length > 0 && lamps.length % 2 === 0);

  let frontGardenTrees = 0;
  for (let i = 0; i < trees.length; i += 2) {
    const [u, v] = local(trees[i], trees[i + 1]);
    assert.ok(u >= -120 && u <= 380, `tree u=${u} is outside the grounds`);
    assert.ok(Math.abs(v) <= 186, `tree v=${v} is outside the grounds`);
    assert.ok(!(Math.abs(u) <= 46 && Math.abs(v) <= 105), 'tree overlaps the Diet hall');
    assert.ok(!(u > 46 && u <= 67 && Math.abs(v) < 18), 'tree overlaps the entrance stairs');
    if (u >= 70 && u <= 190 && Math.abs(v) < 184) frontGardenTrees++;
  }
  assert.ok(frontGardenTrees >= 100, 'front garden has representative rows and stands');

  for (let i = 0; i < lamps.length; i += 2) {
    const [u, v] = local(lamps[i], lamps[i + 1]);
    assert.ok(Math.hypot(u, v) <= 205, 'path lamp stays within the compound radius');
    assert.ok(!(Math.abs(u) <= 46 && Math.abs(v) <= 105), 'lamp overlaps the Diet hall');
    assert.ok(!(u > 46 && u <= 67 && Math.abs(v) < 18), 'lamp overlaps the entrance stairs');
  }
});

test('Diet surface RLE has classified garden areas clear of buildings and annexes', () => {
  const surface = DIET_GROUNDS.surfaces?.[0];
  assert.ok(surface, 'Diet surface is present');
  assert.ok(surface.size > 0 && surface.step > 0);

  let offset = 0;
  let classified = 0;
  let frontGarden = 0;
  for (const encoded of surface.runs) {
    const length = Math.floor(encoded / 4);
    const kind = encoded % 4;
    assert.ok(Number.isSafeInteger(encoded) && length > 0 && kind >= 0 && kind <= 3);
    for (let i = offset; i < offset + length; i++) {
      if (kind === 0) continue;
      classified++;
      const x = surface.x + (i % surface.size) * surface.step;
      const z = surface.z + Math.floor(i / surface.size) * surface.step;
      const [u, v] = local(x, z);
      assert.ok(!(Math.abs(u) <= 46 && Math.abs(v) <= 105), 'surface overlaps the Diet hall');
      assert.ok(!(u > 46 && u <= 67 && Math.abs(v) < 18), 'surface overlaps the entrance stairs');
      assert.ok(!(u >= -66 && u <= 72 && Math.abs(v) > 107), 'surface enters a side annex setback');
      if (u >= 70 && u <= 190 && Math.abs(v) < 184) frontGarden++;
    }
    offset += length;
  }
  assert.equal(offset, surface.size * surface.size, 'RLE covers the full surface grid');
  assert.ok(classified > 5000, 'surface includes substantial planted and paved areas');
  assert.ok(frontGarden > 1000, 'front garden surface is classified');
});

test('Diet grounds are integrated as a named group with their own ground surface', () => {
  const park = createPark(createUniforms(), { trees: [], lamps: [] });
  const gardens = park.getObjectByName('Diet gardens');
  assert.ok(gardens);
  assert.ok(gardens.children.some((child) => child.name === 'Diet garden trees'));
  assert.ok(gardens.children.some((child) => child.name === 'Diet garden path lamps'));
  assert.ok(gardens.children.some((child) => child.name === 'Diet garden ground'));
});
