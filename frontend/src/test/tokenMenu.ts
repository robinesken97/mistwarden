import { fireEvent, within } from '@testing-library/react';

/** The token menu's entries that stand in a submenu, by the row that opens it. */
const SUBMENU_OF: Record<string, string> = {
  'Rotate Left': 'Rotate',
  'Rotate Right': 'Rotate',
  'Hide from Players': 'Players see',
  'Obscure Identity': 'Players see',
  'Hide Name': 'Players see',
  Affliction: 'More',
  'Out of breath': 'More',
  'Sense traps': 'More',
  'Mark as in Lair': 'More',
  Teleport: 'More',
  'Push or pull': 'More',
  'Spirit Realm': 'More',
  Duplicate: 'More',
  'Save as Template': 'More',
};

/**
 * The open token menu's button named `label`, its submenu opened first where
 * it stands in one. Call it outside act(), so the submenu is drawn before the row is looked for.
 */
export function menuRow(label: string): HTMLButtonElement {
  // The popover on the map, or the whole page for the compact sheet: the map has buttons of the same names beside it.
  const menu = () => document.querySelector<HTMLElement>('div.fixed.z-50.rounded-xl') ?? document.body;
  const found = () => within(menu()).queryByText((_, el) => el?.tagName === 'SPAN' && el.textContent === label && !!el.closest('button'))?.closest('button') ?? null;
  let row = found();
  if (!row && SUBMENU_OF[label]) {
    fireEvent.click(menuRow(SUBMENU_OF[label]));
    row = found();
  }
  if (!row) throw new Error(`no menu row ${label}`);
  return row;
}
