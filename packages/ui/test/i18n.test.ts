import { describe, expect, it } from 'vitest';
import {
  choiceLabel,
  componentName,
  detectLocale,
  issueText,
  paramLabel,
  translate,
} from '../src/i18n';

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

describe('editor texts', () => {
  it('translates the checks with their details', () => {
    const issue = { code: 'pin-unconnected', component: 'R1', pin: 'a' };
    expect(issueText('en', issue)).toBe('Pin R1.a is not connected.');
    expect(issueText('it', issue)).toBe('Il pin R1.a non è collegato.');
    expect(issueText('en', { code: 'something-new' })).toBe('something-new');
  });

  it('names component types, with a fallback for unknown ones', () => {
    expect(componentName('it', 'core/resistor', 'Resistor')).toBe('Resistenza');
    expect(componentName('en', 'core/opamp', 'x')).toBe('Op-amp');
    expect(componentName('it', 'plugin/other', 'Other part')).toBe('Other part');
  });

  it('names parameters and their choices', () => {
    expect(paramLabel('it', 'resistance', 'Resistance')).toBe('Resistenza');
    expect(paramLabel('en', 'zzz', 'Fallback')).toBe('Fallback');
    expect(choiceLabel('it', 'silicon')).toBe('Silicio');
    expect(choiceLabel('en', 'mystery')).toBe('mystery');
  });
});
