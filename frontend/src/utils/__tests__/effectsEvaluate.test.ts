// Added for Mistwarden on 2026-12-12.
/** Evaluating effects (rules/effects/evaluate.ts) into the breakdowns and roll reasons. */
import { describe, expect, it } from 'vitest';
import type { BreakdownTerm } from '../rules/fifthEdition';
import { collectModifiers, rollReasons, sheetModifiers, statTerms, type Effect, type Modifier, type RollSelector, type SourcedModifier } from '../rules/effects';
import { rollDiceExpression, rollDiceTerms } from '../rules/effects/evaluate';
import {
  fifthEditionArmorClassBreakdown,
  fifthEditionSaveBreakdown,
  fifthEditionSkillBreakdown,
  fifthEditionSpeedBreakdown,
  fifthEditionSpellAttackBreakdown,
  fifthEditionSpellSaveDCBreakdown,
  rollModeFor,
  srdFeatureBlocks,
} from '../rules/fifthEdition';

const stat = (score: number) => ({ score });
const base = {
  class: 'Fighter', level: 5, proficiencyBonus: 3, baseSpeed: 30,
  stats: { strength: stat(14), dexterity: stat(14), constitution: stat(16), intelligence: stat(10), wisdom: stat(12), charisma: stat(8) },
};
const sheet = (over: Record<string, unknown> = {}) => ({ ...base, ...over });
const effect = (name: string, ...modifiers: Modifier[]): Effect => ({ name, source: { kind: 'spell', name }, modifiers });
const mods = (...effects: Effect[]): SourcedModifier[] => collectModifiers({ applied: effects });
const chain = { name: 'Chain mail', equipped: true, armor: { kind: 'heavy', base: 16 } };
const leather = { name: 'Leather', equipped: true, armor: { kind: 'light', base: 11 } };
const shield = { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } };

describe('statTerms: bonus', () => {
  it.each<[string, Modifier, Record<string, unknown>, BreakdownTerm[]]>([
    ['a typed amount', { kind: 'bonus', target: 'ac', amount: 2 }, {}, [{ label: 'Test', amount: 2, kind: 'spell' }]],
    ['a formula', { kind: 'bonus', target: 'ac', amount: { ability: 'con' } }, {}, [{ label: 'Test', amount: 3, kind: 'spell' }]],
    ['another target', { kind: 'bonus', target: 'save.all', amount: 2 }, {}, []],
    ['worth 0', { kind: 'bonus', target: 'ac', amount: { class: 'monk' } }, {}, []],
    ['dice only', { kind: 'bonus', target: 'ac', dice: { count: 1, sides: 4 } }, {}, []],
    ['a sheet tag that holds', { kind: 'bonus', target: 'ac', amount: 1, when: ['noBodyArmor'] }, {}, [{ label: 'Test', amount: 1, kind: 'spell' }]],
    ['a sheet tag that fails', { kind: 'bonus', target: 'ac', amount: 1, when: ['noHeavyArmor'] }, { inventory: [chain] }, []],
    ['a roll-context tag', { kind: 'bonus', target: 'ac', amount: 1, when: ['vsMagic'] }, {}, []],
  ])('%s', (_name, modifier, over, expected) => {
    expect(statTerms(['ac'], mods(effect('Test', modifier)), sheet(over))).toEqual(expected);
  });

  it('ignores an effect that is off', () => {
    expect(statTerms(['ac'], mods({ ...effect('Test', { kind: 'bonus', target: 'ac', amount: 2 }), off: true }), sheet())).toEqual([]);
  });
});

describe('the same spell from two casters counts once', () => {
  const speed = (amount: number, extra: Partial<Effect> = {}): Effect => ({ ...effect('Longstrider', { kind: 'bonus', target: 'speed.walk', amount }), duration: { rounds: 600 }, ...extra });
  it.each<[string, Effect[], number[]]>([
    ['the same strength', [speed(10), speed(10)], [10]],
    ['the higher slot, first', [speed(15, { spellLevel: 3 }), speed(10, { spellLevel: 2 })], [15]],
    ['the higher slot, last', [speed(10, { spellLevel: 2 }), speed(15, { spellLevel: 3 })], [15]],
    ['one that is off hides nothing', [speed(10), speed(15, { spellLevel: 9, off: true })], [10]],
    ['another spell adds', [speed(10), speed(5, { name: 'Other' })], [10, 5]],
    ['a concentration with no duration', [speed(10, { duration: undefined, concentration: true }), speed(10, { duration: undefined, concentration: true })], [10]],
    ['a lasting change, with no duration, adds', [speed(-5, { duration: undefined }), speed(-5, { duration: undefined })], [-5, -5]],
    ['a feature adds', [speed(10, { source: { kind: 'feature', name: 'Gift' } }), speed(10, { source: { kind: 'feature', name: 'Gift' } })], [10, 10]],
    ['two marks on two creatures', [speed(1, { markTargetId: 'a' }), speed(1, { markTargetId: 'b' })], [1, 1]],
  ])('%s', (_name, applied, expected) => {
    expect(statTerms(['speed.walk'], mods(...applied), sheet()).map((t) => t.amount)).toEqual(expected);
  });
});

describe('a spell on the sheet by hand and on the table at once counts once', () => {
  const bless = (over: Partial<Effect> = {}): Effect => ({ ...effect('Bless', { kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }), concentration: true, ...over });
  const byHand = (name: string) => sheet({ activeEffects: [{ id: 'a1', name, modifiers: bless().modifiers }] });
  const dice = (data: unknown, ...applied: Effect[]) => rollDiceExpression(rollDiceTerms(['save.all'], collectModifiers({ sheet: data, applied }), data));

  it('the table\'s counts, the sheet\'s entry of the same name does not; alone it does', () => {
    expect(dice(byHand('Bless'), bless())).toBe('+1d4');
    expect(dice(byHand(' bless '), bless())).toBe('+1d4');
    expect(dice(byHand('Bless'))).toBe('+1d4');
    expect(dice(byHand('Bless'), bless({ off: true }))).toBe('+1d4');
  });

  it('another name, or a table effect that is no running spell, adds', () => {
    expect(dice(byHand('Prayer'), bless())).toBe('+1d4+1d4');
    expect(dice(byHand('Bless'), bless({ concentration: undefined }))).toBe('+1d4+1d4');
  });

  it('in a form too: the form sorts out the sheet\'s part alone, never the table\'s', () => {
    const data = { ...byHand('Bless'), class: '', inventory: [{ name: 'Cloak of Protection', equipped: true }], featuresAndTraits: [{ name: 'Brave' }] };
    const ward: Effect = { ...effect('Ward', { kind: 'bonus', target: 'ac', amount: 1 }), source: { kind: 'item', name: 'Ward' } };
    const names = (mind?: 'own' | 'form') => collectModifiers({ sheet: data, applied: [bless(), ward], mind }).map((m) => `${m.source.kind} ${m.effectName}`);
    expect(names()).toEqual(expect.arrayContaining(['feature Brave', 'item Cloak of Protection']));
    expect(names('own')).toEqual(['feature Brave', 'spell Bless', 'item Ward']);
    expect(names('form')).toEqual(['spell Bless', 'item Ward']);
    expect(collectModifiers({ sheet: data, mind: 'form' }).map((m) => m.source.kind)).toEqual(['manual']);
  });

  it('a table effect of that name that carries no modifiers leaves the sheet\'s entry counting', () => {
    expect(dice(byHand('Bless'), bless({ modifiers: [] }))).toBe('+1d4');
  });
});

describe('set: a base of its own against the usual one and against armor', () => {
  const ac = (over: Record<string, unknown>, ...modifiers: Modifier[]) => fifthEditionArmorClassBreakdown(sheet(over), mods(effect('Test', ...modifiers))).total;
  const set = (value: number, ifHigher = true): Modifier => ({ kind: 'set', target: 'ac', value, plusAbility: 'dex', ...(ifHigher && { ifHigher: true }), when: ['noBodyArmor'] });
  it.each<[string, Record<string, unknown>, Modifier, number]>([
    ['wins where higher', {}, set(13), 15],
    ['the usual base wins on a tie', {}, set(10), 12],
    ['the usual base wins where higher', {}, set(8), 12],
    ['without ifHigher it is used even where lower', {}, set(8, false), 10],
    ['not in body armor', { inventory: [chain] }, set(13), 16],
    ['a shield still adds', { inventory: [shield] }, set(13), 17],
  ])('%s', (_name, over, modifier, expected) => {
    expect(ac(over, modifier)).toBe(expected);
  });

  it('names its terms after the source, the added ability second', () => {
    expect(fifthEditionArmorClassBreakdown(sheet(), mods(effect('Mage Armor', set(13)))).terms).toEqual([{ label: 'Mage Armor', amount: 13, base: true }, { label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }]);
  });
});

describe('class features as data: applied by the class, not by the listed name', () => {
  it('gives a Barbarian Unarmored Defense without the feature listed', () => {
    expect(fifthEditionArmorClassBreakdown(sheet({ class: 'Barbarian' })).terms).toEqual([
      { label: 'Base', amount: 10 }, { label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Unarmored Defense (Constitution)', amount: 3 },
    ]);
  });
  it('gives a Fighter who lists Unarmored Defense nothing from the table', () => {
    expect(fifthEditionArmorClassBreakdown(sheet({ featuresAndTraits: ['Unarmored Defense'] })).total).toBe(12);
  });
  it("uses a listed entry's own effects instead of the table's", () => {
    const own = effect('Unarmored Defense', { kind: 'set', target: 'ac', value: 20, ifHigher: true });
    expect(fifthEditionArmorClassBreakdown(sheet({ class: 'Barbarian', featuresAndTraits: [{ name: 'Unarmored Defense', effects: [own] }] })).total).toBe(20);
  });
  it('switched to manual with no effects of its own, the feature gives nothing', () => {
    expect(fifthEditionArmorClassBreakdown(sheet({ class: 'Barbarian', featuresAndTraits: [{ name: 'Unarmored Defense', blocksMode: { effects: 'manual' } }] })).total).toBe(12);
  });
  it('keeps Fast Movement to 5th level and out of heavy armor', () => {
    expect(fifthEditionSpeedBreakdown(sheet({ class: 'Barbarian', level: 5 }))?.total).toBe(40);
    expect(fifthEditionSpeedBreakdown(sheet({ class: 'Barbarian', level: 4 }))?.total).toBe(30);
    expect(fifthEditionSpeedBreakdown(sheet({ class: 'Barbarian', level: 5, inventory: [chain] }))?.total).toBe(30);
  });
});

describe('Ring of Protection, an SRD item mapping', () => {
  const ring = (extra: Record<string, unknown> = {}) => ({ name: 'Ring of Protection', equipped: true, requiresAttunement: true, attuned: true, ...extra });
  const shown = (over: Record<string, unknown>) => ({
    ac: fifthEditionArmorClassBreakdown(sheet(over)).total,
    dex: fifthEditionSaveBreakdown(sheet(over), 'dexterity').total,
  });
  it.each<[string, Record<string, unknown>, { ac: number; dex: number }]>([
    ['none', {}, { ac: 12, dex: 2 }],
    ['equipped and attuned', { inventory: [ring()] }, { ac: 13, dex: 3 }],
    ['not attuned', { inventory: [ring({ attuned: false })] }, { ac: 12, dex: 2 }],
    ['not equipped', { inventory: [ring({ equipped: false })] }, { ac: 12, dex: 2 }],
    ['switched off', { inventory: [ring({ effectsOff: true })] }, { ac: 12, dex: 2 }],
    ['its own acBonus typed, not counted twice', { inventory: [ring({ acBonus: 1 })] }, { ac: 13, dex: 3 }],
    ['with armor', { inventory: [ring(), leather] }, { ac: 14, dex: 3 }],
  ])('%s', (_name, over, expected) => {
    expect(shown(over)).toEqual(expected);
  });
  it('is a term named after the ring, after the save\'s Other', () => {
    expect(fifthEditionSaveBreakdown(sheet({ inventory: [ring()], savingThrows: { dexterity: { otherBonus: 1 } } }), 'dexterity').terms).toEqual([
      { label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Other', amount: 1 }, { label: 'Ring of Protection', amount: 1, kind: 'item', key: 'ring' },
    ]);
  });
});

describe('the other breakdowns take their targets', () => {
  const m = mods(effect('Blessing',
    { kind: 'bonus', target: 'save.wis', amount: 1 },
    { kind: 'bonus', target: 'check.all', amount: 2 },
    { kind: 'bonus', target: 'skill.stealth', amount: 3 },
    { kind: 'bonus', target: 'check.dex', amount: 4 },
    { kind: 'bonus', target: 'spellDC', amount: 5 },
    { kind: 'bonus', target: 'spellAttack', amount: 6 },
    { kind: 'bonus', target: 'speed.walk', amount: 10 },
    { kind: 'bonus', target: 'speed.fly', amount: 30 }));
  const s = sheet({ spellcasting: { ability: 'intelligence' } });
  it.each<[string, () => number | undefined, number]>([
    ['the save named', () => fifthEditionSaveBreakdown(s, 'wisdom', m).total, 1 + 1],
    ['not another save', () => fifthEditionSaveBreakdown(s, 'strength', m).total, 2],
    ['a skill: its own, its ability, all checks', () => fifthEditionSkillBreakdown(s, 'stealth', m).total, 2 + 2 + 3 + 4],
    ['another skill: all checks', () => fifthEditionSkillBreakdown(s, 'arcana', m).total, 0 + 2],
    ['the spell save DC', () => fifthEditionSpellSaveDCBreakdown(s, m).total, 8 + 3 + 0 + 5],
    ['the spell attack', () => fifthEditionSpellAttackBreakdown(s, m).total, 3 + 0 + 6],
    ['the walking speed', () => fifthEditionSpeedBreakdown(s, undefined, m)?.total, 40],
  ])('%s', (_name, value, expected) => {
    expect(value()).toBe(expected);
  });
});

describe('active effects', () => {
  it('read acBase and acBonus through, and their modifiers', () => {
    const data = sheet({ activeEffects: [{ id: 'a', name: 'Mage Armor', acBase: 13 }, { id: 'b', name: 'Shield of Faith', acBonus: 2, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }] }] });
    expect(fifthEditionArmorClassBreakdown(data).terms).toEqual([{ label: 'Mage Armor', amount: 13, base: true }, { label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Shield of Faith', amount: 2, kind: 'effect' }]);
    expect(fifthEditionSaveBreakdown(data, 'charisma').total).toBe(-1 + 1);
  });
  it('are what a breakdown counts when its caller passes nothing', () => {
    const data = sheet({ activeEffects: [{ id: 'b', name: 'Shield of Faith', acBonus: 2 }] });
    expect(fifthEditionArmorClassBreakdown(data)).toEqual(fifthEditionArmorClassBreakdown(data, sheetModifiers(data)));
  });
});

describe('rollReasons and rollModeFor', () => {
  const roll = (mode: 'adv' | 'dis' | 'fail' | 'success', on: RollSelector, when?: Array<'vsMagic' | 'noShield'>): Modifier => ({ kind: 'roll', on, mode, ...(when && { when }) });
  it.each<[string, Modifier, Parameters<typeof rollReasons>[0], Parameters<typeof rollReasons>[2], unknown[]]>([
    ['advantage on its roll', roll('adv', { kind: 'save' }), { kind: 'save', ability: 'dex' }, {}, [{ label: 'Test', effect: 'adv' }]],
    ['not on another kind', roll('adv', { kind: 'save' }), { kind: 'check' }, {}, []],
    ['only its ability', roll('dis', { kind: 'check', ability: 'str' }), { kind: 'check', ability: 'dex' }, {}, []],
    ['an automatic failure', roll('fail', { kind: 'save', ability: 'str' }), { kind: 'save', ability: 'str' }, {}, [{ label: 'Test', effect: 'fail' }]],
    ['an unknown context: conditional', roll('adv', { kind: 'save' }, ['vsMagic']), { kind: 'save' }, {}, [{ label: 'Test', effect: 'adv', conditional: 'against magic' }]],
    ['a context that holds', roll('adv', { kind: 'save' }, ['vsMagic']), { kind: 'save' }, { vsMagic: true }, [{ label: 'Test', effect: 'adv' }]],
    ['a context that does not hold', roll('adv', { kind: 'save' }, ['vsMagic']), { kind: 'save' }, { vsMagic: false }, []],
    ['an automatic success', roll('success', { kind: 'death' }), { kind: 'death' }, {}, [{ label: 'Test', effect: 'success' }]],
  ])('%s', (_name, modifier, sel, ctx, expected) => {
    expect(rollReasons(sel, mods(effect('Test', modifier)), ctx)).toEqual(expected);
  });

  it('counts extra reasons with the conditions, a conditional one shown but not counted', () => {
    expect(rollModeFor({ kind: 'save', extra: [{ label: 'Test', effect: 'adv' }] }).mode).toBe('advantage');
    expect(rollModeFor({ kind: 'save', conditions: ['poisoned'], extra: [{ label: 'Test', effect: 'dis' }] }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'save', extra: [{ label: 'Test', effect: 'adv', conditional: 'against magic' }] }).mode).toBe('normal');
  });
});

describe('the folded SRD table keeps the blocks offered', () => {
  it.each([
    ['Lay on Hands', { pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' } }],
    ['Fighting Style: Great Weapon Fighting', { reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } }],
    ['Sneak Attack (2d6)', { rider: { dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' } }],
    ['Lucky', { reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } }],
    ['Second Wind', undefined],
    ['Unarmored Defense', undefined],
  ])('%s', (name, expected) => {
    expect(srdFeatureBlocks(name)).toEqual(expected);
  });
});
