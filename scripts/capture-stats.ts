/**
 * @file Pure parts of the capture harness: the shot matrix, frame-cost statistics, the
 * comparison judgement and summary validation. `capture.ts` does the browser work.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type MatrixName = 'smoke' | 'quick' | 'full';
export type TimeOfDay = 'night' | 'day';
export type Profile = 'desktop' | 'mobile';
export type ShotKind = 'static' | 'wireframe' | 'moving';

/** A route position, as the `?at=` fraction, whose ground look point lies in a district. */
export interface Checkpoint {
  name: string;
  at: number;
}

/**
 * Route fractions from `Flight`: the point 520 m ahead of the camera along its heading lies
 * closest to the district centre. The route never leaves the photo-textured wards, so the
 * untextured view is its northern leg at Negishi, facing north over Arakawa and Bunkyo.
 */
export const CHECKPOINTS: readonly Checkpoint[] = [
  { name: 'shinjuku-west', at: 0.2995 },
  { name: 'shibuya', at: 0.2067 },
  { name: 'akihabara', at: 0.5305 },
  { name: 'odaiba', at: 0.0073 },
  { name: 'tokyo-tower', at: 0.1077 },
  { name: 'skytree', at: 0.6458 },
  { name: 'north-residential', at: 0.5797 },
];

/** One page load: a checkpoint at a time of day on a device profile. */
export interface Load {
  id: string;
  checkpoint: Checkpoint;
  time: TimeOfDay;
  profile: Profile;
}

/** Loads of a matrix, restricted to the checkpoints named in `only` when it is given. */
export function shotMatrix(name: MatrixName, only?: readonly string[]): Load[] {
  const unknown = only?.filter((point) => !CHECKPOINTS.some((c) => c.name === point)) ?? [];
  if (unknown.length > 0) throw new Error(`unknown checkpoint ${unknown.join(', ')}`);
  const matrixPoints = name === 'smoke' ? CHECKPOINTS.slice(0, 1) : CHECKPOINTS;
  const points = only ? matrixPoints.filter((point) => only.includes(point.name)) : matrixPoints;
  // Daylight is a debug view; only the full matrix checks it still compiles and renders.
  const times: TimeOfDay[] = name === 'full' ? ['night', 'day'] : ['night'];
  const profiles: Profile[] = name === 'full' ? ['desktop', 'mobile'] : ['desktop'];
  const loads: Load[] = [];
  for (const checkpoint of points) {
    for (const time of times) {
      for (const profile of profiles) {
        loads.push({ id: `${checkpoint.name}-${time}-${profile}`, checkpoint, time, profile });
      }
    }
  }
  return loads;
}

/** Per-frame measurements from the page probe, parallel arrays oldest first. */
export interface FrameSamples {
  /** Milliseconds from frame start until the GPU finished it. */
  costs: number[];
  /** Milliseconds from frame start until every command was submitted. */
  submits: number[];
  /** Draw calls across every pass of the frame. */
  calls: number[];
  triangles: number[];
}

export interface ShotResult {
  kind: ShotKind;
  frames: number;
  /** 5% trimmed mean of the measured frame costs, in milliseconds. */
  meanCost: number;
  /** 5% trimmed means of the submission time, draw calls and triangles; absent in older captures. */
  meanSubmit?: number;
  meanCalls?: number;
  meanTriangles?: number;
  image: string;
}

export interface LoadResult {
  id: string;
  url: string;
  revealedBy: string | null;
  info: unknown;
  photoShare: number | null;
  lampMap: unknown;
  /** Draw calls of one held night or day frame by render target, scene branch and object. */
  drawBreakdown?: unknown;
  /** `os.loadavg()` when the load finished. */
  loadAverage: number[];
  shots: ShotResult[];
  errors: string[];
}

export interface Summary {
  label: string;
  matrix: MatrixName;
  chrome: string;
  renderer: string;
  loads: LoadResult[];
}

/** Share trimmed from each end before averaging frame costs. */
export const TRIM_SHARE = 0.05;
export const FRAMES_PER_SHOT = 240;
/** Success criterion 3: geometric mean within this plus twice the noise, any shot within MAX. */
export const GEOMEAN_LIMIT = 1.2;
export const SHOT_LIMIT = 1.35;

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_SOFTWARE_RENDERER = 2;
export const EXIT_MISMATCH = 3;

export function trimmedMean(values: readonly number[], share = TRIM_SHARE): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * share);
  const kept = sorted.slice(cut, sorted.length - cut);
  return kept.reduce((sum, value) => sum + value, 0) / kept.length;
}

export function geometricMean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  return Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);
}

/** Per-shot cost ratio `current / base`, keyed `<load id>/<shot kind>`, for shots in both. */
export function costRatios(base: Summary, current: Summary): Map<string, number> {
  const baseCosts = new Map<string, number>();
  for (const load of base.loads) {
    for (const shot of load.shots) baseCosts.set(`${load.id}/${shot.kind}`, shot.meanCost);
  }
  const ratios = new Map<string, number>();
  for (const load of current.loads) {
    for (const shot of load.shots) {
      const key = `${load.id}/${shot.kind}`;
      const before = baseCosts.get(key);
      if (before !== undefined) ratios.set(key, shot.meanCost / before);
    }
  }
  return ratios;
}

/** Run-to-run noise of two captures under the same conditions: `exp(mean |log r|) - 1`. */
export function noiseWidth(ratios: readonly number[]): number {
  if (ratios.length === 0) return 0;
  const spread = ratios.reduce((sum, ratio) => sum + Math.abs(Math.log(ratio)), 0);
  return Math.exp(spread / ratios.length) - 1;
}

export interface Judgement {
  pass: boolean;
  geometricMean: number;
  max: number;
  geometricLimit: number;
  shotLimit: number;
}

export function judgeCosts(ratios: readonly number[], noise: number): Judgement {
  const mean = geometricMean(ratios);
  const max = Math.max(...ratios);
  const geometricLimit = GEOMEAN_LIMIT + 2 * noise;
  return {
    pass: ratios.length > 0 && mean <= geometricLimit && max <= SHOT_LIMIT,
    geometricMean: mean,
    max,
    geometricLimit,
    shotLimit: SHOT_LIMIT,
  };
}

export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe/i.test(renderer);
}

/** Costs are comparable only on the same Chrome build and the same GPU. */
export function sameEnvironment(a: Summary, b: Summary): boolean {
  return a.chrome === b.chrome && a.renderer === b.renderer;
}

/** Problems that make a summary unusable: missing fields, non-finite costs, shot errors. */
export function validateSummary(value: unknown): string[] {
  const problems: string[] = [];
  const summary = value as Partial<Summary> | null;
  if (!summary || typeof summary !== 'object') return ['summary is not an object'];
  if (typeof summary.label !== 'string') problems.push('label missing');
  if (typeof summary.chrome !== 'string' || !summary.chrome) problems.push('chrome missing');
  if (typeof summary.renderer !== 'string' || !summary.renderer) problems.push('renderer missing');
  if (!Array.isArray(summary.loads) || summary.loads.length === 0) {
    problems.push('no loads');
    return problems;
  }
  for (const load of summary.loads) {
    if (load.revealedBy !== 'stable') problems.push(`${load.id}: revealed by ${load.revealedBy}`);
    for (const error of load.errors ?? []) problems.push(`${load.id}: ${error}`);
    if (!Array.isArray(load.shots) || load.shots.length === 0)
      problems.push(`${load.id}: no shots`);
    for (const shot of load.shots ?? []) {
      if (!Number.isFinite(shot.meanCost) || shot.meanCost <= 0) {
        problems.push(`${load.id}/${shot.kind}: cost ${shot.meanCost}`);
      }
    }
  }
  return problems;
}

export function summaryPath(root: string, label: string): string {
  return join(root, label, 'summary.json');
}

/** Reads and validates `<root>/<label>/summary.json`. */
export function readSummary(root: string, label: string): { summary?: Summary; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(summaryPath(root, label), 'utf8'));
  } catch (error) {
    return { error: `capture "${label}" unreadable: ${(error as Error).message}` };
  }
  const problems = validateSummary(parsed);
  if (problems.length > 0) return { error: `capture "${label}" invalid: ${problems.join('; ')}` };
  return { summary: parsed as Summary };
}

export interface Comparison {
  exitCode: number;
  message: string;
  ratios?: Record<string, number>;
  noise?: number;
  judgement?: Judgement;
}

/**
 * Judges `current` against the `against` capture under `root`. Noise comes from the
 * `baseline`/`baseline2` pair when both exist, and is zero otherwise.
 */
export function compareAgainst(root: string, current: Summary, against: string): Comparison {
  const base = readSummary(root, against);
  if (!base.summary) return { exitCode: EXIT_FAILED, message: base.error ?? 'unreadable' };
  if (isSoftwareRenderer(current.renderer)) {
    return { exitCode: EXIT_SOFTWARE_RENDERER, message: `software renderer: ${current.renderer}` };
  }
  if (!sameEnvironment(base.summary, current)) {
    return {
      exitCode: EXIT_MISMATCH,
      message: `environment differs: ${base.summary.chrome} / ${base.summary.renderer} vs ${current.chrome} / ${current.renderer}`,
    };
  }
  const ratios = costRatios(base.summary, current);
  if (ratios.size === 0) return { exitCode: EXIT_FAILED, message: 'no shots in common' };
  const first = readSummary(root, 'baseline').summary;
  const second = readSummary(root, 'baseline2').summary;
  const noise = first && second ? noiseWidth([...costRatios(first, second).values()]) : 0;
  const judgement = judgeCosts([...ratios.values()], noise);
  return {
    exitCode: judgement.pass ? EXIT_OK : EXIT_FAILED,
    message: `geomean ${judgement.geometricMean.toFixed(3)} (limit ${judgement.geometricLimit.toFixed(3)}), max ${judgement.max.toFixed(3)} (limit ${judgement.shotLimit})`,
    ratios: Object.fromEntries(ratios),
    noise,
    judgement,
  };
}

/** Whether a load's errors include a failed fetch, which a reload may cure. */
export function hasNetworkFailure(errors: string[]): boolean {
  return errors.some((error) => /Failed to fetch|Failed to load tile/.test(error));
}
