// Added for Mistwarden on 2026-12-14.
/**
 * SRD 5.1 wands and staffs with charges (utils/rules/effects/chargedItems.ts):
 * what a given row takes (services/itemGive.ts inventoryRowFrom), what the
 * backfill fills on a stored row and that it is idempotent
 * (services/chargedItemsBackfill.ts), and that the sheet's schema keeps it.
 */

import type { ItemTemplate } from '@prisma/client';
import { chargedItemFields, srdChargedItem } from '../../utils/rules/effects/chargedItems';
import { inventoryRowFrom } from '../itemGive';
import { backfillChargedRow, backfillSheetCharges } from '../chargedItemsBackfill';
import { GameSystem } from '../../game-systems';
import { getBlankCharacterTemplate, validateCharacterData } from '../../validators/game-systems';

const item = (name: string) => ({
  id: '0b6a3c3e-2f1d-4a8e-9c4b-5d6e7f8a9b0c', baseItemId: null, name, kind: 'wand', subtype: null, armorClass: null, strengthReq: null, damage: null, properties: [],
  weightLb: 1, costCp: null, requiresAttunement: false, rarity: 'uncommon', bonus: null, updatedAt: new Date(0),
}) as unknown as ItemTemplate;

describe('the SRD charged items', () => {
  it('give a wand its charges and the roll each charge past the first adds', () => {
    expect(srdChargedItem('Wand of Magic Missiles')).toEqual({ charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' });
    expect(srdChargedItem(' wand of fireballs ')).toMatchObject({ useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'fire' });
    expect(srdChargedItem('Wand of Lightning Bolts')).toMatchObject({ useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'lightning' });
    expect(srdChargedItem('Staff of Healing')).toEqual({ charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' }, useRoll: '1d8', useRollPerCharge: '1d8' });
    expect(srdChargedItem('Wand of Web')).toEqual({ charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' } });
    expect(srdChargedItem('Longsword')).toBeUndefined();
  });

  it('fill only what a stored row lacks', () => {
    expect(chargedItemFields({ name: 'Wand of Fireballs' })).toEqual({ charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1', used: 0 }, useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'fire' });
    // Charges spent and set by hand stay.
    expect(chargedItemFields({ name: 'Wand of Fireballs', charges: { max: 5, used: 2, recharge: 'dawn' } })).toEqual({ useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'fire' });
    // A roll of its own keeps it, and takes no per-charge roll meant for another.
    expect(chargedItemFields({ name: 'Wand of Fireballs', charges: { max: 7, used: 0, recharge: 'dawn' }, useRoll: '6d6' })).toEqual({});
    // The table's roll already there: the per-charge roll and the type are added.
    expect(chargedItemFields({ name: 'Wand of Fireballs', charges: { max: 7, used: 0, recharge: 'dawn' }, useRoll: '8d6' })).toEqual({ useRollPerCharge: '1d6', useRollType: 'fire' });
    expect(chargedItemFields({ name: 'Rope' })).toEqual({});
  });
});

describe('a wand given from the Item Library', () => {
  it('comes with its charges and per-charge roll, and a plain item without', () => {
    expect(inventoryRowFrom(item('Wand of Magic Missiles'), 1)).toMatchObject({
      charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force',
    });
    const rope = inventoryRowFrom(item('Rope, hempen (50 feet)'), 1);
    for (const key of ['charges', 'useRoll', 'useRollPerCharge', 'useRollType']) expect(rope).not.toHaveProperty(key);
  });

  it('is a row the 5E sheet schema keeps', () => {
    const row = inventoryRowFrom(item('Staff of Healing'), 1);
    const result = validateCharacterData(GameSystem.FIFTH_EDITION, { ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>), inventory: [row] });
    expect(result.success).toBe(true);
    expect(result.success && (result.data as { inventory: unknown[] }).inventory[0]).toMatchObject({ charges: { max: 10, used: 0 }, useRoll: '1d8', useRollPerCharge: '1d8' });
  });
});

describe('the charges backfill', () => {
  const sheet = () => ({
    name: 'Ilse',
    inventory: [
      { name: 'Wand of Lightning Bolts', quantity: 1, libraryItemId: 'x' },
      { name: 'Wand of Magic Missiles', quantity: 1, charges: { max: 7, used: 4, recharge: 'dawn' } },
      { name: 'Longsword', quantity: 1 },
      'not a row',
    ],
  });

  it('fills the missing fields of the rows it names, and leaves the others as they are', () => {
    const { data, changed } = backfillSheetCharges(sheet());
    expect(changed).toBe(2);
    const rows = (data as { inventory: Array<Record<string, unknown>> }).inventory;
    expect(rows[0]).toMatchObject({ charges: { max: 7, used: 0 }, useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'lightning' });
    expect(rows[1]).toMatchObject({ charges: { max: 7, used: 4 }, useRoll: '3d4+3', useRollPerCharge: '1d4+1' });
    expect(rows[2]).toEqual({ name: 'Longsword', quantity: 1 });
    expect(rows[3]).toBe('not a row');
  });

  it('writes nothing on a second run', () => {
    const once = backfillSheetCharges(sheet()).data;
    const twice = backfillSheetCharges(once);
    expect(twice.changed).toBe(0);
    expect(twice.data).toBe(once);
    const row = { name: 'Wand of Web', charges: { max: 7, used: 0, recharge: 'dawn' } };
    expect(backfillChargedRow(row)).toBe(row);
  });

  it('leaves a sheet without an inventory alone', () => {
    const empty = { name: 'Nobody' };
    expect(backfillSheetCharges(empty)).toEqual({ data: empty, changed: 0 });
    expect(backfillSheetCharges(null)).toEqual({ data: null, changed: 0 });
  });
});
