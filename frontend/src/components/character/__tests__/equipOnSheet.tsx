// Added for Mistwarden on 2026-12-25.
/** Drives the sheet's Inventory tab for the equipment tests: a row is put in its place from its opened row. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { chooseOption } from '@/test/select';

/** The sheet, on its Inventory tab. */
export function openPlaces(sheet: ReactElement) {
  localStorage.clear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{sheet}</QueryClientProvider>);
  fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
  return view;
}

/** The row's own button; a held item that is attuned stands twice. */
export const rowButton = (item: string, at = 0) => screen.getAllByRole('button', { name: item })[at];
export const rowText = (item: string, at = 0) => rowButton(item, at).closest('[data-row-item], li')!.textContent;
export const placeBox = (item: string) => screen.queryByRole('combobox', { name: `Place of ${item}` });
export function openRow(item: string, at = 0) {
  if (!placeBox(item)) fireEvent.click(rowButton(item, at));
}
/** "Main hand", "Main hand, 2 hands", "Off hand", "Worn", "Also held", "Not held", "Not worn". */
export function put(item: string, spot: string, at = 0) {
  openRow(item, at);
  chooseOption(placeBox(item)!, spot);
}
export const attune = (item: string) => chooseOption(screen.getByRole('combobox', { name: 'Attune an item' }), item);
