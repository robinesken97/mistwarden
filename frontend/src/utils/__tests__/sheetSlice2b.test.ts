import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import {
  addEffect, ammoChargesMode, chargeSpendChoice, chargesHint, arcaneRecovery, arcaneRecoveryBudget, chargedUseRoll, chargesLine, concentrationMode, concentrationOnCast, concentrationSaveDc, effectUntil, endEffect,
  recoverSlots, setItemCharges, spendNamedItemCharge, startConcentration, wizardLevel,
} from '../sheetMechanics';
import { takeRest } from '../featureUses';

const wizard = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  class: 'Wizard', level: 9, classes: [{ name: 'Wizard', level: 9 }],
  spellcasting: { slots: { '1': { total: 4, expended: 3 }, '2': { total: 3, expended: 2 }, '3': { total: 3, expended: 1 }, '5': { total: 1, expended: 1 } } },
  featuresAndTraits: ['Spellcasting', { name: 'Arcane Recovery', uses: { max: 1, used: 0, recharge: 'long' } }],
  inventory: [
    { name: 'Wand of Magic Missiles', charges: { max: 7, used: 5, recharge: 'dawn', rechargeRoll: '1d6+1' } },
    { name: 'Rod', charges: { max: 3, used: 0, recharge: 'long' } },
  ],
  ...over,
} as unknown as FifthEditionCharacterData);

const usesOf = (sheet: FifthEditionCharacterData) => {
  const f = (sheet.featuresAndTraits ?? []).find((x) => typeof x !== 'string' && x.name === 'Arcane Recovery');
  return typeof f === 'object' ? f.uses : undefined;
};

describe('item charges', () => {
  it('says them in the row', () => {
    expect(chargesLine({ charges: { max: 7, used: 2, recharge: 'dawn' } })).toBe('5 / 7 charges');
    expect(chargesLine({})).toBeNull();
  });
  it('spends one, and refuses when none are left or the row moved', () => {
    const one = spendNamedItemCharge(wizard(), 0, 'Wand of Magic Missiles');
    expect(one.inventory![0].charges!.used).toBe(6);
    expect(wizard().inventory![0].charges!.used).toBe(5);
    const none = spendNamedItemCharge(one, 0, 'Wand of Magic Missiles');
    expect(none.inventory![0].charges!.used).toBe(7);
    expect(() => spendNamedItemCharge(none, 0, 'Wand of Magic Missiles')).toThrow(/0 charge/);
    expect(() => spendNamedItemCharge(wizard(), 0, 'Another')).toThrow(/changed meanwhile/);
  });
  it('spends several at once for a higher effect: a Wand of Magic Missiles at 3 charges rolls 5d4+5 and takes 3', () => {
    const wand = { useRoll: '3d4+3', useRollPerCharge: '1d4+1' };
    expect(chargedUseRoll(wand, 1)).toBe('3d4+3');
    expect(chargedUseRoll(wand, 2)).toBe('4d4+4');
    expect(chargedUseRoll(wand, 3)).toBe('5d4+5');
    expect(chargedUseRoll({ useRoll: '8d6', useRollPerCharge: '1d6' }, 3)).toBe('10d6');
    expect(chargedUseRoll({ useRoll: '2d4+2' }, 3)).toBe('2d4+2');
    expect(chargedUseRoll({}, 2)).toBeNull();
    const fuller = wizard({ inventory: [{ name: 'Wand of Magic Missiles', charges: { max: 7, used: 2, recharge: 'dawn' } }] } as Partial<FifthEditionCharacterData>);
    expect(spendNamedItemCharge(fuller, 0, 'Wand of Magic Missiles', 3).inventory![0].charges!.used).toBe(5);
    expect(() => spendNamedItemCharge(wizard(), 0, 'Wand of Magic Missiles', 3)).toThrow(/2 charge/);
  });
  it('follows the ammunition and charges rule: auto where the campaign never set it and without a campaign', () => {
    expect(ammoChargesMode({})).toBe('auto');
    expect(ammoChargesMode({ ammoCharges: 'manual' })).toBe('manual');
    expect(ammoChargesMode({ ammoCharges: 'suggest' })).toBe('suggest');
    expect(ammoChargesMode(null)).toBe('auto');
  });
  it('comes back with the rest it recharges on, and a roll-recharge is left to the roll', () => {
    const rod = spendNamedItemCharge(wizard(), 1, 'Rod');
    const long = takeRest(rod, 'long');
    expect(long.sheet.inventory![1].charges!.used).toBe(0);
    expect(long.changes.join(' ')).toContain('Charges back: Rod (1)');
    expect(long.sheet.inventory![0].charges!.used).toBe(5);
    expect(long.changes.join(' ')).toContain('Roll for charges regained: Wand of Magic Missiles (1d6+1)');
    expect(takeRest(rod, 'short').sheet.inventory![1].charges!.used).toBe(1);
  });
});

describe('charges by hand', () => {
  it('sets the spent count both ways within 0 and the maximum', () => {
    const spent = setItemCharges(wizard(), 0, 'Wand of Magic Missiles', 6);
    expect(spent.inventory![0].charges!.used).toBe(6);
    expect(setItemCharges(spent, 0, 'Wand of Magic Missiles', 5).inventory![0].charges!.used).toBe(5);
    expect(setItemCharges(wizard(), 0, 'Wand of Magic Missiles', 99).inventory![0].charges!.used).toBe(7);
    expect(setItemCharges(wizard(), 0, 'Wand of Magic Missiles', -3).inventory![0].charges!.used).toBe(0);
    expect(wizard().inventory![0].charges!.used).toBe(5);
  });
  it('refuses an item without charges, a row that moved, and a fraction', () => {
    expect(() => setItemCharges(wizard({ inventory: [{ name: 'Rope' }] as never }), 0, 'Rope', 1)).toThrow(/no charges/);
    expect(() => setItemCharges(wizard(), 0, 'Another', 1)).toThrow(/changed meanwhile/);
    expect(() => setItemCharges(wizard(), 0, 'Wand of Magic Missiles', 1.5)).toThrow(/whole number/);
  });
});

describe('concentration', () => {
  it('reads the mode, suggest by default', () => {
    expect(concentrationMode(undefined)).toBe('suggest');
    expect(concentrationMode({})).toBe('suggest');
    expect(concentrationMode({ concentration: 'auto' })).toBe('auto');
  });
  const held = { spell: 'Fly' };
  it('auto starts and replaces, suggest asks only when another is held, manual leaves it', () => {
    expect(concentrationOnCast('auto', held, 'Haste')).toBe('start');
    expect(concentrationOnCast('auto', null, 'Haste')).toBe('start');
    expect(concentrationOnCast('suggest', null, 'Haste')).toBe('start');
    expect(concentrationOnCast('suggest', held, 'Haste')).toBe('ask');
    expect(concentrationOnCast('suggest', held, 'Fly')).toBe('start');
    expect(concentrationOnCast('manual', held, 'Haste')).toBe('leave');
    expect(concentrationOnCast('manual', null, 'Haste')).toBe('leave');
  });
  it('replaces the held spell when it starts a second', () => {
    const first = startConcentration(wizard(), { spell: 'Fly' });
    const second = startConcentration(first.sheet, { spell: 'Haste' });
    expect(second.sheet.concentration?.spell).toBe('Haste');
    expect(second.dropped?.spell).toBe('Fly');
  });
  it('sets the save DC to 10 or half the damage', () => {
    expect([1, 9, 20, 21, 22, 45, 100].map(concentrationSaveDc)).toEqual([10, 10, 10, 10, 11, 22, 50]);
  });
});

describe('active effects', () => {
  const effect = { id: 'e1', name: 'Mage Armor', source: 'Mira', until: 'long' as const };
  it('adds and ends by hand', () => {
    const added = addEffect(wizard(), effect);
    // Mage Armor is a known effect: it comes with its base Armor Class.
    expect(added.activeEffects).toEqual([{ ...effect, acBase: 13 }]);
    expect(endEffect(added, 'e1').activeEffects).toEqual([]);
    expect(endEffect(wizard(), 'gone').activeEffects).toEqual([]);
  });
  it('refuses an empty name', () => expect(() => addEffect(wizard(), { ...effect, name: '  ' })).toThrow(/name/));
  it('ends with the rest it lasts until', () => {
    const added = addEffect(addEffect(addEffect(wizard(), effect), { id: 'e2', name: 'Bless', until: 'short' }), { id: 'e3', name: 'Curse', until: 'manual' });
    expect(takeRest(added, 'short').sheet.activeEffects!.map((e) => e.id)).toEqual(['e1', 'e3']);
    expect(takeRest(added, 'long').sheet.activeEffects!.map((e) => e.id)).toEqual(['e3']);
  });
  it('says what it lasts until', () => {
    expect(effectUntil({ until: 'short' })).toBe('until a short rest');
    expect(effectUntil({})).toBe('until ended');
  });
});

describe('Arcane Recovery', () => {
  it('gives half the wizard level, rounded up', () => {
    expect([1, 2, 3, 6, 9, 20].map(arcaneRecoveryBudget)).toEqual([1, 1, 2, 3, 5, 10]);
  });
  it('takes the level from the class levels, not the total', () => {
    expect(wizardLevel({ class: 'Fighter 3 / Wizard 4', level: 7, classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 4 }] })).toBe(4);
    expect(wizardLevel({ class: 'Fighter', level: 7, classes: [{ name: 'Fighter', level: 7 }] })).toBe(0);
    expect(wizardLevel({ class: 'Wizard', level: 5 })).toBe(5);
    expect([wizardLevel({ class: 'Wizard 3 / Fighter 2', level: 5 }), wizardLevel({ class: 'Fighter 3 / Wizard 2', level: 5 })]).toEqual([3, 2]);
  });
  it('is not offered without the feature or a wizard level', () => {
    expect(arcaneRecovery(wizard({ featuresAndTraits: ['Spellcasting'] }))).toBeNull();
    expect(arcaneRecovery(wizard({ class: 'Cleric', classes: [{ name: 'Cleric', level: 9 }] }))).toBeNull();
  });
  it('lists the spent slots up to 5th level', () => {
    expect(arcaneRecovery(wizard())).toEqual({ name: 'Arcane Recovery', budget: 5, used: false, spent: [{ pool: 1, level: 1, expended: 3 }, { pool: 2, level: 2, expended: 2 }, { pool: 3, level: 3, expended: 1 }, { pool: 5, level: 5, expended: 1 }] });
  });
  it('restores slots up to the budget and marks the feature used in one move', () => {
    const after = recoverSlots(wizard(), [3, 2]);
    expect(after.spellcasting!.slots!['3'].expended).toBe(0);
    expect(after.spellcasting!.slots!['2'].expended).toBe(1);
    expect(usesOf(after)).toEqual({ max: 1, used: 1, recharge: 'long' });
    expect(arcaneRecovery(after)!.used).toBe(true);
    expect(() => recoverSlots(after, [1])).toThrow(/used until the next long rest/);
  });
  it('refuses more than the budget, and takes exactly the budget', () => {
    expect(() => recoverSlots(wizard(), [3, 2, 1])).toThrow(/at most 5/);
    expect(() => recoverSlots(wizard(), [1, 1, 1, 3])).toThrow(/at most 5/);
    expect(recoverSlots(wizard(), [1, 1, 3]).spellcasting!.slots!['1'].expended).toBe(1);
  });
  it('refuses a 6th level slot or higher, and slots that are not spent', () => {
    expect(() => recoverSlots(wizard(), [6])).toThrow(/5th level or lower/);
    expect(() => recoverSlots(wizard(), [4])).toThrow(/spent/);
    expect(() => recoverSlots(wizard(), [1, 1, 1, 1])).toThrow(/Only 3 level 1/);
    expect(() => recoverSlots(wizard(), [])).toThrow(/at least one/);
  });
  it('gives a feature without uses one use a long rest', () => {
    const plain = wizard({ featuresAndTraits: ['Arcane Recovery'] });
    const after = recoverSlots(plain, [1]);
    expect(usesOf(after)).toEqual({ max: 1, used: 1, recharge: 'long' });
    expect(arcaneRecovery(takeRest(after, 'long').sheet)!.used).toBe(false);
  });
  it('allows a lone 5th level slot at wizard level 9 and not at 7', () => {
    expect(recoverSlots(wizard(), [5]).spellcasting!.slots!['5'].expended).toBe(0);
    expect(() => recoverSlots(wizard({ level: 7, classes: [{ name: 'Wizard', level: 7 }] }), [5])).toThrow(/at most 4/);
  });
});

describe('the ammunition and charges rule, one choice for Use and the wand die', () => {
  it('spends in auto, asks in suggest, only rolls by hand', () => {
    expect(chargeSpendChoice('auto')).toBe('spend');
    expect(chargeSpendChoice('suggest')).toBe('ask');
    expect(chargeSpendChoice('manual')).toBe('roll');
    expect(chargesHint('manual')).toBe('You count the charges by hand.');
  });
});
