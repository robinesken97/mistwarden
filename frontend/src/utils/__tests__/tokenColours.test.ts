/**
 * The colours the map draws tokens in, and the rule that picks one.
 *
 * The map's colours were hex literals; they are channels now, written once.
 * These hold them to the colours the map has always drawn, since a test that
 * compares the map with the same constants would pass whatever they were.
 */
import { describe, it, expect } from 'vitest';
import { TOKEN_HUES, TOKEN_RING_HUES, HP_HUES, TEMP_HP_FILL, DISPOSITION_OPTIONS, dispositionCue, dispositionWord, hpTier, tokenKind } from '../tokenColours';

const hex = (channels: string) => `#${channels.split(' ').map((c) => Number(c).toString(16).padStart(2, '0')).join('')}`;

describe('the token colours', () => {
  it('are the colours the map draws (friendly a forest green since 1.1.x)', () => {
    expect(Object.fromEntries(Object.entries(TOKEN_HUES).map(([k, v]) => [k, hex(v)]))).toEqual({
      player: '#3b82f6', hostile: '#ef4444', friendly: '#15803d', neutral: '#fbbf24', object: '#78716c',
    });
    expect(Object.fromEntries(Object.entries(HP_HUES).map(([k, v]) => [k, hex(v)]))).toEqual({
      full: '#22c55e', good: '#84cc16', low: '#f59e0b', critical: '#ef4444',
    });
    expect(TEMP_HP_FILL).toBe('rgba(147, 197, 253, 0.75)');
    // The rings of the approved sketches: lighter than the fills above.
    expect(Object.fromEntries(Object.entries(TOKEN_RING_HUES).map(([k, v]) => [k, hex(v)]))).toEqual({
      player: '#77a7fa', hostile: '#f48181', friendly: '#1db555', neutral: '#fbbf24', object: '#a3a19b',
    });
  });

  it('put exactly half in good and a quarter in low', () => {
    expect([1, 0.75, 0.5, 0.49, 0.25, 0.24, 0].map(hpTier)).toEqual(['full', 'full', 'good', 'low', 'low', 'critical', 'critical']);
  });
});

describe('which colour a token is', () => {
  it('is blue for a player, its disposition otherwise, and stone with neither', () => {
    expect(tokenKind('player', 'hostile')).toBe('player');
    expect(tokenKind('npc', 'hostile')).toBe('hostile');
    expect(tokenKind('npc', 'friendly')).toBe('friendly');
    expect(tokenKind('object', 'neutral')).toBe('neutral');
    expect(tokenKind('npc', null)).toBe('object');
    expect(tokenKind('object', undefined)).toBe('object');
  });
});

describe('disposition words and the name plate cue', () => {
  it('shows the rules words, "Indifferent" for the stored neutral', () => {
    expect(DISPOSITION_OPTIONS.map(([, word]) => word)).toEqual(['Friendly', 'Indifferent', 'Hostile']);
    expect(dispositionWord('neutral')).toBe('Indifferent');
    expect(dispositionWord('odd')).toBe('odd');
  });
  it('cues a creature by its disposition and nothing else', () => {
    expect(dispositionCue('npc', 'hostile')).toBe('hostile');
    expect(dispositionCue('npc', 'neutral')).toBe('neutral');
    expect(dispositionCue('npc', null)).toBeNull();
    expect(dispositionCue('player', 'friendly')).toBeNull();
    expect(dispositionCue('object', 'hostile')).toBeNull();
  });
});
