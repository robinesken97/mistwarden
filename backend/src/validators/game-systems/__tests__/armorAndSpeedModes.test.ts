// Added for Mistwarden on 2026-12-12.
/** The fields Armor Class and speed follow the sheet by: kept when valid, refused when not, absent on a sheet without them. */
import { describe, it, expect } from '@jest/globals';
import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate, validateCharacterData } from '../index';
import { armorOf } from '../../../utils/rules/fifthEdition';
import { inventoryRowFrom } from '../../../services/itemGive';
import type { ItemTemplate } from '@prisma/client';

const blank = () => getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const parsed = (extra: Record<string, unknown>) => {
  const result = validateCharacterData(GameSystem.FIFTH_EDITION, { ...blank(), ...extra });
  return result.success ? (result.data as Record<string, unknown>) : null;
};

describe('5E acMode, speedMode, baseSpeed and an item\'s armor', () => {
  it('keeps them, and leaves a sheet without them as it is', () => {
    const armor = { kind: 'heavy', base: 16, bonus: 1, strengthReq: 13 };
    const data = parsed({ acMode: 'computed', speedMode: 'manual', baseSpeed: 30, inventory: [{ name: 'Chain mail', equipped: true, armor }] });
    expect(data).toMatchObject({ acMode: 'computed', speedMode: 'manual', baseSpeed: 30 });
    expect((data?.inventory as Array<Record<string, unknown>>)[0].armor).toEqual(armor);
    const plain = parsed({ acMode: undefined, speedMode: undefined, baseSpeed: undefined });
    expect(plain).not.toBeNull();
    for (const key of ['acMode', 'speedMode', 'baseSpeed']) expect(plain?.[key]).toBeUndefined();
  });

  it.each([
    [{ acMode: 'auto' }],
    [{ speedMode: true }],
    [{ baseSpeed: -5 }],
    [{ baseSpeed: 30.5 }],
    [{ inventory: [{ name: 'Robe', armor: { kind: 'cloth', base: 10 } }] }],
    [{ inventory: [{ name: 'Robe', armor: { kind: 'light' } }] }],
    [{ inventory: [{ name: 'Robe', armor: { kind: 'light', base: 99 } }] }],
  ])('refuses %j', (extra) => {
    expect(parsed(extra)).toBeNull();
  });

  it('reads a library armor row the same way the sheet does (rules/fifthEdition.ts, which the frontend copies)', () => {
    expect(armorOf({ kind: 'armor', subtype: 'Medium Armor', armorClass: '14 + Dex modifier (max 2)', strengthReq: null })).toEqual({ kind: 'medium', base: 14 });
    expect(armorOf({ kind: 'armor', subtype: 'Heavy Armor', armorClass: '18', strengthReq: 15 })).toEqual({ kind: 'heavy', base: 18, strengthReq: 15 });
  });

  it('gives an armor row the library item is given as, and a plain item none', () => {
    const item = (over: Partial<ItemTemplate>) => ({ id: 'a', baseItemId: null, name: 'Chain mail', kind: 'armor', subtype: 'Heavy Armor', armorClass: '16', strengthReq: 13, damage: null, properties: [],
      weightLb: null, costCp: null, requiresAttunement: false, updatedAt: new Date(0), ...over }) as unknown as ItemTemplate;
    expect(inventoryRowFrom(item({}), 1).armor).toEqual({ kind: 'heavy', base: 16, strengthReq: 13 });
    expect(inventoryRowFrom(item({ kind: 'gear', subtype: null, armorClass: null }), 1)).not.toHaveProperty('armor');
  });
});
