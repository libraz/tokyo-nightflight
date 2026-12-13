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

test('gondolas have chamfered cabins and forked hangers within the existing envelope', () => {
  const wheels = createFerrisWheels(createUniforms());
  for (const wheel of wheels.children) {
    const [cars] = part(wheel, 'gondolas');
    const geometry = cars.geometry as THREE.InstancedBufferGeometry;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const bounds = new THREE.Box3().setFromBufferAttribute(position);
    assert.ok(Math.abs(bounds.min.y + 3.55) < 0.01);
    assert.ok(Math.abs(bounds.max.y) < 0.01);
    assert.ok(Math.abs(bounds.max.x - 1.45) < 0.01);
    // Only the fixed wheel has an axle extending beyond the cabin roof.
    let roofHalfWidth = 0;

    let diagonalCabinFaces = 0;
    const forkSides = new Set<number>();
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y < -0.5) roofHalfWidth = Math.max(roofHalfWidth, Math.abs(position.getZ(i)));
      const nx = normal.getX(i);
      const nz = normal.getZ(i);
      if (
        y < -1.05 &&
        y > -3.2 &&
        Math.abs(normal.getY(i)) < 0.1 &&
        Math.abs(nx) > 0.3 &&
        Math.abs(nz) > 0.3
      )
        diagonalCabinFaces++;
      if (y > -1 && y < -0.35 && Math.abs(position.getX(i)) > 0.45)
        forkSides.add(Math.sign(position.getX(i)));
    }
    assert.ok(Math.abs(roofHalfWidth - 1.3) < 0.01);
    assert.ok(diagonalCabinFaces > 0, `${wheel.name} has chamfered cabin corners`);
    assert.deepEqual([...forkSides].sort(), [-1, 1], `${wheel.name} has two hanger arms`);
  }
});

test('each boarding platform clears the lowest cabin and shelters both sides of the track', () => {
  const wheels = createFerrisWheels(createUniforms());
  WHEEL_SITES.forEach((site, i) => {
    const [frame] = part(wheels.children[i], 'frame');
    const [cars] = part(wheels.children[i], 'gondolas');
    cars.geometry.computeBoundingBox();
    const bottom =
      site.height - site.diameter - 0.9 + (cars.geometry.boundingBox as THREE.Box3).min.y;
    const down = (z: number) =>
      new THREE.Raycaster(
        new THREE.Vector3(0, bottom + (Math.abs(z) < 2 ? 1 : 4), z),
        new THREE.Vector3(0, -1, 0),
      ).intersectObject(frame)[0]?.point.y;
    for (const z of [-1.4, 0, 1.4]) {
      const floor = down(z);
      assert.ok(floor < bottom && bottom - floor < 0.25, site.name);
    }
    for (const z of [-5, 5]) assert.ok(down(z) > bottom + 3, site.name);
  });
});

test('the fixed wheel leaves the full cabin width clear between its rails', () => {
  const wheels = createFerrisWheels(createUniforms());
  const index = WHEEL_SITES.findIndex((site) => site.hubless);
  const site = WHEEL_SITES[index];
  const [frame] = part(wheels.children[index], 'frame');
  const [cars] = part(wheels.children[index], 'gondolas');
  const radius = site.diameter / 2;
  const hub = site.height - radius;
  const cabin = cars.geometry.getAttribute('position');
  let width = 0;
  for (let i = 0; i < cabin.count; i++) {
    if (cabin.getY(i) < -0.5) width = Math.max(width, Math.abs(cabin.getZ(i)));
  }
  for (let i = 0; i < site.gondolas; i++) {
    const angle = (i * Math.PI * 2) / site.gondolas;
    const x = Math.cos(angle) * radius;
    const y = hub + Math.sin(angle) * radius;
    for (const side of [-1, 1]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 0), new THREE.Vector3(0, 0, side));
      const rail = ray.intersectObject(frame)[0];
      assert.ok(rail && rail.distance > width && rail.distance < 2.6);
    }
  }
});
