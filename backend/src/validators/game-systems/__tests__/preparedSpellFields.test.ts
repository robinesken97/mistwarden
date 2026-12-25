// Added for Mistwarden on 2026-12-12.
/** The prepared-spell maximum and its mode, an always-prepared spell, an item's AC bonus and an effect's base: kept when valid, refused when not, and no refusal for going over. */
import { describe, it, expect } from '@jest/globals';
import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate, validateCharacterData } from '../index';

const blank = () => getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const parsed = (extra: Record<string, unknown>) => {
  const result = validateCharacterData(GameSystem.FIFTH_EDITION, { ...blank(), ...extra });
  return result.success ? (result.data as Record<string, unknown>) : null;
};
const spell = (over: Record<string, unknown> = {}) => ({ level: 1, name: 'Shield', prepared: true, ritual: false, concentration: false, ...over });

describe('5E prepared spells, AC bonus and AC base', () => {
  it('keeps them, and leaves a blank sheet without them', () => {
    const data = parsed({
      preparedMaxMode: 'manual', preparedMax: 7,
      spellcasting: { spells: [spell({ alwaysPrepared: true, class: 'Artisan', ability: 'int' })] },
      inventory: [{ name: 'Ring of Protection', acBonus: 1 }],
      activeEffects: [{ id: 'e1', name: 'Mage Armor', acBase: 13 }],
    });
    expect(data).toMatchObject({ preparedMaxMode: 'manual', preparedMax: 7 });
    expect((data?.spellcasting as { spells: Array<Record<string, unknown>> }).spells[0].alwaysPrepared).toBe(true);
    expect((data?.spellcasting as { spells: Array<Record<string, unknown>> }).spells[0]).toMatchObject({ class: 'Artisan', ability: 'int' });
    expect((data?.inventory as Array<Record<string, unknown>>)[0].acBonus).toBe(1);
    expect((data?.activeEffects as Array<Record<string, unknown>>)[0].acBase).toBe(13);
    const plain = parsed({});
    expect(plain).not.toBeNull();
    for (const key of ['preparedMax', 'preparedMaxMode']) expect(plain).not.toHaveProperty(key);
  });

  it('never refuses a sheet for preparing more than its maximum', () => {
    const spells = Array.from({ length: 30 }, (_, i) => spell({ name: `Spell ${i}` }));
    expect(parsed({ preparedMaxMode: 'computed', preparedMax: 1, spellcasting: { spells } })).not.toBeNull();
  });

  it.each([
    [{ preparedMaxMode: 'auto' }],
    [{ preparedMax: -1 }],
    [{ preparedMax: 2.5 }],
    [{ spellcasting: { spells: [spell({ alwaysPrepared: 'yes' })] } }],
    [{ spellcasting: { spells: [spell({ ability: 'intelligence' })] } }],
    [{ inventory: [{ name: 'Ring', acBonus: 99 }] }],
    [{ activeEffects: [{ id: 'e1', name: 'Mage Armor', acBase: -1 }] }],
  ])('refuses %j', (extra) => {
    expect(parsed(extra)).toBeNull();
  });
});
