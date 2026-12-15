import { describe, expect, it } from 'vitest';
import {
  PLAIN,
  SKINS,
  SKIN_VARS,
  readSkin,
  resolveSkin,
  skinStyle,
  storeSkin,
} from '../src/panelSkin';
import { translate } from '../src/i18n';
import type { MessageKey } from '../src/i18n';

describe('panel skins', () => {
  it('give a value to every variable, and have different ids', () => {
    for (const skin of SKINS) {
      for (const name of SKIN_VARS) expect(skin.vars[name].length > 0).toBe(true);
    }
    const ids = SKINS.map((skin) => skin.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('have a name in both languages', () => {
    for (const skin of SKINS) {
      for (const locale of ['en', 'it'] as const) {
        const key = `panel.skin.${skin.id}` as MessageKey;
        expect(translate(locale, key).length > 0).toBe(true);
      }
    }
  });

  it('are found by id, and Plain is the default', () => {
    expect(resolveSkin('stompbox').id).toBe('stompbox');
    expect(resolveSkin('nothing')).toBe(PLAIN);
  });

  it('make a style with one property for each variable', () => {
    const style = skinStyle(SKINS[1] ?? PLAIN);
    expect(style.split(';').length).toBe(SKIN_VARS.length);
    expect(style.includes('--p-box:')).toBe(true);
  });

  it('are remembered, and work without a storage', () => {
    const data: Record<string, string> = {};
    const storage = {
      getItem: (key: string) => data[key] ?? null,
      setItem: (key: string, value: string) => {
        data[key] = value;
      },
    };
    expect(readSkin(storage)).toBe('plain');
    storeSkin('tweed', storage);
    expect(readSkin(storage)).toBe('tweed');
    expect(readSkin(null)).toBe('plain');
    storeSkin('tweed', null);
  });
});
