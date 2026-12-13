import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CustomBlending,
  KeepStencilOp,
  Mesh,
  NoBlending,
  NotEqualStencilFunc,
  PerspectiveCamera,
  ReplaceStencilOp,
  type ShaderMaterial,
  Texture,
  TextureLoader,
  Vector4,
} from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { Imagery } from '../src/imagery.ts';
import { BACKGROUND_ORDER } from '../src/shader-chunks.ts';

test('aerial imagery prunes covered cells and restores them when coverage changes', (t) => {
  const uniforms = { uDaylight: { value: 1 } } as SharedUniforms;
  const camera = new PerspectiveCamera();
  const layer = new Imagery(uniforms, new Vector4(), 1);
  let fineCentre: { x: number; y: number } | null = null;
  let missingKey = '';
  let finishMissing!: () => void;
  let parentKey = '';
  let fadeTileKey = '';
  let finishFadeTile!: () => void;
  let heldFadeTile = false;
  const load: TextureLoader['load'] = (url, onLoad) => {
    const key = url
      .split('/')
      .slice(-3)
      .join('/')
      .replace(/\.jpg$/, '');
    const [zoom, x, y] = key.split('/').map(Number);
    const texture = new Texture<HTMLImageElement>();
    texture.name = key;
    if (zoom === 17 && !fineCentre) {
      // The fine block is requested top-left to bottom-right, seven tiles per row.
      fineCentre = { x: x + 3, y: y + 3 };
      const parentX = Math.floor(fineCentre.x / 2);
      const parentY = Math.floor(fineCentre.y / 2);
      parentKey = `16/${parentX}/${parentY}`;
      missingKey = `17/${2 * parentX - 1}/${2 * parentY - 1}`;
    }
    if (zoom === 16 && !heldFadeTile) {
      heldFadeTile = true;
      fadeTileKey = key;
      finishFadeTile = () => onLoad?.(texture);
      return texture;
    }
    if (key === missingKey) {
      finishMissing = () => onLoad?.(texture);
      return texture;
    }
    onLoad?.(texture);
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', load);

  const meshFor = (key: string): Mesh | undefined =>
    layer.group.children.find(
      (object): object is Mesh =>
        object instanceof Mesh &&
        (object.material as ShaderMaterial).uniforms.uMap.value.name === key,
    );

  layer.update(camera, true);

  const parent = meshFor(parentKey);
  assert.ok(parent, `expected parent tile ${parentKey}`);
  const parentIndex = parent.geometry.index;
  assert.ok(parentIndex);
  assert.equal(parent.visible, true);
  assert.equal(
    parent.geometry.drawRange.count,
    6,
    'only the cell next to the missing neighbour remains',
  );
  assert.deepEqual(
    Array.from((parentIndex.array as Uint16Array).slice(0, 6)),
    [0, 5, 1, 1, 5, 6],
    'the retained cell keeps the original winding and row order',
  );
  const parentMaterial = parent.material as ShaderMaterial;
  assert.equal(parent.renderOrder, BACKGROUND_ORDER.ground - 16 * 0.01);
  assert.equal(parentMaterial.stencilWrite, true);
  assert.equal(parentMaterial.stencilFunc, NotEqualStencilFunc);
  assert.equal(parentMaterial.stencilRef, 1);
  assert.equal(parentMaterial.stencilZPass, ReplaceStencilOp);
  assert.equal(parentMaterial.blending, NoBlending);

  layer.update(camera, true, true);
  assert.equal(parent.visible, true);
  assert.equal(parent.geometry.drawRange.count, 6, 'wireframe mode preserves coverage pruning');
  assert.equal(parent.renderOrder, BACKGROUND_ORDER.imagery + 16 * 0.01);
  assert.equal(parentMaterial.stencilZPass, KeepStencilOp);
  assert.equal(parentMaterial.blending, CustomBlending);
  layer.update(camera, true, false);
  assert.equal(parent.geometry.drawRange.count, 6);
  assert.equal(parent.renderOrder, BACKGROUND_ORDER.ground - 16 * 0.01);
  assert.equal(parentMaterial.stencilZPass, ReplaceStencilOp);
  assert.equal(parentMaterial.blending, NoBlending);
  const otherTile = layer.group.children.find(
    (object): object is Mesh => object instanceof Mesh && object !== parent,
  );
  assert.ok(otherTile);
  const otherIndex = otherTile.geometry.index;
  assert.ok(otherIndex);
  assert.notEqual(parentIndex, otherIndex, 'each mesh owns its index attribute');
  assert.notEqual(parentIndex.array, otherIndex.array);

  const maxZoomTile = layer.group.children.find(
    (object): object is Mesh =>
      object instanceof Mesh &&
      (object.material as ShaderMaterial).uniforms.uMap.value.name.startsWith('17/'),
  );
  assert.ok(maxZoomTile);
  const maxZoomIndex = maxZoomTile.geometry.index;
  assert.ok(maxZoomIndex);
  assert.equal(
    maxZoomTile.geometry.drawRange.count,
    96,
    'maximum zoom always keeps its full index',
  );
  const maxZoomMaterial = maxZoomTile.material as ShaderMaterial;
  assert.equal(maxZoomTile.renderOrder, BACKGROUND_ORDER.ground - 17 * 0.01);
  assert.equal(maxZoomMaterial.stencilWrite, true, 'maximum zoom participates in stencil coverage');
  assert.equal(maxZoomMaterial.stencilZPass, ReplaceStencilOp);
  assert.equal(maxZoomMaterial.blending, NoBlending);

  assert.equal(typeof finishMissing, 'function', `expected delayed neighbour ${missingKey}`);
  finishMissing();
  layer.update(camera, true);
  const lateFineTile = meshFor(missingKey);
  assert.ok(lateFineTile, 'late maximum-zoom tiles are added');
  const lateFineMaterial = lateFineTile.material as ShaderMaterial;
  assert.equal(lateFineMaterial.stencilZPass, ReplaceStencilOp);
  assert.equal(lateFineMaterial.blending, NoBlending);
  assert.equal(parent.visible, false, 'a late neighbour hides a now fully covered parent');
  assert.equal(parent.geometry.drawRange.count, 0);

  const fullIndices = Array.from((maxZoomIndex.array as Uint16Array).slice());
  uniforms.uDaylight.value = 0.99;
  layer.update(camera, true);
  assert.equal(parent.visible, true, 'the parent returns during a fade');
  assert.equal(parent.geometry.drawRange.count, 96);
  assert.deepEqual(Array.from(parentIndex.array as Uint16Array), fullIndices);
  assert.equal(parent.renderOrder, BACKGROUND_ORDER.imagery + 16 * 0.01);
  assert.equal(parentMaterial.stencilWrite, true);
  assert.equal(parentMaterial.stencilFunc, NotEqualStencilFunc);
  assert.equal(parentMaterial.stencilRef, 1);
  assert.equal(parentMaterial.stencilZPass, KeepStencilOp);
  assert.equal(parentMaterial.blending, CustomBlending);
  assert.equal(maxZoomMaterial.stencilZPass, KeepStencilOp);
  assert.equal(maxZoomMaterial.blending, CustomBlending);

  assert.equal(typeof finishFadeTile, 'function', `expected delayed tile ${fadeTileKey}`);
  finishFadeTile();
  layer.update(camera, true);
  const lateFadeTile = meshFor(fadeTileKey);
  assert.ok(lateFadeTile, 'tiles that arrive during a fade are added');
  const lateFadeMaterial = lateFadeTile.material as ShaderMaterial;
  assert.equal(lateFadeTile.renderOrder, BACKGROUND_ORDER.imagery + 16 * 0.01);
  assert.equal(lateFadeMaterial.stencilWrite, true);
  assert.equal(lateFadeMaterial.stencilFunc, NotEqualStencilFunc);
  assert.equal(lateFadeMaterial.stencilRef, 1);
  assert.equal(lateFadeMaterial.stencilZPass, KeepStencilOp);
  assert.equal(lateFadeMaterial.blending, CustomBlending);

  uniforms.uDaylight.value = 1;
  layer.update(camera, true);
  assert.equal(parent.visible, false, 'opaque coverage pruning resumes after the fade');

  camera.position.x += 1_000_000;
  layer.update(camera, true);
  assert.equal(
    meshFor(parentKey),
    undefined,
    'retargeting releases meshes from the previous block',
  );
  const coveredAfterRetarget = layer.group.children.find(
    (object): object is Mesh =>
      object instanceof Mesh &&
      (object.material as ShaderMaterial).uniforms.uMap.value.name.startsWith('16/') &&
      object.geometry.drawRange.count === 0,
  );
  assert.ok(
    coveredAfterRetarget,
    'newly targeted tiles compute coverage from their own neighbours',
  );
});

test('route preview prefetches bounded photos without displaying them before promotion', (t) => {
  const uniforms = { uDaylight: { value: 1 } } as SharedUniforms;
  const camera = new PerspectiveCamera();
  const preview = new PerspectiveCamera();
  preview.position.set(2_000, 500, 0);
  camera.updateMatrixWorld(true);
  preview.updateMatrixWorld(true);
  const layer = new Imagery(uniforms, new Vector4(), 1);
  const currentLoads = 343;
  const requested: string[] = [];
  const pending = new Map<string, () => void>();
  const load: TextureLoader['load'] = (url, onLoad) => {
    const key = url
      .split('/')
      .slice(-3)
      .join('/')
      .replace(/\.jpg$/, '');
    const texture = new Texture<HTMLImageElement>();
    texture.name = key;
    requested.push(key);
    if (requested.length <= currentLoads) onLoad?.(texture);
    else pending.set(key, () => onLoad?.(texture));
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', load);

  const meshFor = (key: string): Mesh | undefined =>
    layer.group.children.find(
      (object): object is Mesh =>
        object instanceof Mesh &&
        (object.material as ShaderMaterial).uniforms.uMap.value.name === key,
    );

  layer.update(camera, true, false, preview);
  const prefetched = requested.slice(currentLoads);
  assert.equal(prefetched.length, 2, 'only two speculative downloads run at once');
  assert.ok(prefetched.every((key) => key.startsWith('16/') || key.startsWith('17/')));
  assert.ok(
    prefetched.every((key) => !meshFor(key)),
    'pending photos are not drawn',
  );

  const firstPrefetch = prefetched[0];
  while (pending.size > 0) {
    const [key, finish] = pending.entries().next().value as [string, () => void];
    pending.delete(key);
    finish();
    assert.ok(!meshFor(key), 'a completed preview photo remains hidden');
    layer.update(camera, true, false, preview);
  }
  assert.equal(requested.length - currentLoads, 28, 'the forecast cache is capped at 28 photos');

  layer.update(camera, true, false, preview);
  assert.equal(requested.length - currentLoads, 28, 'a stationary preview does not reload tiles');
  assert.ok(!meshFor(firstPrefetch), 'the first downloaded preview remains hidden');

  layer.update(preview, true);
  assert.ok(meshFor(firstPrefetch), 'a cached photo is shown after the flight reaches it');
  assert.equal(requested.filter((key) => key === firstPrefetch).length, 1);
});

test('imagery does not prefetch without an active preview', (t) => {
  const uniforms = { uDaylight: { value: 1 } } as SharedUniforms;
  const camera = new PerspectiveCamera();
  camera.updateMatrixWorld(true);
  const layer = new Imagery(uniforms, new Vector4(), 1);
  let requests = 0;
  const load: TextureLoader['load'] = (url, onLoad) => {
    const texture = new Texture<HTMLImageElement>();
    texture.name = url;
    requests++;
    onLoad?.(texture);
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', load);

  layer.update(camera, true);
  assert.equal(requests, 343, 'only the current seven imagery blocks are fetched');
  layer.update(camera, false);
  assert.equal(requests, 343, 'hidden imagery does not start additional requests');
});

test('failed previews get one foreground attempt, even when promoted in flight', (t) => {
  const layer = new Imagery({ uDaylight: { value: 1 } } as SharedUniforms, new Vector4(), 1);
  const camera = new PerspectiveCamera();
  const preview = new PerspectiveCamera();
  preview.position.x = 2000;
  const requests: string[] = [];
  const failures: (() => void)[] = [];
  const load: TextureLoader['load'] = (url, onLoad, _onProgress, onError) => {
    const texture = new Texture<HTMLImageElement>();
    requests.push(url);
    if (requests.length <= 343) onLoad?.(texture);
    else failures.push(() => onError?.(new Error('unavailable')));
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', load);
  layer.update(camera, true, false, preview);
  const speculative = requests.slice(343);
  assert.equal(speculative.length, 2);
  failures[0]();
  layer.update(preview, true);
  failures[1]();
  for (let i = 0; i < 50; i++) {
    for (const fail of failures.splice(2)) fail();
    layer.update(preview, true);
  }
  for (const url of speculative) assert.equal(requests.filter((r) => r === url).length, 2);
});
