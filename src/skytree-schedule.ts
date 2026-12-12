/** Approximate JST schedule for the tower's recurring night display. */
const DAY_SECONDS = 24 * 60 * 60;
const OPENING_SECONDS = 60 * 60;
const LATE_END = 6 * 60 * 60;

/**
 * Approximate opening-show start times by month, following Tokyo sunset
 * through the year. These are a simple offline schedule, not live show data.
 */
const OPENING_START = [16.5, 17, 17.5, 18, 18.5, 18.75, 18.75, 18.25, 17.5, 17, 16.5, 16.5];

/** Linear RGB colors used for the monthly late-night gain-tower glow. */
const BIRTHSTONE = [
  [0.62, 0.018, 0.045], // garnet
  [0.22, 0.065, 0.48], // amethyst
  [0.3, 0.66, 0.9], // aquamarine
  [0.78, 0.84, 0.95], // diamond
  [0.025, 0.43, 0.13], // emerald
  [0.78, 0.83, 0.94], // moonstone
  [0.72, 0.012, 0.035], // ruby
  [0.46, 0.72, 0.1], // peridot
  [0.025, 0.12, 0.7], // sapphire
  [0.78, 0.12, 0.39], // pink tourmaline
  [0.86, 0.31, 0.025], // citrine
  [0.4, 0.24, 0.7], // tanzanite
] as const;

/** Mode values are shared with the Skytree lighting shader. */
export const SKYTREE_IKI = 0;
export const SKYTREE_MIYABI = 1;
export const SKYTREE_NOBORI = 2;
export const SKYTREE_OPENING = 3;
export const SKYTREE_LATE = 4;

/** Returns Iki, Miyabi, Nobori, opening show, or late-night mode. */
export function skytreeMode(daySerial: number, month: number, seconds: number): number {
  if (seconds < LATE_END) return SKYTREE_LATE;
  const openingStart = OPENING_START[Math.max(0, Math.min(11, Math.floor(month) - 1))] * 3600;
  if (seconds >= openingStart && seconds < openingStart + OPENING_SECONDS) return SKYTREE_OPENING;
  return dailyTheme(daySerial);
}

function dailyTheme(daySerial: number): number {
  return ((daySerial % 3) + 3) % 3;
}

const previews = ['iki', 'miyabi', 'nobori', 'opening', 'late'];

/** Keep the tower visible on a night flight at any hour. "auto" follows JST. */
export function skytreeDemoMode(
  scheduled: number,
  preview: string | null,
  utc = Date.now(),
): number {
  const selected = previews.indexOf(preview ?? '');
  if (selected >= 0) return selected;
  if (scheduled === SKYTREE_LATE && preview !== 'auto') return dailyTheme(jstDaySerial(utc));
  return scheduled;
}

/** RGB channels are linear values for direct use in the lighting shader. */
export function birthstoneColor(month: number): readonly [number, number, number] {
  return BIRTHSTONE[Math.max(0, Math.min(11, Math.floor(month) - 1))];
}

/** Convert milliseconds since Unix epoch to the JST calendar day number. */
export function jstDaySerial(now: number): number {
  return Math.floor((now + 9 * 60 * 60 * 1000) / (DAY_SECONDS * 1000));
}
