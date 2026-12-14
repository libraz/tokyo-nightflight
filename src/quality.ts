/**
 * @file Rendering quality tier: `high` on desktops, `low` on touch-first devices, overridable
 * with `?quality=low|high`. Importable from node, where the tier is always `high`.
 */

export type Quality = 'high' | 'low';

/** Per-tier sizes that shaders receive as uniforms and TS code receives as arguments. */
export interface TierSettings {
  /** Distance in metres beyond which facade detail fades out. */
  detailFar: number;
  /** Side of the lamp map render target, in texels. */
  lampSize: number;
  /** Ground span the lamp map covers, in metres. */
  lampSpan: number;
  /** Side of the openness map, in texels. */
  openSize: number;
  /** Multiplier on haze density for surfaces and lights alike. */
  hazeScale: number;
}

const TIERS: Record<Quality, TierSettings> = {
  high: { detailFar: 1800, lampSize: 2048, lampSpan: 4096, openSize: 4096, hazeScale: 1 },
  // Handhelds load leaf tiles about 4 km out; denser haze hides that edge.
  low: { detailFar: 1200, lampSize: 1024, lampSpan: 3072, openSize: 2048, hazeScale: 3.8 },
};

/** The `quality` parameter when it names a tier exactly; otherwise the device decides. */
export function resolveQuality(search: string, touch: boolean): Quality {
  const value = new URLSearchParams(search).get('quality');
  if (value === 'high' || value === 'low') return value;
  return touch ? 'low' : 'high';
}

/** Whether the page exposes the measurement probe: any `probe` parameter, whatever its value. */
export function probeRequested(search: string): boolean {
  return new URLSearchParams(search).has('probe');
}

export function tierSettings(quality: Quality): TierSettings {
  return { ...TIERS[quality] };
}

/** The tier for this page; `high` outside a browser. */
export function currentQuality(): Quality {
  if (typeof window === 'undefined') return 'high';
  return resolveQuality(window.location.search, window.matchMedia('(pointer: coarse)').matches);
}
