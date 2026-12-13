import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as THREE from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { CLASS_RAIL, type GroundData } from '../src/ground/data.ts';
import { buildPlatforms } from '../src/ground/platforms.ts';
import type { Polyline } from '../src/ground/roads.ts';
import { buildTrains } from '../src/ground/trains.ts';

function uniforms(): SharedUniforms {
  return { uLights: { value: 1 } } as SharedUniforms;
}

function ground(roads: number[][], positions: number[][]): GroundData {
  return {
    scale: 1,
    roads,
    platforms: {
      positions: positions.flat(),
      indices: positions.flatMap((_, index) => (index >= 2 ? [0, index - 1, index] : [])),
    },
    water: { positions: [], indices: [] },
  };
}

function path(xs: number[], ys: number[], zs: number[]): Polyline {
  const along = [0];
  for (let i = 1; i < xs.length; i++) {
    along.push(along[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  }
  return { xs, ys, zs, along };
}

function assertHeights(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  expected: number[],
): void {
  for (const [index, height] of expected.entries()) {
    assert.ok(
      Math.abs(attribute.getY(index) - height) < 0.001,
      `vertex ${index} height ${attribute.getY(index)} should be ${height}`,
    );
  }
}

test('train atlas samples the supplied graded track profile', () => {
  const road = [CLASS_RAIL, 0, 0, 0, 300, 0, 600, 0];
  const graded = path([0, 300, 600], [0.3, 9.3, 0.3], [0, 0, 0]);
  const data = ground([road], []);
  const mesh = buildTrains(data, uniforms(), new Map([[road, graded]])).children[0] as THREE.Mesh;
  const material = mesh.material as THREE.ShaderMaterial;
  const texture = material.uniforms.uPaths.value as THREE.DataTexture;
  const samples = texture.image.data as Float32Array;

  assert.equal(samples[25 * 4], 300);
  assert.ok(Math.abs(samples[25 * 4 + 1] - 9.3) < 0.001);
});

test('platform vertices follow nearby elevated rail profiles', () => {
  const road = [CLASS_RAIL, 0, 0, 0, 10, 0, 20, 0];
  const graded = path([0, 10, 20], [0.3, 0.6, 0.9], [0, 0, 0]);
  const data = ground(
    [road],
    [
      [0, 4],
      [10, 4],
      [20, 4],
      [0, 6],
      [10, 6],
      [20, 6],
    ],
  );
  data.platforms.indices = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4];
  const mesh = buildPlatforms(data, uniforms(), new Map([[road, graded]]));
  const positions = mesh.geometry.getAttribute('position');

  assert.ok(positions.getY(2) > positions.getY(0) + 0.5);
  for (let i = 0; i < data.platforms.indices.length; i += 3) {
    for (const [a, b] of [
      [data.platforms.indices[i], data.platforms.indices[i + 1]],
      [data.platforms.indices[i + 1], data.platforms.indices[i + 2]],
      [data.platforms.indices[i + 2], data.platforms.indices[i]],
    ]) {
      const horizontal = Math.hypot(
        positions.getX(a) - positions.getX(b),
        positions.getZ(a) - positions.getZ(b),
      );
      const slope = Math.abs(positions.getY(a) - positions.getY(b)) / horizontal;
      assert.ok(slope <= 0.051, `platform triangle edge slope ${slope}`);
    }
  }
});

test('platforms remain at street height when the nearest track is far away', () => {
  const road = [CLASS_RAIL, 1, 0, 0, 20, 0];
  const data = ground(
    [road],
    [
      [0, 60],
      [10, 60],
      [20, 60],
    ],
  );
  const positions = buildPlatforms(data, uniforms()).geometry.getAttribute('position');

  assertHeights(positions, [1.3, 1.3, 1.3]);
});

test('adjacent ground-level tracks keep platforms from inheriting a nearby bridge height', () => {
  const elevatedRoad = [CLASS_RAIL, 0, 0, 0, 0, 20];
  const flatRoad = [CLASS_RAIL, 0, 10, 0, 10, 20];
  const data = ground(
    [elevatedRoad, flatRoad],
    [
      [8, 4],
      [12, 4],
      [10, 16],
    ],
  );
  const paths = new Map<number[], Polyline>([
    [elevatedRoad, path([0, 0], [9.3, 9.3], [0, 20])],
    [flatRoad, path([10, 10], [0.3, 0.3], [0, 20])],
  ]);
  const positions = buildPlatforms(data, uniforms(), paths).geometry.getAttribute('position');

  assertHeights(positions, [1.3, 1.3, 1.3]);
});

test('platforms grade smoothly where the nearest track changes between bridge and street', () => {
  const elevatedRoad = [CLASS_RAIL, 0, 0, 0, 0, 20];
  const flatRoad = [CLASS_RAIL, 0, 20, 0, 20, 20];
  const data = ground(
    [elevatedRoad, flatRoad],
    [
      [0, 4],
      [20, 4],
      [20, 16],
      [0, 16],
    ],
  );
  const paths = new Map<number[], Polyline>([
    [elevatedRoad, path([0, 0], [9.3, 9.3], [0, 20])],
    [flatRoad, path([20, 20], [0.3, 0.3], [0, 20])],
  ]);
  const positions = buildPlatforms(data, uniforms(), paths).geometry.getAttribute('position');
  const triangles = data.platforms.indices;

  assertHeights(positions, [5.8, 5.8, 5.8, 5.8]);
  for (let i = 0; i < triangles.length; i += 3) {
    for (const [a, b] of [
      [triangles[i], triangles[i + 1]],
      [triangles[i + 1], triangles[i + 2]],
      [triangles[i + 2], triangles[i]],
    ]) {
      const horizontal = Math.hypot(
        positions.getX(a) - positions.getX(b),
        positions.getZ(a) - positions.getZ(b),
      );
      const slope = Math.abs(positions.getY(a) - positions.getY(b)) / horizontal;
      assert.ok(slope <= 0.081, `platform triangle edge slope ${slope}`);
    }
  }
});
