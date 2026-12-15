import { describe, expect, it } from 'vitest';
import {
  BUILTIN_THEMES,
  COLOR_TOKENS,
  DARK,
  LIGHT,
  TOKENS,
  parseTheme,
  resolveTheme,
  themeFile,
  themeId,
  themeStyle,
  validToken,
} from '../src/theme';
import {
  readCustomThemes,
  readThemeChoice,
  storeCustomThemes,
  storeThemeChoice,
  withTheme,
  type TextStorage,
} from '../src/themeStore';

function memory(): TextStorage & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('validToken', () => {
  it('accepts colors, a length and a font', () => {
    expect(validToken('accent', '#4cc9f0')).toBe(true);
    expect(validToken('accent', 'rgb(10, 20, 30)')).toBe(true);
    expect(validToken('accent', 'oklch(70% 0.1 200)')).toBe(true);
    expect(validToken('radius', '8px')).toBe(true);
    expect(validToken('font', "Georgia, 'Times New Roman', serif")).toBe(true);
  });

  it('refuses anything that could load or inject something', () => {
    expect(validToken('accent', 'url(http://example.com/x)')).toBe(false);
    expect(validToken('accent', 'red; background: url(x)')).toBe(false);
    expect(validToken('accent', 'javascript:alert(1)')).toBe(false);
    expect(validToken('radius', '8px; color: red')).toBe(false);
    expect(validToken('font', 'a; b')).toBe(false);
    expect(validToken('font', 'url(x)')).toBe(false);
    expect(validToken('accent', 12)).toBe(false);
  });
});

describe('parseTheme', () => {
  it('fills the missing tokens from the Dark or the Light theme', () => {
    const dark = parseTheme('{"name":"Mine","scheme":"dark","tokens":{"accent":"#ff0000"}}');
    expect(dark.ok).toBe(true);
    if (dark.ok) {
      expect(dark.theme.tokens.accent).toBe('#ff0000');
      expect(dark.theme.tokens.bg).toBe(DARK.tokens.bg);
      expect(dark.theme.id).toBe('custom-mine');
    }
    const light = parseTheme('{"name":"Mine","scheme":"light","tokens":{}}');
    expect(light.ok && light.theme.tokens.bg).toBe(LIGHT.tokens.bg);
  });

  it('says why a file is refused', () => {
    expect(parseTheme('nope')).toEqual({ ok: false, reason: 'not-json' });
    expect(parseTheme('[]')).toEqual({ ok: false, reason: 'not-a-theme' });
    expect(parseTheme('{"scheme":"dark","tokens":{}}')).toEqual({ ok: false, reason: 'no-name' });
    expect(parseTheme('{"name":"A","scheme":"blue","tokens":{}}')).toEqual({
      ok: false,
      reason: 'bad-scheme',
    });
    expect(parseTheme('{"name":"A","scheme":"dark"}')).toEqual({
      ok: false,
      reason: 'not-a-theme',
    });
    expect(parseTheme('{"name":"A","scheme":"dark","tokens":{"accent":"url(x)"}}')).toEqual({
      ok: false,
      reason: 'bad-token',
      token: 'accent',
    });
    expect(parseTheme('{"name":"A","scheme":"dark","tokens":{"nothing":"#fff"}}')).toEqual({
      ok: false,
      reason: 'bad-token',
      token: 'nothing',
    });
  });

  it('reads again the file that themeFile writes', () => {
    for (const theme of BUILTIN_THEMES) {
      const parsed = parseTheme(themeFile(theme));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.theme.tokens).toEqual(theme.tokens);
        expect(parsed.theme.scheme).toBe(theme.scheme);
      }
    }
  });
});

describe('built-in themes', () => {
  it('give every token a valid value', () => {
    for (const theme of BUILTIN_THEMES) {
      for (const token of TOKENS) {
        expect(validToken(token, theme.tokens[token])).toBe(true);
      }
    }
  });

  it('have different ids', () => {
    const ids = BUILTIN_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('themeId', () => {
  it('makes a safe id from the name', () => {
    expect(themeId('My Theme #2!')).toBe('custom-my-theme-2');
    expect(themeId('***')).toBe('custom-theme');
  });
});

describe('resolveTheme', () => {
  it('follows the system for auto, and for a choice that is gone', () => {
    expect(resolveTheme('auto', true)).toBe(DARK);
    expect(resolveTheme('auto', false)).toBe(LIGHT);
    expect(resolveTheme('custom-gone', true)).toBe(DARK);
  });

  it('finds a built-in or a custom theme', () => {
    expect(resolveTheme('light', true).id).toBe('light');
    const parsed = parseTheme('{"name":"Mine","scheme":"dark","tokens":{}}');
    if (!parsed.ok) throw new Error('theme');
    expect(resolveTheme('custom-mine', false, [parsed.theme])).toBe(parsed.theme);
  });
});

describe('themeStyle', () => {
  it('gives the color scheme and one property for every token', () => {
    const style = themeStyle(LIGHT);
    expect(style['color-scheme']).toBe('light');
    for (const token of TOKENS) expect(style[`--${token}`]).toBe(LIGHT.tokens[token]);
    expect(COLOR_TOKENS.length).toBeGreaterThan(5);
  });
});

describe('theme store', () => {
  it('remembers the choice', () => {
    const storage = memory();
    expect(readThemeChoice(storage)).toBe('auto');
    storeThemeChoice('blueprint', storage);
    expect(readThemeChoice(storage)).toBe('blueprint');
  });

  it('works without a storage', () => {
    expect(readThemeChoice(null)).toBe('auto');
    expect(readCustomThemes(null)).toEqual([]);
    storeThemeChoice('light', null);
    storeCustomThemes([], null);
  });

  it('keeps the loaded themes as files and checks them when reading', () => {
    const storage = memory();
    const good = '{"name":"Mine","scheme":"dark","tokens":{"accent":"#ff0000"}}';
    const bad = '{"name":"Bad","scheme":"dark","tokens":{"accent":"url(x)"}}';
    storeCustomThemes([good, bad, 'nope'], storage);
    const themes = readCustomThemes(storage);
    expect(themes.map((theme) => theme.name)).toEqual(['Mine']);
    storage.data['insoundbench.themes'] = 'not json';
    expect(readCustomThemes(storage)).toEqual([]);
  });

  it('replaces a theme with the same id', () => {
    const one = parseTheme('{"name":"Mine","scheme":"dark","tokens":{"accent":"#111111"}}');
    const two = parseTheme('{"name":"Mine","scheme":"dark","tokens":{"accent":"#222222"}}');
    if (!one.ok || !two.ok) throw new Error('theme');
    const list = withTheme(withTheme([], one.theme), two.theme);
    expect(list.length).toBe(1);
    expect(list[0]?.tokens.accent).toBe('#222222');
  });
});
