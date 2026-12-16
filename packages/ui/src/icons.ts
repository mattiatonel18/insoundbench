/**
 * The icons of the toolbar: the inner markup of a 24 × 24 SVG drawn with `currentColor` lines, so
 * they follow the theme. Each button that has one also has a name (as a tooltip and for screen
 * readers), so the icon is never the only way to know what it does.
 */
export const ICON_NAMES = [
  'select',
  'wire',
  'ground',
  'label',
  'rotate',
  'mirror',
  'delete',
  'undo',
  'redo',
  'subcircuit',
  'enter',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export const ICONS: Readonly<Record<IconName, string>> = {
  select: '<path d="M6 3l12 9-5.5 1 3 6-2.5 1.2-3-6L6 18z" fill="currentColor" fill-opacity=".2"/>',
  wire: '<path d="M3 19h6v-14h6v14h6"/><circle cx="3" cy="19" r="1.5"/><circle cx="21" cy="19" r="1.5"/>',
  ground: '<path d="M12 3v9M5 12h14M8 16h8M10.5 20h3"/>',
  label: '<path d="M4 6h11l5 6-5 6H4z"/><circle cx="8" cy="12" r="1.2"/>',
  rotate: '<path d="M19 12a7 7 0 1 1-2.1-5M19 4v4h-4"/>',
  mirror: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7L3 17h6zM15 7l6 10h-6z"/>',
  delete: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/>',
  undo: '<path d="M9 8L4 13l5 5M4 13h10a6 6 0 0 1 0 6"/>',
  subcircuit:
    '<rect x="6" y="5" width="12" height="14" rx="2"/><path d="M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  enter: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 12h8M13 8l4 4-4 4"/>',
  redo: '<path d="M15 8l5 5-5 5M20 13H10a6 6 0 0 0 0 6"/>',
};
