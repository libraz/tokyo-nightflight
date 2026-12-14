/**
 * @file Camera flight: a closed spline over central Tokyo flown at constant ground speed,
 * looking ahead and slightly down, banking into turns.
 */
import * as THREE from 'three';
import { touchFirst } from './device.ts';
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
  [139.6985, 35.6715, 380],
  [139.6995, 35.6815, 420],
  [139.692, 35.6885, 440],
  [139.6985, 35.6955, 400],
  [139.7045, 35.694, 380],
  [139.713, 35.6865, 400],
  [139.7285, 35.6805, 420],
  [139.7435, 35.677, 440],
  [139.7545, 35.6835, 440],
  [139.7665, 35.6812, 360],
  [139.7705, 35.6905, 360],
  [139.7735, 35.6995, 360],
  [139.7745, 35.7115, 380],
  [139.785, 35.7145, 380],
  [139.7967, 35.7125, 400],
  // Head straight at the Skytree, pass beside it, then come back down the Sumida.
  [139.8045, 35.7118, 460],
  [139.8118, 35.7122, 520],
  [139.8168, 35.7082, 520],
  [139.8128, 35.7028, 480],
  [139.802, 35.7005, 420],
  [139.7935, 35.699, 380],
  [139.7905, 35.693, 360],
  [139.786, 35.6885, 360],
  [139.7785, 35.6845, 360],
  [139.765, 35.672, 320],
  [139.7705, 35.6645, 340],
  [139.782, 35.657, 380],
  [139.793, 35.648, 430],
  [139.79, 35.633, 450],
];

/** Extra clearance above the route profile, in metres. */
const ALTITUDE_OFFSET = 80;
const LOOK_AHEAD = 520;
const PREVIEW_SECONDS = 5;
const MAX_PREVIEW_DISTANCE = 800;
const BANK_AHEAD = 320;
const BASE_PITCH = -0.3;
const MAX_ROLL = 0.1;
/**
 * Ground-speed limits in m/s. Handheld tile loading falls behind above about 160 m/s,
 * where the look-ahead view reaches the route only a few seconds ahead.
 */
export const MIN_SPEED = 20;
export const MAX_SPEED = touchFirst ? 160 : 400;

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

  /** Sample the unsmoothed flight attitude without advancing the live camera. */
  preview(camera: THREE.PerspectiveCamera): void {
    const distance = Math.min(this.speed * PREVIEW_SECONDS, MAX_PREVIEW_DISTANCE);
    const u = (this.progress + distance / this.length) % 1;
    const yaw = this.sampleHeading(u, camera.position);
    camera.rotation.set(this.pitch, yaw + this.yawOffset, this.sampleBank(u), 'YXZ');
    camera.updateMatrixWorld();
  }

  private get pitch(): number {
    return THREE.MathUtils.clamp(BASE_PITCH + this.pitchOffset, -1.45, 0.6);
  }

  private sampleHeading(u: number, position: THREE.Vector3): number {
    this.curve.getPointAt(u, position);
    this.curve.getPointAt((u + LOOK_AHEAD / this.length) % 1, this.ahead);
    return Math.atan2(position.x - this.ahead.x, position.z - this.ahead.z);
  }

  private sampleBank(u: number): number {
    this.curve.getTangentAt(u, this.tangentNow);
    this.curve.getTangentAt((u + BANK_AHEAD / this.length) % 1, this.tangentNext);
    const turn = wrapAngle(
      Math.atan2(-this.tangentNext.x, -this.tangentNext.z) -
        Math.atan2(-this.tangentNow.x, -this.tangentNow.z),
    );
    return THREE.MathUtils.clamp(turn * 0.35, -MAX_ROLL, MAX_ROLL);
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!this.paused) this.progress = (this.progress + (this.speed * dt) / this.length) % 1;
    const targetYaw = this.sampleHeading(this.progress, camera.position);
    const targetRoll = this.sampleBank(this.progress);

    if (this.initialised) {
      const k = 1 - Math.exp(-dt * 2.5);
      this.yaw += wrapAngle(targetYaw - this.yaw) * k;
      this.roll += (targetRoll - this.roll) * k;
    } else {
      this.yaw = targetYaw;
      this.roll = targetRoll;
      this.initialised = true;
    }

    camera.rotation.set(this.pitch, this.yaw + this.yawOffset, this.roll, 'YXZ');
  }
}
