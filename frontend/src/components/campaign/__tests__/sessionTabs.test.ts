// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { tabOfLibrary, wideTabsFor } from '../sessionTabs';

describe('the tabs each layout shows', () => {
  it('gives the DM all nine in their groups, a player all but Scenes', () => {
    expect(wideTabsFor(true, false, true)).toEqual(['sheet', 'party', 'initiative', 'log', 'notes', 'handouts', 'scenes', 'library', 'session']);
    expect(wideTabsFor(false, false, true)).toEqual(['sheet', 'party', 'initiative', 'log', 'notes', 'handouts', 'library']);
  });

  it("keeps Scenes and Library in ⋯ on the DM's phone, and gives a player's the Library", () => {
    expect(wideTabsFor(true, true, true)).toEqual(['sheet', 'party', 'initiative', 'log', 'notes', 'handouts', 'session']);
    expect(wideTabsFor(false, true, true)).toEqual(['sheet', 'party', 'initiative', 'log', 'notes', 'handouts', 'library']);
  });

  it('has no Sheet for a spectator, nor in a campaign of another system', () => {
    expect(wideTabsFor(false, false, false)[0]).toBe('party');
    expect(wideTabsFor(true, true, false)).not.toContain('sheet');
  });
});

describe('the tab a Library panel belongs to', () => {
  it('is Scenes for its own, Library for the rest, Token Templates included', () => {
    expect(tabOfLibrary('scenes')).toBe('scenes');
    for (const panel of ['tokens', 'creatures', 'templates', 'spells', 'items'] as const) expect(tabOfLibrary(panel)).toBe('library');
    expect(tabOfLibrary(null)).toBeNull();
    // Read from an earlier visit only; no tab is its own.
    expect(tabOfLibrary('documents')).toBeNull();
  });
});
