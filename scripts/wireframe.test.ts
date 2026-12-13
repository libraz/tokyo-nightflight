import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { withWireframe } from '../src/wireframe.ts';

function wireframe(material: THREE.Material): boolean | undefined {
  return (material as THREE.Material & { wireframe?: boolean }).wireframe;
}

test('wireframe is enabled for visible meshes for one render and restored after', () => {
  const scene = new THREE.Scene();
  const shared = new THREE.MeshBasicMaterial();
  const initiallyWireframe = new THREE.MeshStandardMaterial({ wireframe: true });
  const standard = new THREE.MeshNormalMaterial();
  const unconfigured = new THREE.Material();
  const first = new THREE.Mesh(new THREE.BoxGeometry(), [shared, initiallyWireframe]);
  const second = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(), standard);
  hidden.visible = false;
  scene.add(first, second, hidden, new THREE.Mesh(new THREE.BoxGeometry(), unconfigured));

  let rendered = false;
  withWireframe(scene, () => {
    rendered = true;
    assert.equal(shared.wireframe, true);
    assert.equal(initiallyWireframe.wireframe, true);
    assert.equal(wireframe(unconfigured), true);
    assert.equal(standard.wireframe, false);
  });

  assert.equal(rendered, true);
  assert.equal(shared.wireframe, false);
  assert.equal(initiallyWireframe.wireframe, true);
  assert.equal(wireframe(unconfigured), undefined);
  assert.equal(standard.wireframe, false);
});

test('each render sees meshes added since the previous render', () => {
  const scene = new THREE.Scene();
  const firstMaterial = new THREE.MeshBasicMaterial();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), firstMaterial));

  withWireframe(scene, () => assert.equal(firstMaterial.wireframe, true));

  const addedMaterial = new THREE.ShaderMaterial();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), addedMaterial));
  withWireframe(scene, () => {
    assert.equal(firstMaterial.wireframe, true);
    assert.equal(addedMaterial.wireframe, true);
  });
  assert.equal(addedMaterial.wireframe, false);
});

test('leaves points and lines alone and restores mesh materials when rendering throws', () => {
  const scene = new THREE.Scene();
  const meshMaterial = new THREE.MeshBasicMaterial();
  const pointsMaterial = new THREE.PointsMaterial();
  const lineMaterial = new THREE.LineBasicMaterial();
  scene.add(
    new THREE.Mesh(new THREE.BoxGeometry(), meshMaterial),
    new THREE.Points(new THREE.BufferGeometry(), pointsMaterial),
    new THREE.Line(new THREE.BufferGeometry(), lineMaterial),
  );

  assert.throws(
    () =>
      withWireframe(scene, () => {
        assert.equal(meshMaterial.wireframe, true);
        assert.equal(wireframe(pointsMaterial), undefined);
        assert.equal(wireframe(lineMaterial), undefined);
        throw new Error('render failed');
      }),
    /render failed/,
  );
  assert.equal(meshMaterial.wireframe, false);
});
