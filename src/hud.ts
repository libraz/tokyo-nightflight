/**
 * @file On-screen text: the district being overflown, flight readout, key hints,
 * the opening title card, and the menu holding controls, data credits and languages.
 */
import type * as THREE from 'three';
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
  area('hamamatsucho', 139.757, 35.655),
  area('tokyotower', 139.7454, 35.6586),
  area('roppongi', 139.7292, 35.6605),
  area('shibuya', 139.7005, 35.6595),
  area('harajuku', 139.7027, 35.6702),
  area('shinjuku', 139.695, 35.6896),
  area('ichigaya', 139.7355, 35.692),
  area('kokyo', 139.7528, 35.6852),
  area('marunouchi', 139.7645, 35.6812),
  area('ginza', 139.765, 35.6717),
  area('tsukiji', 139.772, 35.6655),
  area('nihonbashi', 139.7745, 35.684),
  area('akihabara', 139.773, 35.6984),
  area('ryogoku', 139.793, 35.696),
  area('asakusa', 139.7967, 35.7119),
  area('skytree', 139.8107, 35.7101),
  area('kinshicho', 139.814, 35.6968),
  area('kiba', 139.806, 35.672),
  area('toyosu', 139.796, 35.655),
];

/** Locale keys under `hint`, in the order they are listed. */
const HINTS = ['look', 'speed', 'pause', 'time', 'reset', 'hud'];

/** Data sources credited in the menu: locale key under `credit`, and the page each links to. */
const CREDITS: [key: string, url: string][] = [
  ['plateau', 'https://www.mlit.go.jp/plateau/'],
  ['osm', 'https://www.openstreetmap.org/copyright'],
  ['openmaptiles', 'https://www.openmaptiles.org/'],
  ['openfreemap', 'https://openfreemap.org'],
  ['gsi', 'https://maps.gsi.go.jp/development/ichiran.html'],
  ['notices', `${import.meta.env.BASE_URL}THIRD-PARTY-NOTICES.txt`],
];

/** The label names the ground this far ahead of the camera, where the view is centred. */
const LABEL_LEAD = 700;
const HINT_VISIBLE_MS = 9000;
const MENU_ID = 'hud-menu';

function element(tag: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function link(text: string, href: string): HTMLAnchorElement {
  const node = element('a', '', text) as HTMLAnchorElement;
  node.href = href;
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

function section(title: string, body: HTMLElement): HTMLElement {
  const node = element('section', 'hud-menu-section');
  node.append(element('h2', 'hud-menu-heading', title), body);
  return node;
}

export class Hud {
  private readonly root = element('div', 'hud');
  private readonly areaName = element('div', 'hud-area-name');
  private readonly areaSub = element('div', 'hud-area-sub');
  private readonly areaBlock = element('div', 'hud-area');
  private readonly stats = element('div', 'hud-stats');
  private readonly hints = element('ul', 'hud-hints');
  private readonly overlay = element('div', 'overlay');
  private readonly loadingProgress = element('div', 'overlay-progress');
  private readonly loadingFill = element('span', 'overlay-progress-fill');
  private readonly loadingValue = element('span', 'overlay-progress-value', '0%');
  private readonly overlaySub = element('div', 'overlay-sub');
  private readonly overlayTitle = element('h1', 'overlay-title');
  private readonly overlayStatus = element('div', 'overlay-status');
  private readonly overlayCredit = element('div', 'overlay-credit');
  private number = new Intl.NumberFormat(language(), { maximumFractionDigits: 0 });
  private readonly modeButton = element('button', 'hud-mode');
  private readonly menuButton = element('button', 'hud-menu-button');
  private readonly menu = element('div', 'hud-menu');
  private currentArea = '';
  private shownArea: Area | null = null;
  private day = false;
  private lastAltitude = Number.NaN;
  private lastSpeed = Number.NaN;
  private loadingPercent = 0;
  private pendingArea: Area | null = null;

  /** `onToggleTime` runs when the day/night control is pressed. */
  constructor(parent: HTMLElement, onToggleTime: () => void) {
    this.areaBlock.append(this.areaSub, this.areaName, this.stats);
    this.modeButton.setAttribute('type', 'button');
    this.modeButton.addEventListener('click', onToggleTime);

    const corner = element('div', 'hud-corner');
    this.buildMenu(corner);
    corner.append(this.modeButton, this.menuButton, this.menu);
    this.root.append(this.areaBlock, this.hints, corner);

    const card = element('div', 'overlay-card');
    const loadingTrack = element('span', 'overlay-progress-track');
    this.loadingProgress.setAttribute('role', 'progressbar');
    this.loadingProgress.setAttribute('aria-valuemin', '0');
    this.loadingProgress.setAttribute('aria-valuemax', '100');
    this.loadingProgress.setAttribute('aria-valuenow', '0');
    this.loadingFill.setAttribute('aria-hidden', 'true');
    this.loadingValue.setAttribute('aria-hidden', 'true');
    loadingTrack.append(this.loadingFill);
    this.loadingProgress.append(loadingTrack, this.loadingValue);
    card.append(this.overlaySub, this.overlayTitle, this.overlayStatus, this.loadingProgress);
    this.overlay.append(card, this.overlayCredit);
    this.translate();
    parent.append(this.root, this.overlay);

    this.areaBlock.addEventListener('transitionend', () => this.swapArea());
  }

  /** Labels the day/night control with the change it will make. */
  setDay(day: boolean): void {
    this.day = day;
    this.modeButton.textContent = t(day ? 'mode.toNight' : 'mode.toDay');
  }

  /** Writes every piece of text in the current language; runs again when it changes. */
  private translate(): void {
    this.number = new Intl.NumberFormat(language(), { maximumFractionDigits: 0 });
    this.hints.replaceChildren(...HINTS.map((key) => element('li', '', t(`hint.${key}`))));
    this.loadingProgress.setAttribute('aria-label', t('loading'));
    this.overlaySub.textContent = t('subtitle');
    this.overlayTitle.textContent = t('title');
    this.overlayStatus.textContent = t('loading');
    this.overlayCredit.textContent = t('credit.short');
    this.menuButton.setAttribute('aria-label', t('menu.label'));
    this.fillMenu();
    this.setDay(this.day);
    if (this.shownArea) this.showArea(this.shownArea);
    // The readout is rewritten on the next frame.
    this.lastAltitude = Number.NaN;
  }

  toggle(): void {
    this.root.classList.toggle('is-hidden');
    this.setMenuOpen(false);
  }

  /** Wires the menu button, Escape and outside presses to open and close the menu. */
  private buildMenu(corner: HTMLElement): void {
    this.menuButton.setAttribute('type', 'button');
    this.menuButton.setAttribute('aria-controls', MENU_ID);
    this.menuButton.append(element('span', 'hud-menu-bar'), element('span', 'hud-menu-bar'));
    this.menu.id = MENU_ID;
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

  private fillMenu(): void {
    const controls = HINTS.map((key) => element('span', '', t(`hint.${key}`)));
    const credits = CREDITS.map(([key, url]) => {
      const node = link(t(`credit.${key}`), url);
      node.target = '_blank';
      node.rel = 'noopener';
      return node;
    });
    const choices = languages().map(({ code, name }) => {
      const node = link(name, `?${LANGUAGE_PARAM}=${code}`);
      node.lang = code;
      if (code === language()) node.setAttribute('aria-current', 'true');
      // The link still works when opened in a new tab; a plain press switches in place.
      node.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void this.switchLanguage(code);
      });
      return node;
    });
    this.menu.replaceChildren(
      section(t('menu.controls'), list('hud-menu-controls', controls)),
      section(t('menu.data'), list('hud-menu-links', credits)),
      section(t('menu.language'), list('hud-menu-languages', choices)),
    );
  }

  private async switchLanguage(code: string): Promise<void> {
    if (code === language()) return;
    await setLanguage(code);
    this.translate();
    // The pressed link was rebuilt; focus moves to its replacement.
    this.menu.querySelector<HTMLElement>('[aria-current]')?.focus();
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
  }

  /** Fades the title card out once the first buildings are on screen. */
  reveal(): void {
    this.setLoadingProgress(100);
    this.overlay.classList.add('is-hidden');
    window.setTimeout(() => this.hints.classList.add('is-hidden'), HINT_VISIBLE_MS);
  }

  update(camera: THREE.PerspectiveCamera, speed: number): void {
    const yaw = camera.rotation.y;
    const x = camera.position.x - Math.sin(yaw) * LABEL_LEAD;
    const z = camera.position.z - Math.cos(yaw) * LABEL_LEAD;
    let nearest = AREAS[0];
    let best = Number.POSITIVE_INFINITY;
    for (const candidate of AREAS) {
      const d = (candidate.x - x) ** 2 + (candidate.z - z) ** 2;
      if (d < best) {
        best = d;
        nearest = candidate;
      }
    }
    if (nearest.id !== this.currentArea) {
      this.currentArea = nearest.id;
      this.pendingArea = nearest;
      if (this.areaName.textContent === '') this.swapArea();
      else this.areaBlock.classList.add('is-changing');
    }
    const altitude = Math.round(camera.position.y / 5) * 5;
    if (altitude === this.lastAltitude && speed === this.lastSpeed) return;
    this.lastAltitude = altitude;
    this.lastSpeed = speed;
    this.stats.textContent = t('stats', {
      altitude: this.number.format(altitude),
      speed: this.number.format(speed * 3.6),
    });
  }

  private swapArea(): void {
    if (!this.pendingArea) return;
    this.showArea(this.pendingArea);
    this.pendingArea = null;
    this.areaBlock.classList.remove('is-changing');
  }

  private showArea(area: Area): void {
    this.shownArea = area;
    this.areaName.textContent = t(`area.${area.id}.name`);
    this.areaSub.textContent = t(`area.${area.id}.sub`);
  }
}
