/**
 * FilterBar: three segments, each opening a single-choice list; the first row clears the filter,
 * the arrows move along the rows, Escape closes and returns to the segment.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FilterBar, { type FilterField } from '../FilterBar';
import { importedSourceOptions } from '@/utils/libraryRowContent';

const fields = (onChange: (v: string) => void): FilterField[] => [
  { label: 'Kind', value: '', allLabel: 'All kinds', onChange: vi.fn(), choices: [{ value: 'gear', label: 'Gear' }] },
  { label: 'Rarity', value: 'rare', allLabel: 'All rarities', onChange, choices: [{ value: 'rare', label: 'Rare', color: '#4f8fe0' }, { value: 'very rare', label: 'Very rare', color: '#a06ee0' }] },
  { label: 'Source', value: 'changed', allLabel: 'All sources', onChange: vi.fn(), choices: [{ value: 'changed', label: 'Changed here', short: 'Changed' }] },
];

describe('FilterBar', () => {
  it('shows the name of an unset filter, the value (the short form of a long one) of a set one, its name for a screen reader', () => {
    render(<FilterBar fields={fields(vi.fn())} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Kind', 'Rarity: Rare', 'Source: Changed']);
  });

  it("shows an import's tag when closed and its book's title in the list, never cut off", async () => {
    const title = 'The Long Quill Almanac of Made-up Things';
    const choices = importedSourceOptions(['custom:quill'], new Map([['custom:quill', title]]));
    render(<FilterBar fields={[{ label: 'Source', value: 'custom:quill', allLabel: 'All sources', onChange: vi.fn(), choices }]} />);
    const segment = screen.getByRole('button', { name: /^Source/ });
    expect(segment).toHaveTextContent(/^Source: QUILL$/);
    expect(segment.innerHTML).not.toMatch(/truncate|text-ellipsis/);
    await userEvent.click(segment);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent(title);
  });

  it('opens one list, marks the chosen row, takes a choice and closes', async () => {
    const onChange = vi.fn();
    render(<FilterBar fields={fields(onChange)} />);
    await userEvent.click(screen.getByRole('button', { name: /^Rarity/ }));
    const rows = screen.getAllByRole('option');
    expect(rows.map((r) => r.textContent)).toEqual(['All rarities', 'Rare', 'Very rare']);
    expect(rows.map((r) => r.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    await userEvent.click(rows[2]);
    expect(onChange).toHaveBeenCalledWith('very rare');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Rarity/ }));
    await userEvent.click(screen.getByRole('option', { name: 'All rarities' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it("opens the app's one menu, as a Select's: no heading, and Enter takes the row the keys are on", async () => {
    const onChange = vi.fn();
    render(<FilterBar fields={fields(onChange)} />);
    await userEvent.click(screen.getByRole('button', { name: /^Rarity/ }));
    const menu = screen.getByRole('listbox', { name: 'Rarity' });
    expect(menu).toHaveAttribute('data-select-menu');
    expect(menu).not.toHaveTextContent('Pick one');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('very rare');
  });

  it('moves along the rows with the arrows and closes on Escape, back on its segment', async () => {
    render(<FilterBar fields={fields(vi.fn())} />);
    const segment = screen.getByRole('button', { name: /^Rarity/ });
    await userEvent.click(segment);
    expect(screen.getByRole('option', { name: 'Rare' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Very rare' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('option', { name: 'All rarities' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(segment).toHaveFocus();
  });
});
