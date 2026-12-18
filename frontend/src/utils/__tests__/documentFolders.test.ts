import { describe, it, expect } from 'vitest';
import { folderList, shownLoreFolder, storedLoreFolder, underRoot } from '../documentFolders';

describe('documentFolders', () => {
  it('shows a lore note with no folder in Lore, and files an old folder inside Lore', () => {
    expect(shownLoreFolder(null)).toBe('Lore');
    expect(shownLoreFolder('The Harbour Town')).toBe('Lore/The Harbour Town');
    expect(shownLoreFolder('Act I/Arc C')).toBe('Lore/Act I/Arc C');
  });

  it('leaves a folder that already starts with one of the three top-level folders where it says', () => {
    expect(shownLoreFolder('Lore/Places')).toBe('Lore/Places');
    expect(shownLoreFolder('Rules/House')).toBe('Rules/House');
    expect(shownLoreFolder('Handouts')).toBe('Handouts');
  });

  it('stores what a note is moved to the way it was filed before', () => {
    expect(storedLoreFolder('Lore')).toBeNull();
    expect(storedLoreFolder(null)).toBeNull();
    expect(storedLoreFolder('Lore/The Harbour Town')).toBe('The Harbour Town');
    expect(storedLoreFolder('Rules/House')).toBe('Rules/House');
    // Moving there and back is the identity.
    for (const stored of [null, 'Act I', 'Act I/Arc C', 'Handouts/Maps']) {
      expect(storedLoreFolder(shownLoreFolder(stored))).toBe(stored);
    }
  });

  it('puts a typed folder under a top-level one', () => {
    expect(underRoot('Scenes', 'Handouts')).toBe('Handouts/Scenes');
    expect(underRoot(' Rules / Core ', 'Lore')).toBe('Rules/Core');
    expect(underRoot('', 'Lore')).toBe('Lore');
    expect(underRoot(null, 'Handouts')).toBe('Handouts');
  });

  it('lists the three roots first, even empty for the DM, and parents before children', () => {
    expect(folderList([], true)).toEqual(['Lore', 'Handouts', 'Rules']);
    expect(folderList([], false)).toEqual([]);
    expect(folderList(['Rules/Core/Extra', 'Lore/Act 10', 'Lore/Act 2', 'Table rules'], false)).toEqual([
      'Lore', 'Lore/Act 2', 'Lore/Act 10', 'Rules', 'Rules/Core', 'Rules/Core/Extra', 'Table rules',
    ]);
  });

  it('orders siblings by the rank the writer gave them, then by name', () => {
    const rank = new Map([['Lore/B', 0]]);
    expect(folderList(['Lore/A', 'Lore/B'], false, rank)).toEqual(['Lore', 'Lore/B', 'Lore/A']);
  });
});
