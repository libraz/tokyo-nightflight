import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createUniforms } from '../src/environment.ts';
import { createFerrisWheels, WHEEL_SITES } from '../src/ferris-wheel.ts';
import { projectLonLat } from '../src/geo.ts';

function part(wheel: THREE.Object3D, name: string): THREE.Mesh[] {
  return wheel.children.filter((child) => child.name === name) as THREE.Mesh[];
}

test('each wheel stands on its site, turned to its bearing, with every car on the rim', () => {
  const wheels = createFerrisWheels(createUniforms());
  assert.equal(wheels.children.length, WHEEL_SITES.length);
  WHEEL_SITES.forEach((site, i) => {
    const wheel = wheels.children[i];
    const [east, north] = projectLonLat(site.lon, site.lat);
    assert.ok(wheel.position.distanceTo(new THREE.Vector3(east, 0, -north)) < 0.01, site.name);

    // Local x is the wheel plane; it must point along the compass bearing.
    const along = new THREE.Vector3(1, 0, 0).applyEuler(wheel.rotation);
    const bearing = THREE.MathUtils.degToRad(site.bearing);
    assert.ok(Math.abs(along.x - Math.sin(bearing)) < 1e-6, `${site.name} east`);
    assert.ok(Math.abs(along.z + Math.cos(bearing)) < 1e-6, `${site.name} north`);

    const [frame] = part(wheel, 'frame');
    frame.geometry.computeBoundingBox();
    const bounds = frame.geometry.boundingBox as THREE.Box3;
    assert.ok(Math.abs(bounds.min.y) < 0.6, `${site.name} meets the ground`);

    const hub = site.height - site.diameter / 2;
    const [cars] = part(wheel, 'gondolas');
    assert.equal(cars.position.y, hub);
    assert.equal((cars.geometry as THREE.InstancedBufferGeometry).instanceCount, site.gondolas);
    const reach = cars.geometry.boundingSphere as THREE.Sphere;
    assert.ok(reach.radius > site.diameter / 2 + 3, `${site.name} cull sphere covers the cars`);
  });
});

test('a hubless ring is fixed and lit on both faces; a spoked wheel turns', () => {
  const uniforms = createUniforms();
  const wheels = createFerrisWheels(uniforms);
  WHEEL_SITES.forEach((site, i) => {
    const wheel = wheels.children[i];
    const rotors = part(wheel, 'rotor');
    const lamps = part(wheel, 'lamps');
    assert.equal(rotors.length, site.hubless ? 0 : 1, site.name);
    assert.equal(lamps.length, site.hubless ? 2 : 1, site.name);
    assert.equal(site.spokes > 0, !site.hubless, site.name);

    const material = lamps[0].material as THREE.ShaderMaterial;
    assert.equal(material.blending, THREE.AdditiveBlending);
    assert.equal(material.depthWrite, false);
    assert.equal(material.uniforms.uTime, uniforms.uTime, 'lamps follow the shared clock');
    const turn = (Math.PI * 2) / material.uniforms.uRate.value / 60;
    assert.ok(Math.abs(turn - site.period) < 1e-9, `${site.name} period`);

    // Lamps are light only: nothing is drawn for them in daylight.
    const everything = { intersectsObject: () => true } as unknown as THREE.Frustum;
    uniforms.uLights.value = 0;
    assert.equal(lamps[0].intersectsFrustum?.(everything), false);
    uniforms.uLights.value = 1;
    assert.equal(lamps[0].intersectsFrustum?.(everything), true);
  });
});
