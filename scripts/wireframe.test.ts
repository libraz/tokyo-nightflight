import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { lineIndex, WireframeView } from '../src/wireframe.ts';

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  view.updateMatrixWorld();
  return view;
}

function meshAt(z: number, material: THREE.Material = new THREE.MeshBasicMaterial()): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld();
  return mesh;
}

/** Non-indexed triangles: `vertices` positions, all near the origin. */
function soup(vertices: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  return geometry;
}

test('line index lists the three edges of every triangle', () => {
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  indexed.setIndex([0, 1, 2, 2, 1, 3]);
  assert.deepEqual([...lineIndex(indexed).array], [0, 1, 1, 2, 2, 0, 2, 1, 1, 3, 3, 2]);
  assert.deepEqual([...lineIndex(soup(3)).array], [0, 1, 1, 2, 2, 0]);
  assert.ok(lineIndex(soup(0x10000 * 3)).array instanceof Uint32Array);
});

test('meshes draw as line segments sharing their attributes for one render', () => {
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial();
  const mesh = meshAt(-10, material);
  const source = mesh.geometry;
  scene.add(mesh);
  const view = new WireframeView();

  view.render(scene, camera(), () => {
    assert.notEqual(mesh.geometry, source);
    assert.equal(mesh.geometry.attributes, source.attributes);
    assert.equal(mesh.geometry.index?.count, (source.index?.count ?? 0) * 2);
    assert.equal(mesh.isMesh, false);
    assert.equal((mesh as unknown as THREE.LineSegments).isLineSegments, true);
    assert.equal(material.wireframe, false);
  });

  assert.equal(mesh.geometry, source);
  assert.equal(mesh.isMesh, true);
  assert.equal('isLine' in mesh, false);
  assert.ok(view.heldBytes > 0);
});

test('draw ranges and groups are carried over in line units', () => {
  const scene = new THREE.Scene();
  const mesh = meshAt(-10, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()] as never);
  mesh.geometry.clearGroups();
  mesh.geometry.addGroup(0, 6, 1);
  mesh.geometry.setDrawRange(3, 9);
  scene.add(mesh);

  new WireframeView().render(scene, camera(), () => {
    assert.deepEqual(mesh.geometry.drawRange, { start: 6, count: 18 });
    assert.deepEqual(mesh.geometry.groups, [{ start: 0, count: 12, materialIndex: 1 }]);
  });
});

test('off-screen meshes are hidden, points and lines untouched, and all restored on error', () => {
  const scene = new THREE.Scene();
  const ahead = meshAt(-10);
  const behind = meshAt(10);
  const points = new THREE.Points(new THREE.BufferGeometry());
  const line = new THREE.Line(new THREE.BufferGeometry());
  scene.add(ahead, behind, points, line);

  assert.throws(
    () =>
      new WireframeView().render(scene, camera(), () => {
        assert.equal(ahead.isMesh, false);
        assert.equal(behind.visible, false);
        assert.equal(points.visible, true);
        assert.equal(
          (line as THREE.Object3D & { isLineSegments?: boolean }).isLineSegments,
          undefined,
        );
        throw new Error('render failed');
      }),
    /render failed/,
  );
  assert.equal(ahead.isMesh, true);
  assert.equal(behind.visible, true);
});

test('line indices are freed on release, on source disposal, and rebuilt on index changes', () => {
  const scene = new THREE.Scene();
  const mesh = meshAt(-10);
  scene.add(mesh);
  const view = new WireframeView();
  const eye = camera();

  view.render(scene, eye, () => {});
  const held = view.heldBytes;
  let proxy = mesh.geometry;
  view.render(scene, eye, () => {
    proxy = mesh.geometry;
  });
  let disposed = 0;
  proxy.addEventListener('dispose', () => disposed++);

  const index = mesh.geometry.index;
  assert.ok(index);
  index.needsUpdate = true;
  view.render(scene, eye, () => assert.notEqual(mesh.geometry, proxy));
  assert.equal(disposed, 1);
  assert.equal(view.heldBytes, held);
  // The proxy's shared attributes must stay with the source when the proxy goes.
  assert.ok(mesh.geometry.getAttribute('position'));

  view.release();
  assert.equal(view.heldBytes, 0);

  view.render(scene, eye, () => {});
  mesh.geometry.dispose();
  assert.equal(view.heldBytes, 0);
});

test('switching on spreads large builds over frames, nearest first', () => {
  const scene = new THREE.Scene();
  // Each needs 24 MiB of line indices, more than one frame's build allowance.
  const near = new THREE.Mesh(soup(3_000_000));
  const far = new THREE.Mesh(soup(3_000_000));
  near.position.z = -5;
  far.position.z = -50;
  scene.add(far, near);
  scene.updateMatrixWorld();
  const view = new WireframeView();
  const eye = camera();

  view.render(scene, eye, () => {
    assert.equal(near.isMesh, false);
    assert.equal(far.visible, false);
  });
  view.render(scene, eye, () => {
    assert.equal(near.isMesh, false);
    assert.equal(far.isMesh, false);
  });
  view.release();
});
