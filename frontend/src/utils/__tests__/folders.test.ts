// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { folderDepth, folderName, folderOrderAfterMove, matchesSearch, positionAfterMove, shownFolders } from '../folders';

const folders = ['Act I', 'Act I/Arc A', 'Act I/Arc B', 'Act II', 'Act III'];

describe('folders as the panels show them', () => {
  it('name and depth a folder by its path', () => {
    expect(folderName('Act I/Arc B')).toBe('Arc B');
    expect(folderDepth('Act I/Arc B')).toBe(1);
    expect(folderDepth('Act II')).toBe(0);
  });

  it('hide what is inside a folded folder, the folder itself shown', () => {
    expect(shownFolders(folders, new Set(['Act I']))).toEqual(['Act I', 'Act II', 'Act III']);
    expect(shownFolders(folders, new Set())).toEqual(folders);
  });

  it('move a folder among its siblings only, and not past either end', () => {
    expect(folderOrderAfterMove(folders, 'Act II', -1)).toEqual(['Act II', 'Act I/Arc A', 'Act I/Arc B', 'Act I', 'Act III']);
    expect(folderOrderAfterMove(folders, 'Act I/Arc B', -1)).toEqual(['Act I', 'Act I/Arc B', 'Act I/Arc A', 'Act II', 'Act III']);
    expect(folderOrderAfterMove(folders, 'Act I', -1)).toBeNull();
    expect(folderOrderAfterMove(folders, 'Act I/Arc B', 1)).toBeNull();
  });

  it('move an item within its own folder, and not past either end', () => {
    const items = [
      { id: 'a', folder: null }, { id: 'b', folder: 'Act I' }, { id: 'c', folder: null }, { id: 'd', folder: 'Act I' },
    ];
    expect(positionAfterMove(items, items[2], -1)).toBe(0);
    expect(positionAfterMove(items, items[1], 1)).toBe(1);
    expect(positionAfterMove(items, items[1], -1)).toBeNull();
    expect(positionAfterMove(items, items[3], 1)).toBeNull();
  });

  it('match a search by every word, anywhere, ignoring case', () => {
    expect(matchesSearch('The Sunken Crypt', 'crypt sun')).toBe(true);
    expect(matchesSearch('The Sunken Crypt', 'crypts')).toBe(false);
    expect(matchesSearch('Room 10', '  ')).toBe(true);
  });
});
