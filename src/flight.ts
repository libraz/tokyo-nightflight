/**
 * @file Camera flight: a closed spline over central Tokyo flown at constant ground speed,
 * looking ahead and slightly down, banking into turns.
 */
import * as THREE from 'three';
import { projectLonLat } from './geo.ts';

/** Route as `[lon, lat, altitude m]`, closed back to the first point. */
const WAYPOINTS: [number, number, number][] = [
  [139.777, 35.622, 430],
  [139.7655, 35.6345, 300],
  [139.758, 35.649, 330],
  [139.7495, 35.6572, 400],
  [139.7405, 35.6625, 450],
  [139.7292, 35.6612, 420],
  [139.7135, 35.6585, 380],
  [139.7005, 35.6598, 340],
  [139.6975, 35.672, 400],
  [139.6925, 35.6875, 440],
  [139.7, 35.6955, 400],
  [139.72, 35.694, 430],
  [139.74, 35.6915, 450],
  [139.7545, 35.6875, 440],
  [139.766, 35.6815, 360],
  [139.7655, 35.672, 320],
  [139.7745, 35.666, 340],
  [139.785, 35.677, 360],
  [139.7895, 35.6935, 380],
  [139.7965, 35.7085, 420],
  [139.807, 35.7125, 500],
  [139.8155, 35.705, 520],
  [139.813, 35.69, 460],
  [139.802, 35.668, 430],
  [139.792, 35.645, 450],
];

/** Extra clearance above the route profile, in metres. */
const ALTITUDE_OFFSET = 80;
const LOOK_AHEAD = 520;
const BANK_AHEAD = 320;
const BASE_PITCH = -0.3;
const MAX_ROLL = 0.1;
const MIN_SPEED = 20;
const MAX_SPEED = 400;

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class Flight {
  /** Ground speed in m/s. */
  speed = 63.75;
  paused = false;
  /** User look offsets in radians, added on top of the flight attitude. */
  yawOffset = 0;
  pitchOffset = 0;

  private readonly curve: THREE.CatmullRomCurve3;
  private readonly length: number;
  private progress = 0;
  private yaw = 0;
  private roll = 0;
  private initialised = false;
  private readonly ahead = new THREE.Vector3();
  private readonly tangentNow = new THREE.Vector3();
  private readonly tangentNext = new THREE.Vector3();

  /** @param start Position along the route as a fraction in [0, 1). */
  constructor(start = 0) {
    const points = WAYPOINTS.map(([lon, lat, altitude]) => {
      const [east, north] = projectLonLat(lon, lat);
      return new THREE.Vector3(east, altitude + ALTITUDE_OFFSET, -north);
    });
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    this.curve.arcLengthDivisions = 2000;
    this.length = this.curve.getLength();
    this.progress = ((start % 1) + 1) % 1;
  }

  adjustSpeed(factor: number): void {
    this.speed = THREE.MathUtils.clamp(this.speed * factor, MIN_SPEED, MAX_SPEED);
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!this.paused) this.progress = (this.progress + (this.speed * dt) / this.length) % 1;
    const u = this.progress;
    this.curve.getPointAt(u, camera.position);
    this.curve.getPointAt((u + LOOK_AHEAD / this.length) % 1, this.ahead);

    const targetYaw = Math.atan2(
      camera.position.x - this.ahead.x,
      camera.position.z - this.ahead.z,
    );
    this.curve.getTangentAt(u, this.tangentNow);
    this.curve.getTangentAt((u + BANK_AHEAD / this.length) % 1, this.tangentNext);
    const turn = wrapAngle(
      Math.atan2(-this.tangentNext.x, -this.tangentNext.z) -
        Math.atan2(-this.tangentNow.x, -this.tangentNow.z),
    );
    const targetRoll = THREE.MathUtils.clamp(turn * 0.35, -MAX_ROLL, MAX_ROLL);

    if (this.initialised) {
      const k = 1 - Math.exp(-dt * 2.5);
      this.yaw += wrapAngle(targetYaw - this.yaw) * k;
      this.roll += (targetRoll - this.roll) * k;
    } else {
      this.yaw = targetYaw;
      this.roll = targetRoll;
      this.initialised = true;
    }

    const pitch = THREE.MathUtils.clamp(BASE_PITCH + this.pitchOffset, -1.45, 0.6);
    camera.rotation.set(pitch, this.yaw + this.yawOffset, this.roll, 'YXZ');
  }
}
