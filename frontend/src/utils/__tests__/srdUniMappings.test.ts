// Added for Mistwarden on 2026-12-13.
/**
 * Library data for the building blocks the SRD features already had room for
 * (uses, pool, rider), and what they come to on a sheet: Divine Sense and
 * Cleansing Touch count from the Charisma modifier, the riders follow the
 * class level, Font of Inspiration gives uses back in a short rest.
 */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { mappedEntry, mappingName, resolveMapping, srdMappingByName } from '../rules/effects';
import { readDamageRider, riderDamage } from '../rules/fifthEdition';
import { addFeaturesWithUses, knownFeatureUses, takeRest } from '../featureUses';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (className: string, level: number, over: Record<string, unknown> = {}) => ({
  level, classes: [{ name: className, level }], proficiencyBonus: 4,
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(10), wisdom: stat(18), charisma: stat(16) },
  ...over,
});
const mapping = (kind: 'class' | 'subclass', owner: string, name: string) => {
  const hit = resolveMapping({ kind, owner }, name, []);
  if (!hit) throw new Error(`no mapping for ${name}`);
  return hit.mapping;
};

describe('uses counted from the Charisma modifier', () => {
  it('Divine Sense is 1 + the modifier, long rest, and follows the modifier', () => {
    expect(knownFeatureUses('Divine Sense', { charismaModifier: 3 })).toEqual({ max: 4, used: 0, recharge: 'long' });
    expect(knownFeatureUses('Divine Sense', { charismaModifier: -1 })).toBeUndefined();
    expect(knownFeatureUses('Divine Sense')).toBeUndefined();
    const before = { className: 'Paladin', classLevel: 3, charismaModifier: 2 };
    const added = addFeaturesWithUses([], [{ name: 'Divine Sense', description: '' }], before, before);
    expect((added[0] as { uses: { max: number } }).uses.max).toBe(3);
    const raised = addFeaturesWithUses(added, [], before, { ...before, charismaModifier: 4 });
    expect((raised[0] as { uses: { max: number } }).uses.max).toBe(5);
  });
  it('Cleansing Touch is the modifier, at least once', () => {
    expect(knownFeatureUses('Cleansing Touch', { charismaModifier: 3 })?.max).toBe(3);
    expect(knownFeatureUses('Cleansing Touch', { charismaModifier: -1 })?.max).toBe(1);
  });
  it('is written to the entry from the sheet a mapping is applied to', () => {
    const divineSense = mappedEntry({ name: 'Divine Sense' }, { kind: 'class', owner: 'Paladin' }, [], sheet('Paladin', 5));
    expect(divineSense.uses).toEqual({ max: 4, used: 0, recharge: 'long' });
    const wholeness = mappedEntry({ name: 'Wholeness of Body' }, { kind: 'subclass', owner: 'Way of the Open Hand' }, [], sheet('Monk', 6));
    expect(wholeness.uses).toEqual({ max: 1, used: 0, recharge: 'long' });
  });
});

describe('riders', () => {
  const rider = (map: ReturnType<typeof mapping>) => map.rider!;
  it('Improved Divine Smite adds 1d8 on every melee hit', () => {
    expect(riderDamage('Improved Divine Smite', rider(mapping('class', 'Paladin', 'Improved Divine Smite')), sheet('Paladin', 11))).toMatchObject({ expression: '+1d8', dice: 1, sides: 8 });
  });
  it('Divine Strike is 1d8 from 8th level, 2d8 from 14th, once a turn', () => {
    const divineStrike = rider(mapping('subclass', 'Life Domain', 'Divine Strike'));
    expect(divineStrike.oncePer).toBe('turn');
    expect(riderDamage('Divine Strike', divineStrike, sheet('Cleric', 8))).toMatchObject({ expression: '+1d8' });
    expect(riderDamage('Divine Strike', divineStrike, sheet('Cleric', 14))).toMatchObject({ expression: '+2d8' });
    expect(riderDamage('Divine Strike', divineStrike, sheet('Cleric', 7))).toHaveProperty('problem');
  });
  it('Foe Slayer adds the Wisdom modifier, once a turn', () => {
    const foeSlayer = rider(mapping('class', 'Ranger', 'Foe Slayer'));
    expect(riderDamage('Foe Slayer', foeSlayer, sheet('Ranger', 20))).toMatchObject({ expression: '+4', bonus: 4, dice: 0 });
    expect(riderDamage('Foe Slayer', foeSlayer, sheet('Ranger', 20, { stats: { wisdom: stat(8) } }))).toHaveProperty('problem');
    expect(readDamageRider({ bonus: { ability: 'wis' }, oncePer: 'turn' })).toEqual({ bonus: { ability: 'wis' }, oncePer: 'turn' });
    expect(readDamageRider({ bonus: { ability: 'luck' } })).toBeUndefined();
  });
  it('Colossus Slayer is listed as a Hunter\'s Prey choice; the bare feature is the choice alone', () => {
    expect(mappingName("Hunter's Prey: Colossus Slayer")).toBe('colossus slayer');
    expect(mappingName('Hunter’s Prey: Colossus Slayer')).toBe('colossus slayer');
    const origin = { kind: 'subclass' as const, owner: 'Hunter' };
    const hit = resolveMapping(origin, "Hunter's Prey: Colossus Slayer", []);
    expect(hit?.key).toBe('subclass:hunter:colossus slayer');
    expect(hit?.mapping.rider).toEqual({ dice: { count: 1, sides: 8 }, oncePer: 'turn', needs: ['hurt'] });
    expect(resolveMapping(origin, "Hunter's Prey", [])?.mapping.rider).toBeUndefined();
  });
});

describe('Preserve Life', () => {
  it('costs a use of Channel Divinity and keeps no pool of its own', () => {
    const entry = mappedEntry({ name: 'Channel Divinity: Preserve Life' }, { kind: 'subclass', owner: 'Life Domain' }, [], sheet('Cleric', 6));
    expect(entry.pool).toBeUndefined();
    expect(entry.cost).toEqual({ from: 'Channel Divinity' });
  });
  it('leaves the class feature Channel Divinity its own uses', () => {
    expect(srdMappingByName('Channel Divinity')?.key).toBe('class:*:channel divinity');
    expect(srdMappingByName('Channel Divinity: Preserve Life')?.key).toBe('subclass:life domain:channel divinity: preserve life');
  });
});

describe('Font of Inspiration', () => {
  const bard = (level: number, used = 2) => sheet('Bard', level, { featuresAndTraits: [{ name: 'Bardic Inspiration', uses: { max: 3, used, recharge: 'long' } }] }) as unknown as FifthEditionCharacterData;
  const usedAfter = (s: FifthEditionCharacterData) => (s.featuresAndTraits as unknown as Array<{ uses: { used: number } }>)[0].uses.used;
  it('gives the spent uses back in a short rest from 5th level, and only then', () => {
    const rested = takeRest(bard(5), 'short');
    expect(usedAfter(rested.sheet)).toBe(0);
    expect(rested.changes).toContain('Font of Inspiration: Bardic Inspiration back 2');
    expect(usedAfter(takeRest(bard(4), 'short').sheet)).toBe(2);
    expect(takeRest(bard(5, 0), 'short').changes.join()).not.toMatch(/Font of Inspiration/);
  });
  it('says what to do by hand where the campaign does not automate rests', () => {
    const rested = takeRest(bard(5), 'short', undefined, undefined, { effectClock: 'suggest' });
    expect(usedAfter(rested.sheet)).toBe(2);
    expect(rested.changes).toContain('By hand: Font of Inspiration gives back 2 to Bardic Inspiration');
  });
  it('keeps a pool of that name ahead of uses', () => {
    const pooled = sheet('Bard', 5, { featuresAndTraits: [{ name: 'Bardic Inspiration', pool: { max: 5, used: 3, recharge: 'long' }, uses: { max: 3, used: 2, recharge: 'long' } }] }) as unknown as FifthEditionCharacterData;
    const out = takeRest(pooled, 'short').sheet.featuresAndTraits as unknown as Array<{ pool: { used: number }; uses: { used: number } }>;
    expect(out[0].pool.used).toBe(0);
    expect(out[0].uses.used).toBe(2);
  });
});
