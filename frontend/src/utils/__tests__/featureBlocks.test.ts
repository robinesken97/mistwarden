// Added for Mistwarden on 2026-12-12.
/** A sheet's feature building blocks as the sheet and the roll menu use them: pools, rests, granted dice, the extra d20, riders. */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { changeFeaturePool, damageRiderOptions, extraD20Options, grantedDieFields, grantOptions, heldGrantedDice, rerollNotes, sheetPools, withRiders } from '../featureBlocks';
import { takeRest } from '../featureUses';
import { srdFeatureBlocks } from '../rules/fifthEdition';

function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Aldric',
    classes: [{ name: 'Paladin', level: 5 }, { name: 'Rogue', level: 3 }],
    featuresAndTraits: [
      { name: 'Divine Sense', description: '' },
      { name: 'Lay on Hands', description: '', ...srdFeatureBlocks('Lay on Hands') },
      { name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') },
      { name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') },
      { name: 'Lucky', description: '', ...srdFeatureBlocks('Lucky') },
      { name: 'Great Weapon Fighting', description: '', ...srdFeatureBlocks('Great Weapon Fighting') },
      { name: 'Second Chance', description: '', uses: { max: 2, used: 1, recharge: 'long' }, reroll: { type: 'extraD20', on: ['attack'] } },
    ],
    spellcasting: { slots: { 1: { total: 4, expended: 4 }, 2: { total: 2, expended: 0 } } },
    ...over,
  } as FifthEditionCharacterData;
}

describe('pools', () => {
  it('lists each with its maximum on this sheet, what is left and whether the maximum was typed', () => {
    expect(sheetPools(sheet())).toEqual([{ index: 1, name: 'Lay on Hands', max: 25, remaining: 25, used: 0, typed: false, recharge: 'long' }]);
  });

  it('spends any amount, gives some back, takes what is left or the maximum typed by hand', () => {
    let s = changeFeaturePool(sheet(), 1, 'Lay on Hands', { spend: 7 }).sheet;
    expect(sheetPools(s)[0]).toMatchObject({ remaining: 18, used: 7 });
    s = changeFeaturePool(s, 1, 'Lay on Hands', { restore: 2 }).sheet;
    expect(sheetPools(s)[0].remaining).toBe(20);
    s = changeFeaturePool(s, 1, 'Lay on Hands', { remaining: 4 }).sheet;
    expect(sheetPools(s)[0]).toMatchObject({ remaining: 4, used: 21 });
    s = changeFeaturePool(s, 1, 'Lay on Hands', { max: 30 }).sheet;
    expect(sheetPools(s)[0]).toMatchObject({ max: 30, remaining: 9, typed: true });
  });

  it('keeps a spend past what is left, with a warning', () => {
    const over = changeFeaturePool(sheet(), 1, 'Lay on Hands', { spend: 30 });
    expect(over.warning).toBe('Spent 30, but only 25 were left');
    expect(sheetPools(over.sheet)[0]).toMatchObject({ remaining: 0, used: 30 });
  });

  it('refuses a feature no longer there by that name', () => {
    expect(() => changeFeaturePool(sheet(), 2, 'Lay on Hands', { spend: 1 })).toThrow('The features changed meanwhile');
  });

  it('come back whole on their rest, and the rest says so', () => {
    const spent = changeFeaturePool(sheet(), 1, 'Lay on Hands', { spend: 12 }).sheet;
    const short = takeRest(spent, 'short');
    expect(sheetPools(short.sheet)[0].used).toBe(12);
    const long = takeRest(spent, 'long');
    expect(sheetPools(long.sheet)[0].used).toBe(0);
    expect(long.changes).toContain('Pools back: Lay on Hands (12)');
  });

  it('leave a sheet without any as it was through a rest', () => {
    const plain = sheet({ featuresAndTraits: ['Darkvision'] });
    expect(takeRest(plain, 'long').sheet.featuresAndTraits).toEqual(['Darkvision']);
  });
});

describe('granted dice', () => {
  const bard = (used: number, level = 5) => sheet({
    classes: [{ name: 'Bard', level }],
    featuresAndTraits: [{ name: 'Bardic Inspiration', description: '', uses: { max: 3, used, recharge: 'long' }, ...srdFeatureBlocks('Bardic Inspiration') }],
  });

  it('lists the features that grant one, with the die at this level and the uses left', () => {
    expect(grantOptions(bard(1))).toEqual([{ index: 0, name: 'Bardic Inspiration', die: 8, usesLeft: 2 }]);
    expect(grantOptions(bard(0, 15))[0].die).toBe(12);
  });

  it('lists the dice the sheet holds with the index a roll spends each by', () => {
    const held = sheet({ grantedDice: [{ die: 6, from: 'Lia', featureName: 'Bardic Inspiration' }, { die: 8, from: 'Lia', featureName: 'Bardic Inspiration' }] });
    const dice = heldGrantedDice(held);
    expect(dice.map((d) => d.index)).toEqual([0, 1]);
    expect(grantedDieFields('c1', dice[1])).toEqual({ grantedDie: { characterId: 'c1', index: 1, die: 8, from: 'Lia', featureName: 'Bardic Inspiration' } });
  });
});

describe('rerolls and the extra d20', () => {
  it('names the rules the server applies to a roll, by kind', () => {
    expect(rerollNotes(sheet(), 'attack')).toEqual(['Lucky']);
    expect(rerollNotes(sheet(), 'damage', true)).toEqual(['Great Weapon Fighting']);
    expect(rerollNotes(sheet(), 'damage')).toEqual([]);
  });

  it('offers an extra d20 where a feature has a use left for that roll', () => {
    expect(extraD20Options(sheet(), 'attack')).toEqual([{ index: 6, name: 'Second Chance', usesLeft: 1 }]);
    expect(extraD20Options(sheet(), 'save')).toEqual([]);
    const spent = sheet();
    (spent.featuresAndTraits![6] as { uses: { used: number } }).uses.used = 2;
    expect(extraD20Options(spent, 'attack')).toEqual([]);
  });
});

describe('damage riders', () => {
  it('lists each with what it adds: a smite at the lowest slot left, sneak attack by rogue level', () => {
    const [smite, sneak] = damageRiderOptions(sheet());
    expect(smite).toMatchObject({ name: 'Divine Smite', slotLevel: 2, slotLevels: [2], damage: { expression: '+3d8', slotLevel: 2 } });
    expect(sneak).toMatchObject({ name: 'Sneak Attack', slotLevels: [], damage: { expression: '+2d6' }, usedThisTurn: false });
  });

  it('marks a once-a-turn rider used this turn, and adds against a target type', () => {
    const [smite, sneak] = damageRiderOptions(sheet(), { usedThisTurn: ['Sneak Attack'], targetType: 'undead' });
    expect(sneak.usedThisTurn).toBe(true);
    expect(smite.damage).toMatchObject({ expression: '+4d8' });
  });

  it('names Divine Smite\'s damage radiant, on a sheet\'s stored copy from before the SRD block said it too', () => {
    expect(srdFeatureBlocks('Divine Smite')?.rider?.type).toBe('radiant');
    expect(sheet().featuresAndTraits![0]).not.toHaveProperty('rider.type');
    expect(damageRiderOptions(sheet())[0].damage).toMatchObject({ type: 'radiant' });
    expect(damageRiderOptions(sheet())[1].damage).not.toHaveProperty('type');
  });

  it('says why a rider that spends a slot cannot be added with none left', () => {
    const none = sheet({ spellcasting: { slots: { 1: { total: 2, expended: 2 } } } } as Partial<FifthEditionCharacterData>);
    expect(damageRiderOptions(none)[0].damage).toEqual({ problem: 'Divine Smite needs a spell slot, and none is left' });
  });

  it('counts pact slots at their level and spends one of them first', () => {
    const pact = sheet({ spellcasting: { slots: { 1: { total: 4, expended: 4 } }, pactSlots: { total: 2, expended: 0, level: 3 } } } as Partial<FifthEditionCharacterData>);
    const [smite] = damageRiderOptions(pact);
    expect(smite).toMatchObject({ slotLevel: 3, slotLevels: [3], damage: { expression: '+4d8', slotLevel: 3 } });
    if ('problem' in smite.damage) throw new Error('expected damage');
    expect(withRiders(pact, '1d8', 'Longsword Damage', [smite.damage]).sheet.spellcasting?.pactSlots).toEqual({ total: 2, expended: 1, level: 3 });
  });

  it('adds riders to a damage roll, names them, and spends the slot', () => {
    const [smiteOption, sneakOption] = damageRiderOptions(sheet());
    const [smite, sneak] = [smiteOption.damage, sneakOption.damage];
    if ('problem' in smite || 'problem' in sneak) throw new Error('expected damage');
    const out = withRiders(sheet(), '1d8+3', 'Longsword Damage', [sneak, smite]);
    expect(out.expression).toBe('1d8+3+2d6+3d8');
    expect(out.purpose).toBe('Longsword Damage + Sneak Attack + Divine Smite (2nd-level slot)');
    expect(out.sheet.spellcasting?.slots?.[2]).toEqual({ total: 2, expended: 1 });
    expect(() => withRiders(out.sheet, '1d8', 'x', [{ ...smite, slotLevel: 1 }])).toThrow();
  });
});
