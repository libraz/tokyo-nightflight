import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { Mesh } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { createPark } from '../src/park.ts';

const surface = { x: 100, z: -40, size: 10, step: 2, runs: [401] };
const key = '100,-40,10,2';

function plane(samples?: number[]) {
  const park = createPark({} as SharedUniforms, {
    trees: [],
    lamps: [],
    surfaces: [surface],
    relief: samples && { [key]: samples },
  });
  const mesh = park.children.find(
    (child) =>
      child instanceof Mesh &&
      child.material instanceof THREE.ShaderMaterial &&
      child.material.uniforms.uParkRelief,
  );
  assert.ok(mesh instanceof Mesh);
  return mesh;
}

test('relief samples stay east-to-south in an R8 texture over a single quad', () => {
  const samples = Array.from({ length: 9 }, (_, i) => 120 + i);
  const mesh = plane(samples);
  const material = mesh.material as THREE.ShaderMaterial;
  const texture = material.uniforms.uParkRelief.value as THREE.DataTexture;
  assert.equal(mesh.geometry.getAttribute('position').count, 4);
  assert.equal(mesh.geometry.index?.count, 6);
  assert.deepEqual(Array.from(mesh.geometry.index.array), [0, 2, 1, 2, 3, 1]);
  const position = mesh.geometry.getAttribute('position');
  const uv = mesh.geometry.getAttribute('uv');
  assert.deepEqual(
    Array.from({ length: 4 }, (_, i) => [
      position.getX(i) + mesh.position.x,
      position.getZ(i) + mesh.position.z,
      uv.getX(i),
      uv.getY(i),
    ]),
    [
      [99, -41, 0, 0],
      [119, -41, 1, 0],
      [99, -21, 0, 1],
      [119, -21, 1, 1],
    ],
  );
  assert.equal(texture.format, THREE.RedFormat);
  assert.equal(texture.type, THREE.UnsignedByteType);
  assert.equal(texture.image.width, 3);
  assert.equal(texture.image.height, 3);
  assert.deepEqual(texture.image.data, new Uint8Array(samples));
  assert.equal(texture.unpackAlignment, 1);
});

test('absent, truncated and out-of-range relief use a flat 128/128 R8 grid', () => {
  for (const data of [undefined, [128], Array(9).fill(255)]) {
    const mesh = plane(data);
    const material = mesh.material as THREE.ShaderMaterial;
    const texture = material.uniforms.uParkRelief.value as THREE.DataTexture;
    assert.equal(mesh.geometry.getAttribute('position').count, 4);
    assert.equal(mesh.geometry.index?.count, 6);
    assert.equal(texture.image.width, 2);
    assert.equal(texture.image.height, 2);
    assert.deepEqual(texture.image.data, new Uint8Array([128, 128, 128, 128]));
  }
});

test('every shipped park has a matching relief grid', () => {
  function data(name: string) {
    return JSON.parse(
      readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), 'utf8'),
    );
  }
  const { surfaces } = data('parks');
  const park = createPark({} as SharedUniforms, {
    trees: [],
    lamps: [],
    surfaces,
    relief: data('park-relief'),
  });
  const meshes = park.children.filter(
    (child) =>
      child instanceof Mesh &&
      child.material instanceof THREE.ShaderMaterial &&
      child.material.uniforms.uParkRelief,
  ) as Mesh[];
  assert.equal(meshes.length, surfaces.length);
  for (const mesh of meshes) {
    const material = mesh.material as THREE.ShaderMaterial;
    const texture = material.uniforms.uParkRelief.value as THREE.DataTexture;
    assert.equal(mesh.geometry.getAttribute('position').count, 4);
    assert.equal(mesh.geometry.index?.count, 6);
    assert.equal(texture.format, THREE.RedFormat);
    assert.equal(texture.image.width, texture.image.height);
    assert.ok(texture.image.width > 2);
  }
});
