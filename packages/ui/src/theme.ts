/**
 * Themes: the colors, the radius of the corners and the font of the page, as a list of CSS custom
 * properties. A theme is data (a name and a value for each token), so a new one is a small JSON
 * file and not a change to the code. `docs/themes.md` describes the file.
 *
 * The drawing of the schematic, the panel and the page all read these tokens (`var(--accent)`...).
 * The screens of the instruments keep their own dark colors in every theme.
 */

/** The colors a theme gives (the names are the custom properties without the `--`). */
export const COLOR_TOKENS = [
  'bg', // the page
  'surface', // cards: the side panel, the properties, the instruments
  'surface-2', // buttons and fields
  'border',
  'ink', // text, and the lines of the symbols
  'muted', // secondary text
  'accent',
  'accent-ink', // text on the accent color
  'paper', // the sheet of the schematic
  'grid', // the grid of the sheet
  'error',
  'warning',
  'led', // the light of an LED on the panel
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];

/** The other tokens: a length for the corners, and a font stack. */
export const OTHER_TOKENS = ['radius', 'font'] as const;
export type OtherToken = (typeof OTHER_TOKENS)[number];

export type Token = ColorToken | OtherToken;
export const TOKENS: readonly Token[] = [...COLOR_TOKENS, ...OTHER_TOKENS];

export type Scheme = 'light' | 'dark';

export interface ThemeDefinition {
  id: string;
  name: string;
  /** Whether the controls of the browser (fields, scroll bars) are drawn for a light or dark page. */
  scheme: Scheme;
  tokens: Readonly<Record<Token, string>>;
}

const SYSTEM_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const DARK: ThemeDefinition = {
  id: 'dark',
  name: 'Dark',
  scheme: 'dark',
  tokens: {
    bg: '#0d1117',
    surface: '#151b23',
    'surface-2': '#232c38',
    border: '#2f3a48',
    ink: '#e6edf3',
    muted: '#8b98a9',
    accent: '#4cc9f0',
    'accent-ink': '#06202b',
    paper: '#10151c',
    grid: '#2b3440',
    error: '#ff7b72',
    warning: '#e3b341',
    led: '#ff4d4f',
    radius: '6px',
    font: SYSTEM_FONT,
  },
};

export const LIGHT: ThemeDefinition = {
  id: 'light',
  name: 'Light',
  scheme: 'light',
  tokens: {
    bg: '#eef1f5',
    surface: '#ffffff',
    'surface-2': '#e4e9f0',
    border: '#c5ced9',
    ink: '#1b2430',
    muted: '#5b6778',
    accent: '#0a6fa8',
    'accent-ink': '#ffffff',
    paper: '#ffffff',
    grid: '#d3dae3',
    error: '#c62828',
    warning: '#9a6700',
    led: '#e5383b',
    radius: '6px',
    font: SYSTEM_FONT,
  },
};

export const BLUEPRINT: ThemeDefinition = {
  id: 'blueprint',
  name: 'Blueprint',
  scheme: 'dark',
  tokens: {
    bg: '#071a33',
    surface: '#0b2547',
    'surface-2': '#143a68',
    border: '#2a5a96',
    ink: '#e3f0ff',
    muted: '#8fb4de',
    accent: '#ffd166',
    'accent-ink': '#2b2100',
    paper: '#0a2a52',
    grid: '#1d4a80',
    error: '#ff8a80',
    warning: '#ffd166',
    led: '#ff5c5c',
    radius: '3px',
    font: SYSTEM_FONT,
  },
};

/** The themes that come with the program. */
export const BUILTIN_THEMES: readonly ThemeDefinition[] = [DARK, LIGHT, BLUEPRINT];

/** What the person can choose: `auto` follows the system between Dark and Light. */
export type ThemeChoice = 'auto' | string;

/** A color: a hex value, or a function of numbers (`rgb(…)`, `hsl(…)`, `oklch(…)`). */
const COLOR =
  /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab)\([0-9.,%\s/+-]*(deg)?[0-9.,%\s/+-]*\))$/i;
const LENGTH = /^\d{1,3}(\.\d{1,2})?(px|rem)$/;
const FONT = /^[A-Za-z0-9 ,'"-]{1,200}$/;

/** True if the value is safe and right for the token (so a theme file cannot load anything). */
export function validToken(token: Token, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if ((COLOR_TOKENS as readonly string[]).includes(token)) return COLOR.test(value.trim());
  if (token === 'radius') return LENGTH.test(value.trim());
  return FONT.test(value.trim());
}

export type ThemeParse =
  | { ok: true; theme: ThemeDefinition }
  | {
      ok: false;
      reason: 'not-json' | 'not-a-theme' | 'no-name' | 'bad-scheme' | 'bad-token';
      token?: string;
    };

/** The id of a theme file: the name, in lower case, with only letters, digits and dashes. */
export function themeId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `custom-${slug === '' ? 'theme' : slug}`;
}

/**
 * Reads a theme file: `{ "name": "…", "scheme": "dark" | "light", "tokens": { "accent": "#…" } }`.
 * A token that is missing takes the value of the Dark or Light theme (as `scheme` says), so a
 * theme can be only the few colors that change. An unknown token, or a value that is not valid
 * for it, makes the file be refused.
 */
export function parseTheme(text: string): ThemeParse {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not-json' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, reason: 'not-a-theme' };
  }
  const { name, scheme, tokens } = data as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim() === '' || name.length > 40) {
    return { ok: false, reason: 'no-name' };
  }
  if (scheme !== 'dark' && scheme !== 'light') return { ok: false, reason: 'bad-scheme' };
  if (typeof tokens !== 'object' || tokens === null || Array.isArray(tokens)) {
    return { ok: false, reason: 'not-a-theme' };
  }
  const base = scheme === 'dark' ? DARK : LIGHT;
  const merged: Record<string, string> = { ...base.tokens };
  for (const [token, value] of Object.entries(tokens)) {
    if (!(TOKENS as readonly string[]).includes(token) || !validToken(token as Token, value)) {
      return { ok: false, reason: 'bad-token', token };
    }
    merged[token] = (value as string).trim();
  }
  return {
    ok: true,
    theme: {
      id: themeId(name),
      name: name.trim(),
      scheme,
      tokens: merged as Record<Token, string>,
    },
  };
}

/** The text of a theme file, ready to edit (all the tokens, so it can be used as a template). */
export function themeFile(theme: ThemeDefinition): string {
  return (
    JSON.stringify({ name: theme.name, scheme: theme.scheme, tokens: theme.tokens }, null, 2) + '\n'
  );
}

/** The theme to show: the one chosen, or (auto, or a choice that is not there any more) by the system. */
export function resolveTheme(
  choice: ThemeChoice,
  systemIsDark: boolean,
  custom: readonly ThemeDefinition[] = [],
): ThemeDefinition {
  if (choice !== 'auto') {
    const found = [...BUILTIN_THEMES, ...custom].find((theme) => theme.id === choice);
    if (found !== undefined) return found;
  }
  return systemIsDark ? DARK : LIGHT;
}

/** The style of the root element for a theme: its custom properties and the color scheme. */
export function themeStyle(theme: ThemeDefinition): Record<string, string> {
  const style: Record<string, string> = { 'color-scheme': theme.scheme };
  for (const token of TOKENS) style[`--${token}`] = theme.tokens[token];
  return style;
}

/** Puts a theme on an element (the page root). */
export function applyTheme(root: HTMLElement, theme: ThemeDefinition): void {
  for (const [name, value] of Object.entries(themeStyle(theme))) {
    root.style.setProperty(name, value);
  }
  root.dataset['theme'] = theme.id;
}
