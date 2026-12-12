/** Foretold rolls: the sheet's pure side, the long rest that refills them, and the feature count surviving every other change to the features. */
import { describe, it, expect } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { foretoldFeature, foretoldFromRoll, foretoldRolls, parseForetoldInput, spendForetold, withForetoldD20, withForetoldRolls } from '../foretold';
import { readFeatureEntries, readFeatureEntriesForEditing, collectSheetFeatures, FORETOLD_MAX } from '../featureEntries';
import { setFeatureUsed, takeRest } from '../featureUses';

const base = { characterName: 'Liora', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2 } as FifthEditionCharacterData;
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  ...base,
  featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 }, uses: { max: 1, used: 1, recharge: 'long' } }],
  foretoldRolls: [3],
  ...over,
});

describe('the feature\'s count', () => {
  it('is read as stored, within 1 to the most, and is no feature without it', () => {
    expect(foretoldFeature(sheet())).toEqual({ name: 'Foreseer', count: 2 });
    for (const count of [0, FORETOLD_MAX + 1, 1.5, '2', null]) {
      expect(readFeatureEntries([{ name: 'X', foretold: { count } }])[0].foretold).toBeUndefined();
    }
    expect(foretoldFeature({ featuresAndTraits: ['Darkvision'] })).toBeUndefined();
  });

  it('survives reading for the editor, a use ticked and a merge with the template features', () => {
    const entry = { name: 'Foreseer', description: 'Text', foretold: { count: 3 } };
    expect(readFeatureEntriesForEditing([entry])[0].foretold).toEqual({ count: 3 });
    const ticked = setFeatureUsed(sheet({ featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 3 }, uses: { max: 2, used: 0, recharge: 'long' } }] }), 0, 'Foreseer', 1);
    expect(collectSheetFeatures(ticked)[0]).toMatchObject({ foretold: { count: 3 }, uses: { used: 1 } });
  });

  it('is never set by reading a feature that has none, even a known one', () => {
    expect(readFeatureEntries([{ name: 'Second Wind', description: '' }])[0].foretold).toBeUndefined();
  });
});

describe('the d20s', () => {
  it('are read as whole numbers from 1 to 20 only', () => {
    expect(foretoldRolls({ foretoldRolls: [3, 0, 21, 1.5, 17] })).toEqual([3, 17]);
    expect(foretoldRolls({})).toEqual([]);
  });

  it('are stored as given, an empty list taking the field away', () => {
    expect(withForetoldRolls(sheet(), [14, 3]).foretoldRolls).toEqual([14, 3]);
    expect(withForetoldRolls(sheet(), [])).not.toHaveProperty('foretoldRolls');
  });

  it('are spent once: one of two equal values goes, and a value not held throws', () => {
    expect(spendForetold(sheet({ foretoldRolls: [17, 17, 4] }), 17).foretoldRolls).toEqual([17, 4]);
    const once = spendForetold(sheet({ foretoldRolls: [9] }), 9);
    expect(once).not.toHaveProperty('foretoldRolls');
    expect(() => spendForetold(once, 9)).toThrow('holds no foretold 9');
  });

  it('are typed by hand as "14, 3" or "14 3", up to the most', () => {
    expect(parseForetoldInput('14, 3')).toEqual({ values: [14, 3] });
    expect(parseForetoldInput(' 14  3 ')).toEqual({ values: [14, 3] });
    expect(parseForetoldInput('')).toEqual({ values: [] });
    for (const bad of ['0', '21', '4.5', 'a', '1,2,3,4,5,6']) expect(parseForetoldInput(bad)).toHaveProperty('problem');
  });

  it('replace the d20 of a plain d20 test only, in a roll made here with no table', () => {
    expect(withForetoldD20('1d20+5', 17)).toBe('17+5');
    expect(withForetoldD20('1d20', 4)).toBe('4');
    expect(withForetoldD20('1d20-1+1d4', 4)).toBe('4-1+1d4');
    for (const no of ['2d20kh1+5', '1d20kh1', '1d8+1d20', '1d200', '9d6']) expect(withForetoldD20(no, 4)).toBeNull();
  });

  it('are read off the dice of a roll of that many d20', () => {
    const roll = { rolls: [{ type: 'dice', sides: 20, results: [14, 3] }] };
    expect(foretoldFromRoll(roll, 2)).toEqual([14, 3]);
    expect(foretoldFromRoll(roll, 3)).toBeNull();
    expect(foretoldFromRoll({ rolls: [{ type: 'dice', sides: 6, results: [4, 2] }] }, 2)).toBeNull();
  });
});

describe('a long rest', () => {
  it('replaces the d20s with the ones rolled for it, and says how many', () => {
    const rested = takeRest(sheet({ foretoldRolls: [3, 17] }), 'long', [14, 6]);
    expect(rested.sheet.foretoldRolls).toEqual([14, 6]);
    expect(rested.changes).toContain('Foretold rolls: 2 new d20s');
  });

  it('keeps the old ones when none were rolled, and a short rest touches nothing', () => {
    expect(takeRest(sheet({ foretoldRolls: [3] }), 'long').sheet.foretoldRolls).toEqual([3]);
    const short = takeRest(sheet({ foretoldRolls: [3] }), 'short', [1, 2]);
    expect(short.sheet.foretoldRolls).toEqual([3]);
    expect(short.changes.join()).not.toMatch(/Foretold/);
  });

  it('does nothing for a sheet whose feature foretells none', () => {
    const plain = sheet({ featuresAndTraits: [{ name: 'Darkvision', description: '' }], foretoldRolls: undefined });
    const rested = takeRest(plain, 'long', [5, 6]);
    expect(rested.sheet.foretoldRolls).toBeUndefined();
    expect(rested.changes.join()).not.toMatch(/Foretold/);
  });
});
