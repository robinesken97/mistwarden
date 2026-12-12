import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { hitDieHealing, restHealDice, restHooks } from '../rules/effects';
import { arcaneRecovery, recoverSlots } from '../sheetMechanics';
import { takeRest } from '../featureUses';

const sheet = (over: Record<string, unknown>): FifthEditionCharacterData => ({
  level: 20, stats: { constitution: { score: 14, modifier: 2 } }, ...over,
} as unknown as FifthEditionCharacterData);

const sorcerer = (used: number, level = 20) => sheet({
  class: 'Sorcerer', level, classes: [{ name: 'Sorcerer', level }],
  featuresAndTraits: [{ name: 'Font of Magic', pool: { max: 20, used, recharge: 'long' } }],
});

describe('rest hooks: regain (Sorcerous Restoration)', () => {
  it('gives 4 points back in a short rest, not past the maximum', () => {
    const rested = takeRest(sorcerer(9), 'short');
    expect((rested.sheet.featuresAndTraits as Array<{ pool: { used: number } }>)[0].pool.used).toBe(5);
    expect(rested.changes).toContain('Sorcerous Restoration: Font of Magic back 4');
    const nearly = takeRest(sorcerer(1), 'short');
    expect((nearly.sheet.featuresAndTraits as Array<{ pool: { used: number } }>)[0].pool.used).toBe(0);
    expect(nearly.changes).toContain('Sorcerous Restoration: Font of Magic back 1');
  });
  it('finds the pool under its other name too', () => {
    const named = sheet({ class: 'Sorcerer', level: 20, classes: [{ name: 'Sorcerer', level: 20 }], featuresAndTraits: [{ name: 'Sorcery Points', pool: { max: 20, used: 6, recharge: 'long' } }] });
    expect((takeRest(named, 'short').sheet.featuresAndTraits as Array<{ pool: { used: number } }>)[0].pool.used).toBe(2);
  });
  it('does nothing below 20th level, with a full pool or in a long rest on top of it', () => {
    expect(takeRest(sorcerer(9, 19), 'short').changes).toEqual([]);
    expect(takeRest(sorcerer(0), 'short').changes).toEqual([]);
    expect(takeRest(sorcerer(9), 'long').changes.join()).not.toMatch(/Sorcerous/);
  });
});

describe('rest hooks: slots by action', () => {
  const warlock = sheet({
    class: 'Warlock', level: 20, classes: [{ name: 'Warlock', level: 20 }],
    spellcasting: { slots: { '1': { total: 2, expended: 2 } }, pactSlots: { total: 4, expended: 3, level: 5 } },
    featuresAndTraits: [{ name: 'Eldritch Master', uses: { max: 1, used: 0, recharge: 'long' } }],
  });
  it('Eldritch Master gives back every pact slot and only those, once until a long rest', () => {
    const state = arcaneRecovery(warlock)!;
    expect(state).toMatchObject({ name: 'Eldritch Master', budget: 15, used: false });
    expect(state.spent).toEqual([{ pool: 'pact', level: 5, expended: 3 }]);
    const after = recoverSlots(warlock, ['pact', 'pact', 'pact']);
    expect(after.spellcasting?.pactSlots?.expended).toBe(0);
    expect(after.spellcasting?.slots?.['1']?.expended).toBe(2);
    expect(() => recoverSlots(after, ['pact'])).toThrow(/used until the next long rest/);
  });
  it('is not offered before 20th level', () => {
    expect(arcaneRecovery({ ...warlock, level: 19, classes: [{ name: 'Warlock', level: 19 }] })).toBeNull();
  });
  it('Arcane Recovery reads its budget from the hook: half the wizard level, up', () => {
    const wizard = sheet({
      class: 'Wizard', level: 7, classes: [{ name: 'Wizard', level: 7 }],
      spellcasting: { slots: { '1': { total: 4, expended: 4 } } }, featuresAndTraits: ['Arcane Recovery'],
    });
    expect(arcaneRecovery(wizard)?.budget).toBe(4);
  });
});

describe('rest hooks: heal and Hit Die', () => {
  const bard = (level: number) => sheet({ class: 'Bard', level, classes: [{ name: 'Bard', level }], featuresAndTraits: [] });
  it("Song of Rest's die follows the bard table, from 2nd level", () => {
    expect([1, 2, 8, 9, 13, 17].map((l) => restHealDice(bard(l)).map((d) => d.expression).join())).toEqual(['', '1d6', '1d6', '1d8', '1d10', '1d12']);
    expect(restHealDice(bard(2))).toEqual([{ name: 'Song of Rest', expression: '1d6' }]);
  });
  it("names the bard's die in a short rest, and not in a long one", () => {
    expect(takeRest(bard(9), 'short').changes).toEqual(['Roll for extra healing, once for each creature that spent Hit Dice: Song of Rest (1d8)']);
    expect(takeRest(bard(9), 'long').changes.join()).not.toMatch(/extra healing/);
  });
  it('a Hit Die heals at least what a feature gives, twice the Constitution modifier and at least 2', () => {
    const hardy = (con: number) => sheet({
      stats: { constitution: { score: 10 + con * 2, modifier: con } },
      featuresAndTraits: [{ name: 'Hardy', effects: [{ name: 'Hardy', source: { kind: 'feature', name: 'Hardy' }, modifiers: [{ kind: 'rest', hook: { do: 'hitDie', minCon: 2 } }] }] }],
    });
    expect(restHooks(hardy(3), 'hitDie')).toHaveLength(1);
    expect(hitDieHealing(hardy(3), 2)).toBe(6);
    expect(hitDieHealing(hardy(3), 9)).toBe(9);
    expect(hitDieHealing(hardy(0), 1)).toBe(2);
    expect(hitDieHealing(sheet({}), 1)).toBe(1);
  });
});
