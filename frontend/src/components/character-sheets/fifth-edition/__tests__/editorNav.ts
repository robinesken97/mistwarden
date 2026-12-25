// Added for Mistwarden on 2026-12-25.
// How a test gets about the sheet editor: one section is shown at a time, and lists are rows that open one at a time.

import { fireEvent, screen } from '@testing-library/react';

/** Shows a section of the editor. */
export const goTo = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }));

/** Opens the closed row whose button names `name`. */
export const openRow = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name, expanded: false }));

/** Opens the n-th row of the shown list, counted from 1; nothing when it is open. */
export function openNth(n: number) {
  const row = document.querySelectorAll<HTMLElement>('button[aria-expanded]:not([role=combobox])')[n - 1];
  if (row?.getAttribute('aria-expanded') === 'false') fireEvent.click(row);
}
