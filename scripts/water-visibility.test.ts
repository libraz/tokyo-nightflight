import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { Frustum, Object3D, PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { createUniforms } from '../src/environment.ts';
import { Water } from '../src/water.ts';

function setup(t: TestContext) {
  // The shoreline lamp raster is independent of the reflection decision.
  if (typeof document === 'undefined') {
    Object.defineProperty(globalThis, 'document', {
      value: { createElement: () => ({ getContext: () => null }) },
      configurable: true,
    });
    t.after(() => {
      Reflect.deleteProperty(globalThis, 'document');
    });
  }
  const water = new Water(
    { scale: 1, water: { positions: [100, 100, 300, 100, 200, 300], indices: [0, 1, 2] } },
    createUniforms(),
  );
  const scene = new Scene();
  const sky = new Object3D();
  const camera = new PerspectiveCamera(55, 16 / 9, 5, 90000);
  camera.position.set(200, 300, 500);
  camera.lookAt(200, 0, 200);
  camera.updateMatrixWorld();
  return { water, scene, sky, camera };
}

test('nearby water can trigger a reflection before examining the outer bay', (t) => {
  const { water, scene, sky, camera } = setup(t);
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() {},
  } as unknown as WebGLRenderer;
  const checks = t.mock.method(Frustum.prototype, 'intersectsSphere');
  const hidden = t.mock.fn(() => [] as Object3D[]);
  water.renderReflection(renderer, scene, camera, sky, hidden, 20000, true);
  assert.equal(hidden.mock.callCount(), 1);
  assert.equal(checks.mock.callCount(), 1);

  // The same cell is beyond the shorter reach. No mirror pass is needed.
  water.renderReflection(renderer, scene, camera, sky, hidden, 350, true);
  assert.equal(hidden.mock.callCount(), 1);
});

test('only the mirror scene clears, including with custom auto-clear settings', (t) => {
  const { water, scene, sky, camera } = setup(t);
  for (const [autoClear, color, depth] of [
    [true, true, true],
    [false, true, true],
    [true, false, true],
    [true, true, false],
  ]) {
    const events: string[] = [];
    const renderer = {
      autoClear,
      autoClearColor: color,
      autoClearDepth: depth,
      getRenderTarget: () => null,
      setRenderTarget() {},
      clear() {
        events.push('clear');
      },
      render(object: Object3D) {
        if (this.autoClear) events.push(color && depth ? 'clear' : 'partial');
        events.push(object === scene ? 'scene' : 'filter');
      },
    };
    water.renderReflection(
      renderer as unknown as WebGLRenderer,
      scene,
      camera,
      sky,
      () => [],
      20000,
      true,
    );
    assert.deepEqual(events, ['clear', 'scene', 'filter']);
    assert.equal(renderer.autoClear, autoClear);
  }
});

test('a failed filter restores automatic clearing for the main view', (t) => {
  const { water, scene, sky, camera } = setup(t);
  const renderer = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render(object: Object3D) {
      if (object !== scene) throw new Error('filter failed');
    },
  };
  assert.throws(
    () =>
      water.renderReflection(
        renderer as unknown as WebGLRenderer,
        scene,
        camera,
        sky,
        () => [],
        20000,
        true,
      ),
    /filter failed/,
  );
  assert.equal(renderer.autoClear, true);
});
