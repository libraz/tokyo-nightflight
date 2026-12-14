import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Group, Mesh, Raycaster, Vector3 } from 'three';
import { createUniforms } from '../src/environment.ts';
import { prepareTransport } from '../src/ground/bridge-grades.ts';
import type { GroundData } from '../src/ground/data.ts';
import { junctions } from '../src/ground/junctions.ts';
import { buildRoads } from '../src/ground/roads.ts';

test('river and bay crossings keep a single solid deck under daytime traffic', () => {
  const data: GroundData = JSON.parse(
    readFileSync(new URL('../public/data/ground.json', import.meta.url), 'utf8'),
  );
  const nodes = junctions(data);
  const paths = prepareTransport(data, nodes);
  const bridges = new Group();
  const uniforms = createUniforms();
  uniforms.uLights.value = 0;
  const night = buildRoads(data, uniforms, paths, nodes, bridges);
  const decks = (root: Group) => {
    const result: Mesh[] = [];
    root.traverse((child) => {
      if (child instanceof Mesh && child.name.includes('Viaduct deck')) result.push(child);
    });
    return result;
  };
  const dayDecks = decks(bridges);
  const nightDecks = decks(night);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 0.25);
  // Survey points follow the mapped curves, including a street under an expressway.
  for (const [x, z, y] of [
    [4656.8, -4679, 6.8],
    [4247.3, -4229.5, 6.8],
    [4108.2, -4024.4, 6.8],
    [3902.8, -3595.9, 6.8],
    [3757.5, -3214.8, 6.8],
    [3337, -2480.3, 6.8],
    [3635.3, -1723.2, 6.8],
    [3607.4, -1158.7, 6.8],
    [3354.7, -778, 6.8],
    [3225.8, -480.5, 6.8],
    [2908.5, -40, 6.8],
    [2935.2, 16.8, 6.8],
    [2952.1, 92, 6.8],
    [2654.4, 479.5, 6.8],
    [2544.4, 2394.1, 6.8],
    [2672.8, 2572.6, 6.8],
    [2801.2, 2751.1, 6.8],
    [3067.6, 2267, 13.3],
    [3185.2, 3301.2, 6.8],
    [3601.6, 3013.5, 16.5],
  ]) {
    ray.ray.origin.set(x, y, z);
    assert.ok(ray.intersectObjects(dayDecks).length, `missing deck at ${x}, ${z}`);
    assert.equal(ray.intersectObjects(nightDecks).length, 0, `duplicate deck at ${x}, ${z}`);
  }
  // Dedicated city meshes already supply these decks.
  ray.far = 100;
  for (const [x, z] of [
    [2073.5, 1074.1],
    [1706, 1409.5],
    [1009, 3930],
  ]) {
    ray.ray.origin.set(x, 90, z);
    assert.equal(ray.intersectObjects(dayDecks).length, 0, `overlapping bridge at ${x}, ${z}`);
  }
});
