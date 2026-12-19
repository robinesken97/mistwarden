// Added for Mistwarden on 2026-12-18.
import { describe, expect, it } from 'vitest';
import { upcastWords } from '../components/SpellcastingBlock';

const spell = (fields: Record<string, unknown>) => ({ higherLevel: null, projectilesPerSlot: null, damage: null, healing: null, ...fields });

describe('upcastWords (the Upcast line)', () => {
  it('says the parsed dice with their damage type, or healing', () => {
    expect(upcastWords(3, spell({ higherLevel: '1d6', damage: '8d6 fire' }), null)).toBe('+1d6 fire per level above 3rd');
    expect(upcastWords(1, spell({ higherLevel: '1d8', healing: '1d8+mod' }), null)).toBe('+1d8 healing per level above 1st');
    expect(upcastWords(5, spell({ higherLevel: '1d8/2', damage: '5d8 force' }), null)).toBe('+1d8 force per two levels above 5th');
  });
  it('says the darts or the targets per level', () => {
    expect(upcastWords(1, spell({ projectilesPerSlot: 1 }), undefined)).toBe('+1 projectile per level above 1st');
    expect(upcastWords(2, spell({}), 'you can target one additional humanoid for each slot level above 2nd.')).toBe('+1 target per level above 2nd');
  });
  it('keeps the higher-level text whole, says "no extra effect" where there is none, and waits while it is not known', () => {
    expect(upcastWords(4, spell({}), 'The duration doubles.')).toBe('The duration doubles.');
    expect(upcastWords(4, spell({}), null)).toBe('no extra effect');
    expect(upcastWords(4, spell({}), undefined)).toBeNull();
    expect(upcastWords(0, spell({ higherLevel: 'cantrip:1d10' }), null)).toBeNull();
  });
});
