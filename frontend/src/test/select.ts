import { fireEvent, within } from '@testing-library/react';

/**
 * The app's Select in a test, as userEvent.selectOptions and a native
 * <select> were: the Select is a combobox button over a hidden native select
 * (components/ui/Select.tsx), so a test opens the menu and clicks the row.
 */

/** The hidden native select a Select's combobox stands for: its options, its value. */
export function nativeSelect(combobox: HTMLElement): HTMLSelectElement {
  const select = combobox.nextElementSibling;
  if (!(select instanceof HTMLSelectElement)) throw new Error('not a Select combobox');
  return select;
}

/** The words of the options a Select offers, in order. */
export function optionLabels(combobox: HTMLElement): string[] {
  return Array.from(nativeSelect(combobox).options, (o) => o.text);
}

/** The values of the options a Select offers, in order. */
export function optionValues(combobox: HTMLElement): string[] {
  return Array.from(nativeSelect(combobox).options, (o) => o.value);
}

/**
 * Chooses an option of a Select the way a person does: opens the menu and
 * clicks the row. `option` is matched against each option's value, then its
 * words, as userEvent.selectOptions does.
 */
export function chooseOption(combobox: HTMLElement, option: string | number): void {
  const wanted = String(option);
  const options = Array.from(nativeSelect(combobox).options);
  let index = options.findIndex((o) => o.value === wanted);
  if (index < 0) index = options.findIndex((o) => o.text === wanted);
  if (index < 0) throw new Error(`no option "${wanted}" in ${options.map((o) => `"${o.text}"`).join(', ')}`);
  if (combobox.getAttribute('aria-expanded') !== 'true') fireEvent.click(combobox);
  const listbox = document.getElementById(combobox.getAttribute('aria-controls') ?? '');
  if (!listbox) throw new Error('the menu did not open');
  const row = within(listbox).getAllByRole('option')[index];
  if (row.getAttribute('aria-disabled') === 'true') throw new Error(`option "${wanted}" is disabled`);
  fireEvent.click(row);
}
