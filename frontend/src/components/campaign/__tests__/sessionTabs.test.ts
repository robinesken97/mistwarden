// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { tabOfLibrary, wideTabsFor } from '../sessionTabs';

describe('the tabs each layout shows', () => {
  it('gives the GM all ten in their groups, a player all but Scenes', () => {
    expect(wideTabsFor(true, false)).toEqual(['party', 'initiative', 'dice', 'chat', 'notes', 'gallery', 'scenes', 'library', 'documents', 'session']);
    expect(wideTabsFor(false, false)).toEqual(['party', 'initiative', 'dice', 'chat', 'notes', 'gallery', 'library', 'documents', 'session']);
  });

  it('keeps Scenes, Library and Documents in ⋯ on a phone, for the GM and a player', () => {
    const phone = ['party', 'initiative', 'dice', 'chat', 'notes', 'gallery', 'session'];
    expect(wideTabsFor(true, true)).toEqual(phone);
    expect(wideTabsFor(false, true)).toEqual(phone);
  });
});

describe('the tab a Library panel belongs to', () => {
  it('is Scenes or Documents for their own, Library for the rest, Token Templates included', () => {
    expect(tabOfLibrary('scenes')).toBe('scenes');
    expect(tabOfLibrary('documents')).toBe('documents');
    for (const panel of ['tokens', 'creatures', 'templates', 'spells', 'items'] as const) expect(tabOfLibrary(panel)).toBe('library');
    expect(tabOfLibrary(null)).toBeNull();
  });
});
