import { parseTheme, type ThemeChoice, type ThemeDefinition } from './theme';

export const THEME_CHOICE_KEY = 'insoundbench.theme';
export const THEME_FILES_KEY = 'insoundbench.themes';

/** The part of `Storage` that is used (a test gives a small object instead). */
export interface TextStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): TextStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The theme chosen the last time (`auto` if none, or if the browser does not keep it). */
export function readThemeChoice(storage: TextStorage | null = browserStorage()): ThemeChoice {
  try {
    const value = storage?.getItem(THEME_CHOICE_KEY);
    return typeof value === 'string' && value !== '' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function storeThemeChoice(
  choice: ThemeChoice,
  storage: TextStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(THEME_CHOICE_KEY, choice);
  } catch {
    // Not saved: the theme is only the one of this visit.
  }
}

/**
 * The themes that were loaded from files in this browser. They are kept as the text of the files
 * and read again with `parseTheme`, so what is stored is checked every time it is used.
 */
export function readCustomThemes(
  storage: TextStorage | null = browserStorage(),
): ThemeDefinition[] {
  try {
    const raw = storage?.getItem(THEME_FILES_KEY);
    if (raw === null || raw === undefined) return [];
    const files: unknown = JSON.parse(raw);
    if (!Array.isArray(files)) return [];
    const themes: ThemeDefinition[] = [];
    for (const file of files) {
      if (typeof file !== 'string') continue;
      const parsed = parseTheme(file);
      if (parsed.ok) themes.push(parsed.theme);
    }
    return themes;
  } catch {
    return [];
  }
}

/** The themes as the text of their files, to store. */
export function storeCustomThemes(
  files: readonly string[],
  storage: TextStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(THEME_FILES_KEY, JSON.stringify(files));
  } catch {
    // Not saved: the themes are only the ones of this visit.
  }
}

/** Adds a theme to the list; one with the same id is replaced. */
export function withTheme(
  list: readonly ThemeDefinition[],
  theme: ThemeDefinition,
): ThemeDefinition[] {
  return [...list.filter((other) => other.id !== theme.id), theme];
}
