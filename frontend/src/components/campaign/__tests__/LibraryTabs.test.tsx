// Added for Mistwarden on 2026-12-05.
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import LibraryTabs from '../LibraryTabs';
import { closeLibrary, openLibrary, useTableChrome } from '@/stores/tableChromeStore';

const names = (list: HTMLElement) => within(list).getAllByRole('tab').map((t) => t.textContent);
const chosen = (list: HTMLElement) => within(list).getAllByRole('tab').filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.textContent);

beforeEach(() => useTableChrome.setState({ library: 'tokens', libraryTab: 'tokens' }));

/** The arrow, on the tab that is open (where the focus is). */
const right = () => fireEvent.keyDown(within(screen.getByRole('tablist', { name: 'Library' })).getByRole('tab', { selected: true }), { key: 'ArrowRight' });

describe('the Library tab’s sub-tabs', () => {
  it('give the DM Tokens, Creatures, Spells, Items, Options and Tables, and under Tokens the Manager and the saved tokens', () => {
    render(<LibraryTabs isGM />);
    expect(names(screen.getByRole('tablist', { name: 'Library' }))).toEqual(['Tokens', 'Creatures', 'Spells', 'Items', 'Options', 'Tables']);
    expect(names(screen.getByRole('tablist', { name: 'Tokens' }))).toEqual(['Manager', 'Saved tokens']);

    fireEvent.click(screen.getByRole('tab', { name: 'Saved tokens' }));
    expect(useTableChrome.getState()).toMatchObject({ library: 'templates', libraryTab: 'templates' });
    // It sits under Tokens.
    expect(chosen(screen.getByRole('tablist', { name: 'Library' }))).toEqual(['Tokens']);
    expect(chosen(screen.getByRole('tablist', { name: 'Tokens' }))).toEqual(['Saved tokens']);
  });

  it('draw Tokens and Items with the one icon each that the desktop tiles use (libraryIcons)', () => {
    render(<LibraryTabs isGM />);
    expect(screen.getByRole('tab', { name: 'Tokens' }).querySelector('svg')).toHaveClass('lucide-circle-user-round');
    expect(screen.getByRole('tab', { name: 'Items' }).querySelector('svg')).toHaveClass('lucide-package');
  });

  it('drop the Tokens row on another sub-tab, and move with the arrows', () => {
    render(<LibraryTabs isGM />);
    right();
    expect(useTableChrome.getState().library).toBe('creatures');
    expect(screen.queryByRole('tablist', { name: 'Tokens' })).toBeNull();
    act(() => useTableChrome.setState({ library: 'spells' }));
    right();
    expect(useTableChrome.getState().library).toBe('items');
    right();
    expect(useTableChrome.getState().library).toBe('options');
    right();
    expect(useTableChrome.getState().library).toBe('tables');
    right();
    expect(useTableChrome.getState().library).toBe('tokens');
  });

  it('give a player Spells and Options, read-only, and no Tables and no Tokens row', () => {
    useTableChrome.setState({ library: 'spells' });
    render(<LibraryTabs isGM={false} />);
    expect(names(screen.getByRole('tablist', { name: 'Library' }))).toEqual(['Spells', 'Options']);
    expect(screen.queryByRole('tablist', { name: 'Tokens' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Options' }));
    expect(useTableChrome.getState()).toMatchObject({ library: 'options', libraryTab: 'options' });
  });

  it('keep the focus on the pressed tab as its panel brings a row of its own, and take it nowhere once the Library was closed in between', () => {
    const creatures = () => screen.getByRole('tab', { name: 'Creatures' });
    const first = render(<LibraryTabs isGM />);
    fireEvent.click(creatures());
    first.unmount();
    const second = render(<LibraryTabs isGM />);
    expect(creatures()).toHaveFocus();
    fireEvent.click(screen.getByRole('tab', { name: 'Tokens' }));
    second.unmount();
    act(() => closeLibrary());
    act(() => openLibrary('tokens'));
    render(<LibraryTabs isGM />);
    expect(document.body).toHaveFocus();
  });
});
