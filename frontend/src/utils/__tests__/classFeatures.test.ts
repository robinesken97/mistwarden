// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features on the sheet's side: the riders offered on a damage roll (Rage in heavy armor, Improved Divine
 * Smite on from the start), a rage that starts while concentrating, the rages of a barbarian 20, and the bonus actions.
 */
import { describe, expect, it } from 'vitest';
import { addableRiders } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { riderState } from '@/components/sheet/tab-sheet/fight/model';
import { bonusActions, bonusMoves } from '@/utils/bonusMoves';
import type { CombatState } from '@/types';
import { alwaysPicks, damageRiderOptions, riderNeedHolds } from '@/utils/featureBlocks';
import { getCharacterRolls } from '@/utils/characterRolls';
import type { EffectView } from '@/types/effects';
import { addFeaturesWithUses, knownFeatureUses, takeRest } from '@/utils/featureUses';
import { deriveAttacks, sheetModifiers, stateEffect, type Effect } from '@/utils/rules/effects';
import { addEffect } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 16, modifier: 3 }]));
const sheet = (name: string, level: number, extra: object = {}) => ({ class: name, level, classes: [{ name, level }], stats, proficiencyBonus: 4, ...extra }) as unknown as Sheet;
const plate = { name: 'Plate', kind: 'armor', equipped: true };
const features = (...entries: object[]) => ({ featuresAndTraits: entries.map((e) => ({ description: '', ...e })) });

const smites = features(
  { name: 'Divine Smite', rider: { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 }, type: 'radiant' } },
  { name: 'Improved Divine Smite', rider: { dice: { count: 1, sides: 8 }, type: 'radiant', always: true } },
  { name: 'Lifedrinker', rider: { bonus: { ability: 'cha', min: 1 }, type: 'necrotic' } },
  { name: 'Rage', rider: { bonus: 2, when: ['noHeavyArmor'] } },
);
const paladin = sheet('Paladin', 11, { ...smites, inventory: [{ name: 'Longsword', equipped: true }, { name: 'Longbow', equipped: true }], spellcasting: { slots: { 1: { total: 4, expended: 0 } } } });
const attack = (name: string) => deriveAttacks(paladin, sheetModifiers(paladin)).find((a) => a.name === name)!;

describe('damage riders', () => {
  it('Rage damage is not offered in heavy armor', () => {
    const offered = (inventory: object[]) => damageRiderOptions(sheet('Barbarian', 9, { ...features({ name: 'Rage', rider: { bonus: 3 } }), inventory })).map((o) => o.name);
    expect(offered([])).toEqual(['Rage']);
    expect(offered([plate])).toEqual([]);
  });

  it('Rage damage is on by itself while the rage is, by the table or by hand, and a switch that is off otherwise', () => {
    // As sheets have it stored, from before the block said so.
    const barbarian = (more: object = {}) => sheet('Barbarian', 9, { ...features({ name: 'Rage', rider: { bonus: 3, when: ['noHeavyArmor'] } }), ...more });
    const table = [{ name: 'Rage', source: { kind: 'feature' as const, name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }];
    const on = (data: ReturnType<typeof barbarian>, applied: typeof table = []) => alwaysPicks<{ name: string; id: string }>([], damageRiderOptions(data, { applied })).map((p) => p.name);
    expect(on(barbarian())).toEqual([]);
    expect(damageRiderOptions(barbarian()).map((o) => o.name)).toEqual(['Rage']);
    expect(on(barbarian(), table)).toEqual(['Rage']);
    expect(on(barbarian({ activeEffects: [{ id: 'r', name: 'Rage' }] }))).toEqual(['Rage']);
    expect(on(barbarian({ inventory: [plate] }), table)).toEqual([]);
    // The DM's roll picker, with the table's effects as they are sent.
    const axe = barbarian({ stats: { strength: { score: 16, modifier: 3 } }, inventory: [{ name: 'Greataxe', equipped: true, quantity: 1 }] });
    const damage = (applied: EffectView[]) => getCharacterRolls('FIFTH_EDITION', axe, deriveAttacks(axe, sheetModifiers(axe)), applied).combat.find((r) => r.label.startsWith('Greataxe (Damage'))?.expression;
    expect(damage([])).toBe('1d12+3');
    expect(damage([{ id: 'e', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false, effect: table[0] }])).toBe('1d12+3+3');
  });

  it('a paladin 11 has Improved Divine Smite on for a longsword, not for a longbow; every other rider is off', () => {
    const on = (name: string) => alwaysPicks<{ name: string; id: string }>([], addableRiders(attack(name), paladin)).map((p) => p.name);
    expect(addableRiders(attack('Longsword'), paladin).map((o) => o.name)).toEqual(['Divine Smite', 'Improved Divine Smite', 'Lifedrinker', 'Rage']);
    expect(on('Longsword')).toEqual(['Improved Divine Smite']);
    expect(on('Longbow')).toEqual([]);
    // "A melee weapon": a fist is none, so neither smite is offered on it.
    expect(on('Unarmed Strike')).toEqual([]);
    expect(addableRiders(attack('Unarmed Strike'), paladin).map((o) => o.name)).toEqual(['Lifedrinker', 'Rage']);
  });

  it('a feature the sheet lists twice adds its dice once', () => {
    const again = { name: 'Improved Divine Smite', description: 'Typed again.', rider: { dice: { count: 1, sides: 8 }, type: 'radiant', always: true } };
    const twice = { ...paladin, featuresAndTraits: [...paladin.featuresAndTraits!, again] } as unknown as Sheet;
    expect(addableRiders(attack('Longsword'), twice).filter((o) => o.name === 'Improved Divine Smite')).toHaveLength(1);
  });

  it('a pick by hand stands: one taken off stays off, one added is not doubled', () => {
    const options = addableRiders(attack('Longsword'), paladin);
    const off = [{ name: 'Improved Divine Smite', id: 'a', undone: true }];
    expect(alwaysPicks(off, options)).toBe(off);
    const added = [{ name: 'Improved Divine Smite', id: 'b' }];
    expect(alwaysPicks(added, options)).toBe(added);
  });

  it('the new sheet\'s switch reads on with that pick and 1d8 radiant, and off for the others', () => {
    const options = addableRiders(attack('Longsword'), paladin);
    const picks = alwaysPicks<{ name: string; id: string }>([], options);
    const states = Object.fromEntries(options.map((o) => [o.name, riderState(o, { sheet: paladin, pick: picks.find((p) => p.name === o.name), used: null })]));
    expect(states['Improved Divine Smite']).toMatchObject({ on: true, dice: '1d8', type: 'radiant' });
    expect(Object.values(states).filter((s) => s.on)).toHaveLength(1);
  });
});

describe('a rage that starts', () => {
  const concentrating = sheet('Barbarian', 5, { concentration: { spell: 'Bless' }, activeEffects: [{ id: 'b', name: 'Bless', until: 'concentration' }] });
  const start = (mode?: 'auto' | 'suggest' | 'manual') => addEffect(concentrating, { id: 'r', name: 'Rage' }, () => 1, mode);
  it('ends the concentration and what hangs on it where the campaign does so by itself', () => {
    expect(start('auto').concentration).toBeNull();
    expect(start('auto').activeEffects?.map((e) => e.name)).toEqual(['Rage']);
  });
  it('leaves it on suggest, on manual and where nobody says', () => {
    for (const mode of ['suggest', 'manual', undefined] as const) expect(start(mode).concentration).toEqual({ spell: 'Bless' });
  });
  it('another effect leaves it, and so does a second Rage', () => {
    expect(addEffect(concentrating, { id: 'x', name: 'Blessed' }, () => 1, 'auto').concentration).toEqual({ spell: 'Bless' });
    const raging = { ...concentrating, activeEffects: [{ id: 'r', name: 'Rage' }] } as Sheet;
    expect(addEffect(raging, { id: 'r2', name: 'Rage' }, () => 1, 'auto').concentration).toEqual({ spell: 'Bless' });
  });
});

describe('Rage at level 20', () => {
  const at = (classLevel: number, rages: string) => ({ className: 'Barbarian', classLevel, columns: { Rages: rages } });
  const rage = (max: number) => ({ name: 'Rage', description: '', uses: { max, used: 3, recharge: 'long' as const } });
  it('is added without a count at 20, whatever the table says, and with 6 at 19', () => {
    expect(['6', 'Unlimited'].map((rages) => knownFeatureUses('Rage', at(20, rages)))).toEqual([undefined, undefined]);
    expect(knownFeatureUses('Rage', at(19, '6'))).toEqual({ max: 6, used: 0, recharge: 'long' });
  });
  it('loses its count, a count typed by hand stays', () => {
    expect(addFeaturesWithUses([rage(6)], [], at(19, '6'), at(20, 'Unlimited'))[0]).toEqual({ name: 'Rage', description: '' });
    expect(addFeaturesWithUses([rage(9)], [], at(19, '6'), at(20, 'Unlimited'))[0]).toEqual(rage(9));
    expect(addFeaturesWithUses([rage(5)], [], at(16, '5'), at(17, '6'))[0]).toEqual(rage(6));
  });
});

describe('bonus actions', () => {
  const ki = (used = 0, name = 'Ki') => ({ name, pool: { max: 5, used, recharge: 'short' } });
  const list = (data: Sheet) => bonusActions(data).map((a) => [a.feature, a.does, a.cost && `${a.cost.amount} of ${a.cost.left}`]);

  it('a monk spends 1 ki on Dodge, Disengage or Dash', () => {
    expect(list(sheet('Monk', 5, features(ki(2, 'Ki Points'))))).toEqual([
      ['Patient Defense', ['dodge'], '1 of 3'],
      ['Step of the Wind', ['disengage', 'dash'], '1 of 3'],
    ]);
  });

  it('a thief\'s and a ranger\'s cost nothing', () => {
    expect(list(sheet('Rogue', 3, features({ name: 'Cunning Action' }, { name: 'Fast Hands' })))).toEqual([
      ['Cunning Action', ['dash', 'disengage', 'hide'], undefined],
      ['Fast Hands', ['useObject', 'sleightOfHand', 'thievesTools'], undefined],
    ]);
    expect(list(sheet('Ranger', 14, features({ name: 'Vanish' })))).toEqual([['Vanish', ['hide'], undefined]]);
    expect(list(sheet('Ranger', 14))).toEqual(list(sheet('Ranger', 14, features({ name: 'Vanish' }))));
    expect(bonusMoves(sheet('Ranger', 14, features({ name: 'Vanish' })))).toEqual({ hide: {} });
  });

  it('one written as data gives its actions for nothing, before the ones that cost ki', () => {
    const written = { name: 'Test Trait', effects: [{ name: 'Test Trait', source: { kind: 'feature', name: 'Test Trait' }, modifiers: [{ kind: 'bonusAction', does: ['disengage', 'hide'] }] }] };
    expect(list(sheet('Fighter', 1, features(written)))).toEqual([['Test Trait', ['disengage', 'hide'], undefined]]);
    expect(bonusMoves(sheet('Fighter', 1, features(written)))).toEqual({ disengage: {}, hide: {} });
    const waits = features({ name: 'Test Stance', effects: [{ name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [{ kind: 'bonusAction', does: ['dash'], when: ['state:test-stance'] }] }] });
    const on = { id: 'e', pending: false, effect: { name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [], inState: { key: 'test-stance' } } } as never;
    expect([bonusMoves(sheet('Fighter', 1, waits)), bonusMoves(sheet('Fighter', 1, waits), [on])]).toEqual([{}, { dash: {} }]);
    expect(bonusMoves(sheet('Monk', 14, features(written, ki())))).toEqual({ dash: { ki: { left: 5, max: 5 } }, disengage: {}, hide: {}, dodge: { ki: { left: 5, max: 5 } } });
  });

  it('the free way goes before the one that costs ki, each action on its own', () => {
    const both = bonusMoves(sheet('Monk', 14, features({ name: 'Vanish' }, ki())));
    expect(both).toEqual({ dash: { ki: { left: 5, max: 5 } }, disengage: { ki: { left: 5, max: 5 } }, hide: {}, dodge: { ki: { left: 5, max: 5 } } });
    expect(bonusActions(undefined)).toEqual([]);
  });
});

describe('what waits for a state', () => {
  const stance: Effect = { name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, state: { key: 'test-stance', duration: { rounds: 10 } }, modifiers: [] };

  it('a rider block is offered while its state is on: by a table effect, or by name on the sheet', () => {
    const having = (extra: object = {}) => sheet('Fighter', 5, { ...features({ name: 'Test Stance', effects: [stance], rider: { bonus: 2, when: ['state:test-stance'] } }), ...extra });
    const offered = (s: Sheet, applied?: Effect[]) => damageRiderOptions(s, { applied }).map((o) => o.name);
    expect(offered(having())).toEqual([]);
    expect(offered(having(), [stateEffect(stance)!])).toEqual(['Test Stance']);
    expect(offered(having({ activeEffects: [{ id: 'a', name: 'Test Stance' }] }))).toEqual(['Test Stance']);
  });

  it('a rider against the creature its state names knows that one, and only that one', () => {
    const prey: Effect = { name: 'Test Prey', source: { kind: 'feature', name: 'Test Prey' }, state: { key: 'test-prey', duration: { until: 'short' }, foeWithin: 60, noAdvantage: true }, modifiers: [] };
    const hunter = sheet('Ranger', 5, features({ name: 'Test Prey', effects: [prey], rider: { dice: { count: 1, sides: 6 }, oncePer: 'turn', needs: ['marked'], when: ['state:test-prey'] } }));
    const other = { ...stateEffect(stance)!, markTargetId: 'wolf' };
    const [option] = damageRiderOptions(hunter, { applied: [other, { ...stateEffect(prey)!, markTargetId: 'orc' }] });
    expect(option).toMatchObject({ mark: 'orc', rider: { needs: ['marked'] } });
    expect(damageRiderOptions(hunter)).toEqual([]);
  });

  it('temporary hit points as a rage starts may wait for that rage: its state is on by then', () => {
    const fury = { name: 'Test Fury', effects: [{ name: 'Test Fury', source: { kind: 'feature', name: 'Test Fury' }, modifiers: [{ kind: 'tempHp', amount: 5, on: 'rageStart', when: ['state:rage'] }] }] };
    const calm = (current = 20) => sheet('Barbarian', 5, { ...features(fury), hp: { current, maximum: 40, temporary: 0 }, activeEffects: [] });
    const rage = { id: 'r', name: 'Rage', until: 'manual' } as const;
    expect(addEffect(calm(), rage).hp?.temporary).toBe(5);
    expect(addEffect(calm(), { ...rage, name: 'Bless' }).hp?.temporary).toBe(0);
    // Unconscious, a rage is no rage: nothing is given.
    expect(addEffect(calm(0), rage).hp?.temporary).toBe(0);
  });

  it('temporary hit points on a rest and as a rage starts see a state the table\'s effects carry', () => {
    const gives = (on: 'rest' | 'rageStart') => ({ name: 'Test Stance', effects: [{ ...stance, modifiers: [{ kind: 'tempHp', amount: 6, on, when: ['state:test-stance'] }] }] });
    const calm = (on: 'rest' | 'rageStart') => sheet('Barbarian', 5, { ...features(gives(on)), hp: { current: 20, maximum: 40, temporary: 0 }, activeEffects: [] });
    const applied = [stateEffect(stance)!];
    const rested = (table?: { applied: Effect[] }) => takeRest(calm('rest'), 'short', undefined, undefined, { effectClock: 'auto' }, undefined, table).sheet.hp?.temporary;
    expect([rested(), rested({ applied })]).toEqual([0, 6]);
    const rage = { id: 'r', name: 'Rage', until: 'manual' } as const;
    const raged = (effects?: Effect[]) => addEffect(calm('rageStart'), rage, undefined, undefined, effects).hp?.temporary;
    expect([raged(), raged(applied)]).toEqual([0, 6]);
  });
});

describe('an older count of Indomitable', () => {
  const at = (classLevel: number) => ({ className: 'Fighter', classLevel });
  const indomitable = (max: number) => ({ name: 'Indomitable', description: '', uses: { max, used: 1, recharge: 'long' as const } });
  it('follows the rules at the next level-up, where a lower level gave it; one typed by hand stays', () => {
    expect([1, 2].map((max) => addFeaturesWithUses([indomitable(max)], [], at(17), at(18))[0])).toEqual([indomitable(3), indomitable(3)]);
    expect(addFeaturesWithUses([indomitable(5)], [], at(17), at(18))[0]).toEqual(indomitable(5));
    // A count the levels before never gave is the player's own: none is taken for an older one below its first level.
    expect(addFeaturesWithUses([indomitable(2)], [], at(10), at(11))[0]).toEqual(indomitable(2));
  });
});

describe('a rest and half a flurry', () => {
  it.each(['short', 'long'] as const)('a %s rest ends a begun Flurry of Blows and keeps the other marks', (kind) => {
    const marks = [{ id: 'f', name: 'Flurry of Blows' }, { id: 's', name: 'Stunning Strike' }];
    const monk = sheet('Monk', 5, { hp: { current: 10, maximum: 40, temporary: 0 }, riderUses: marks });
    expect(takeRest(monk, kind).sheet.riderUses).toEqual([marks[1]]);
  });

  it('a long rest ends the dice rolled ahead, a short one does not', () => {
    const aheadDice = [{ id: 'a', sides: 6, value: 3, feature: 'Test Omen' }];
    const holder = sheet('Wizard', 5, { hp: { current: 10, maximum: 40, temporary: 0 }, aheadDice });
    expect(takeRest(holder, 'short').sheet.aheadDice).toEqual(aheadDice);
    expect(takeRest(holder, 'long')).toMatchObject({ changes: expect.arrayContaining(['Dice rolled ahead are over: 1']) });
    expect(takeRest(holder, 'long').sheet.aheadDice).toBeUndefined();
  });
});

it('what a rider needs of the hit: yes, no, or not known to this viewer', () => {
  const combat = { active: true, round: 1, currentTokenId: 'pc', combatants: [{ tokenId: 'pc', characterId: 'c1' }, { tokenId: 'orc', characterId: null, surprised: true }, { tokenId: 'elf', characterId: null }] } as never as CombatState;
  const holds = (need: 'hurt' | 'surprised' | 'firstTurn' | 'ownTurn' | 'marked', target: object | null = { id: 'orc' }, more: object = {}, who = 'c1', mark?: string) => riderNeedHolds(need, target as never, { ...combat, ...more }, who, mark);
  expect([holds('hurt', { id: 'orc', hp: { current: 3, max: 7 } }), holds('hurt', { id: 'orc', hp: { current: 7, max: 7 } }), holds('hurt', { id: 'orc', hp: null }), holds('hurt', { id: 'orc', hp: null, down: true }), holds('hurt', null)]).toEqual([true, false, null, true, null]);
  expect([holds('surprised'), holds('surprised', { id: 'elf' }), holds('surprised', { id: 'orc' }, { active: false })]).toEqual([true, false, null]);
  expect([holds('firstTurn'), holds('firstTurn', null, { round: 2 }), holds('firstTurn', null, {}, 'c2'), holds('firstTurn', null, { active: false })]).toEqual([true, false, false, null]);
  expect([holds('ownTurn', null, { round: 4 }), holds('ownTurn', null, {}, 'c2'), holds('ownTurn', null, { active: false })]).toEqual([true, false, null]);
  expect([holds('marked', undefined, {}, 'c1', 'orc'), holds('marked', { id: 'x', characterId: 'c9' }, {}, 'c1', 'c9'), holds('marked', undefined, {}, 'c1', 'elf'), holds('marked'), holds('marked', null, {}, 'c1', 'orc')]).toEqual([true, true, false, false, null]);
});

describe('a bonus action that is a kind of spell', () => {
  it('is not offered as a standard action', () => {
    const given = (...does: string[]) => ({ featuresAndTraits: [{ name: 'Test Swift Caster', effects: [{ name: 'Test Swift Caster', source: { kind: 'feature', name: 'Test Swift Caster' }, modifiers: [{ kind: 'bonusAction', does }] }] }] }) as never;
    expect(bonusActions(given('castCantrip'))).toEqual([]);
    expect(bonusActions(given('castCantrip', 'hide'))).toEqual([{ feature: 'Test Swift Caster', does: ['hide'] }]);
  });
});
