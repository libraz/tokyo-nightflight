import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createDietOffices } from '../src/diet-offices.ts';
import { createUniforms } from '../src/environment.ts';

function instanceBounds(mesh: THREE.InstancedMesh, index: number): THREE.Box3 {
  const transform = new THREE.Matrix4();
  mesh.getMatrixAt(index, transform);
  return new THREE.Box3(
    new THREE.Vector3(-0.5, -0.5, -0.5),
    new THREE.Vector3(0.5, 0.5, 0.5),
  ).applyMatrix4(transform);
}

function overlaps(a: THREE.Box3, b: THREE.Box3): boolean {
  return (
    a.min.x < b.max.x &&
    a.max.x > b.min.x &&
    a.min.y < b.max.y &&
    a.max.y > b.min.y &&
    a.min.z < b.max.z &&
    a.max.z > b.min.z
  );
}

test('Diet neighbours use one instanced draw with measured office, annex and library scales', () => {
  const uniforms = createUniforms();
  const mesh = createDietOffices(uniforms);
  const size = mesh.geometry.getAttribute('aSize') as THREE.InstancedBufferAttribute;
  const facade = mesh.geometry.getAttribute('aFacade') as THREE.InstancedBufferAttribute;

  assert.ok(mesh instanceof THREE.InstancedMesh);
  assert.equal(mesh.count, 27);
  assert.equal(size.count, mesh.count);
  assert.equal(facade.count, mesh.count);
  assert.ok(mesh.geometry.getAttribute('position').count > 0);
  assert.equal((mesh.material as THREE.ShaderMaterial).uniforms.uLights, uniforms.uLights);

  const offices = Array.from({ length: mesh.count }, (_, i) => i).filter(
    (i) => facade.getW(i) === 0 && size.getY(i) >= 50,
  );
  assert.equal(offices.length, 3);
  const officeBounds = offices.map((i) => instanceBounds(mesh, i));
  for (const bounds of officeBounds) {
    assert.ok(bounds.min.x >= -230 && bounds.max.x <= -134);
    assert.ok(bounds.min.y === 0 && bounds.max.y === 53);
    assert.ok(bounds.max.z - bounds.min.z === 34);
    assert.ok(bounds.max.x < -50, 'office buildings stay west of the Diet hall');
  }
  assert.ok(!overlaps(officeBounds[0], officeBounds[1]));
  assert.ok(!overlaps(officeBounds[1], officeBounds[2]));
  assert.ok(!overlaps(officeBounds[0], officeBounds[2]));

  const libraryBars = Array.from({ length: mesh.count }, (_, i) => i).filter((i) => {
    const box = instanceBounds(mesh, i);
    return facade.getW(i) === 3 && box.max.y === 18;
  });
  assert.equal(libraryBars.length, 4, 'four library wings leave an open central court');
});

test('Diet annexes sit beyond the hall footprint and the shader resolves dark and lit panes', () => {
  const uniforms = createUniforms();
  const mesh = createDietOffices(uniforms);
  const facade = mesh.geometry.getAttribute('aFacade') as THREE.InstancedBufferAttribute;
  const annexes = Array.from({ length: mesh.count }, (_, i) => i).filter(
    (i) => facade.getW(i) === 2,
  );
  assert.equal(annexes.length, 4);

  const hall = new THREE.Box3(new THREE.Vector3(-46, 0, -104), new THREE.Vector3(46, 66, 104));
  for (const index of annexes) {
    assert.ok(!overlaps(instanceBounds(mesh, index), hall));
  }

  const shader = (mesh.material as THREE.ShaderMaterial).fragmentShader;
  assert.match(shader, /fwidth\(grid\)/);
  assert.match(shader, /uLights/);
  assert.match(shader, /lightFog\(vWorld\)/);
  assert.match(shader, /applyFog\(color, vWorld\)/);
  assert.match(shader, /vec3 daylight = uAmbient \+ uKeyColor/);
  assert.match(shader, /mix\(dayRoof, nightRoof, uLights\)/);
});
