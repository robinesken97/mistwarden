// Added for Mistwarden on 2026-12-05.
import { describe, it, expect, beforeEach } from 'vitest';
import { LIBRARY_KEY, closeLibrary, fitLibraryToRole, libraryTabPanel, openLibrary, storedLibrary, useTableChrome } from '@/stores/tableChromeStore';

const reload = () => useTableChrome.setState(storedLibrary());

beforeEach(() => {
  window.localStorage.clear();
  useTableChrome.setState({ library: null, libraryTab: null });
});

describe('the remembered Library panel', () => {
  it('comes back after a reload, with the Library tab it was on', () => {
    openLibrary('templates');
    useTableChrome.setState({ library: null, libraryTab: null });
    reload();
    expect(useTableChrome.getState()).toMatchObject({ library: 'templates', libraryTab: 'templates' });
    openLibrary('documents');
    reload();
    expect(useTableChrome.getState()).toMatchObject({ library: 'documents', libraryTab: 'templates' });
    closeLibrary();
    reload();
    expect(useTableChrome.getState()).toMatchObject({ library: null, libraryTab: 'templates' });
  });

  it('is none for anything it cannot read or that names no panel', () => {
    for (const saved of ['{', '"tokens"', 'null', '{"library":"maps","libraryTab":"scenes"}', '{"library":42}']) {
      window.localStorage.setItem(LIBRARY_KEY, saved);
      expect(storedLibrary()).toEqual({ library: null, libraryTab: null });
    }
  });

  it("gives a player the Spells for a DM's Creatures on this device, and keeps them for the DM", () => {
    openLibrary('creatures');
    reload();
    fitLibraryToRole(true);
    expect(useTableChrome.getState()).toMatchObject({ library: 'creatures', libraryTab: 'creatures' });
    fitLibraryToRole(false);
    expect(useTableChrome.getState()).toMatchObject({ library: 'spells', libraryTab: 'spells' });
    expect(storedLibrary()).toEqual({ library: 'spells', libraryTab: 'spells' });
  });

  it("gives a player the Spells for a DM's Items, which only the DM has, after a reload", () => {
    openLibrary('items');
    reload();
    expect(useTableChrome.getState()).toMatchObject({ library: 'items', libraryTab: 'items' });
    fitLibraryToRole(false);
    expect(useTableChrome.getState()).toMatchObject({ library: 'spells', libraryTab: 'spells' });
  });

  it("closes a DM's Scenes for a player and keeps a stored Documents, which DesktopTable turns into Handouts", () => {
    openLibrary('tokens');
    openLibrary('scenes');
    fitLibraryToRole(false);
    expect(useTableChrome.getState()).toMatchObject({ library: null, libraryTab: 'spells' });
    openLibrary('documents');
    fitLibraryToRole(false);
    expect(useTableChrome.getState().library).toBe('documents');
  });
});

describe("a player's Options", () => {
  it('stay for a player, on a device a DM used before, while the DM-only panels give way to the Spells', () => {
    openLibrary('options');
    reload();
    fitLibraryToRole(false);
    expect(useTableChrome.getState()).toMatchObject({ library: 'options', libraryTab: 'options' });
    expect(libraryTabPanel(false)).toBe('options');
    openLibrary('spells');
    expect(libraryTabPanel(false)).toBe('spells');
  });
});
