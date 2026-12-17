/**
 * @file On-screen text: the district being overflown, flight readout, key hints,
 * the tabbed menu (flight settings, controls, and the source, credits and languages),
 * and the opening card.
 *
 * The opening card is the start screen until it is pressed, then the loading screen
 * until the first view has settled. Nothing heavy loads before the press.
 */
import type * as THREE from 'three';
import { touchFirst } from './device.ts';
import { MAX_SPEED, MIN_SPEED } from './flight.ts';
import { projectLonLat } from './geo.ts';
import { LANGUAGE_PARAM, language, languages, setLanguage, t } from './i18n.ts';

interface Area {
  id: string;
  x: number;
  z: number;
}

function area(id: string, lon: number, lat: number): Area {
  const [east, north] = projectLonLat(lon, lat);
  return { id, x: east, z: -north };
}

const AREAS: Area[] = [
  area('odaiba', 139.775, 35.627),
  area('rainbow', 139.7633, 35.6365),
  area('tokyotower', 139.7454, 35.6586),
  area('roppongi', 139.7292, 35.6605),
  area('shibuya', 139.7005, 35.6595),
  area('harajuku', 139.7005, 35.6715),
  area('shinjuku', 139.695, 35.6896),
  area('akasaka', 139.7287, 35.6803),
  area('diet', 139.745, 35.676),
  area('kokyo', 139.7528, 35.6852),
  area('tokyostation', 139.7635, 35.682),
  area('akihabara', 139.773, 35.6984),
  area('ueno', 139.7745, 35.7125),
  area('asakusa', 139.7967, 35.7119),
  area('skytree', 139.8107, 35.7101),
  area('ryogoku', 139.7935, 35.698),
  area('sumida', 139.7885, 35.6905),
  area('nihonbashi', 139.781, 35.6848),
  area('ginza', 139.768, 35.6752),
  area('tsukiji', 139.772, 35.6655),
  area('toyosu', 139.793, 35.65),
];

/** Locale keys under `hint`, in the order they are listed; touch has no keys to press. */
const HINTS = touchFirst ? ['pinch'] : ['look', 'speed', 'pause', 'reset', 'hud'];
/** Every input the menu's controls tab lists, as locale keys under `hint`. */
const CONTROLS = ['look', 'reset', 'speed', 'pause', 'time', 'hud', 'wireframe', 'photos'];
/** Menu tabs, as locale keys under `menu.tabs`; touch has only its one gesture, listed by the speed. */
const TABS = touchFirst ? ['flight', 'about'] : ['flight', 'controls', 'about'];
const REPO_URL = 'https://github.com/libraz/tokyo-nightflight';
/** Speed change per press of the menu's slower and faster buttons. */
const SPEED_STEP = 1.25;
/** Slider resolution; the slider maps onto the speed range logarithmically, like the buttons step it. */
const SPEED_SLIDER_STEPS = 1000;
const MS_TO_KMH = 3.6;

/** Slider position in [0, SPEED_SLIDER_STEPS] for a ground speed in m/s. */
function speedToSlider(speed: number): number {
  return (Math.log(speed / MIN_SPEED) / Math.log(MAX_SPEED / MIN_SPEED)) * SPEED_SLIDER_STEPS;
}

/** Ground speed in m/s for a slider position. */
function sliderToSpeed(position: number): number {
  return MIN_SPEED * (MAX_SPEED / MIN_SPEED) ** (position / SPEED_SLIDER_STEPS);
}

/** What the controls do; the HUD only reflects the state it is told about. */
export interface HudActions {
  /** Runs once, when the start button is pressed. */
  start(): void;
  setDaytime(enabled: boolean): void;
  togglePause(): void;
  setWireframe(enabled: boolean): void;
  setPhotos(enabled: boolean): void;
  /** Multiplies the flight speed. */
  adjustSpeed(factor: number): void;
}

const PAUSE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" class="hud-icon-pause" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="4" y="3" width="2.5" height="10" rx="0.5"/><rect x="9.5" y="3" width="2.5" height="10" rx="0.5"/></svg>`;
const PLAY_ICON = `<svg xmlns="http://www.w3.org/2000/svg" class="hud-icon-play" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5z"/></svg>`;

/** 16px line icons for the menu's links, drawn on one grid with one stroke. */
const LINK_ICONS = {
  building:
    '<path d="M3 14V3.5L9 2v12M9 6h4v8M1.5 14h13"/><path d="M5.5 5.5v0M5.5 8v0M5.5 10.5v0M11 8.5v0M11 11v0"/>',
  road: '<path d="M5 2 3 14M11 2l2 12M8 2.5v2M8 7v2M8 11.5v2"/>',
  layers: '<path d="M8 2 14 5 8 8 2 5Z"/><path d="m2 8 6 3 6-3M2 11l6 3 6-3"/>',
  map: '<path d="M2 4 6 2.5 10 4l4-1.5V12L10 13.5 6 12l-4 1.5Z"/><path d="M6 2.5V12M10 4v9.5"/>',
  terrain: '<path d="M1.5 13.5 6 6l3 4.5 2-3 3.5 6Z"/><circle cx="11.5" cy="3.5" r="1.3"/>',
  document: '<path d="M3.5 1.5h6l3 3v10h-9Z"/><path d="M9.5 1.5v3h3M6 8h4.5M6 10.5h4.5"/>',
} as const;
type LinkIcon = keyof typeof LINK_ICONS;
const EXTERNAL_ICON = '<path d="M5 11 11 5M6.5 5H11v4.5"/>';
/** GitHub's mark, the one brand glyph among the line icons. */
const GITHUB_PATH =
  'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z';

/** Data sources credited in the menu: locale key under `credit`, the page it links to, its icon. */
const CREDITS: [key: string, url: string, icon: LinkIcon][] = [
  ['plateau', 'https://www.mlit.go.jp/plateau/', 'building'],
  ['osm', 'https://www.openstreetmap.org/copyright', 'road'],
  ['openmaptiles', 'https://www.openmaptiles.org/', 'layers'],
  ['openfreemap', 'https://openfreemap.org', 'map'],
  ['gsi', 'https://maps.gsi.go.jp/development/ichiran.html', 'terrain'],
];
/** The licences of the bundled software; listed apart from the data sources. */
const NOTICES: [key: string, url: string, icon: LinkIcon] = [
  'notices',
  `${import.meta.env.BASE_URL}THIRD-PARTY-NOTICES.txt`,
  'document',
];

/** The label names the ground this far ahead of the camera, where the view is centred. */
const LABEL_LEAD = 700;
/** A district is named while it lies within this distance of the lead point. */
const LABEL_RADIUS = 1400;
/** A district this far behind the camera has been passed and is no longer named. */
const LABEL_PASSED = 150;
/** The named district keeps its label this much farther out, so a boundary does not flicker. */
const LABEL_HOLD = 1.3;
const HINT_VISIBLE_MS = 9000;
/** Locale keys under `intro.notes`, in the order they are listed; a phone runs warm and on mobile data. */
const NOTES = touchFirst
  ? ['loadTouch', 'data', 'music', 'flashing', 'fiction']
  : ['load', 'music', 'flashing', 'fiction'];
/** Loading-stage locale key under `loading`, by the percentage it starts at. */
const LOADING_STAGES: [from: number, key: string][] = [
  [0, 'ground'],
  [5, 'city'],
  [95, 'settle'],
];
/** Cockpit callout above each loading stage, by stage key, then the two of the take-off itself. */
const CALLOUTS: Record<string, string> = {
  ground: 'TAXI',
  city: 'TAKEOFF ROLL',
  settle: 'V1',
  rotate: 'ROTATE',
  airborne: 'POSITIVE RATE',
};
/**
 * The cut from the card to the flight, in ms from lift-off. The card dissolves over
 * `.overlay[data-phase="done"]`'s transition (1.2s delay, 2.2s), the letterbox opens once it
 * has gone, and the HUD comes up last.
 */
const CUT_DISSOLVE_END_MS = 3400;
const CUT_BARS_OPEN_MS = 1400;
const CUT_HUD_DELAY_MS = 4000;
const CUT_HUD_FADE_MS = 900;
/** One runway light and the gap after it, in px; the light row scrolls by this much per cycle. */
const RUNWAY_LIGHT_PERIOD = 18;
/** Time for one light period to pass at playback rate 1. */
const RUNWAY_ROLL_MS = 420;
/** Runway light playback rate at the start of loading, at 100%, and during lift-off. */
const ROLL_RATE_START = 0.2;
const ROLL_RATE_FULL = 3;
const ROLL_RATE_LIFTOFF = 5;
/** Time constant of the roll's approach to its target rate, so a jump in progress is no lurch. */
const ROLL_EASE_SECONDS = 1.2;
/** Longest step the easing takes at once, so a stalled frame does not snap to the target. */
const ROLL_EASE_MAX_STEP = 0.1;
/** Lift-off length, and how far ahead of and above its parked spot the plane ends, in px. */
const LIFTOFF_MS = 2000;
const LIFTOFF_RUN = 260;
const LIFTOFF_CLIMB = 70;
/** Fractions of the lift-off where the nose starts up and where the wheels leave the runway. */
const LIFTOFF_ROTATE = 0.12;
const LIFTOFF_UNSTICK = 0.34;
/** Pitch held on the runway after rotation, and the extra taken on in the climb, in degrees. */
const LIFTOFF_PITCH_ROTATE = 11;
const LIFTOFF_PITCH_CLIMB = 9;
const LIFTOFF_STEPS = 32;
/** Side view of an airliner facing right, on a 24×10 box with the wheels on the bottom edge. */
const PLANE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 10" aria-hidden="true" focusable="false">
<path d="M3.2 5.2H19.4C21.5 5.2 23.4 5.8 23.4 6.3C23.4 6.8 21.5 7.4 19.4 7.4H3.4L1 1.4H2.9L6.4 5.2Z"/>
<path d="M9.6 6.9H13.8L10.9 9.1H9.3Z"/>
<rect x="17.2" y="7.4" width="0.7" height="2.6"/>
<rect x="11" y="7.4" width="0.7" height="2.6"/>
</svg>`;
const COPYRIGHT = '© 2026 libraz';
/** Logo: the favicon's crescent moon and Tokyo Tower, without its tile. */
const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7 -7 14 14" aria-hidden="true" focusable="false">
<path class="overlay-mark-moon" d="M 1.765687 -5.734313 A 3 3 0 0 0 0.87868 -0.87868 A 3 3 0 0 0 5.734313 -1.765687 A 3 3 0 0 1 2.37868 -2.37868 A 3 3 0 0 1 1.765687 -5.734313 Z"/>
<path class="overlay-mark-tower" d="M -2.5 -5.5 L -3.5 -5.5 L -3.54386 -5.017544 L -3.987805 -0.134146 L -4 0 L -6 6.5 L -4.590909 6.5 L -4.5 6.5 L -3 2.5 L -1.5 6.5 L -1.409091 6.5 L 0 6.5 L -2 0 L -2.012195 -0.134146 L -2.45614 -5.017544 L -2.5 -5.5 Z"/>
</svg>`;
const MENU_ID = 'hud-menu';
/** Inputs a browser accepts as permission to start audio. */
const MUSIC_GESTURES = ['pointerup', 'keydown'];

function smoothstep(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * The take-off, sampled: steady acceleration away from the parked spot, rotation on the main
 * gear while still rolling, then a climb that steepens into a constant angle just above the pitch.
 */
function liftoffFrames(): Keyframe[] {
  return Array.from({ length: LIFTOFF_STEPS + 1 }, (_, i) => {
    const t = i / LIFTOFF_STEPS;
    const airborne = Math.max(0, (t - LIFTOFF_UNSTICK) / (1 - LIFTOFF_UNSTICK));
    const x = LIFTOFF_RUN * t * t;
    const y = -LIFTOFF_CLIMB * airborne * airborne;
    const pitch =
      LIFTOFF_PITCH_ROTATE * smoothstep(LIFTOFF_ROTATE, LIFTOFF_UNSTICK, t) +
      LIFTOFF_PITCH_CLIMB * smoothstep(LIFTOFF_UNSTICK, 1, t);
    return {
      offset: t,
      transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${(-pitch).toFixed(2)}deg)`,
      opacity: 1 - smoothstep(0.7, 1, t),
    };
  });
}

/** False when the reader has asked for reduced motion. */
function moving(): boolean {
  return matchMedia('(prefers-reduced-motion: no-preference)').matches;
}

function element(tag: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Parses a static SVG constant; the markup never contains outside data. */
function svg(markup: string): Element {
  return new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
}

function link(text: string, href: string): HTMLAnchorElement {
  const node = element('a', '', text) as HTMLAnchorElement;
  node.href = href;
  return node;
}

function lineIcon(paths: string, className: string): Element {
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" class="${className}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${paths}</svg>`,
  );
}

function githubMark(className: string): Element {
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" class="${className}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${GITHUB_PATH}"/></svg>`,
  );
}

/** A link to the repository, opening in a new tab. */
function repoLink(className: string): HTMLAnchorElement {
  const node = link('', REPO_URL);
  node.className = className;
  node.target = '_blank';
  node.rel = 'noopener';
  return node;
}

/** An input and what it does: the key or gesture as a keycap, then the action. */
function inputHint(key: string): HTMLElement {
  const node = element('span', 'hud-menu-input');
  node.append(
    element('kbd', 'hud-kbd', t(`hint.${key}.input`)),
    element('span', '', t(`hint.${key}.action`)),
  );
  return node;
}

/** A menu link opening in a new tab: icon, the source's name over what it provides, and an arrow. */
function sourceLink(key: string, url: string, icon: LinkIcon): HTMLAnchorElement {
  const node = link('', url);
  node.target = '_blank';
  node.rel = 'noopener';
  const text = element('span', 'hud-menu-link-text');
  text.append(
    element('span', 'hud-menu-link-name', t(`credit.${key}.name`)),
    element('span', 'hud-menu-link-role', t(`credit.${key}.role`)),
  );
  node.append(
    lineIcon(LINK_ICONS[icon], 'hud-menu-link-icon'),
    text,
    lineIcon(EXTERNAL_ICON, 'hud-menu-link-external'),
  );
  return node;
}

function list(className: string, items: HTMLElement[]): HTMLElement {
  const node = element('ul', className);
  for (const item of items) {
    const row = element('li', '');
    row.append(item);
    node.append(row);
  }
  return node;
}

/** A labelled on/off switch row with its keyboard shortcut; `onChange` receives the new state. */
function toggleControl(
  checkbox: HTMLInputElement,
  label: HTMLElement,
  shortcut: HTMLElement,
  onChange: (enabled: boolean) => void,
): HTMLElement {
  checkbox.type = 'checkbox';
  checkbox.setAttribute('role', 'switch');
  checkbox.addEventListener('change', () => onChange(checkbox.checked));
  const node = element('label', 'hud-menu-toggle');
  label.className = 'hud-menu-toggle-label';
  node.append(label);
  // Touch has no keyboard to press it on.
  if (!touchFirst) node.append(shortcut);
  node.append(checkbox, element('span', 'hud-menu-switch'));
  return node;
}

/** One instrument row: its label, the live value and a fixed unit. */
function readoutItem(label: HTMLElement, value: HTMLElement, unit: string): HTMLElement {
  const row = element('div', 'hud-readout-item');
  const reading = element('dd', '');
  reading.append(value, element('span', 'hud-readout-unit', unit));
  row.append(label, reading);
  return row;
}

function section(title: string, ...body: HTMLElement[]): HTMLElement {
  const node = element('section', 'hud-menu-section');
  node.append(element('h2', 'hud-menu-heading', title), ...body);
  return node;
}

export class Hud {
  private readonly root = element('div', 'hud');
  private readonly areaName = element('div', 'hud-area-name');
  private readonly areaSub = element('div', 'hud-area-sub');
  private readonly areaBlock = element('div', 'hud-area');
  private readonly readout = element('dl', 'hud-readout');
  private readonly altitudeReadoutLabel = element('dt', '');
  private readonly altitudeValue = element('span', 'hud-readout-value');
  private readonly speedReadoutLabel = element('dt', '');
  private readonly speedValue = element('span', 'hud-readout-value');
  private readonly hints = element('ul', 'hud-hints');
  private readonly overlay = element('div', 'overlay');
  private readonly loadingProgress = element('div', 'overlay-progress');
  private readonly loadingFill = element('span', 'overlay-progress-fill');
  private readonly loadingValue = element('span', 'overlay-progress-value', '0%');
  private readonly loadingCallout = element('span', 'overlay-callout');
  private readonly runwayLights = element('span', 'overlay-runway-lights');
  private readonly plane = element('span', 'overlay-plane');
  /** Cinema bars over the first shot of the flight; drawn only while their opening plays. */
  private readonly letterbox = element('div', 'letterbox');
  /** Scrolls the runway lights; null until loading starts, or under reduced motion. */
  private runwayRoll: Animation | null = null;
  private rollRate = ROLL_RATE_START;
  private rollTarget = ROLL_RATE_START;
  private rollTime = 0;
  /** Eases the light scroll toward its target rate once per frame while it runs. */
  private readonly easeRoll = (now: number): void => {
    if (!this.runwayRoll) return;
    const dt = this.rollTime ? Math.min(ROLL_EASE_MAX_STEP, (now - this.rollTime) / 1000) : 0;
    this.rollTime = now;
    this.rollRate += (this.rollTarget - this.rollRate) * Math.min(1, dt / ROLL_EASE_SECONDS);
    this.runwayRoll.updatePlaybackRate(this.rollRate);
    requestAnimationFrame(this.easeRoll);
  };
  private readonly overlaySub = element('p', 'overlay-sub');
  private readonly overlayTitle = element('h1', 'overlay-title');
  private readonly overlayLead = element('p', 'overlay-lead');
  private readonly startButton = element('button', 'overlay-start') as HTMLButtonElement;
  private readonly startLabel = element('span', '');
  private readonly overlayStatus = element('p', 'overlay-status');
  private readonly notesHeading = element('h2', 'overlay-notes-heading');
  private readonly notesList = element('ul', 'overlay-notes-list');
  private readonly overlayLanguages = element('ul', 'overlay-languages');
  private readonly overlayCredit = element('p', 'overlay-credit');
  private readonly overlaySourceLabel = element('span', 'overlay-source-label');
  private loadingStage = '';
  private number = new Intl.NumberFormat(language(), { maximumFractionDigits: 0 });
  private readonly musicButton = element('button', 'hud-music-button');
  private readonly menuButton = element('button', 'hud-menu-button');
  private readonly pauseButton = element('button', 'hud-pause-button');
  private readonly speedLabel = element('span', 'hud-menu-speed-label');
  private readonly speedSetting = element('output', 'hud-menu-speed-value');
  private readonly speedSlider = document.createElement('input');
  private readonly slowerButton = element('button', 'hud-menu-speed-button', '−');
  private readonly fasterButton = element('button', 'hud-menu-speed-button', '+');
  private readonly speedControl = element('div', 'hud-menu-speed');
  /** Flight speed in m/s, kept while paused so the menu still shows the setting. */
  private flightSpeed = 0;
  private paused = false;
  private readonly menu = element('div', 'hud-menu');
  private readonly menuTabs: HTMLButtonElement[] = [];
  private readonly menuPanels: HTMLElement[] = [];
  /** Index into TABS; kept while the menu is closed, so it reopens where it was left. */
  private menuTab = 0;
  private readonly menuRepo = repoLink('hud-menu-repo');
  private readonly wireframeCheckbox = document.createElement('input');
  private readonly wireframeLabel = element('span', '');
  private readonly wireframeKey = element('kbd', 'hud-kbd');
  private readonly wireframeControl: HTMLElement;
  private readonly photosCheckbox = document.createElement('input');
  private readonly photosLabel = element('span', '');
  private readonly photosKey = element('kbd', 'hud-kbd');
  private readonly photosControl: HTMLElement;
  private readonly daylightCheckbox = document.createElement('input');
  private readonly daylightLabel = element('span', '');
  private readonly daylightKey = element('kbd', 'hud-kbd');
  private readonly daylightControl: HTMLElement;
  private music: HTMLAudioElement | null = null;
  // The music button answers its own press; starting here too would have its click pause again.
  private readonly resumeMusic = (event: Event): void => {
    const onButton = event.target instanceof Node && this.musicButton.contains(event.target);
    if (!onButton) this.playMusic();
  };
  /** The district the label is heading towards; null while none is near. */
  private targetArea: Area | null = null;
  private shownArea: Area | null = null;
  private lastAltitude = Number.NaN;
  private lastSpeed = Number.NaN;
  /** Below any real value, so the first report always draws. */
  private loadingPercent = -1;
  /** Swapped in once the fade-out ends; undefined when nothing is waiting. */
  private pendingArea: Area | null | undefined;

  constructor(parent: HTMLElement, actions: HudActions) {
    this.areaBlock.append(this.areaSub, this.areaName);
    // Starts faded out; the first district near the view fades it in.
    this.areaBlock.classList.add('is-changing');
    this.readout.append(
      readoutItem(this.altitudeReadoutLabel, this.altitudeValue, 'm'),
      readoutItem(this.speedReadoutLabel, this.speedValue, 'km/h'),
    );
    this.musicButton.setAttribute('type', 'button');
    this.musicButton.addEventListener('click', () => this.toggleMusic());
    this.pauseButton.setAttribute('type', 'button');
    this.pauseButton.append(svg(PAUSE_ICON), svg(PLAY_ICON));
    this.pauseButton.addEventListener('click', () => actions.togglePause());
    this.wireframeControl = toggleControl(
      this.wireframeCheckbox,
      this.wireframeLabel,
      this.wireframeKey,
      actions.setWireframe,
    );
    this.photosControl = toggleControl(
      this.photosCheckbox,
      this.photosLabel,
      this.photosKey,
      actions.setPhotos,
    );
    this.daylightControl = toggleControl(
      this.daylightCheckbox,
      this.daylightLabel,
      this.daylightKey,
      actions.setDaytime,
    );
    for (const [button, factor] of [
      [this.slowerButton, 1 / SPEED_STEP],
      [this.fasterButton, SPEED_STEP],
    ] as const) {
      button.setAttribute('type', 'button');
      button.addEventListener('click', () => actions.adjustSpeed(factor));
    }
    this.speedSlider.type = 'range';
    this.speedSlider.className = 'hud-menu-speed-slider';
    this.speedSlider.min = '0';
    this.speedSlider.max = String(SPEED_SLIDER_STEPS);
    this.speedSlider.step = '1';
    this.speedSlider.addEventListener('input', () => {
      if (this.flightSpeed > 0) {
        actions.adjustSpeed(sliderToSpeed(Number(this.speedSlider.value)) / this.flightSpeed);
      }
    });
    const speedHead = element('div', 'hud-menu-speed-head');
    speedHead.append(this.speedLabel, this.speedSetting);
    const speedRow = element('div', 'hud-menu-speed-row');
    speedRow.append(this.slowerButton, this.speedSlider, this.fasterButton);
    this.speedControl.append(speedHead, speedRow);

    const corner = element('div', 'hud-corner');
    this.buildMenu(corner);
    corner.append(this.musicButton, this.pauseButton, this.menuButton, this.menu);
    this.root.append(this.readout, this.areaBlock, this.hints, corner);

    const runway = element('span', 'overlay-runway');
    const loadingTrack = element('span', 'overlay-progress-track');
    const trail = element('span', 'overlay-progress-trail');
    this.plane.append(svg(PLANE_SVG));
    this.loadingProgress.setAttribute('role', 'progressbar');
    this.loadingProgress.setAttribute('aria-valuemin', '0');
    this.loadingProgress.setAttribute('aria-valuemax', '100');
    this.loadingProgress.setAttribute('aria-valuenow', '0');
    this.loadingFill.setAttribute('aria-hidden', 'true');
    this.loadingValue.setAttribute('aria-hidden', 'true');
    runway.setAttribute('aria-hidden', 'true');
    this.loadingCallout.setAttribute('aria-hidden', 'true');
    trail.append(this.loadingFill);
    loadingTrack.append(this.runwayLights, trail);
    runway.append(loadingTrack, this.plane);
    this.loadingProgress.append(runway, this.loadingValue);
    this.buildOverlay(() => actions.start());
    // The controls behind the opening card take no focus until it has gone.
    this.root.inert = true;
    this.translate();
    this.letterbox.append(element('span', ''), element('span', ''));
    parent.append(this.root, this.letterbox, this.overlay);
    this.startButton.focus();

    this.areaBlock.addEventListener('transitionend', () => this.swapArea());
  }

  /** Reflects the daylight state in the menu checkbox. */
  setDay(day: boolean): void {
    this.daylightCheckbox.checked = day;
  }

  /** Shows the pause control as the action it will take next. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseButton.setAttribute('aria-pressed', String(paused));
    this.pauseButton.setAttribute('aria-label', t(paused ? 'pause.resume' : 'pause.pause'));
  }

  /** Reflects the renderer's wireframe state in the menu checkbox. */
  setWireframe(enabled: boolean): void {
    this.wireframeCheckbox.checked = enabled;
  }

  /** Reflects whether photo textures are on in the menu checkbox. */
  setPhotos(enabled: boolean): void {
    this.photosCheckbox.checked = enabled;
  }

  /** The start screen; the action slot holds the start button, then the loading status. */
  private buildOverlay(onStart: () => void): void {
    this.overlay.dataset.phase = 'intro';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-labelledby', 'overlay-title');
    this.overlayTitle.id = 'overlay-title';

    const photo = element('div', 'overlay-photo');
    const mark = element('div', 'overlay-mark');
    mark.append(svg(MARK_SVG));

    const arrow = element('span', 'overlay-start-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    this.startButton.setAttribute('type', 'button');
    this.startButton.append(this.startLabel, arrow);
    this.startButton.addEventListener('click', () => {
      if (this.overlay.dataset.phase !== 'intro') return;
      this.overlay.dataset.phase = 'loading';
      this.startButton.disabled = true;
      this.startRunwayRoll();
      this.setLoadingProgress(0);
      // Inside the press, so no browser holds the music back for want of a gesture.
      this.playMusic();
      // The first frame blocks for a while; it starts only once the loading card has painted.
      requestAnimationFrame(() => requestAnimationFrame(onStart));
    });

    const loading = element('div', 'overlay-loading');
    this.overlayStatus.setAttribute('aria-live', 'polite');
    loading.append(this.loadingCallout, this.overlayStatus, this.loadingProgress);
    const action = element('div', 'overlay-action');
    action.append(this.startButton, loading);

    const source = repoLink('overlay-source');
    source.append(
      githubMark('overlay-source-mark'),
      this.overlaySourceLabel,
      lineIcon(EXTERNAL_ICON, 'overlay-source-external'),
    );

    const body = element('div', 'overlay-body');
    body.append(mark, this.overlaySub, this.overlayTitle, this.overlayLead, action, source);
    const notes = element('section', 'overlay-notes');
    notes.append(this.notesHeading, this.notesList);
    const copyright = element('p', 'overlay-copyright', COPYRIGHT);
    const foot = element('footer', 'overlay-foot');
    foot.append(this.overlayCredit, copyright);

    this.overlay.append(photo, this.overlayLanguages, body, notes, foot);
  }

  /** One link per language; a plain press switches in place and keeps focus in `container`. */
  private languageLinks(container: () => HTMLElement): HTMLAnchorElement[] {
    return languages().map(({ code, name }) => {
      const node = link(name, `?${LANGUAGE_PARAM}=${code}`);
      node.lang = code;
      if (code === language()) node.setAttribute('aria-current', 'true');
      // The link still works when opened in a new tab.
      node.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void this.switchLanguage(code, container);
      });
      return node;
    });
  }

  /** Writes every piece of text in the current language; runs again when it changes. */
  private translate(): void {
    this.number = new Intl.NumberFormat(language(), { maximumFractionDigits: 0 });
    this.hints.replaceChildren(
      ...HINTS.map((key) =>
        element(
          'li',
          '',
          t('hint.format', { input: t(`hint.${key}.input`), action: t(`hint.${key}.action`) }),
        ),
      ),
    );
    this.loadingProgress.setAttribute('aria-label', t('loading.label'));
    this.overlaySub.textContent = t('subtitle');
    this.overlayTitle.textContent = t('title');
    this.overlayLead.textContent = t('intro.lead');
    this.startLabel.textContent = t('intro.start');
    this.notesHeading.textContent = t('intro.notesHeading');
    this.notesList.replaceChildren(
      ...NOTES.map((key) => element('li', '', t(`intro.notes.${key}`))),
    );
    this.overlayLanguages.replaceChildren(
      ...this.languageLinks(() => this.overlayLanguages).map((node) => {
        const row = element('li', '');
        row.append(node);
        return row;
      }),
    );
    this.overlayLanguages.setAttribute('aria-label', t('menu.language'));
    if (this.loadingStage) this.overlayStatus.textContent = t(`loading.${this.loadingStage}`);
    this.overlayCredit.textContent = t('credit.short');
    this.overlaySourceLabel.textContent = t('intro.source');
    this.daylightLabel.textContent = t('hint.time.action');
    this.daylightKey.textContent = t('hint.time.input');
    this.wireframeLabel.textContent = t('hint.wireframe.action');
    this.wireframeKey.textContent = t('hint.wireframe.input');
    this.photosLabel.textContent = t('hint.photos.action');
    this.photosKey.textContent = t('hint.photos.input');
    this.menuRepo.setAttribute('aria-label', t('menu.source.label'));
    this.menuRepo.title = t('menu.source.label');
    this.speedLabel.textContent = t('menu.speed');
    this.speedSlider.setAttribute('aria-label', t('menu.speed'));
    this.altitudeReadoutLabel.textContent = t('stats.altitude');
    this.speedReadoutLabel.textContent = t('stats.speed');
    this.slowerButton.setAttribute('aria-label', t('speed.slower'));
    this.fasterButton.setAttribute('aria-label', t('speed.faster'));
    this.setPaused(this.paused);
    this.menuButton.setAttribute('aria-label', t('menu.label'));
    this.updateMusicButton();
    this.fillMenu();
    if (this.shownArea) this.showArea(this.shownArea);
    // The readout is rewritten on the next frame.
    this.lastAltitude = Number.NaN;
  }

  private createMusic(): HTMLAudioElement {
    const music = new Audio(`${import.meta.env.BASE_URL}audio/midnight-metropolis.m4a`);
    music.loop = true;
    music.preload = 'none';
    music.addEventListener('play', () => this.updateMusicButton());
    music.addEventListener('pause', () => this.updateMusicButton());
    music.addEventListener('error', () => {
      this.music = null;
      this.awaitGesture(false);
      this.updateMusicButton();
    });
    return music;
  }

  /** A browser that refuses to start audio before any input gets it on the next gesture. */
  private playMusic(): void {
    this.music ??= this.createMusic();
    void this.music.play().then(
      () => this.awaitGesture(false),
      () => {
        this.awaitGesture(true);
        this.updateMusicButton();
      },
    );
  }

  private awaitGesture(waiting: boolean): void {
    for (const type of MUSIC_GESTURES) {
      if (waiting) window.addEventListener(type, this.resumeMusic);
      else window.removeEventListener(type, this.resumeMusic);
    }
  }

  private toggleMusic(): void {
    if (this.music && !this.music.paused) {
      this.music.pause();
      this.awaitGesture(false);
    } else {
      this.playMusic();
    }
    this.updateMusicButton();
  }

  private updateMusicButton(): void {
    const playing = this.music !== null && !this.music.paused && !this.music.ended;
    this.musicButton.textContent = t(playing ? 'music.on' : 'music.off');
    this.musicButton.setAttribute('aria-label', t(playing ? 'music.pause' : 'music.play'));
    this.musicButton.setAttribute('aria-pressed', String(playing));
  }

  toggle(): void {
    this.root.classList.toggle('is-hidden');
    this.setMenuOpen(false);
  }

  /**
   * Builds the menu's tabs and panels, and wires the menu button, Escape and outside presses
   * to open and close it. The tab row sits at the bottom, by the button, so it stays under the
   * pointer while the panel above changes height.
   */
  private buildMenu(corner: HTMLElement): void {
    this.menuButton.setAttribute('type', 'button');
    this.menuButton.setAttribute('aria-controls', MENU_ID);
    this.menuButton.append(element('span', 'hud-menu-bar'), element('span', 'hud-menu-bar'));
    this.menu.id = MENU_ID;

    const panels = element('div', 'hud-menu-panels');
    const tablist = element('div', 'hud-menu-tabs');
    tablist.setAttribute('role', 'tablist');
    TABS.forEach((name, index) => {
      const tab = element('button', 'hud-menu-tab') as HTMLButtonElement;
      const panel = element('div', 'hud-menu-panel');
      tab.type = 'button';
      tab.id = `${MENU_ID}-tab-${name}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `${MENU_ID}-panel-${name}`);
      tab.addEventListener('click', () => this.selectTab(index));
      panel.id = `${MENU_ID}-panel-${name}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      this.menuTabs.push(tab);
      this.menuPanels.push(panel);
    });
    tablist.append(...this.menuTabs);
    panels.append(...this.menuPanels);
    tablist.addEventListener('keydown', (event) => {
      const last = TABS.length - 1;
      // Arrows wrap around the row, as in any tab list.
      const targets: Record<string, number> = {
        ArrowRight: (this.menuTab + 1) % TABS.length,
        ArrowLeft: (this.menuTab + last) % TABS.length,
        Home: 0,
        End: last,
      };
      const next = targets[event.key];
      if (next === undefined) return;
      event.preventDefault();
      this.selectTab(next);
      this.menuTabs[next].focus();
    });
    this.menuRepo.append(githubMark('hud-menu-repo-mark'));
    const nav = element('div', 'hud-menu-nav');
    nav.append(tablist, this.menuRepo);
    this.menu.append(panels, nav);
    this.selectTab(this.menuTab);
    this.setMenuOpen(false);

    this.menuButton.addEventListener('click', () => this.setMenuOpen(this.menu.inert));
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || this.menu.inert) return;
      this.setMenuOpen(false);
      this.menuButton.focus();
    });
    window.addEventListener('pointerdown', (event) => {
      if (!corner.contains(event.target as Node)) this.setMenuOpen(false);
    });
  }

  /** Shows one tab's panel; switches at once, as a control used this often should. */
  private selectTab(index: number): void {
    this.menuTab = index;
    this.menuTabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      this.menuPanels[i].hidden = !selected;
    });
  }

  /** Writes each tab's label and its panel's contents in the current language. */
  private fillMenu(): void {
    TABS.forEach((name, i) => {
      this.menuTabs[i].textContent = t(`menu.tabs.${name}`);
      this.menuPanels[i].replaceChildren(...this.menuPanel(name));
    });
  }

  private menuPanel(name: string): HTMLElement[] {
    if (name === 'flight') {
      // The speed control carries its own label, so it needs no heading.
      const speed = element('div', 'hud-menu-section');
      speed.append(this.speedControl);
      if (touchFirst) speed.append(inputHint('pinch'));
      return [
        speed,
        section(
          t('menu.views'),
          list('hud-menu-toggles', [
            this.daylightControl,
            this.wireframeControl,
            this.photosControl,
          ]),
        ),
      ];
    }
    if (name === 'controls') {
      return [list('hud-menu-inputs', CONTROLS.map(inputHint))];
    }
    const card = repoLink('hud-menu-oss');
    const head = element('span', 'hud-menu-oss-head');
    head.append(
      githubMark('hud-menu-oss-mark'),
      element('span', 'hud-menu-oss-repo', t('menu.source.repo')),
      lineIcon(EXTERNAL_ICON, 'hud-menu-oss-external'),
    );
    card.append(head, element('span', 'hud-menu-oss-body', t('menu.source.body')));
    return [
      card,
      section(
        t('menu.language'),
        list(
          'hud-menu-languages',
          this.languageLinks(() => this.menu),
        ),
      ),
      section(
        t('menu.data'),
        list(
          'hud-menu-links',
          CREDITS.map(([key, url, icon]) => sourceLink(key, url, icon)),
        ),
      ),
      section(t('menu.licenses'), list('hud-menu-links', [sourceLink(...NOTICES)])),
    ];
  }

  private async switchLanguage(code: string, container: () => HTMLElement): Promise<void> {
    if (code === language()) return;
    await setLanguage(code);
    this.translate();
    // The pressed link was rebuilt; focus moves to its replacement.
    container().querySelector<HTMLElement>('[aria-current]')?.focus();
  }

  private setMenuOpen(open: boolean): void {
    this.menu.inert = !open;
    this.menu.classList.toggle('is-open', open);
    this.menuButton.setAttribute('aria-expanded', String(open));
    // The menu lists the same controls, so the opening hints give way to it.
    if (open) this.hints.classList.add('is-hidden');
  }

  /** Updates the accessible loading bar and its visible percentage. */
  setLoadingProgress(percent: number): void {
    const value = Math.min(100, Math.max(0, Math.trunc(percent)));
    if (value === this.loadingPercent) return;

    this.loadingPercent = value;
    this.loadingProgress.setAttribute('aria-valuenow', String(value));
    this.loadingFill.style.transform = `scaleX(${value / 100})`;
    this.loadingValue.textContent = `${value}%`;
    // The roll gathers speed toward lift-off and never slows.
    this.rollTarget = Math.max(
      this.rollTarget,
      ROLL_RATE_START + (ROLL_RATE_FULL - ROLL_RATE_START) * (value / 100) ** 1.5,
    );
    const stage = LOADING_STAGES.findLast(([from]) => value >= from)?.[1] ?? '';
    if (stage === this.loadingStage) return;
    this.loadingStage = stage;
    this.overlayStatus.textContent = t(`loading.${stage}`);
    this.setCallout(stage);
  }

  /** Streams the runway lights under a parked plane; transform only, so it keeps running through long frames. */
  private startRunwayRoll(): void {
    if (!moving()) return;
    this.runwayRoll = this.runwayLights.animate(
      [{ transform: 'translateX(0)' }, { transform: `translateX(-${RUNWAY_LIGHT_PERIOD}px)` }],
      { duration: RUNWAY_ROLL_MS, iterations: Number.POSITIVE_INFINITY },
    );
    this.runwayRoll.playbackRate = ROLL_RATE_START;
    requestAnimationFrame(this.easeRoll);
  }

  private setCallout(key: string): void {
    this.loadingCallout.textContent = CALLOUTS[key] ?? '';
    const rise = moving() ? 'translateY(4px)' : 'none';
    this.loadingCallout.animate(
      [
        { opacity: 0, transform: rise },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }

  /** Fades the opening card out once the first buildings are on screen. */
  reveal(): void {
    this.setLoadingProgress(100);
    this.overlay.dataset.phase = 'done';
    this.setCallout('rotate');
    window.setTimeout(() => this.setCallout('airborne'), LIFTOFF_UNSTICK * LIFTOFF_MS);
    this.rollTarget = ROLL_RATE_LIFTOFF;
    if (moving()) {
      this.plane.animate(liftoffFrames(), { duration: LIFTOFF_MS, fill: 'forwards' });
      // Letterboxed until the card has dissolved, then opened out to the full frame.
      for (const bar of this.letterbox.children) {
        bar.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }], {
          duration: CUT_BARS_OPEN_MS,
          delay: CUT_DISSOLVE_END_MS,
          easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
          fill: 'backwards',
        });
      }
    }
    // The readout and controls arrive once the shot has settled.
    this.root.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: CUT_HUD_FADE_MS,
      delay: moving() ? CUT_HUD_DELAY_MS : CUT_DISSOLVE_END_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'backwards',
    });
    // The card is gone once its fade ends; nothing is left to scroll.
    this.overlay.addEventListener('transitionend', (event) => {
      if (event.target !== this.overlay) return;
      this.runwayRoll?.cancel();
      this.runwayRoll = null;
    });
    this.overlay.inert = true;
    this.root.inert = false;
    window.setTimeout(
      () => this.hints.classList.add('is-hidden'),
      CUT_HUD_DELAY_MS + HINT_VISIBLE_MS,
    );
  }

  update(camera: THREE.PerspectiveCamera, speed: number): void {
    const target = this.nearArea(camera);
    if (target !== this.targetArea) {
      this.targetArea = target;
      this.pendingArea = target;
      // Nothing on screen to fade out first.
      if (this.shownArea === null) this.swapArea();
      else this.areaBlock.classList.add('is-changing');
    }
    if (speed !== this.flightSpeed) {
      this.flightSpeed = speed;
      this.showSpeedSetting(speed);
    }
    const altitude = Math.round(camera.position.y / 5) * 5;
    const ground = this.paused ? 0 : speed;
    if (altitude === this.lastAltitude && ground === this.lastSpeed) return;
    this.lastAltitude = altitude;
    this.lastSpeed = ground;
    this.altitudeValue.textContent = this.number.format(altitude);
    this.speedValue.textContent = this.number.format(ground * MS_TO_KMH);
  }

  /** Mirrors the flight speed in the menu's value and slider. */
  private showSpeedSetting(speed: number): void {
    const text = `${this.number.format(speed * MS_TO_KMH)} km/h`;
    this.speedSetting.textContent = text;
    this.speedSlider.value = String(Math.round(speedToSlider(speed)));
    this.speedSlider.setAttribute('aria-valuetext', text);
    const fill = (Number(this.speedSlider.value) / SPEED_SLIDER_STEPS) * 100;
    this.speedSlider.style.setProperty('--fill', `${fill}%`);
  }

  /** The district nearest the lead point that is not yet behind the camera, if any is close. */
  private nearArea(camera: THREE.PerspectiveCamera): Area | null {
    const yaw = camera.rotation.y;
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const x = camera.position.x + forwardX * LABEL_LEAD;
    const z = camera.position.z + forwardZ * LABEL_LEAD;
    let nearest: Area | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const candidate of AREAS) {
      const ahead =
        (candidate.x - camera.position.x) * forwardX + (candidate.z - camera.position.z) * forwardZ;
      if (ahead < -LABEL_PASSED) continue;
      const radius = candidate === this.targetArea ? LABEL_RADIUS * LABEL_HOLD : LABEL_RADIUS;
      const d = Math.hypot(candidate.x - x, candidate.z - z);
      if (d < radius && d < best) {
        best = d;
        nearest = candidate;
      }
    }
    return nearest;
  }

  private swapArea(): void {
    if (this.pendingArea === undefined) return;
    const next = this.pendingArea;
    this.pendingArea = undefined;
    this.shownArea = next;
    // With no district near, the label stays faded out.
    if (!next) return;
    this.showArea(next);
    this.areaBlock.classList.remove('is-changing');
  }

  private showArea(area: Area): void {
    this.shownArea = area;
    this.areaName.textContent = t(`area.${area.id}.name`);
    this.areaSub.textContent = t(`area.${area.id}.sub`);
  }
}
