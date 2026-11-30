import { describe, expect, it } from 'vitest';
import { detectLocale, translate } from '../src/i18n';

describe('detectLocale', () => {
  it('prefers a valid stored locale', () => {
    expect(detectLocale('it', ['en-US'])).toBe('it');
  });

  it('ignores an invalid stored locale and uses the browser languages', () => {
    expect(detectLocale('fr', ['it-IT', 'en'])).toBe('it');
  });

  it('falls back to English for unsupported languages', () => {
    expect(detectLocale(null, ['de-DE'])).toBe('en');
  });
});

describe('translate', () => {
  it('replaces named parameters', () => {
    expect(translate('en', 'footer.version', { version: '1.2.3' })).toBe('Version 1.2.3');
    expect(translate('it', 'footer.version', { version: '1.2.3' })).toBe('Versione 1.2.3');
  });
});
