// Added for Mistwarden on 2026-12-05.
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import LibraryTabs from '../LibraryTabs';
import { useTableChrome } from '@/stores/tableChromeStore';

const names = (list: HTMLElement) => within(list).getAllByRole('tab').map((t) => t.textContent);
const chosen = (list: HTMLElement) => within(list).getAllByRole('tab').filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.textContent);

beforeEach(() => useTableChrome.setState({ library: 'tokens', libraryTab: 'tokens' }));

describe('the Library tab’s sub-tabs', () => {
  it('give the GM Tokens, Creatures, Spells and Items, and under Tokens the Manager and Templates', () => {
    render(<LibraryTabs isGM />);
    expect(names(screen.getByRole('tablist', { name: 'Library' }))).toEqual(['Tokens', 'Creatures', 'Spells', 'Items']);
    expect(names(screen.getByRole('tablist', { name: 'Tokens' }))).toEqual(['Manager', 'Templates']);

    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    expect(useTableChrome.getState()).toMatchObject({ library: 'templates', libraryTab: 'templates' });
    // Token Templates sits under Tokens.
    expect(chosen(screen.getByRole('tablist', { name: 'Library' }))).toEqual(['Tokens']);
    expect(chosen(screen.getByRole('tablist', { name: 'Tokens' }))).toEqual(['Templates']);
  });

  it('drop the Tokens row on another sub-tab, and move with the arrows', () => {
    render(<LibraryTabs isGM />);
    fireEvent.keyDown(screen.getByRole('tablist', { name: 'Library' }), { key: 'ArrowRight' });
    expect(useTableChrome.getState().library).toBe('creatures');
    expect(screen.queryByRole('tablist', { name: 'Tokens' })).toBeNull();
    act(() => useTableChrome.setState({ library: 'spells' }));
    fireEvent.keyDown(screen.getByRole('tablist', { name: 'Library' }), { key: 'ArrowRight' });
    expect(useTableChrome.getState().library).toBe('items');
    fireEvent.keyDown(screen.getByRole('tablist', { name: 'Library' }), { key: 'ArrowRight' });
    expect(useTableChrome.getState().library).toBe('tokens');
  });

  it('draw no row for a player, whose Library is the Spells alone', () => {
    useTableChrome.setState({ library: 'spells' });
    render(<LibraryTabs isGM={false} />);
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});
