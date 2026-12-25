/**
 * The model of the menu bar: what the menus hold. The component that draws them (`MenuBar.svelte`)
 * only shows this and calls `onselect`; what each item does is decided by the owner.
 */

interface ItemBase {
  /** Stable name, for tests and for keeping the open submenu. */
  id: string;
  label: string;
  disabled?: boolean;
}

/** Does something when chosen. `hint` is the shortcut written at the right. */
export interface ActionItem extends ItemBase {
  kind: 'action';
  hint?: string;
  onselect: () => void;
}

/** A choice that is on or off (`radio` draws it as one of several, in a group). */
export interface CheckItem extends ItemBase {
  kind: 'check';
  checked: boolean;
  radio?: boolean;
  onselect: () => void;
}

export interface SubmenuItem extends ItemBase {
  kind: 'submenu';
  items: readonly MenuItem[];
}

export interface SeparatorItem {
  kind: 'separator';
}

/** A line of text that is not a choice, to name a group. */
export interface HeadingItem {
  kind: 'heading';
  label: string;
}

export type MenuItem = ActionItem | CheckItem | SubmenuItem | SeparatorItem | HeadingItem;

export interface Menu {
  id: string;
  label: string;
  items: readonly MenuItem[];
}

/** True for the items that can be chosen (or opened) now. */
export function isChoosable(item: MenuItem): item is ActionItem | CheckItem | SubmenuItem {
  return item.kind !== 'separator' && item.kind !== 'heading' && item.disabled !== true;
}

/**
 * The index of the next item that can be chosen after `from`, going down (`1`) or up (`-1`) and
 * wrapping round; `from` of `-1` starts from the edge. `-1` if nothing can be chosen.
 */
export function stepChoosable(items: readonly MenuItem[], from: number, direction: 1 | -1): number {
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + direction * k) % n) + n) % n;
    if (isChoosable(items[i]!)) return i;
  }
  return -1;
}

/** Index of the first choosable item, or -1. */
export function firstChoosable(items: readonly MenuItem[]): number {
  return stepChoosable(items, -1, 1);
}

/** Index of the last choosable item, or -1. */
export function lastChoosable(items: readonly MenuItem[]): number {
  return stepChoosable(items, items.length, -1);
}

/** Finds an item by id in a menu, looking into submenus. */
export function findItem(items: readonly MenuItem[], id: string): MenuItem | undefined {
  for (const item of items) {
    if ('id' in item && item.id === id) return item;
    if (item.kind === 'submenu') {
      const inside = findItem(item.items, id);
      if (inside !== undefined) return inside;
    }
  }
  return undefined;
}

/** Chooses the item with this id, if it can be chosen: for tests and for shortcuts. */
export function choose(menus: readonly Menu[], id: string): boolean {
  for (const menu of menus) {
    const item = findItem(menu.items, id);
    if (item !== undefined && isChoosable(item) && item.kind !== 'submenu') {
      item.onselect();
      return true;
    }
  }
  return false;
}
