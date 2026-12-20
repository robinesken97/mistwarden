// Added for Mistwarden on 2026-12-20.
/**
 * Four preset themes instead of seventeen. Someone on a retired theme keeps a
 * theme of the same kind wherever the old id still turns up: the browser's
 * cached theme, an older server, a tab opened before the update. One table
 * (themes.ts RETIRED_THEMES) says which; an unknown id still paints the default.
 */

import { describe, it, expect } from 'vitest';
import { PRESET_THEMES, RETIRED_THEMES, currentThemeId, getThemeById } from '../../themes';

describe('the retired themes', () => {
  it('are the four the app offers now, mistwarden first', () => {
    expect(PRESET_THEMES.map((theme) => theme.id)).toEqual(['mistwarden', 'cozy-default', 'midnight-court', 'slate-modern']);
  });

  it('each name a theme the app offers, and none is offered itself', () => {
    const offered = new Set(PRESET_THEMES.map((theme) => theme.id));
    for (const [retired, successor] of Object.entries(RETIRED_THEMES)) {
      expect(offered.has(successor)).toBe(true);
      expect(offered.has(retired)).toBe(false);
    }
    expect(Object.keys(RETIRED_THEMES)).toHaveLength(13);
  });

  it.each([
    ['autumn-hearth', 'cozy-default'],
    ['parchment-classic', 'cozy-default'],
    ['ocean-depths', 'slate-modern'],
    ['arcane-storm', 'slate-modern'],
    ['obsidian-night', 'mistwarden'],
    ['shadow-realm', 'mistwarden'],
    ['deep-dungeon', 'midnight-court'],
  ])('paint %s as %s', (retired, successor) => {
    expect(currentThemeId(retired)).toBe(successor);
    expect(getThemeById(retired)?.id).toBe(successor);
  });

  it('leave a current id, custom and an unknown id as they are', () => {
    expect(currentThemeId('midnight-court')).toBe('midnight-court');
    expect(currentThemeId('custom')).toBe('custom');
    expect(currentThemeId('no-such-theme')).toBe('no-such-theme');
    expect(currentThemeId('constructor')).toBe('constructor');
    expect(getThemeById('no-such-theme')).toBeUndefined();
  });

  it('keep light light and dark dark', () => {
    // The successors' schemes, as the table promises: the light retired themes become light ones.
    const scheme = (id: string) => (getThemeById(id)!.category === 'dark' ? 'dark' : 'light');
    expect(scheme('autumn-hearth')).toBe('light');
    expect(scheme('ocean-depths')).toBe('light');
    expect(scheme('obsidian-night')).toBe('dark');
    expect(scheme('deep-dungeon')).toBe('dark');
  });
});
