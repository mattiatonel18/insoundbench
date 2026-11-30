export const LOCALES = ['it', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'insoundbench.locale';

const en = {
  'app.title': 'Insoundbench',
  'app.tagline': 'Draw a pedal schematic and play through it in real time, right in your browser.',
  'app.status': 'Work in progress: the editor is not available yet.',
  'language.label': 'Language',
  'footer.version': 'Version {version}',
  'footer.license': 'Free software, GPL-3.0-or-later',
};

export type MessageKey = keyof typeof en;

const it: Record<MessageKey, string> = {
  'app.title': 'Insoundbench',
  'app.tagline':
    'Disegna lo schema di un pedale e suona attraverso di esso in tempo reale, direttamente nel browser.',
  'app.status': "Lavori in corso: l'editor non è ancora disponibile.",
  'language.label': 'Lingua',
  'footer.version': 'Versione {version}',
  'footer.license': 'Software libero, GPL-3.0-or-later',
};

const messages: Record<Locale, Record<MessageKey, string>> = { en, it };

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** Picks the stored locale if valid, otherwise the first supported browser language. */
export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  if (isLocale(stored)) {
    return stored;
  }
  for (const language of languages) {
    const base = language.toLowerCase().split('-')[0];
    if (isLocale(base)) {
      return base;
    }
  }
  return DEFAULT_LOCALE;
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params: Record<string, string> = {},
): string {
  return messages[locale][key].replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

export function readStoredLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be unavailable (private mode, blocked cookies): the choice is just not remembered.
  }
}
