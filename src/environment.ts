/**
 * @file Time of day. Every lighting quantity is a function of one number, the sun's
 * altitude, sampled from a keyframe table and written into the uniforms all materials
 * share. Switching between day and night animates that altitude through sunset.
 */
import * as THREE from 'three';
import { currentQuality, tierSettings } from './quality.ts';
import { birthstoneColor, jstDaySerial, skytreeMode } from './skytree-schedule.ts';

export type SharedUniforms = {
  uStreetMap: THREE.IUniform<THREE.Texture | null>;
  uStreetBounds: THREE.IUniform<THREE.Vector4>;
  /** Open width in front of walls, over the street-map bounds; see `ground/openness.ts`. */
  uOpenMap: THREE.IUniform<THREE.Texture | null>;
  /** 1 once `uOpenMap` is assigned. */
  uOpenMapReady: THREE.IUniform<number>;
  /** Distance in metres beyond which facade detail fades out. */
  uDetailFar: THREE.IUniform<number>;
  /** Street lamp light map ahead of the camera: R pool, G signs. */
  uLampMap: THREE.IUniform<THREE.Texture | null>;
  /** Lamp map window: centre x, centre z, half-width, enabled. */
  uLampWindow: THREE.IUniform<THREE.Vector4>;
  /** Fades the lamp map in at dusk and out at dawn. */
  uLampFade: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  /** Current calendar in JST: month, day of month, weekday (Sun=0). */
  uTokyo: THREE.IUniform<THREE.Vector3>;
  /** Seconds since midnight JST, independent of the animation timer. */
  uTokyoSeconds: THREE.IUniform<number>;
  /** Skytree display mode in x and monthly birthstone RGB in yzw. */
  uSkytree: THREE.IUniform<THREE.Vector4>;
  uPixelScale: THREE.IUniform<number>;
  uFogDensity: THREE.IUniform<number>;
  /** Tier multiplier on `uFogDensity`. */
  uHazeScale: THREE.IUniform<number>;
  /** Haze layer: scale height in metres and sea-level density in 1/m. */
  uFogLayer: THREE.IUniform<THREE.Vector2>;
  /** Unit vector to the sun, which may be below the horizon. */
  uSunDir: THREE.IUniform<THREE.Vector3>;
  /** Direction and colour of the one directional light: the sun, or the moon at night. */
  uKeyDir: THREE.IUniform<THREE.Vector3>;
  uKeyColor: THREE.IUniform<THREE.Color>;
  /** Sky light on an upward-facing surface. */
  uAmbient: THREE.IUniform<THREE.Color>;
  uSkyZenith: THREE.IUniform<THREE.Color>;
  uSkyMid: THREE.IUniform<THREE.Color>;
  uSkyLow: THREE.IUniform<THREE.Color>;
  uSkyHorizon: THREE.IUniform<THREE.Color>;
  /** Scattered glow around the sun's position in the sky. */
  uSunGlow: THREE.IUniform<THREE.Color>;
  uSunDisc: THREE.IUniform<THREE.Color>;
  /** How far the horizon colour is confined to the sun's side of the sky, 0..1. */
  uHorizonFocus: THREE.IUniform<number>;
  uCloudShade: THREE.IUniform<THREE.Color>;
  uCloudLit: THREE.IUniform<THREE.Color>;
  /** Share of direct light clouds scatter diffusely, as opposed to forward. */
  uCloudDiffuse: THREE.IUniform<number>;
  uWaterBody: THREE.IUniform<THREE.Color>;
  /** Artificial lighting level, 0 (broad daylight) to 1 (night). */
  uLights: THREE.IUniform<number>;
  /** Visibility of stars and moon, 0..1. */
  uNightSky: THREE.IUniform<number>;
  /** Weight of the sunlit aerial photograph on the ground, 0..1. */
  uDaylight: THREE.IUniform<number>;
};

type Rgb = [number, number, number];

interface Keyframe {
  /** Sun altitude in degrees. */
  altitude: number;
  zenith: Rgb;
  mid: Rgb;
  low: Rgb;
  horizon: Rgb;
  sunGlow: Rgb;
  /** Direct sunlight; black once the sun has set. */
  sun: Rgb;
  ambient: Rgb;
  cloudShade: Rgb;
  cloudLit: Rgb;
  water: Rgb;
  cloudDiffuse: number;
  horizonFocus: number;
  lights: number;
  nightSky: number;
  daylight: number;
  /** Visibility in metres at which haze has taken most of a surface. */
  visibility: number;
  /** Scale height in metres of the low haze layer. */
  fogLayerHeight: number;
  /** Density of that layer at sea level, per metre. */
  fogLayerDensity: number;
  exposure: number;
  bloom: number;
}

const KEYFRAMES: Keyframe[] = [
  {
    altitude: -12,
    zenith: [0.003, 0.005, 0.016],
    mid: [0.005, 0.008, 0.021],
    low: [0.008, 0.01, 0.031],
    horizon: [0.016, 0.02, 0.057],
    sunGlow: [0, 0, 0],
    sun: [0, 0, 0],
    ambient: [0.012, 0.016, 0.028],
    cloudShade: [0.009, 0.014, 0.03],
    cloudLit: [0.05, 0.07, 0.13],
    water: [0.0012, 0.0034, 0.0058],
    cloudDiffuse: 0.02,
    horizonFocus: 0,
    lights: 1,
    nightSky: 1,
    daylight: 0,
    visibility: 13500,
    fogLayerHeight: 60,
    fogLayerDensity: 4.0e-4,
    exposure: 1.14,
    bloom: 0.31,
  },
  {
    altitude: -6,
    zenith: [0.011, 0.02, 0.066],
    mid: [0.036, 0.052, 0.13],
    low: [0.15, 0.1, 0.13],
    horizon: [0.4, 0.19, 0.1],
    sunGlow: [0.3, 0.12, 0.04],
    sun: [0, 0, 0],
    ambient: [0.05, 0.065, 0.115],
    cloudShade: [0.1, 0.082, 0.11],
    cloudLit: [0.85, 0.36, 0.22],
    water: [0.003, 0.007, 0.014],
    cloudDiffuse: 0.22,
    horizonFocus: 0.85,
    lights: 1,
    nightSky: 0.55,
    daylight: 0.3,
    visibility: 22000,
    fogLayerHeight: 80,
    fogLayerDensity: 3.0e-4,
    exposure: 1.2,
    bloom: 0.45,
  },
  {
    altitude: -1,
    zenith: [0.042, 0.085, 0.23],
    mid: [0.19, 0.21, 0.35],
    low: [0.6, 0.37, 0.28],
    horizon: [1.0, 0.47, 0.16],
    sunGlow: [0.9, 0.4, 0.11],
    sun: [0.5, 0.2, 0.07],
    ambient: [0.15, 0.17, 0.27],
    cloudShade: [0.2, 0.16, 0.21],
    cloudLit: [1.0, 0.48, 0.26],
    water: [0.006, 0.014, 0.024],
    cloudDiffuse: 0.65,
    horizonFocus: 0.8,
    lights: 0.8,
    nightSky: 0.1,
    daylight: 0.75,
    visibility: 24000,
    fogLayerHeight: 120,
    fogLayerDensity: 1.5e-4,
    exposure: 1.0,
    bloom: 0.32,
  },
  {
    altitude: 4,
    zenith: [0.065, 0.16, 0.4],
    mid: [0.27, 0.36, 0.56],
    low: [0.68, 0.56, 0.46],
    horizon: [0.95, 0.64, 0.36],
    sunGlow: [0.9, 0.52, 0.2],
    sun: [1.0, 0.64, 0.34],
    ambient: [0.24, 0.28, 0.4],
    cloudShade: [0.34, 0.31, 0.37],
    cloudLit: [1.0, 0.76, 0.52],
    water: [0.01, 0.026, 0.04],
    cloudDiffuse: 0.9,
    horizonFocus: 0.5,
    lights: 0.2,
    nightSky: 0,
    daylight: 1,
    visibility: 26000,
    fogLayerHeight: 160,
    fogLayerDensity: 8.0e-5,
    exposure: 0.9,
    bloom: 0.22,
  },
  {
    altitude: 14,
    zenith: [0.08, 0.21, 0.5],
    mid: [0.25, 0.41, 0.67],
    low: [0.54, 0.65, 0.78],
    horizon: [0.72, 0.76, 0.8],
    sunGlow: [0.55, 0.46, 0.32],
    sun: [1.25, 1.08, 0.88],
    ambient: [0.29, 0.35, 0.47],
    cloudShade: [0.47, 0.51, 0.6],
    cloudLit: [1.0, 0.95, 0.87],
    water: [0.012, 0.034, 0.05],
    cloudDiffuse: 1,
    horizonFocus: 0.15,
    lights: 0,
    nightSky: 0,
    daylight: 1,
    visibility: 28000,
    fogLayerHeight: 180,
    fogLayerDensity: 6.0e-5,
    exposure: 0.82,
    bloom: 0.14,
  },
  {
    altitude: 40,
    zenith: [0.07, 0.2, 0.52],
    mid: [0.22, 0.4, 0.7],
    low: [0.5, 0.64, 0.8],
    horizon: [0.68, 0.76, 0.84],
    sunGlow: [0.36, 0.34, 0.3],
    sun: [1.4, 1.34, 1.24],
    ambient: [0.3, 0.37, 0.5],
    cloudShade: [0.52, 0.57, 0.66],
    cloudLit: [1.0, 0.98, 0.96],
    water: [0.012, 0.036, 0.054],
    cloudDiffuse: 1,
    horizonFocus: 0,
    lights: 0,
    nightSky: 0,
    daylight: 1,
    visibility: 30000,
    fogLayerHeight: 180,
    fogLayerDensity: 6.0e-5,
    exposure: 0.78,
    bloom: 0.12,
  },
];

export const NIGHT_ALTITUDE = -18;
export const DAY_ALTITUDE = 40;
/** Seconds a full day-to-night change takes. */
const TRANSITION_SECONDS = 9;

/** Compass direction the sun sits in: west-south-west, as `[x, z]` with z = south. */
const SUN_AZIMUTH: [number, number] = [-0.914, 0.406];
/** A low moon to the north-west, about nine degrees up. */
export const MOON_DIRECTION = new THREE.Vector3(-0.5, 0.15, -0.75).normalize();
const MOON_COLOR: Rgb = [0.007, 0.0085, 0.012];
/** Below this altitude the moon takes over from the sun as the directional light. */
const KEY_SWITCH_ALTITUDE = -8;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function setRgb(target: THREE.Color, a: Rgb, b: Rgb, t: number): void {
  target.setRGB(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
}

const JST_OFFSET = 9 * 3600_000;
const DAY_MS = 86_400_000;

export function createUniforms(): SharedUniforms {
  const utc = Date.now();
  const now = utc + JST_OFFSET;
  const jst = new Date(now);
  const month = jst.getUTCMonth() + 1;
  const seconds = (now % DAY_MS) / 1000;
  const [red, green, blue] = birthstoneColor(month);
  const color = () => ({ value: new THREE.Color() });
  return {
    uStreetMap: { value: null },
    uStreetBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uOpenMap: { value: null },
    uOpenMapReady: { value: 0 },
    uDetailFar: { value: tierSettings(currentQuality()).detailFar },
    uLampMap: { value: null },
    uLampWindow: { value: new THREE.Vector4() },
    uLampFade: { value: 0 },
    uTime: { value: 0 },
    uTokyo: { value: new THREE.Vector3(jst.getUTCMonth() + 1, jst.getUTCDate(), jst.getUTCDay()) },
    uTokyoSeconds: { value: seconds },
    uSkytree: {
      value: new THREE.Vector4(skytreeMode(jstDaySerial(utc), month, seconds), red, green, blue),
    },
    uPixelScale: { value: 1 },
    uFogDensity: { value: 1 / 20000 },
    uHazeScale: { value: tierSettings(currentQuality()).hazeScale },
    uFogLayer: { value: new THREE.Vector2(60, 4.0e-4) },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) },
    uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
    uKeyColor: color(),
    uAmbient: color(),
    uSkyZenith: color(),
    uSkyMid: color(),
    uSkyLow: color(),
    uSkyHorizon: color(),
    uSunGlow: color(),
    uSunDisc: color(),
    uHorizonFocus: { value: 0 },
    uCloudShade: color(),
    uCloudLit: color(),
    uCloudDiffuse: { value: 0 },
    uWaterBody: color(),
    uLights: { value: 1 },
    uNightSky: { value: 1 },
    uDaylight: { value: 0 },
  };
}

export class Environment {
  /** Tone-mapping exposure and bloom strength for the current light. */
  exposure = 1;
  bloom = 0.5;
  private altitude: number;
  private target: number;
  private tokyoDay = -1;

  private readonly uniforms: SharedUniforms;

  constructor(uniforms: SharedUniforms, day: boolean) {
    this.uniforms = uniforms;
    this.altitude = day ? DAY_ALTITUDE : NIGHT_ALTITUDE;
    this.target = this.altitude;
    this.apply();
  }

  /** Whether the sky is heading for, or already at, daytime. */
  get isDay(): boolean {
    return this.target === DAY_ALTITUDE;
  }

  /** Whether the ground photograph is needed at all in the current light. */
  get needsDaylight(): boolean {
    return this.uniforms.uDaylight.value > 0 || this.isDay;
  }

  toggle(): void {
    this.target = this.isDay ? NIGHT_ALTITUDE : DAY_ALTITUDE;
  }

  update(dt: number): void {
    // The animation timer pauses in background tabs. Keep landmark clocks and
    // seasonal lighting on wall time, including across local midnight.
    const now = Date.now() + JST_OFFSET;
    const day = Math.floor(now / DAY_MS);
    const seconds = (now % DAY_MS) / 1000;
    this.uniforms.uTokyoSeconds.value = seconds;
    if (day !== this.tokyoDay) {
      this.tokyoDay = day;
      const jst = new Date(now);
      const nextMonth = jst.getUTCMonth() + 1;
      this.uniforms.uTokyo.value.set(nextMonth, jst.getUTCDate(), jst.getUTCDay());
      const [red, green, blue] = birthstoneColor(nextMonth);
      this.uniforms.uSkytree.value.set(0, red, green, blue);
    }
    this.uniforms.uSkytree.value.x = skytreeMode(day, this.uniforms.uTokyo.value.x, seconds);

    if (this.altitude === this.target) return;
    const step = ((DAY_ALTITUDE - NIGHT_ALTITUDE) / TRANSITION_SECONDS) * dt;
    const remaining = this.target - this.altitude;
    this.altitude += Math.sign(remaining) * Math.min(Math.abs(remaining), step);
    this.apply();
  }

  private apply(): void {
    const u = this.uniforms;
    const altitude = this.altitude;
    let i = 0;
    while (i < KEYFRAMES.length - 2 && altitude > KEYFRAMES[i + 1].altitude) i++;
    const a = KEYFRAMES[i];
    const b = KEYFRAMES[i + 1];
    const t = THREE.MathUtils.clamp((altitude - a.altitude) / (b.altitude - a.altitude), 0, 1);

    setRgb(u.uSkyZenith.value, a.zenith, b.zenith, t);
    setRgb(u.uSkyMid.value, a.mid, b.mid, t);
    setRgb(u.uSkyLow.value, a.low, b.low, t);
    setRgb(u.uSkyHorizon.value, a.horizon, b.horizon, t);
    setRgb(u.uSunGlow.value, a.sunGlow, b.sunGlow, t);
    setRgb(u.uAmbient.value, a.ambient, b.ambient, t);
    setRgb(u.uCloudShade.value, a.cloudShade, b.cloudShade, t);
    setRgb(u.uCloudLit.value, a.cloudLit, b.cloudLit, t);
    setRgb(u.uWaterBody.value, a.water, b.water, t);
    u.uCloudDiffuse.value = lerp(a.cloudDiffuse, b.cloudDiffuse, t);
    u.uHorizonFocus.value = lerp(a.horizonFocus, b.horizonFocus, t);
    u.uLights.value = lerp(a.lights, b.lights, t);
    u.uNightSky.value = lerp(a.nightSky, b.nightSky, t);
    u.uDaylight.value = lerp(a.daylight, b.daylight, t);
    u.uFogDensity.value = 1 / lerp(a.visibility, b.visibility, t);
    u.uFogLayer.value.set(
      lerp(a.fogLayerHeight, b.fogLayerHeight, t),
      lerp(a.fogLayerDensity, b.fogLayerDensity, t),
    );
    this.exposure = lerp(a.exposure, b.exposure, t);
    this.bloom = lerp(a.bloom, b.bloom, t);

    const rad = THREE.MathUtils.degToRad(altitude);
    u.uSunDir.value.set(
      Math.cos(rad) * SUN_AZIMUTH[0],
      Math.sin(rad),
      Math.cos(rad) * SUN_AZIMUTH[1],
    );
    // The disc keeps the hue of the direct light and dims as it nears the horizon.
    setRgb(u.uSunDisc.value, a.sun, b.sun, t);
    u.uSunDisc.value.multiplyScalar(14).addScalar(altitude > -1.5 ? 1.5 : 0);
    u.uSunDisc.value.multiply(u.uSunGlow.value.clone().addScalar(0.35));

    if (altitude > KEY_SWITCH_ALTITUDE) {
      setRgb(u.uKeyColor.value, a.sun, b.sun, t);
      u.uKeyDir.value.copy(u.uSunDir.value);
      u.uKeyDir.value.y = Math.max(u.uKeyDir.value.y, 0.04);
      u.uKeyDir.value.normalize();
    } else {
      const moon = THREE.MathUtils.smoothstep(-altitude, -KEY_SWITCH_ALTITUDE, 12);
      u.uKeyColor.value.setRGB(MOON_COLOR[0] * moon, MOON_COLOR[1] * moon, MOON_COLOR[2] * moon);
      u.uKeyDir.value.copy(MOON_DIRECTION);
    }
  }
}
