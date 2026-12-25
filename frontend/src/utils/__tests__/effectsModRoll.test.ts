// Added for Mistwarden on 2026-12-12.
/**
 * What SRD features give a sheet's numbers (MOD) and its rolls (ROLL):
 * proficiencies and half proficiencies in the breakdowns, initiative, Armor
 * Class, hit points and scores as levels are taken, and the reasons a roll
 * gets, with a context the sheet cannot know shown as an "if" and never counted.
 */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { abilityScoreBonus, checkTerms, deathSaveBonus, hpMaxPerLevelBonus, rollNotes, rollReasons, sheetModifiers, sheetRollReasons, type RollSelector } from '../rules/effects';
import { fifthEditionArmorClassBreakdown, fifthEditionCustomSkillBonus, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, rollModeFor } from '../rules/fifthEdition';
import { fifthEditionInitiativeBreakdown, fifthEditionInitiativeModifier, INITIATIVE_ROLL, resolveCharacterInitiative } from '../rules/initiative';
import { applyRollMode } from '../rollModes';
import { levelUp, type ClassProgression, type LibraryClass } from '../levelUp';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const base = (over: Record<string, unknown> = {}) => ({
  class: 'Bard', level: 5, proficiencyBonus: 3, baseSpeed: 30,
  classes: [{ name: 'Bard', level: 5 }],
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(12), charisma: stat(16) },
  skills: { athletics: { proficient: false, expertise: false }, acrobatics: { proficient: true, expertise: false }, stealth: { proficient: false, expertise: true }, perception: { proficient: false, expertise: false } },
  savingThrows: { wisdom: { proficient: false }, dexterity: { proficient: true }, constitution: { proficient: false } },
  ...over,
});
const labelled = (b: { terms: Array<{ label: string; amount: number }> }, label: string) => b.terms.find((t) => t.label === label)?.amount;

describe('Jack of All Trades (Bard 2) and Remarkable Athlete', () => {
  it('adds half the proficiency bonus, rounded down, to a skill without proficiency, in the breakdown with its name', () => {
    const b = fifthEditionSkillBreakdown(base(), 'perception');
    expect(labelled(b, 'Jack of All Trades')).toBe(1);
    expect(b.total).toBe(1 + 1);
  });

  it('adds nothing to a skill with proficiency or expertise, to a save, or below 2nd level', () => {
    expect(labelled(fifthEditionSkillBreakdown(base(), 'acrobatics'), 'Jack of All Trades')).toBeUndefined();
    expect(labelled(fifthEditionSkillBreakdown(base(), 'stealth'), 'Jack of All Trades')).toBeUndefined();
    expect(labelled(fifthEditionSaveBreakdown(base(), 'constitution'), 'Jack of All Trades')).toBeUndefined();
    const first = base({ classes: [{ name: 'Bard', level: 1 }], level: 1, proficiencyBonus: 2 });
    expect(labelled(fifthEditionSkillBreakdown(first, 'perception'), 'Jack of All Trades')).toBeUndefined();
  });

  it('counts for a plain ability check and for initiative', () => {
    expect(checkTerms(base(), 'str', sheetModifiers(base()))).toEqual([{ label: 'Jack of All Trades', amount: 1, kind: 'feature', key: 'class:bard' }]);
    const init = fifthEditionInitiativeBreakdown(base());
    expect(init.terms).toEqual([{ label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Jack of All Trades', amount: 1, kind: 'feature', key: 'class:bard' }]);
    expect(fifthEditionInitiativeModifier(base())).toBe(3);
  });

  it('Remarkable Athlete rounds up, on Strength, Dexterity and Constitution only, and does not stack with Jack of All Trades', () => {
    const champion = base({ class: 'Fighter', classes: [{ name: 'Fighter', level: 7 }], level: 7, featuresAndTraits: [{ name: 'Remarkable Athlete' }] });
    expect(labelled(fifthEditionSkillBreakdown(champion, 'athletics'), 'Remarkable Athlete')).toBe(2);
    expect(labelled(fifthEditionSkillBreakdown(champion, 'perception'), 'Remarkable Athlete')).toBeUndefined();
    expect(fifthEditionInitiativeBreakdown(champion).terms[1]).toEqual({ label: 'Remarkable Athlete', amount: 2, kind: 'feature', key: 'class:fighter' });
    const both = base({ featuresAndTraits: [{ name: 'Remarkable Athlete' }] });
    expect(fifthEditionSkillBreakdown(both, 'athletics').terms.filter((t) => ['Jack of All Trades', 'Remarkable Athlete'].includes(t.label))).toEqual([{ label: 'Remarkable Athlete', amount: 2, kind: 'feature', key: 'class:fighter' }]);
  });

  it('leaves the stored initiative out: a stored total with effects would be read back as other bonus', () => {
    expect(fifthEditionInitiativeModifier(base(), [])).toBe(2);
  });
});

describe('Slippery Mind and Diamond Soul', () => {
  const rogue = (level: number) => base({ class: 'Rogue', classes: [{ name: 'Rogue', level }], level, proficiencyBonus: 5 });
  it('Slippery Mind gives proficiency in Wisdom saves from 15th level', () => {
    expect(labelled(fifthEditionSaveBreakdown(rogue(15), 'wisdom'), 'Slippery Mind')).toBe(5);
    expect(labelled(fifthEditionSaveBreakdown(rogue(14), 'wisdom'), 'Slippery Mind')).toBeUndefined();
    expect(labelled(fifthEditionSaveBreakdown(rogue(15), 'constitution'), 'Slippery Mind')).toBeUndefined();
  });

  it('adds nothing where the sheet is proficient already', () => {
    const own = rogue(15);
    own.savingThrows.wisdom.proficient = true;
    expect(labelled(fifthEditionSaveBreakdown(own, 'wisdom'), 'Slippery Mind')).toBeUndefined();
  });

  it('Diamond Soul gives proficiency in every save from 14th level', () => {
    const monk = base({ class: 'Monk', classes: [{ name: 'Monk', level: 14 }], level: 14, proficiencyBonus: 5 });
    expect(labelled(fifthEditionSaveBreakdown(monk, 'constitution'), 'Diamond Soul')).toBe(5);
    expect(labelled(fifthEditionSaveBreakdown(monk, 'dexterity'), 'Diamond Soul')).toBeUndefined();
  });
});

describe('Draconic Resilience', () => {
  const sorcerer = (over: Record<string, unknown> = {}) => base({ class: 'Sorcerer', classes: [{ name: 'Sorcerer', level: 3 }], level: 3, featuresAndTraits: [{ name: 'Draconic Resilience' }], ...over });
  const armor = (kind: string, name: string) => ({ name, equipped: true, armor: { kind, base: kind === 'shield' ? 2 : 14 } });
  it('is 13 + Dexterity without armor, where that beats 10 + Dexterity', () => {
    expect(fifthEditionArmorClassBreakdown(sorcerer()).terms).toEqual([{ label: 'Draconic Resilience', amount: 13, base: true }, { label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }]);
  });
  it('is not used in armor, and a shield adds to it as to any base', () => {
    expect(labelled(fifthEditionArmorClassBreakdown(sorcerer({ inventory: [armor('medium', 'Scale mail')] })), 'Draconic Resilience')).toBeUndefined();
    expect(fifthEditionArmorClassBreakdown(sorcerer({ inventory: [armor('shield', 'Shield')] })).total).toBe(13 + 2 + 2);
  });
  it('adds one hit point per sorcerer level taken, and for no other class', () => {
    const data = sorcerer();
    expect(hpMaxPerLevelBonus(data, sheetModifiers(data), 'Sorcerer')).toBe(1);
    expect(hpMaxPerLevelBonus(data, sheetModifiers(data), 'Fighter')).toBe(0);
  });
});

const progression = (hitDie: number): ClassProgression => ({ hitDie, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) });
const SORCERER: LibraryClass = { name: 'Sorcerer', source: 'srd', progression: progression(6) };
const BARBARIAN: LibraryClass = { name: 'Barbarian', source: 'srd', progression: progression(12) };
const BARD: LibraryClass = { name: 'Bard', source: 'srd', progression: progression(8) };
const sheetOf = (over: Partial<FifthEditionCharacterData>): FifthEditionCharacterData => ({
  characterName: 'Test', race: 'Human', proficiencyBonus: 2, hitDice: [], featuresAndTraits: [],
  stats: { strength: stat(20), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(12), charisma: stat(10) },
  savingThrows: {}, hp: { maximum: 20, current: 20, temporary: 0 },
  ...over,
} as unknown as FifthEditionCharacterData);

describe('what a level taken adds', () => {
  it('Draconic Resilience and Dwarven Toughness add a hit point each level, in the hit point gain', () => {
    const sorcerer = sheetOf({ class: 'Sorcerer', level: 2, classes: [{ name: 'Sorcerer', level: 2 }], featuresAndTraits: [{ name: 'Draconic Resilience', description: '' }, { name: 'Dwarven Toughness', description: '' }], hitDice: [{ class: 'Sorcerer', die: 'd6', maximum: 2, remaining: 2 }] });
    const entry = levelUp(sorcerer, { cls: SORCERER, hp: 'average' });
    // average d6 (4) + Constitution (+2) + 1 + 1
    expect(entry.sheet.hp?.maximum).toBe(20 + 4 + 2 + 2);
    expect(entry.sheet.hp?.current).toBe(28);
  });

  it('adds no hit point for a level in another class', () => {
    const sorcerer = sheetOf({ class: 'Sorcerer', level: 2, classes: [{ name: 'Sorcerer', level: 2 }], featuresAndTraits: [{ name: 'Draconic Resilience', description: '' }], hitDice: [{ class: 'Sorcerer', die: 'd6', maximum: 2, remaining: 2 }] });
    const entry = levelUp(sorcerer, { cls: BARBARIAN, hp: 'average' });
    expect(entry.sheet.hp?.maximum).toBe(20 + 7 + 2);
  });

  it('Primal Champion raises Strength and Constitution by 4, once, to at most 24', () => {
    const barbarian = sheetOf({ class: 'Barbarian', level: 19, proficiencyBonus: 6, classes: [{ name: 'Barbarian', level: 19 }], hitDice: [{ class: 'Barbarian', die: 'd12', maximum: 19, remaining: 19 }] });
    const after = levelUp(barbarian, { cls: BARBARIAN, hp: 'average' }).sheet;
    expect(after.stats.strength).toEqual({ score: 24, modifier: 7 });
    expect(after.stats.constitution).toEqual({ score: 18, modifier: 4 });
    // the bonus is the feature's, read from the sheet: the level before it gives none, so only the level taken raises
    expect(abilityScoreBonus(barbarian, 'str')).toBe(0);
    expect(abilityScoreBonus(after, 'str')).toBe(4);
  });
});

describe('Stone of Good Luck: +1 to ability checks and saving throws (SRD 5.1, Luckstone)', () => {
  const data = base({ inventory: [{ name: 'Stone of Good Luck (Luckstone)', equipped: true, requiresAttunement: true, attuned: true }], customSkills: [{ name: 'Dice Set', ability: 'wisdom' }] });
  it.each([
    ['a skill check', fifthEditionSkillBreakdown(data, 'perception').terms],
    ['a plain ability check', checkTerms(data, 'str', sheetModifiers(data))],
    ['initiative', fifthEditionInitiativeBreakdown(data).terms],
    ['a saving throw', fifthEditionSaveBreakdown(data, 'wisdom').terms],
  ])('adds 1 to %s', (_what, terms) => {
    expect(terms.find((t) => t.label === 'Stone of Good Luck (Luckstone)' || t.label === 'Stone of Good Luck')).toMatchObject({ amount: 1 });
  });
  it('adds 1 to a death saving throw, which is a saving throw', () => {
    expect(deathSaveBonus(data)).toBe(1);
    expect(deathSaveBonus(base())).toBe(0);
  });
  it('adds 1 to a custom skill and nothing to an attack or the armor class', () => {
    expect(fifthEditionCustomSkillBonus(data, { name: 'Dice Set', ability: 'wisdom' })).toBe(1 + 1 + 1);
    expect(fifthEditionArmorClassBreakdown(data).terms.some((t) => t.label.startsWith('Stone'))).toBe(false);
  });
});

describe('hit points per level are added once', () => {
  const dwarf = (over: Partial<FifthEditionCharacterData> = {}) => sheetOf({ class: 'Sorcerer', level: 1, classes: [{ name: 'Sorcerer', level: 1 }], hitDice: [{ class: 'Sorcerer', die: 'd6', maximum: 1, remaining: 1 }], ...over });
  it('a feature listed twice, or in both lists the sheet keeps, counts once; three levels give +1 each', () => {
    const twice = dwarf({ featuresAndTraits: [{ name: 'Dwarven Toughness', description: '' }, { name: 'Dwarven Toughness (Hill Dwarf)', description: '' }] });
    let sheet = twice;
    for (let i = 0; i < 3; i++) sheet = levelUp(sheet, { cls: SORCERER, hp: 'average' }).sheet;
    expect(sheet.hp?.maximum).toBe(20 + 3 * (4 + 2 + 1));
  });
  it('a feature with its own effects replaces the mapping, it does not add to it', () => {
    const own = [{ name: 'Dwarven Toughness', source: { kind: 'feature', name: 'Dwarven Toughness' }, modifiers: [{ kind: 'bonus', target: 'hpMaxPerLevel', amount: 2 }] }];
    const sheet = levelUp(dwarf({ featuresAndTraits: [{ name: 'Dwarven Toughness', description: '', effects: own }] as never }), { cls: SORCERER, hp: 'average' }).sheet;
    expect(sheet.hp?.maximum).toBe(20 + 4 + 2 + 2);
  });
});

describe('a built and levelled Bard counts Jack of All Trades once', () => {
  it('keeps the stored initiative free of effects through a level-up', () => {
    const bard = sheetOf({ class: 'Bard', level: 1, classes: [{ name: 'Bard', level: 1 }], initiative: 2, hitDice: [{ class: 'Bard', die: 'd8', maximum: 1, remaining: 1 }] });
    const next = levelUp(bard, { cls: BARD, hp: 'average' }).sheet;
    expect(next.initiative).toBe(2);
    expect(fifthEditionInitiativeBreakdown(next).terms.filter((t) => t.label === 'Jack of All Trades')).toEqual([{ label: 'Jack of All Trades', amount: 1, kind: 'feature', key: 'class:bard' }]);
  });
});

describe('roll reasons from features', () => {
  const sel = (over: RollSelector): RollSelector => over;
  const rogue = (level: number, over: Record<string, unknown> = {}) => base({ class: 'Rogue', classes: [{ name: 'Rogue', level }], level, ...over });
  const reasons = (data: unknown, on: RollSelector) => sheetRollReasons(data, on, sheetModifiers(data));

  it('Danger Sense: advantage on Dexterity saves that waits for "an effect you can see", counted only once told', () => {
    const barbarian = base({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 2 }], level: 2 });
    const asked = reasons(barbarian, sel({ kind: 'save', ability: 'dex' }));
    expect(asked).toEqual([{ label: 'Danger Sense', effect: 'adv', conditional: 'against effects you can see' }]);
    expect(rollModeFor({ kind: 'save', ability: 'dexterity', extra: asked }).mode).toBe('normal');
    const told = sheetRollReasons(barbarian, sel({ kind: 'save', ability: 'dex' }), sheetModifiers(barbarian), { vsSeenEffect: true });
    expect(rollModeFor({ kind: 'save', ability: 'dexterity', extra: told }).mode).toBe('advantage');
    expect(reasons(barbarian, sel({ kind: 'save', ability: 'str' }))).toEqual([]);
  });

  it('Feral Instinct: advantage on initiative only, in the roll the server makes too', () => {
    const barbarian = base({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 7 }], level: 7 });
    expect(reasons(barbarian, INITIATIVE_ROLL)).toEqual([{ label: 'Feral Instinct', effect: 'adv' }]);
    expect(reasons(barbarian, sel({ kind: 'check', ability: 'dex', skill: 'stealth' }))).toEqual([]);
    const rolled = resolveCharacterInitiative('FIFTH_EDITION', barbarian, { automation: {}, rules: {}, tokenConditions: [] });
    expect(rolled).toMatchObject({ kind: 'roll', expression: expect.stringMatching(/^2d20kh1/) });
    // the sheet without the feature rolls one d20
    expect(resolveCharacterInitiative('FIFTH_EDITION', base(), { automation: {}, rules: {}, tokenConditions: [] })).toMatchObject({ expression: expect.stringMatching(/^1d20/) });
  });

  it('Reliable Talent: a floor of 10 on a check that includes the proficiency bonus, not on a plain check or another skill', () => {
    const data = rogue(11);
    expect(reasons(data, sel({ kind: 'check', ability: 'dex', skill: 'acrobatics' }))).toEqual([{ label: 'Reliable Talent', effect: 'min', amount: 10 }]);
    expect(reasons(data, sel({ kind: 'check', ability: 'dex', skill: 'stealth' }))).toEqual([{ label: 'Reliable Talent', effect: 'min', amount: 10 }]);
    expect(reasons(data, sel({ kind: 'check', ability: 'wis', skill: 'perception' }))).toEqual([]);
    expect(reasons(data, sel({ kind: 'check', ability: 'str' }))).toEqual([]);
    expect(reasons(data, INITIATIVE_ROLL)).toEqual([]);
  });

  it('Indomitable Might: the Strength score is the least a Strength check totals', () => {
    const data = base({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 18 }], level: 18, stats: { ...base().stats, strength: stat(22) } });
    expect(reasons(data, sel({ kind: 'check', ability: 'str', skill: 'athletics' }))).toEqual([{ label: 'Indomitable Might', effect: 'minTotal', amount: 22 }]);
    expect(reasons(data, sel({ kind: 'check', ability: 'dex' }))).toEqual([]);
  });

  it('Elusive: no advantage on attacks against the rogue, taken off every other source', () => {
    const elusive = reasons(rogue(18), sel({ kind: 'attackAgainst' }));
    expect(elusive).toEqual([{ label: 'Elusive', effect: 'noAdv' }]);
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['restrained'], extra: elusive }).mode).toBe('normal');
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['restrained'] }).mode).toBe('advantage');
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['restrained', 'blinded'], extra: elusive }).mode).toBe('normal');
  });

  it('Supreme Sneak waits for "moved half speed or less"', () => {
    const thief = rogue(9, { featuresAndTraits: [{ name: 'Supreme Sneak' }] });
    expect(reasons(thief, sel({ kind: 'check', ability: 'dex', skill: 'stealth' }))).toEqual([{ label: 'Supreme Sneak', effect: 'adv', conditional: 'when you moved no more than half your speed' }]);
    expect(reasons(thief, sel({ kind: 'check', ability: 'dex', skill: 'acrobatics' }))).toEqual([]);
  });

  it.each<[string, string, RollSelector, string]>([
    ['Brave', 'Brave', { kind: 'save', ability: 'wis' }, 'against being frightened'],
    ['Fey Ancestry', 'Fey Ancestry', { kind: 'save', ability: 'cha' }, 'against being charmed'],
    ['Dwarven Resilience', 'Dwarven Resilience', { kind: 'save', ability: 'con' }, 'against poison'],
    ['Gnome Cunning', 'Gnome Cunning', { kind: 'save', ability: 'wis' }, 'against magic'],
  ])('%s: advantage on the save, said against its context and not counted until told', (_n, feature, on, conditional) => {
    const data = base({ featuresAndTraits: [{ name: feature }] });
    expect(reasons(data, on)).toEqual([{ label: feature, effect: 'adv', conditional }]);
    expect(rollModeFor({ kind: 'save', extra: reasons(data, on) }).mode).toBe('normal');
  });

  it('Gnome Cunning leaves Strength, Dexterity and Constitution saves alone', () => {
    const data = base({ featuresAndTraits: [{ name: 'Gnome Cunning' }] });
    for (const ability of ['str', 'dex', 'con'] as const) expect(reasons(data, sel({ kind: 'save', ability }))).toEqual([]);
  });

  it('an effect the sheet carries by hand gives its roll reason, and one switched off gives none', () => {
    const modifiers = [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv' }];
    expect(rollReasons({ kind: 'save' }, sheetModifiers(base({ activeEffects: [{ id: 'a', name: 'Test', modifiers }] })), {})).toEqual([{ label: 'Test', effect: 'adv' }]);
    expect(rollReasons({ kind: 'save' }, sheetModifiers(base({ featuresAndTraits: [{ name: 'Brave', effects: [{ name: 'Brave', source: { kind: 'feature', name: 'Brave' }, modifiers, off: true }] }] })), {})).toEqual([]);
  });
});

describe('custom skills (tools)', () => {
  it('take half the proficiency bonus without proficiency, and tell Reliable Talent a proficient one includes it', () => {
    const data = base({ customSkills: [{ name: "Thieves' Tools", ability: 'dexterity', proficient: true }, { name: 'Dice Set', ability: 'wisdom', proficient: false }] });
    expect(fifthEditionCustomSkillBonus(data, { name: 'Dice Set', ability: 'wisdom' })).toBe(1 + 1);
    expect(fifthEditionCustomSkillBonus(data, { name: "Thieves' Tools", ability: 'dexterity', proficient: true })).toBe(2 + 3);
    const rogue = { ...data, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], level: 11 };
    expect(sheetRollReasons(rogue, { kind: 'check', ability: 'dex', skill: "Thieves' Tools" }, sheetModifiers(rogue))).toEqual([{ label: 'Reliable Talent', effect: 'min', amount: 10 }]);
    expect(sheetRollReasons(rogue, { kind: 'check', ability: 'wis', skill: 'Dice Set' }, sheetModifiers(rogue))).toEqual([]);
  });

  it('leave "includes the proficiency bonus" open for a check that names neither ability nor skill', () => {
    const rogue = base({ class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], level: 11 });
    expect(sheetRollReasons(rogue, { kind: 'check' }, sheetModifiers(rogue))).toEqual([{ label: 'Reliable Talent', effect: 'min', amount: 10, conditional: 'when the check includes your proficiency bonus' }]);
  });
});

describe('the notes a roll shows with its breakdown', () => {
  it('says what waits on a context, a floor and no advantage, never counting them', () => {
    const rogue = base({ class: 'Rogue', classes: [{ name: 'Rogue', level: 18 }], level: 18, featuresAndTraits: [{ name: 'Brave' }] });
    expect(rollNotes(rogue, { kind: 'save', ability: 'wis' }, sheetModifiers(rogue))).toEqual(['Advantage against being frightened: Brave']);
    expect(rollNotes(rogue, { kind: 'check', ability: 'dex', skill: 'acrobatics' }, sheetModifiers(rogue))).toEqual(['A d20 counts as at least 10: Reliable Talent']);
    expect(rollNotes(rogue, { kind: 'attackAgainst' }, sheetModifiers(rogue))).toEqual(['No advantage: Elusive']);
    expect(rollNotes(rogue, { kind: 'check', ability: 'str' }, sheetModifiers(rogue))).toEqual([]);
  });
});

describe('applyRollMode with features', () => {
  const barbarian = base({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 7 }], level: 7 });
  const gnome = base({ featuresAndTraits: [{ name: 'Gnome Cunning' }] });
  const conditions = (data: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ kind: 'save' as const, ability: 'wisdom' as const, sheet: data, effects: sheetModifiers(data), automation: {}, rules: {}, conditions: [] as string[], ...over });

  it('rolls initiative with advantage from Feral Instinct and names it', () => {
    const rolled = applyRollMode('1d20+2', 'Initiative', 'normal', 'FIFTH_EDITION', conditions(barbarian, { kind: 'check', ability: 'dexterity', skill: 'initiative' }));
    expect(rolled.expression).toBe('2d20kh1+2');
    expect(rolled.purpose).toBe('Initiative (Advantage: Feral Instinct)');
  });

  it('rolls as it was where a feature waits on a context, keeping its reason for the sheet to show', () => {
    const rolled = applyRollMode('1d20+1', 'Wisdom Saving Throw', 'normal', 'FIFTH_EDITION', conditions(gnome));
    expect(rolled).toMatchObject({ expression: '1d20+1', purpose: 'Wisdom Saving Throw', reasons: [{ label: 'Gnome Cunning', effect: 'adv', conditional: 'against magic' }] });
  });

  it('rolls in the mode once the table says the context holds', () => {
    const rolled = applyRollMode('1d20+1', 'Wisdom Saving Throw', 'normal', 'FIFTH_EDITION', conditions(gnome, { situation: { context: ['vsMagic'] } }));
    expect(rolled.expression).toBe('2d20kh1+1');
    expect(rolled.purpose).toBe('Wisdom Saving Throw (Advantage: Gnome Cunning)');
  });

  it('rolls the dice as they are under a floor: it is told with the breakdown, not applied', () => {
    const rogue = base({ class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], level: 11 });
    const rolled = applyRollMode('1d20+6', 'Acrobatics Check', 'normal', 'FIFTH_EDITION', conditions(rogue, { kind: 'check', ability: 'dexterity', skill: 'acrobatics' }));
    expect(rolled).toMatchObject({ expression: '1d20+6', purpose: 'Acrobatics Check' });
  });

  it('counts nothing where the campaign keeps conditions on rolls manual', () => {
    const rolled = applyRollMode('1d20+2', 'Initiative', 'normal', 'FIFTH_EDITION', conditions(barbarian, { kind: 'check', ability: 'dexterity', skill: 'initiative', automation: { conditionsOnRolls: 'manual' } }));
    expect(rolled).toEqual({ expression: '1d20+2', purpose: 'Initiative' });
  });
});
