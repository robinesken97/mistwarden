// Added for Mistwarden on 2026-12-06.
/** A feature's uses: the SRD counts, a level-up keeping them current, ticking one off, and rests. */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { addFeaturesWithUses, knownFeatureUses, setFeatureUsed, exhaustionAfterLongRest, takeRest } from '../featureUses';
import { changeFeaturePool } from '../featureBlocks';
import { collectSheetFeatures } from '../featureEntries';
import { levelUp, undoLastLevelUp, type LibraryClass } from '../levelUp';

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const levels = (features: Record<number, string[]>, columns: (level: number) => Record<string, string> | undefined = () => undefined) =>
  Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [], ...(columns(i + 1) ? { columns: columns(i + 1) } : {}) }));
const MONK: LibraryClass = {
  name: 'Monk', source: 'srd',
  progression: { hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: levels({ 1: ['Martial Arts'], 2: ['Ki'], 3: ['Deflect Missiles'] }) },
};
const BARBARIAN: LibraryClass = {
  name: 'Barbarian', source: 'srd',
  progression: { hitDie: 12, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: levels({ 1: ['Rage'], 2: ['Reckless Attack'], 3: ['Primal Path'] }, (l) => ({ Rages: l < 3 ? '2' : l < 6 ? '3' : '4' })) },
};
const FIGHTER: LibraryClass = {
  name: 'Fighter', source: 'srd',
  progression: { hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: levels({ 1: ['Second Wind'], 2: ['Action Surge (one use)'], 17: ['Action Surge (two uses)'] }) },
};

function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Test', class: 'Monk', level: 1, classes: [{ name: 'Monk', level: 1 }], race: 'Human', proficiencyBonus: 2,
    stats: { strength: score(10), dexterity: score(16), constitution: score(14), intelligence: score(10), wisdom: score(14), charisma: score(12) },
    hp: { maximum: 10, current: 10, temporary: 0 },
    hitDice: [{ class: 'Monk', die: 'd8', maximum: 1, remaining: 1 }],
    featuresAndTraits: [{ name: 'Martial Arts', description: '' }],
    ...over,
  } as FifthEditionCharacterData;
}

describe('knownFeatureUses', () => {
  it('counts the SRD features with a fixed count, reading a count from the name', () => {
    expect(knownFeatureUses('Second Wind')).toEqual({ max: 1, used: 0, recharge: 'short' });
    expect(knownFeatureUses('Channel Divinity (2/rest)')).toEqual({ max: 2, used: 0, recharge: 'short' });
    expect(knownFeatureUses('Action Surge (two uses)')).toEqual({ max: 2, used: 0, recharge: 'short' });
    expect(knownFeatureUses('Relentless Endurance')).toEqual({ max: 1, used: 0, recharge: 'long' });
    expect(knownFeatureUses('Bardic Inspiration (d6)', { charismaModifier: 3 })).toEqual({ max: 3, used: 0, recharge: 'long' });
    expect(knownFeatureUses('Bardic Inspiration (d6)', { charismaModifier: -1 })?.max).toBe(1);
    expect(knownFeatureUses('Ki', { className: 'Monk', classLevel: 4 })).toEqual({ max: 4, used: 0, recharge: 'short' });
    expect(knownFeatureUses('Rage', { className: 'Barbarian', columns: { Rages: '3' } })).toEqual({ max: 3, used: 0, recharge: 'long' });
  });

  it('leaves a count it has no data for unset', () => {
    expect(knownFeatureUses('Bardic Inspiration (d6)')).toBeUndefined();
    expect(knownFeatureUses('Rage', { className: 'Barbarian', columns: { Rages: 'Unlimited' } })).toBeUndefined();
    expect(knownFeatureUses('Rage', { className: 'Barbarian' })).toBeUndefined();
    expect(knownFeatureUses('Ki', { className: 'Fighter', classLevel: 4 })).toBeUndefined();
    expect(knownFeatureUses('Darkvision')).toBeUndefined();
  });
});

describe('a level-up', () => {
  it('counts a new known feature and raises its count with the class, keeping what is spent', () => {
    let s = levelUp(sheet(), { cls: MONK, hp: 'average' }).sheet;
    expect(s.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Ki', uses: { max: 2, used: 0, recharge: 'short' } }));
    s = setFeatureUsed(s, 1, 'Ki', 1);
    s = levelUp(s, { cls: MONK, hp: 'average' }).sheet;
    expect(s.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Ki', uses: { max: 3, used: 1, recharge: 'short' } }));
    // And taking it back lowers it again.
    expect(undoLastLevelUp(s)!.sheet.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Ki', uses: { max: 2, used: 1, recharge: 'short' } }));
  });

  it('reads Rage from the class table, and leaves a count changed by hand', () => {
    const barbarian = sheet({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 0 }], level: 0, hitDice: [], featuresAndTraits: [] });
    let s = levelUp({ ...barbarian, classes: [] }, { cls: BARBARIAN, hp: { roll: 12 } }).sheet;
    expect(s.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Rage', uses: { max: 2, used: 0, recharge: 'long' } }));
    const byHand = { ...s, featuresAndTraits: s.featuresAndTraits!.map((f) => (typeof f === 'object' && f.name === 'Rage' ? { ...f, uses: { max: 5, used: 0, recharge: 'long' as const } } : f)) };
    s = levelUp(levelUp(byHand, { cls: BARBARIAN, hp: 'average' }).sheet, { cls: BARBARIAN, hp: 'average' }).sheet;
    expect(s.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Rage', uses: { max: 5, used: 0, recharge: 'long' } }));
  });

  it('removes a feature it added when undone, though its uses were ticked since', () => {
    const fighter = sheet({ class: 'Fighter', classes: [], level: 0, hitDice: [], featuresAndTraits: [] });
    let s = levelUp(fighter, { cls: FIGHTER, hp: { roll: 10 } }).sheet;
    s = levelUp(s, { cls: FIGHTER, hp: 'average' }).sheet;
    s = setFeatureUsed(s, 1, 'Action Surge (one use)', 1);
    expect(undoLastLevelUp(s)!.sheet.featuresAndTraits).toEqual([
      { name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' }, origin: { kind: 'class', owner: 'Fighter', level: 1 }, blocksMode: { uses: 'computed' } },
    ]);
  });

  it('gives a superseding feature no second tracker, and raises the first', () => {
    const existing = [{ name: 'Action Surge (one use)', description: '', uses: { max: 1, used: 1, recharge: 'short' as const } }];
    expect(addFeaturesWithUses(existing, [{ name: 'Action Surge (two uses)', description: '' }], {}, {})).toEqual([
      { name: 'Action Surge (one use)', description: '', uses: { max: 2, used: 1, recharge: 'short' } },
      { name: 'Action Surge (two uses)', description: '' },
    ]);
  });
});

describe('setFeatureUsed', () => {
  it('ticks a use on the feature named, and refuses one no longer there by that name', () => {
    const s = sheet({ featuresAndTraits: ['Martial Arts', { name: 'Ki', description: '', uses: { max: 3, used: 0, recharge: 'short' } }] });
    expect(setFeatureUsed(s, 1, 'Ki', 2).featuresAndTraits).toEqual([
      { name: 'Martial Arts', description: '' }, { name: 'Ki', description: '', uses: { max: 3, used: 2, recharge: 'short' } },
    ]);
    expect(() => setFeatureUsed(s, 0, 'Ki', 1)).toThrow(/changed meanwhile/);
  });
});

describe('takeRest', () => {
  const tired = sheet({
    hp: { maximum: 30, current: 12, temporary: 0 },
    hitDice: [{ class: 'Monk', die: 'd8', maximum: 5, remaining: 1 }, { class: 'Fighter', die: 'd10', maximum: 2, remaining: 0 }],
    exhaustionLevel: 2,
    featuresAndTraits: [
      'Unarmored Defense',
      { name: 'Ki', description: '', uses: { max: 5, used: 4, recharge: 'short' } },
      { name: 'Relentless Endurance', description: '', uses: { max: 1, used: 1, recharge: 'long' } },
      { name: 'Dawnstone Charm', description: '', uses: { max: 1, used: 1, recharge: 'dawn' } },
      { name: 'Wish', description: '', uses: { max: 1, used: 1, recharge: 'none' } },
    ],
    spellcasting: { slots: { 1: { total: 4, expended: 3 }, 2: { total: 2, expended: 0 } } as never },
  });

  it('brings back the short-rest uses on a short rest, and nothing else', () => {
    const { sheet: s, changes } = takeRest(tired, 'short');
    expect(changes).toEqual(['Uses back: Ki (4)']);
    expect(s.featuresAndTraits?.map((f) => (typeof f === 'object' ? f.uses?.used : f))).toEqual(['Unarmored Defense', 0, 1, 1, 1]);
    expect(s.hp).toEqual(tired.hp);
    expect(s.hitDice).toEqual(tired.hitDice);
  });

  it('restores hit points, half the hit dice, slots, one exhaustion level and long and dawn uses on a long rest', () => {
    const { sheet: s, changes } = takeRest(tired, 'long');
    expect(s.featuresAndTraits?.map((f) => (typeof f === 'object' ? f.uses?.used : f))).toEqual(['Unarmored Defense', 0, 0, 0, 1]);
    expect(s.hp).toEqual({ maximum: 30, current: 30, temporary: 0 });
    // Seven dice in all: three come back, the first pool first.
    expect(s.hitDice?.map((hd) => hd.remaining)).toEqual([4, 0]);
    expect(s.spellcasting?.slots).toEqual({ 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } });
    expect(s.exhaustionLevel).toBe(1);
    expect(changes).toEqual(['Uses back: Ki (4), Relentless Endurance (1), Dawnstone Charm (1)', 'Hit points 12 → 30', 'Hit dice regained: 3', 'Spell slots back: 1st (3)', 'Exhaustion 2 → 1']);
  });

  it('never takes off the exhaustion that hunger or thirst gave, until it is freed', () => {
    const first = takeRest(sheet({ exhaustionLevel: 2, needsExhaustion: 1 }), 'long').sheet;
    expect(first).toMatchObject({ exhaustionLevel: 1, needsExhaustion: 1 });
    const second = takeRest(first, 'long');
    expect(second.sheet.exhaustionLevel).toBe(1);
    expect(second.changes).toContainEqual(expect.stringMatching(/^Exhaustion stays 1: .*hunger or thirst/));
    // A day with full food and water sets it to 0.
    expect(takeRest({ ...second.sheet, needsExhaustion: 0 }, 'long').sheet.exhaustionLevel).toBe(0);
    // Lowered by the DM below what was kept: the lower number counts.
    expect(exhaustionAfterLongRest({ exhaustionLevel: 1, needsExhaustion: 3 })).toMatchObject({ level: 1, reason: expect.any(String) });
    expect(exhaustionAfterLongRest({ exhaustionLevel: 0, needsExhaustion: 3 })).toEqual({ level: 0, reason: null });
    expect(exhaustionAfterLongRest({ exhaustionLevel: 3 })).toEqual({ level: 2, reason: null });
  });

  it('ends at the halved maximum where exhaustion 4 stays', () => {
    const worn = (needsExhaustion?: number) => takeRest(sheet({ hp: { maximum: 30, current: 3, temporary: 0 }, exhaustionLevel: 4, needsExhaustion }), 'long').sheet;
    expect(worn(4)).toMatchObject({ exhaustionLevel: 4, hp: { current: 15 } });
    expect(worn()).toMatchObject({ exhaustionLevel: 3, hp: { current: 30 } });
  });

  it('frees Overchannel again on a long rest only', () => {
    const used = sheet({ overchannelUsed: 2 });
    expect(takeRest(used, 'short').sheet.overchannelUsed).toBe(2);
    const { sheet: s, changes } = takeRest(used, 'long');
    expect(s.overchannelUsed).toBeUndefined();
    expect(changes).toContain('Uses back: Overchannel (2)');
  });

  it('clears the dice whose time is over on either rest, and keeps those of other features', () => {
    const luck = { die: 6, from: 'Lia', featureName: 'Shared Luck' };
    const held = sheet({ grantedDice: [{ die: 8, from: 'Lia', featureName: 'Bardic Inspiration' }, luck, { die: 4, from: 'Cleo', featureName: 'Guidance' }] } as Partial<FifthEditionCharacterData>);
    for (const kind of ['short', 'long'] as const) {
      const rested = takeRest(held, kind);
      expect(rested.sheet.grantedDice).toEqual([luck]);
      expect(rested.changes.join(' ')).toContain('Dice over');
    }
    expect(takeRest(sheet({ grantedDice: [{ die: 4, from: 'Cleo', featureName: 'Resistance' }] } as Partial<FifthEditionCharacterData>), 'short').sheet).not.toHaveProperty('grantedDice');
  });

  it('gives back at least one hit die, and says nothing changed on a rested sheet', () => {
    const one = sheet({ hitDice: [{ class: 'Monk', die: 'd8', maximum: 1, remaining: 0 }] });
    expect(takeRest(one, 'long').sheet.hitDice?.[0].remaining).toBe(1);
    expect(takeRest(sheet(), 'long').changes).toEqual([]);
    expect(takeRest(sheet(), 'long').sheet).toEqual(sheet());
  });
});

describe('ki once counted by its uses, its pool already in use', () => {
  const old = sheet({ featuresAndTraits: [{ name: 'Ki', description: '', uses: { max: 5, used: 3, recharge: 'long' }, pool: { max: 5, used: 1, recharge: 'short' } }] } as Partial<FifthEditionCharacterData>);
  const spent = (s: FifthEditionCharacterData) => collectSheetFeatures(s)[0].pool?.used;

  it('keeps the point that is given back', () => {
    expect(spent(changeFeaturePool(old, 0, 'Ki', { restore: 1 }).sheet)).toBe(0);
  });

  it('stays whole after a short rest, though the old uses come back on a long one', () => {
    expect(spent(takeRest(old, 'short').sheet)).toBe(0);
  });
});
