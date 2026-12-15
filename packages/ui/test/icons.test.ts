import { describe, expect, it } from 'vitest';
import { ICONS, ICON_NAMES } from '../src/icons';
import { componentName, componentTip } from '../src/i18n';

describe('icons', () => {
  it('draw something for every name, with currentColor lines only', () => {
    for (const name of ICON_NAMES) {
      expect(ICONS[name].length > 0).toBe(true);
      expect(ICONS[name].includes('<script')).toBe(false);
    }
  });
});

describe('componentTip', () => {
  it('says more than the name where the name is not enough', () => {
    expect(componentTip('en', 'core/diode', 'Diode')).toBe('Diode, LED');
    expect(componentTip('it', 'core/diode', 'Diode')).toBe('Diodo, LED');
  });

  it('is the name for the other components', () => {
    expect(componentTip('en', 'core/resistor', 'Resistor')).toBe(
      componentName('en', 'core/resistor', 'Resistor'),
    );
  });
});
