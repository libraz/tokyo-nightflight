import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createUniforms } from '../src/environment.ts';
import { projectLonLat } from '../src/geo.ts';
import { createNationalDiet } from '../src/national-diet.ts';

test('National Diet model has a grounded, symmetric footprint and a 65.45 m central tower', () => {
  const uniforms = createUniforms();
  const mesh = createNationalDiet(uniforms);
  const geometry = mesh.geometry;
  const bounds =
    geometry.boundingBox ??
    new THREE.Box3().setFromBufferAttribute(
      geometry.getAttribute('position') as THREE.BufferAttribute,
    );
  const size = bounds.getSize(new THREE.Vector3());
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const type = geometry.getAttribute('aType') as THREE.BufferAttribute;
  const paint = geometry.getAttribute('aPaint') as THREE.BufferAttribute;
  const emission = geometry.getAttribute('aEmission') as THREE.BufferAttribute;

  assert.equal(mesh.name, 'National Diet Building');
  assert.ok(size.y > 65.4 && size.y < 65.5);
  assert.ok(size.z > 205 && size.z < 208);
  assert.ok(size.x > 104 && size.x < 110, 'entry stairs extend from the east frontage');
  assert.ok(bounds.min.y >= -0.01, 'steps meet the surrounding ground');
  assert.ok(bounds.max.y <= 65.46);
  assert.ok(type && paint && emission);
  assert.equal(
    geometry.index,
    null,
    'merged model uses one compatible non-indexed attribute layout',
  );
  assert.equal((mesh.material as THREE.ShaderMaterial).transparent, false);
  assert.equal((mesh.material as THREE.ShaderMaterial).uniforms.uLights, uniforms.uLights);

  for (let i = 0; i < position.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    assert.ok(Number.isFinite(n.x + n.y + n.z));
    assert.ok(Math.abs(n.length() - 1) < 1e-4);
  }
  const e = projectLonLat(139.7447, 35.67586);
  assert.ok(mesh.position.distanceTo(new THREE.Vector3(e[0], 0, -e[1])) < 0.01);
  assert.ok(Math.abs(mesh.rotation.y - Math.atan2(34.5, 147)) < 1e-6);
});

test('roof slopes face upward and the main entrance faces east', () => {
  const mesh = createNationalDiet(createUniforms());
  const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
  const types = mesh.geometry.getAttribute('aType');
  let lastStep = Infinity;
  let upwardRoofFaces = 0;
  let outwardPorticoFaces = 0;
  for (let i = 0; i < position.count; i += 3) {
    const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    const nx = (normal.getX(i) + normal.getX(i + 1) + normal.getX(i + 2)) / 3;
    const ny = (normal.getY(i) + normal.getY(i + 1) + normal.getY(i + 2)) / 3;
    if (types.getX(i) === 1) {
      assert.ok(ny > 0, 'each pitched roof triangle faces up');
      upwardRoofFaces++;
    }
    if (position.getX(i) > 64) lastStep = Math.min(lastStep, position.getY(i));
    if (types.getX(i) === 2 && nx > 0.98 && Math.abs(position.getX(i) - 49) < 1 && y < 20)
      outwardPorticoFaces++;
  }
  assert.ok(Math.abs(lastStep) < 1e-5, 'outermost tread touches the ground');
  assert.ok(upwardRoofFaces > 0);
  assert.ok(outwardPorticoFaces > 0);
});

test('the central lantern has raised stone piers on all four faces', () => {
  const mesh = createNationalDiet(createUniforms());
  const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const types = mesh.geometry.getAttribute('aType') as THREE.BufferAttribute;
  const faces = new Set<string>();
  for (let i = 0; i < position.count; i++) {
    if (types.getX(i) !== 3) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y > 31 && y < 40 && Math.abs(Math.abs(x) - 14.4) < 0.5 && Math.abs(z) < 13) {
      faces.add(x > 0 ? 'east' : 'west');
    }
    if (y > 31 && y < 40 && Math.abs(Math.abs(z) - 14.4) < 0.5 && Math.abs(x) < 13) {
      faces.add(z > 0 ? 'south' : 'north');
    }
  }
  assert.deepEqual([...faces].sort(), ['east', 'north', 'south', 'west']);
});

test('chamber roof skylights are paired and emit warm light', () => {
  const mesh = createNationalDiet(createUniforms());
  const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const types = mesh.geometry.getAttribute('aType') as THREE.BufferAttribute;
  const emissions = mesh.geometry.getAttribute('aEmission') as THREE.BufferAttribute;
  const skylights = new Set<number>();
  let warmVertices = 0;
  for (let i = 0; i < position.count; i++) {
    if (types.getX(i) !== 5) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y > 25.5 && y < 28 && Math.abs(x + 5) < 2.3 && Math.abs(Math.abs(z) - 51) < 16) {
      skylights.add(Math.sign(z));
    }
    if (emissions.getX(i) > 0.1 && emissions.getY(i) > 0.04 && emissions.getZ(i) > 0.01)
      warmVertices++;
  }
  assert.deepEqual([...skylights].sort(), [-1, 1]);
  assert.ok(warmVertices > 0, 'skylight glazing has warm emission');
});
