import { describe, expect, it } from 'vitest';
import { HELP } from '../src/helpContent';
import { LOCALES } from '../src/i18n';
import { choose, findItem, firstChoosable, lastChoosable, stepChoosable } from '../src/menu';
import type { Menu, MenuItem } from '../src/menu';

const log: string[] = [];
const act = (id: string, disabled = false): MenuItem => ({
  kind: 'action',
  id,
  label: id,
  disabled,
  onselect: () => void log.push(id),
});

const items: MenuItem[] = [
  { kind: 'heading', label: 'Group' },
  act('a'),
  { kind: 'separator' },
  act('b', true),
  { kind: 'submenu', id: 's', label: 'Sub', items: [act('c'), act('d', true)] },
  { kind: 'check', id: 'k', label: 'K', checked: true, onselect: () => void log.push('k') },
];

describe('the menu model', () => {
  it('skips headings, separators and disabled items when moving', () => {
    expect(firstChoosable(items)).toBe(1);
    expect(lastChoosable(items)).toBe(5);
    expect(stepChoosable(items, 1, 1)).toBe(4);
    expect(stepChoosable(items, 4, 1)).toBe(5);
    expect(stepChoosable(items, 5, 1)).toBe(1);
    expect(stepChoosable(items, 1, -1)).toBe(5);
    expect(stepChoosable([act('x', true)], -1, 1)).toBe(-1);
    expect(stepChoosable([], -1, 1)).toBe(-1);
  });

  it('finds an item by id, inside submenus too', () => {
    expect(findItem(items, 'c')?.kind).toBe('action');
    expect(findItem(items, 'nope')).toBe(undefined);
  });

  it('chooses an item unless it is disabled or opens a submenu', () => {
    const menus: Menu[] = [{ id: 'm', label: 'M', items }];
    log.length = 0;
    expect(choose(menus, 'a')).toBe(true);
    expect(choose(menus, 'c')).toBe(true);
    expect(choose(menus, 'k')).toBe(true);
    expect(choose(menus, 'b')).toBe(false);
    expect(choose(menus, 'd')).toBe(false);
    expect(choose(menus, 's')).toBe(false);
    expect(log).toEqual(['a', 'c', 'k']);
  });
});

describe('the help', () => {
  it('has the same pages and steps in every language', () => {
    const shape = (l: (typeof LOCALES)[number]) => ({
      guide: HELP[l].guide.map((p) => p.id),
      tutorials: HELP[l].tutorials.map((p) => [p.id, p.steps?.length ?? 0]),
    });
    for (const l of LOCALES) expect(shape(l)).toEqual(shape('en'));
  });

  it('has a title and text for every page, and steps for every tutorial', () => {
    for (const l of LOCALES) {
      for (const p of [...HELP[l].guide, ...HELP[l].tutorials]) {
        expect(p.title.length).toBeGreaterThan(3);
        expect(p.paragraphs.length).toBeGreaterThan(0);
      }
      for (const p of HELP[l].tutorials) expect(p.steps?.length ?? 0).toBeGreaterThanOrEqual(4);
    }
  });
});
