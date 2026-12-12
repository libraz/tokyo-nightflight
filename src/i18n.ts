/**
 * @file i18next setup. Languages are discovered from `locales/<area>.<lang>.json`,
 * so adding one is a resource file and nothing else. The language is `?lang=` when
 * given, otherwise the first browser preference that has a resource file.
 */
import i18next from 'i18next';

const FALLBACK_LANGUAGE = 'en';
/** Query parameter that overrides the browser's language preference. */
export const LANGUAGE_PARAM = 'lang';

const tables = import.meta.glob<Record<string, unknown>>('./locales/*.json', {
  eager: true,
  import: 'default',
});

const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, table] of Object.entries(tables)) {
  const match = path.match(/\/([^/.]+)\.([^/.]+)\.json$/);
  if (!match) continue;
  const [, namespace, language] = match;
  resources[language] ??= {};
  resources[language][namespace] = table;
}

function preferredLanguage(): string {
  const requested = new URLSearchParams(window.location.search).get(LANGUAGE_PARAM);
  const tags = requested ? [requested, ...navigator.languages] : navigator.languages;
  const match = tags.map((tag) => tag.toLowerCase().split('-')[0]).find((tag) => tag in resources);
  return match ?? FALLBACK_LANGUAGE;
}

await i18next.init({
  lng: preferredLanguage(),
  fallbackLng: FALLBACK_LANGUAGE,
  defaultNS: 'hud',
  resources,
  interpolation: { escapeValue: false },
});

/** The static head is in the fallback language; restates it in the current one. */
function translateHead(): void {
  document.documentElement.lang = i18next.language;
  document.title = i18next.t('meta.title');
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', i18next.t('meta.description'));
}
translateHead();

export const t = i18next.t.bind(i18next);
export const language = (): string => i18next.language;
/** Switches language in place and records the choice in the address, without a reload. */
export async function setLanguage(code: string): Promise<void> {
  await i18next.changeLanguage(code);
  translateHead();
  const url = new URL(window.location.href);
  url.searchParams.set(LANGUAGE_PARAM, code);
  window.history.replaceState(null, '', url);
}
/** Every language with a resource file, named in that language. */
export const languages = (): { code: string; name: string }[] =>
  Object.keys(resources).map((code) => ({ code, name: i18next.getFixedT(code)('languageName') }));
