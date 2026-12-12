import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, PerspectiveCamera, Texture, TextureLoader, Vector4 } from 'three';
import type { SharedUniforms } from '../src/environment.ts';
import { Imagery } from '../src/imagery.ts';

test('aerial imagery keeps the parent until coverage is complete and restores it during fades', (t) => {
  const uniforms = { uDaylight: { value: 1 } } as SharedUniforms;
  const camera = new PerspectiveCamera();
  const layer = new Imagery(uniforms, new Vector4(), 1);
  let finishCentre!: () => void;
  let fineTiles = 0;
  let parentKey = '';
  const load: TextureLoader['load'] = (url, onLoad) => {
    const texture = new Texture<HTMLImageElement>();
    texture.name = url.slice(0, -4).split('/').slice(-3).join('/');
    const [zoom, x, y] = texture.name.split('/').map(Number);
    // Delay the centre of the 7 × 7 block, with all its neighbours available.
    if (zoom === 17 && ++fineTiles === 25) {
      parentKey = `16/${Math.floor(x / 2)}/${Math.floor(y / 2)}`;
      finishCentre = () => onLoad?.(texture);
    } else {
      onLoad?.(texture);
    }
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', load);
  layer.update(camera, true);
  const parent = layer.group.children.find(
    (mesh) => mesh instanceof Mesh && mesh.material.uniforms.uMap.value.name === parentKey,
  );
  assert.ok(parent);
  assert.ok(parent.visible);
  finishCentre();
  layer.update(camera, true);
  assert.equal(parent.visible, false);
  uniforms.uDaylight.value = 0.99;
  layer.update(camera, true);
  assert.ok(parent.visible);
  uniforms.uDaylight.value = 1;
  layer.update(camera, true);
  assert.equal(parent.visible, false);
});
