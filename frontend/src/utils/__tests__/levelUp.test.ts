// Added for Mistwarden on 2026-12-06.
/**
 * The level-up engine. Class data here is SRD 5.1's, as the class library's
 * seed reads it from Open5e (backend services/classSeed.ts); only the rows a
 * test needs are filled in.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import {
  ASI_FEATURE, replaceableSpells, ClassSplitError, StaleLevelUpError, applyLevelUp, featureText, levelUp, prepareLevelUp, proposeClassSplit, heldSubclassRow, sheetChanges, spellSlotsFor, undoLastLevelUp,
  type CasterKind, type ClassProgression, type LevelUpChoices, type LibraryClass, type LibrarySubclass,
} from '../levelUp';
import { sheetFormValues } from '../sheetForm/sheetFormFields';
import { standardSpellSlots } from '../rules/fifthEdition';
import { resyncFeatures } from '../rules/effects';
import type { FeatureEntry } from '../featureEntries';

function progression(hitDie: number, casterKind: CasterKind, subclassLevel: number, features: Record<number, string[]>, extra: Partial<ClassProgression> = {}): ClassProgression {
  return {
    hitDie, savingThrows: [], casterKind, subclassLevel,
    levels: Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] })),
    ...extra,
  };
}

const ASI = [4, 8, 12, 16, 19];
const withAsi = (features: Record<number, string[]>) => ({ ...features, ...Object.fromEntries(ASI.map((l) => [l, [...(features[l] ?? []), ASI_FEATURE]])) });

const WIZARD: LibraryClass = {
  name: 'Wizard',
  source: 'srd',
  progression: progression(6, 'full', 2, withAsi({ 1: ['Spellcasting', 'Arcane Recovery'], 2: ['Arcane Tradition'] }), { spellcastingAbility: 'intelligence' }),
  featureTexts: { 'Arcane Tradition': 'When you reach 2nd level, you choose an arcane tradition.' },
};
const EVOCATION: LibrarySubclass = {
  name: 'School of Evocation',
  source: 'srd',
  progression: { features: [{ level: 2, name: 'Evocation Savant' }, { level: 2, name: 'Sculpt Spells' }, { level: 6, name: 'Potent Cantrip' }] },
  featureTexts: { 'Sculpt Spells': 'Beginning at 2nd level, you can create pockets of relative safety.' },
};
const PALADIN: LibraryClass = { name: 'Paladin', source: 'srd', progression: progression(10, 'half', 3, withAsi({ 2: ['Fighting Style', 'Spellcasting', 'Divine Smite'], 3: ['Divine Health', 'Sacred Oath'] })) };
const RANGER: LibraryClass = { name: 'Ranger', source: 'srd', progression: progression(10, 'half', 3, withAsi({})) };
const FIGHTER: LibraryClass = { name: 'Fighter', source: 'srd', progression: progression(10, 'none', 3, withAsi({ 1: ['Fighting Style', 'Second Wind'], 5: ['Extra Attack'] })) };
const pact = [[1, 1], [2, 1], [2, 2], [2, 2], [2, 3]] as const;
const WARLOCK: LibraryClass = {
  name: 'Warlock',
  source: 'srd',
  progression: {
    ...progression(8, 'pact', 1, withAsi({ 2: ['Eldritch Invocations'], 3: ['Pact Boon'] })),
    levels: Array.from({ length: 20 }, (_, i) => ({ features: [], ...(pact[i] ? { pactSlots: { count: pact[i][0], level: pact[i][1] } } : {}) })),
  },
};
const LIBRARY = [WIZARD, PALADIN, RANGER, FIGHTER, WARLOCK];
const progressionOf = (name: string) => LIBRARY.find((c) => c.name === name)?.progression;

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });

function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Test', class: 'Wizard', level: 1, classes: [{ name: 'Wizard', level: 1 }], race: 'Human', proficiencyBonus: 2,
    stats: { strength: score(8), dexterity: score(14), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(10) },
    savingThrows: {
      strength: { proficient: false, bonus: -1 }, dexterity: { proficient: false, bonus: 2 }, constitution: { proficient: false, bonus: 2 },
      intelligence: { proficient: true, bonus: 5 }, wisdom: { proficient: true, bonus: 3 }, charisma: { proficient: false, bonus: 0 },
    },
    hp: { maximum: 8, current: 8, temporary: 0 },
    hitDice: [{ class: 'Wizard', die: 'd6', maximum: 1, remaining: 1 }],
    featuresAndTraits: [{ name: 'Spellcasting', description: '' }],
    spellcasting: {
      class: 'Wizard', ability: 'Intelligence', spellSaveDC: 13, spellAttackBonus: 5, cantrips: ['Light'],
      slots: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: i === 0 ? 2 : 0, expended: 0 }])) as never,
      spells: [],
    },
    ...over,
  };
}

const AT = new Date('2026-12-06T12:00:00Z');

describe('spell slots', () => {
  const slots = (classes: Array<{ name: string; level: number }>, edition?: string) => spellSlotsFor(classes, progressionOf, edition).slots;
  it('follow the full caster table (Wizard 5: 4/3/2)', () => {
    expect(slots([{ name: 'Wizard', level: 5 }]).slice(0, 4)).toEqual([4, 3, 2, 0]);
  });

  it("give a lone half caster the full table at half its level, rounded up, from 2nd (Paladin's table)", () => {
    expect(slots([{ name: 'Paladin', level: 1 }])[0]).toBe(0);
    expect(slots([{ name: 'Paladin', level: 2 }]).slice(0, 2)).toEqual([2, 0]);
    expect(slots([{ name: 'Paladin', level: 5 }]).slice(0, 3)).toEqual([4, 2, 0]);
    expect(slots([{ name: 'Paladin', level: 9 }]).slice(0, 4)).toEqual([4, 3, 2, 0]);
    expect(slots([{ name: 'Paladin', level: 20 }]).slice(0, 6)).toEqual([4, 3, 3, 3, 2, 0]);
  });

  it('add up a multiclass, half casters rounded down (the SRD ranger 4 / wizard 3 has 4/3/2)', () => {
    expect(slots([{ name: 'Ranger', level: 4 }, { name: 'Wizard', level: 3 }]).slice(0, 4)).toEqual([4, 3, 2, 0]);
    expect(standardSpellSlots([{ kind: 'half', level: 3 }, { kind: 'full', level: 1 }], '2014').slice(0, 2)).toEqual([3, 0]);
  });

  it('leave out a half caster below 2nd level, which has no Spellcasting yet (paladin 1 / ranger 3 uses the ranger table)', () => {
    expect(standardSpellSlots([{ kind: 'half', level: 1 }, { kind: 'half', level: 3 }], '2014').slice(0, 2)).toEqual([3, 0]);
  });

  // Rewritten on 2026-12-12: pact slots used to be added onto their level; they are a pool of their own now.
  it("keep a warlock's pact slots apart from the others", () => {
    expect(spellSlotsFor([{ name: 'Warlock', level: 3 }], progressionOf)).toEqual({ slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: { total: 2, level: 2 }, arcanum: [] });
    const both = spellSlotsFor([{ name: 'Warlock', level: 2 }, { name: 'Wizard', level: 1 }], progressionOf);
    expect(both.slots[0]).toBe(2);
    expect(both.pact).toEqual({ total: 2, level: 1 });
  });
});

describe('levelUp', () => {
  it('takes a wizard to 2nd level with the average, a subclass and its features, as a history entry', () => {
    const before = sheet();
    const { sheet: after, entry } = levelUp(before, { cls: WIZARD, subclass: EVOCATION, hp: 'average', at: AT });
    expect(after).toMatchObject({
      level: 2, proficiencyBonus: 2, class: 'Wizard',
      classes: [{ name: 'Wizard', level: 2, subclass: 'School of Evocation' }],
      // d6 average 4, Constitution +2.
      hp: { maximum: 14, current: 14 },
      hitDice: [{ class: 'Wizard', maximum: 2, remaining: 2 }],
    });
    expect(after.featuresAndTraits).toEqual([
      { name: 'Spellcasting', description: '' },
      // Each new feature names where it came from (rules/effects/resync.ts).
      { name: 'Arcane Tradition', description: 'When you reach 2nd level, you choose an arcane tradition.', origin: { kind: 'class', owner: 'Wizard', level: 2 } },
      { name: 'Evocation Savant', description: '', origin: { kind: 'subclass', owner: 'School of Evocation', level: 2, source: 'srd' } },
      { name: 'Sculpt Spells', description: 'Beginning at 2nd level, you can create pockets of relative safety.', origin: { kind: 'subclass', owner: 'School of Evocation', level: 2, source: 'srd' } },
    ]);
    expect(after.spellcasting?.slots?.['1']).toEqual({ total: 3, expended: 0 });
    expect(entry).toMatchObject({ at: AT.toISOString(), className: 'Wizard', classLevel: 2, level: 2, hpGain: 6, choices: { hp: 'average', subclass: 'School of Evocation' } });
    expect(entry.hpRoll).toBeUndefined();
    expect(entry.changes).toEqual(expect.arrayContaining([
      { path: 'level', before: 1, after: 2 },
      { path: 'hp.maximum', before: 8, after: 14 },
      { path: 'spellcasting.slots.1.total', before: 2, after: 3 },
      { path: 'featuresAndTraits', added: after.featuresAndTraits!.slice(1) },
    ]));
    expect(after.levelUps).toEqual([entry]);
  });

  it('records a rolled hit die and refuses one the die cannot show', () => {
    const { entry } = levelUp(sheet(), { cls: WIZARD, hp: { roll: 1 } });
    expect(entry).toMatchObject({ hpRoll: 1, hpGain: 3, choices: { hp: 'roll' } });
    expect(() => levelUp(sheet(), { cls: WIZARD, hp: { roll: 7 } })).toThrow(/d6 rolls 1 to 6/);
  });

  it("raises the hit point maximum by a level for each level when the improvement raises Constitution's modifier (SRD 5.1 example)", () => {
    // A 7th-level fighter takes Constitution from 17 to 18 at 8th level: +4 instead of +3, so 8 more hit points.
    const fighter = sheet({
      class: 'Fighter', level: 7, classes: [{ name: 'Fighter', level: 7 }], proficiencyBonus: 3, hp: { maximum: 70, current: 60, temporary: 0 }, spellcasting: undefined,
      stats: { ...sheet().stats, constitution: score(17) }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 7, remaining: 3 }],
    });
    const { sheet: after, entry } = levelUp(fighter, { cls: FIGHTER, hp: 'average', asi: { constitution: 1, strength: 1 } });
    expect(after.stats.constitution).toEqual({ score: 18, modifier: 4 });
    expect(after.stats.strength).toEqual({ score: 9, modifier: -1 });
    // d10 average 6, +3 for the old modifier, +8 for the raised one over eight levels.
    expect(entry.hpGain).toBe(6 + 3 + 8);
    expect(after.hp).toMatchObject({ maximum: 87, current: 77 });
    expect(after.spellcasting).toBeUndefined();
  });

  it('moves the stored totals by the score as stored, whatever an item in use makes of it', () => {
    const wizard = sheet({ level: 7, classes: [{ name: 'Wizard', level: 7 }], proficiencyBonus: 3, initiative: 2,
      inventory: [{ name: 'Headband of Intellect', equipped: true }, { name: 'Ioun Stone of Agility', equipped: true }] });
    const { sheet: after } = levelUp(wizard, { cls: WIZARD, hp: 'average', asi: { intelligence: 1, dexterity: 1 } });
    expect(after.initiative).toBe(2);
    const twice = levelUp(wizard, { cls: WIZARD, hp: 'average', asi: { dexterity: 2 } }).sheet;
    expect([twice.initiative, twice.savingThrows?.dexterity.bonus]).toEqual([3, 3]);
    const wise = levelUp(wizard, { cls: WIZARD, hp: 'average', asi: { intelligence: 2 } }).sheet;
    expect(wise.spellcasting).toMatchObject({ spellSaveDC: 14, spellAttackBonus: 6 });
    expect(levelUp({ ...wizard, initiative: 0 }, { cls: WIZARD, hp: 'average', asi: { dexterity: 2 } }).sheet.initiative).toBe(0);
  });

  it('refuses an improvement that is not +2 to one or +1 to two, and caps a score at 20', () => {
    expect(() => levelUp(sheet(), { cls: WIZARD, hp: 'average', asi: { strength: 3 } })).toThrow(/\+2 to one score or \+1 to two/);
    expect(() => levelUp(sheet(), { cls: WIZARD, hp: 'average', asi: { strength: 1, dexterity: 1, wisdom: 1 } })).toThrow();
    const strong = sheet({ stats: { ...sheet().stats, intelligence: score(19) } });
    expect(levelUp(strong, { cls: WIZARD, hp: 'average', asi: { intelligence: 2 } }).sheet.stats.intelligence).toEqual({ score: 20, modifier: 5 });
  });

  it('never lowers a score already above 20', () => {
    const capstone = sheet({ stats: { ...sheet().stats, strength: score(24) } });
    expect(levelUp(capstone, { cls: WIZARD, hp: 'average', asi: { strength: 1, constitution: 1 } }).sheet.stats.strength).toEqual({ score: 24, modifier: 7 });
  });

  it('moves stored totals by what changed, keeping a difference the editor reads as an extra bonus', () => {
    // Perception +9 where the rules give +3 (Wisdom +1, proficient +2): +6 from items the sheet never recorded apart.
    const wizard4 = sheet({
      level: 4, classes: [{ name: 'Wizard', level: 4 }], passivePerception: 17,
      skills: { perception: { proficient: true, expertise: false, bonus: 9 } } as never,
    });
    const { sheet: after } = levelUp(wizard4, { cls: WIZARD, hp: 'average' });
    expect(after.skills?.perception.bonus).toBe(10);
    expect(after.passivePerception).toBe(18);
  });

  it('leaves the slots alone when a class of the character is not in the library', () => {
    const multi = sheet({ level: 4, class: 'Paladin 1 / Wizard 3', classes: [{ name: 'Paladin', level: 1 }, { name: 'Wizard', level: 3 }] });
    const { sheet: after } = levelUp(multi, { cls: PALADIN, hp: 'average' });
    expect(after.spellcasting?.slots).toEqual(multi.spellcasting?.slots);
    expect(levelUp(multi, { cls: PALADIN, hp: 'average', library: LIBRARY }).sheet.spellcasting?.slots?.['2'].total).toBe(3);
  });

  it('refuses a level past 20', () => {
    expect(() => levelUp(sheet({ level: 20 }), { cls: WIZARD, hp: 'average' })).toThrow(/at most 20/);
  });

  it('multiclasses a sheet that only names one class, on the split the player confirmed: classes recorded, a new hit die pool, the proficiency bonus by total level', () => {
    const fighter = sheet({ class: 'Fighter', level: 4, classes: undefined, hitDice: [{ class: 'Fighter', total: '4d10', remaining: 4 }], spellcasting: undefined });
    const { sheet: after } = levelUp(fighter, { cls: WIZARD, hp: 'average', library: LIBRARY, classes: [{ name: 'Fighter', level: 4 }] });
    expect(after).toMatchObject({
      level: 5, proficiencyBonus: 3, class: 'Fighter 4 / Wizard 1',
      classes: [{ name: 'Fighter', level: 4 }, { name: 'Wizard', level: 1 }],
      hitDice: [{ class: 'Fighter', total: '4d10', remaining: 4 }, { class: 'Wizard', die: 'd6', maximum: 1, remaining: 1 }],
      spellcasting: { class: 'Wizard', ability: 'Intelligence' },
    });
    expect(after.featuresAndTraits?.map((f) => (typeof f === 'string' ? f : f.name))).toEqual(['Spellcasting', 'Spellcasting', 'Arcane Recovery']);
    expect(after.spellcasting?.slots?.['1'].total).toBe(2);
    // The new proficiency bonus reaches the stored totals: Intelligence save 3 + 3.
    expect(after.savingThrows?.intelligence.bonus).toBe(6);
    expect(after.spellcasting?.spellSaveDC).toBeUndefined();
    // The form PDF prints the classes' own levels, not the total after them.
    expect(sheetFormValues(after).text.ClassLevel).toBe('Fighter 4 / Wizard 1');
  });

  it('refuses a sheet without a confirmed class split, or one whose levels do not add up, rather than guess', () => {
    const own = sheet({ class: 'Kämpfer', level: 4, classes: undefined, spellcasting: undefined });
    expect(() => levelUp(own, { cls: FIGHTER, hp: 'average' })).toThrow(ClassSplitError);
    expect(() => levelUp(own, { cls: FIGHTER, hp: 'average', classes: [{ name: 'Fighter', level: 3 }] })).toThrow(ClassSplitError);
    // Confirmed as a class of its own, the homebrew name stays, and the Fighter level is a second class.
    const after = levelUp(own, { cls: FIGHTER, hp: 'average', classes: [{ name: 'Kämpfer', level: 4 }] }).sheet;
    expect(after.classes).toEqual([{ name: 'Kämpfer', level: 4 }, { name: 'Fighter', level: 1 }]);
    // Confirmed as the library's Fighter, the sheet's one pool grows, whatever it is called.
    const mapped = levelUp({ ...own, hitDice: [{ class: 'Kämpfer', die: 'd10', maximum: 4, remaining: 2 }] }, { cls: FIGHTER, hp: 'average', classes: [{ name: 'Fighter', level: 4 }] }).sheet;
    expect(mapped.hitDice).toEqual([{ class: 'Kämpfer', die: 'd10', maximum: 5, remaining: 3 }]);
  });

  it('proposes a class split from the class text, library names matched, unknown ones kept as written', () => {
    const propose = (over: Partial<FifthEditionCharacterData>) => proposeClassSplit(sheet({ classes: undefined, ...over }), LIBRARY);
    expect(propose({ class: 'fighter 5 / Wizard 3', level: 8 })).toEqual({ classes: [{ name: 'Fighter', level: 5 }, { name: 'Wizard', level: 3 }], unmatched: [], complete: true });
    expect(propose({ class: 'Kämpfer 4 / wizard 2', level: 6 })).toEqual({ classes: [{ name: 'Kämpfer', level: 4 }, { name: 'Wizard', level: 2 }], unmatched: ['Kämpfer'], complete: true });
    expect(propose({ class: 'Paladin', level: 6 })).toEqual({ classes: [{ name: 'Paladin', level: 6 }], unmatched: [], complete: true });
    expect(propose({ class: 'Ranger 3', level: 5 })).toMatchObject({ classes: [{ name: 'Ranger', level: 3 }], complete: false });
    expect(propose({ class: 'Fighter / Wizard', level: 4 })).toMatchObject({ classes: [{ name: 'Fighter', level: 0 }, { name: 'Wizard', level: 0 }], complete: false });
    expect(propose({ class: '', level: 3 })).toEqual({ classes: [], unmatched: [], complete: false });
    // Recorded classes are the proposal.
    expect(proposeClassSplit(sheet(), LIBRARY).classes).toEqual([{ name: 'Wizard', level: 1 }]);
  });

  // Rewritten on 2026-12-12: the pact slots move out of `slots` into a pool of their own, and stay spent.
  it("moves a warlock's pact slots out of the others, keeping the spent ones spent, so the sheet still saves", () => {
    const warlock = sheet({
      class: 'Warlock', level: 2, classes: [{ name: 'Warlock', level: 2 }],
      spellcasting: { slots: { ...sheet().spellcasting!.slots!, '1': { total: 2, expended: 2 } } },
    });
    const { sheet: after } = levelUp(warlock, { cls: WARLOCK, hp: 'average', library: LIBRARY });
    expect(after.spellcasting?.slots?.['1']).toEqual({ total: 0, expended: 0 });
    expect(after.spellcasting?.slots?.['2']).toEqual({ total: 0, expended: 0 });
    expect(after.spellcasting?.pactSlots).toEqual({ total: 2, level: 2, expended: 2 });
  });

  // The spell rows name the class they were learned for since 2026-12-12, for its own prepared maximum.
  it('adds cantrips and spells as rows of the class, linked to the library; names typed before stay', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    const { sheet: after } = levelUp(sheet(), {
      cls: WIZARD, hp: 'average',
      spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1, librarySpellId: id }],
    });
    expect(after.spellcasting?.cantrips).toEqual(['Light']);
    expect(after.spellcasting?.spells).toEqual([{ level: 0, name: 'Fire Bolt', prepared: false, ritual: false, concentration: false, class: 'Wizard' }, { level: 1, name: 'Magic Missile', prepared: false, ritual: false, concentration: false, class: 'Wizard', librarySpellId: id }]);
  });

  it('updates the spell save DC and attack the sheet stores when the proficiency bonus rises', () => {
    const wizard4 = sheet({ level: 4, classes: [{ name: 'Wizard', level: 4 }] });
    const { sheet: after } = levelUp(wizard4, { cls: WIZARD, hp: 'average' });
    expect(after.spellcasting).toMatchObject({ spellSaveDC: 14, spellAttackBonus: 6 });
  });
});

describe('undoLastLevelUp', () => {
  it('gives back the sheet as it was when nothing was changed since', () => {
    const before = sheet();
    const { sheet: after } = levelUp(before, { cls: WIZARD, subclass: EVOCATION, hp: 'average', spells: [{ name: 'Shield', level: 1 }] });
    const undone = undoLastLevelUp(after)!;
    expect(undone.kept).toEqual([]);
    expect(undone.sheet).toEqual(before);
  });

  it('leaves what was changed by hand since, and a feature added by hand', () => {
    const before = sheet();
    const { sheet: after } = levelUp(before, { cls: WIZARD, subclass: EVOCATION, hp: 'average' });
    const edited: FifthEditionCharacterData = {
      ...after,
      hp: { ...after.hp!, maximum: 15, current: 3 },
      featuresAndTraits: [...after.featuresAndTraits!, { name: 'Lucky find', description: '' }],
    };
    const { sheet: undone, kept } = undoLastLevelUp(edited)!;
    expect(kept.sort()).toEqual(['hp.current', 'hp.maximum']);
    expect(undone.hp).toEqual({ maximum: 15, current: 3, temporary: 0 });
    expect(undone.level).toBe(1);
    expect(undone.classes).toEqual([{ name: 'Wizard', level: 1 }]);
    expect(undone.featuresAndTraits).toEqual([{ name: 'Spellcasting', description: '' }, { name: 'Lucky find', description: '' }]);
    expect(undone.levelUps).toBeUndefined();
  });

  it('undoes one level-up at a time, the last first', () => {
    const one = levelUp(sheet(), { cls: WIZARD, hp: 'average' }).sheet;
    const two = levelUp(one, { cls: WIZARD, subclass: EVOCATION, hp: 'average' }).sheet;
    expect(two.levelUps).toHaveLength(2);
    expect(undoLastLevelUp(two)!.sheet).toEqual(one);
    expect(undoLastLevelUp(sheet())).toBeNull();
  });
});

describe('the features it adds carry their origin and mapping', () => {
  it('writes the SRD blocks computed, an instance mapping before them, and undo still finds the entry once a pool is spent', () => {
    // Paladin 2: Divine Smite (an SRD rider); Paladin 1 in the sheet already, Lay on Hands set by hand.
    const paladin = sheet({ class: 'Paladin', classes: [{ name: 'Paladin', level: 1 }], hitDice: [{ class: 'Paladin', die: 'd10', maximum: 1, remaining: 1 }], featuresAndTraits: [] });
    const { sheet: after } = levelUp(paladin, { cls: PALADIN, hp: 'average' });
    const smite = after.featuresAndTraits!.find((f) => typeof f === 'object' && f.name === 'Divine Smite') as unknown as Record<string, unknown>;
    expect(smite).toMatchObject({ origin: { kind: 'class', owner: 'Paladin', level: 2 }, blocksMode: { rider: 'computed' }, rider: { dice: { count: 2, sides: 8 } } });

    const rows = [{ kind: 'class', owner: 'paladin', name: 'divine smite', mapping: { rider: { bonus: 1 } } }];
    const mapped = levelUp(paladin, { cls: PALADIN, hp: 'average', mappings: rows }).sheet;
    expect((mapped.featuresAndTraits!.find((f) => typeof f === 'object' && f.name === 'Divine Smite') as unknown as Record<string, unknown>).rider).toEqual({ bonus: 1 });

    const kept = levelUp(sheet({ class: 'Paladin', classes: [], level: 0, hitDice: [], featuresAndTraits: [] }), { cls: { ...PALADIN, progression: progression(10, 'half', 3, { 1: ['Lay on Hands'] }) }, hp: { roll: 10 } }).sheet;
    const spent = { ...kept, featuresAndTraits: kept.featuresAndTraits!.map((f) => (typeof f === 'object' && f.pool ? { ...f, pool: { ...f.pool, used: 3 } } : f)) };
    expect(undoLastLevelUp(spent)!.sheet.featuresAndTraits).toEqual([]);
  });
  it('gives a superseding feature no second tracker, and a re-sync of what it wrote changes nothing', () => {
    const fighter: LibraryClass = { ...FIGHTER, progression: progression(10, 'none', 3, { 1: ['Second Wind'], 2: ['Action Surge (one use)'], 17: ['Action Surge (two uses)'] }) };
    let s = sheet({ class: 'Fighter', classes: [], level: 0, hitDice: [], featuresAndTraits: [] });
    for (let i = 1; i <= 17; i++) s = levelUp(s, { cls: fighter, hp: i === 1 ? { roll: 10 } : 'average' }).sheet;
    const withUses = (s.featuresAndTraits ?? []).filter((f) => typeof f === 'object' && f.uses);
    expect(withUses.map((f) => [(f as FeatureEntry).name, (f as FeatureEntry).uses!.max])).toEqual([['Second Wind', 1], ['Action Surge (one use)', 2]]);
    expect(s.featuresAndTraits![s.featuresAndTraits!.length - 1]).toEqual({ name: 'Action Surge (two uses)', description: '', origin: { kind: 'class', owner: 'Fighter', level: 17 } });
    expect(resyncFeatures(s, [], {}).changes).toEqual([]);
  });
});

describe('sheetChanges and featureText', () => {
  it('records a list that only grew as what was added, and any other change by leaf', () => {
    expect(sheetChanges({ a: [1, 2], b: { c: 1 } }, { a: [1, 2, 3], b: { c: 2, d: 1 } })).toEqual([
      { path: 'a', added: [3] }, { path: 'b.c', before: 1, after: 2 }, { path: 'b.d', before: undefined, after: 1 },
    ]);
    expect(sheetChanges({ a: [1, 2] }, { a: [2] })).toEqual([{ path: 'a', before: [1, 2], after: [2] }]);
  });

  it("writes an imported book's feature as its name and a pointer to the library, never its text; the SRD's with its text", () => {
    const book: LibraryClass = { ...WIZARD, name: 'Lamplighter', source: 'custom:homebrew', featureTexts: { 'Arcane Tradition': 'Made-up imported text.' } };
    const bookOrder: LibrarySubclass = { ...EVOCATION, name: 'Wick Order', source: 'custom:homebrew' };
    const { sheet: after } = levelUp(sheet({ class: 'Lamplighter', classes: [{ name: 'Lamplighter', level: 1 }], hitDice: [] }), { cls: book, subclass: bookOrder, hp: 'average' });
    expect(after.featuresAndTraits).toEqual([
      { name: 'Spellcasting', description: '' },
      { name: 'Arcane Tradition', description: 'See Lamplighter in the class library.', origin: { kind: 'class', owner: 'Lamplighter', level: 2 } },
      { name: 'Evocation Savant', description: 'See Wick Order in the class library.', origin: { kind: 'subclass', owner: 'Wick Order', level: 2, source: 'custom:homebrew' } },
      { name: 'Sculpt Spells', description: 'See Wick Order in the class library.', origin: { kind: 'subclass', owner: 'Wick Order', level: 2, source: 'custom:homebrew' } },
    ]);
    expect(JSON.stringify(after)).not.toContain('Made-up imported text');
    // A book's subclass of the SRD's class: the class's text, the subclass's pointer.
    const mixed = levelUp(sheet(), { cls: WIZARD, subclass: bookOrder, hp: 'average' }).sheet;
    expect(mixed.featuresAndTraits?.slice(1, 3)).toEqual([
      { name: 'Arcane Tradition', description: 'When you reach 2nd level, you choose an arcane tradition.', origin: { kind: 'class', owner: 'Wizard', level: 2 } },
      { name: 'Evocation Savant', description: 'See Wick Order in the class library.', origin: { kind: 'subclass', owner: 'Wick Order', level: 2, source: 'custom:homebrew' } },
    ]);
  });

  it('prepares a level-up as plain JSON that applies later, unchanged, to the same sheet', () => {
    const before = sheet();
    const choices: LevelUpChoices = { cls: WIZARD, subclass: EVOCATION, hp: { roll: 5 }, spells: [{ name: 'Shield', level: 1 }], at: AT };
    const pending = JSON.parse(JSON.stringify(prepareLevelUp(before, choices)));
    expect(applyLevelUp(before, pending)).toEqual(levelUp(before, choices).sheet);
    expect(before.level).toBe(1);
  });

  it('applies a pending level-up over play since (damage, a hit die spent), and refuses when a field it writes changed', () => {
    const before = sheet();
    const pending = prepareLevelUp(before, { cls: WIZARD, subclass: EVOCATION, hp: 'average' });
    // Hit by 5 and a hit die spent while the level-up waited: the 6 points and the die are added to what is left.
    const played = { ...before, hp: { ...before.hp!, current: 3 }, hitDice: [{ ...before.hitDice![0], remaining: 0 }] };
    const applied = applyLevelUp(played, pending);
    expect(applied.hp).toEqual({ maximum: 14, current: 9, temporary: 0 });
    expect(applied.hitDice).toEqual([{ class: 'Wizard', die: 'd6', maximum: 2, remaining: 1 }]);
    // Undo takes back what was written, so the damage stays.
    expect(undoLastLevelUp(applied)!).toMatchObject({ kept: [], sheet: { hp: { maximum: 8, current: 3 }, hitDice: [{ maximum: 1, remaining: 0 }] } });
    // A field it writes, changed by hand: refused, nothing overwritten.
    expect(() => applyLevelUp({ ...before, hp: { ...before.hp!, maximum: 10 } }, pending)).toThrow(StaleLevelUpError);
    expect(() => applyLevelUp(applyLevelUp(before, pending), pending)).toThrow(StaleLevelUpError);
  });

  it("finds a feature's text by the table's name for it", () => {
    const texts = { 'Song of Rest': 'a', 'Relentless Rage': 'b', 'Wild Shape': 'c' };
    expect(featureText(texts, 'Song of Rest (d8)')).toBe('a');
    expect(featureText(texts, 'Relentless')).toBe('b');
    expect(featureText(texts, 'Wild Shape Improvement')).toBe('c');
    expect(featureText(null, 'Anything')).toBeUndefined();
  });
});

// SRD 5.1: a bard, ranger, sorcerer or warlock may change one spell it knows at each level it gains.
describe('replacing a known spell', () => {
  const row = (name: string, level: number, over = {}) => ({ name, level, prepared: false, ritual: false, concentration: false, ...over });
  const known = [
    row('Hex', 1, { class: 'Warlock' }),
    row('Misty Step', 2, { class: 'Warlock' }),
    row('Burning Hands', 1, { class: 'Warlock', alwaysPrepared: true }),
    row('Faerie Fire', 1, { ability: 'cha' }),
    row('Eldritch Blast', 0, { class: 'Warlock' }),
  ];
  const warlock = () => sheet({
    class: 'Warlock', level: 3, classes: [{ name: 'Warlock', level: 3 }], hitDice: [{ class: 'Warlock', die: 'd8', maximum: 3, remaining: 3 }],
    featuresAndTraits: [], spellcasting: { ...sheet().spellcasting!, class: 'Warlock', ability: 'Charisma', spells: known },
  });
  const swap = { index: 1, name: 'Misty Step', spell: { name: 'Invisibility', level: 2, concentration: true } };
  const up = (from = warlock(), replaceSpell = swap) => levelUp(from, { cls: WARLOCK, hp: 'average', at: AT, replaceSpell });

  it('offers the known spells of the class only: no cantrip, always prepared or feature spell', () => {
    expect(replaceableSpells(warlock(), 'Warlock').map((r) => r.spell.name)).toEqual(['Hex', 'Misty Step']);
    expect(replaceableSpells(warlock(), 'Wizard')).toEqual([]);
    // A class taken now has none, not even the rows that name no class.
    expect(replaceableSpells(sheet({ spellcasting: { ...sheet().spellcasting!, spells: [row('Sleep', 1)] } }), 'Bard')).toEqual([]);
  });

  it('puts the new spell in the old one’s place, with its class', () => {
    const { sheet: after, entry } = up();
    expect(after.spellcasting!.spells!.map((s) => s.name)).toEqual(['Hex', 'Invisibility', 'Burning Hands', 'Faerie Fire', 'Eldritch Blast']);
    expect(after.spellcasting!.spells![1]).toEqual({ name: 'Invisibility', level: 2, prepared: false, ritual: false, concentration: true, class: 'Warlock' });
    expect(entry.choices).toMatchObject({ replacedSpell: { from: 'Misty Step', to: 'Invisibility' } });
  });

  it('keeps the replacement beside spells learned at the same level', () => {
    const { sheet: after } = levelUp(warlock(), { cls: WARLOCK, hp: 'average', at: AT, replaceSpell: swap, spells: [{ name: 'Shatter', level: 2 }] });
    expect(after.spellcasting!.spells!.map((s) => s.name)).toEqual(['Hex', 'Invisibility', 'Burning Hands', 'Faerie Fire', 'Eldritch Blast', 'Shatter']);
  });

  it('brings the old spell back when the level is undone', () => {
    expect(undoLastLevelUp(up().sheet)!.sheet.spellcasting!.spells).toEqual(known);
  });

  it('offers no Mystic Arcanum of a warlock, and a sorcerer row without a class beside another class', () => {
    const arcanum = sheet({ classes: [{ name: 'Warlock', level: 11 }], spellcasting: { ...sheet().spellcasting!, spells: [row('Fireball', 3, { class: 'Warlock' }), row('Eyebite', 6, { class: 'Warlock' })] } });
    expect(replaceableSpells(arcanum, 'Warlock').map((r) => r.spell.name)).toEqual(['Fireball']);
    const two = sheet({ classes: [{ name: 'Fighter', level: 1 }, { name: 'Sorcerer', level: 1 }], spellcasting: { ...sheet().spellcasting!, class: 'Sorcerer', spells: [row('Sleep', 1), row('Faerie Fire', 1, { ability: 'cha' })] } });
    expect(replaceableSpells(two, 'Sorcerer').map((r) => r.spell.name)).toEqual(['Sleep']);
  });

  it('refuses a spell the class may not give up', () => {
    expect(() => up(warlock(), { ...swap, index: 2, name: 'Burning Hands' })).toThrow('cannot be replaced');
    expect(() => up(warlock(), { ...swap, name: 'Hex' })).toThrow('cannot be replaced');
  });
});

// The rows of a subclass as the level-up is sent them, for a sheet that names no book; the book's are invented.
describe('heldSubclassRow', () => {
  const DOMAIN = ['Bonus Proficiency', 'Disciple of Life', 'Channel Divinity: Preserve Life'];
  type Row = LibrarySubclass & { source: string; unlisted?: boolean; otherEdition?: boolean };
  const row = (source: string, features: Array<[number, string]>, over: Partial<Row> = {}): Row => ({ name: 'Life Domain', source, progression: { features: features.map(([level, name]) => ({ level, name })) }, ...over });
  const early = DOMAIN.map((name, i): [number, string] => [i < 2 ? 1 : 2, name]);
  const SRD_LIFE = row('srd', [...early, [6, 'Blessed Healer']]);
  const cleric = (names: string[], description = '') => sheet({ class: 'Cleric', level: 2, featuresAndTraits: names.map((name) => ({ name, description })) });
  const held = (rows: Row[], of: FifthEditionCharacterData) => heldSubclassRow(rows, of, 'Life Domain', 2)?.source;

  it.each([0, 1, 2, 3])('keeps the listed book before a switched-off or another edition\'s one with few early features: %i of them on the sheet', (n) => {
    const on = cleric(DOMAIN.slice(0, n));
    for (const late of [{ unlisted: true }, { otherEdition: true }, { unlisted: true, otherEdition: true }]) {
      expect(held([row('custom:new', [[3, 'Disciple of Life']], late), SRD_LIFE], on)).toBe('srd');
      expect(held([row('custom:new', [[1, 'Disciple of Life']], late), SRD_LIFE], on)).toBe('srd');
    }
  });

  it('takes the switched-off book where the sheet has more of its features', () => {
    const off = row('custom:off', [[1, 'Moss Prayer'], [2, 'Moss Shield']], { unlisted: true });
    expect(held([SRD_LIFE, off], cleric(['Moss Prayer', 'Moss Shield']))).toBe('custom:off');
    expect(held([SRD_LIFE, off], cleric(['Moss Prayer', DOMAIN[0]]))).toBe('srd');
  });

  it('tells a book that names every feature alike by the text on the sheet: the SRD\'s own, or a pointer to the book', () => {
    const book = row('custom:book', early);
    expect(held([book, SRD_LIFE], cleric(DOMAIN, 'You gain proficiency.'))).toBe('srd');
    const pointed = cleric(DOMAIN, 'See Life Domain in the class library.');
    expect(held([SRD_LIFE, book], pointed)).toBe('custom:book');
    expect(held([SRD_LIFE, { ...book, unlisted: true }], pointed)).toBe('custom:book');
  });
});
