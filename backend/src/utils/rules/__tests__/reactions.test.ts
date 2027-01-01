// Added for Mistwarden on 2026-12-18.
/**
 * The reactions a sheet can take (effects/reactions.ts): SRD 5.1 Shield (a prepared spell with a slot left) and Uncanny
 * Dodge (rogue 5th level), a feature's own reaction, and the `reaction` modifier's schema; Counterspell, Hellish Rebuke, the
 * Protection fighting style, Deflect Missiles (monk 3rd level) and a stat block's Parry.
 */

import { parryOption, reactionDice, reactionEffect, reactionOptions, reboundDice, slotLevelsLeft, wieldedWith } from '../effects/reactions';
import { modifierSchema } from '../../../validators/effects';

const slots = (by: Record<number, [number, number]>) => Object.fromEntries(Object.entries(by).map(([level, [total, expended]]) => [level, { total, expended }]));
const wizard = (spell: Record<string, unknown>, slotsBy: Record<number, [number, number]> = { 1: [2, 0], 2: [1, 0] }) => ({
  classes: [{ name: 'Wizard', level: 3 }],
  spellcasting: { slots: slots(slotsBy), spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false, ...spell }] },
});

describe('the modifiers counted', () => {
  const rogue = { classes: [{ name: 'Rogue', level: 5 }] };
  const cloak = { source: { kind: 'item' as const, name: 'Cloak' }, effectName: 'Cloak', modifier: { kind: 'reaction' as const, reaction: { on: 'hit' as const, do: 'halve' as const } } };

  it('reads the given ones instead of the sheet\'s own: a form leaves its items out', () => {
    expect(reactionOptions(rogue, 'hit').map((o) => o.key)).toEqual(['feature:uncanny dodge']);
    expect(reactionOptions(rogue, 'hit', [], [])).toEqual([]);
    expect(reactionOptions(rogue, 'hit', [], [cloak]).map((o) => o.key)).toEqual(['feature:cloak']);
  });
});

describe('a spell taken as a reaction', () => {
  it('offers a prepared Shield with the slot levels left, lowest first', () => {
    expect(reactionOptions(wizard({}), 'hit')).toEqual([
      { key: 'spell:shield', name: 'Shield', source: 'spell', hook: { on: 'hit', do: 'ac', amount: 5, rounds: 1 }, level: 1, slotLevels: [1, 2] },
    ]);
    expect(reactionOptions(wizard({}, { 1: [2, 2], 2: [1, 0] }), 'hit')[0].slotLevels).toEqual([2]);
  });

  it('offers nothing without a slot, nor a spell a preparing caster has not prepared', () => {
    expect(reactionOptions(wizard({}, { 1: [2, 2] }), 'hit')).toEqual([]);
    expect(reactionOptions(wizard({ prepared: false }), 'hit')).toEqual([]);
    expect(reactionOptions(wizard({ prepared: false, alwaysPrepared: true }), 'hit')).toHaveLength(1);
  });

  it('offers a known spell of a caster who knows its spells, prepared or not', () => {
    const sorcerer = { ...wizard({ prepared: false }), classes: [{ name: 'Sorcerer', level: 3 }] };
    expect(reactionOptions(sorcerer, 'hit').map((o) => o.key)).toEqual(['spell:shield']);
  });

  it('counts pact slots of the level or higher', () => {
    const warlock = { classes: [{ name: 'Warlock', level: 3 }], spellcasting: { pactSlots: { level: 2, total: 2, expended: 1 } } };
    expect(slotLevelsLeft(warlock, 1)).toEqual([2]);
    expect(slotLevelsLeft(warlock, 3)).toEqual([]);
  });

  it('reads a spell the instance maps first, so a mapping without the reaction takes it away', () => {
    const rows = [{ kind: 'spell', owner: '*', name: 'shield', mapping: { effects: [{ name: 'Shield', source: { kind: 'spell' as const, name: 'Shield' }, modifiers: [{ kind: 'bonus' as const, target: 'ac' as const, amount: 5 }] }] } }];
    expect(reactionOptions(wizard({}), 'hit', rows)).toEqual([]);
  });

  it('puts the Armor Class bonus on its holder for one round', () => {
    expect(reactionEffect(reactionOptions(wizard({}), 'hit')[0])).toEqual({
      name: 'Shield', source: { kind: 'spell', name: 'Shield' }, duration: { rounds: 1 }, tone: 'beneficial', modifiers: [{ kind: 'bonus', target: 'ac', amount: 5 }],
    });
  });
});

describe('a feature taken as a reaction', () => {
  const rogue = (level: number) => ({ classes: [{ name: 'Rogue', level }] });

  it('offers Uncanny Dodge from rogue level 5, by the class alone', () => {
    expect(reactionOptions(rogue(5), 'hit')).toEqual([{ key: 'feature:uncanny dodge', name: 'Uncanny Dodge', source: 'feature', hook: { on: 'hit', do: 'halve', sees: true } }]);
    expect(reactionOptions(rogue(4), 'hit')).toEqual([]);
    expect(reactionEffect(reactionOptions(rogue(5), 'hit')[0])).toBeNull();
  });

  it("offers a listed feature's own reaction, and a spell's effect kept on the sheet as no feature", () => {
    const own = { name: 'Steel Ward', source: { kind: 'feature', name: 'Steel Ward' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 2, rounds: 1 } }] };
    const sheet = { classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [{ name: 'Steel Ward', effects: [own] }] };
    expect(reactionOptions(sheet, 'hit').map((o) => [o.key, o.source])).toEqual([['feature:steel ward', 'feature']]);
  });

  it('offers both to a creature that has both, each once', () => {
    const both = { ...wizard({}), classes: [{ name: 'Rogue', level: 5 }, { name: 'Wizard', level: 3 }] };
    expect(reactionOptions(both, 'hit').map((o) => o.key)).toEqual(['feature:uncanny dodge', 'spell:shield']);
  });
});

describe('the reaction modifier', () => {
  it('is accepted for a bonus to AC or halved damage, and refused otherwise', () => {
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 5, rounds: 1 } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'halve' } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 50, rounds: 1 } }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'damaged', do: 'halve' } }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'halve', extra: 1 } }).success).toBe(false);
  });
});

describe('the other moments', () => {
  const caster = (name: string, level: number, slotsBy: Record<number, [number, number]>) => ({
    classes: [{ name: 'Warlock', level: 5 }], spellcasting: { slots: slots(slotsBy), spells: [{ name, level }] },
  });

  it('offers Counterspell when a spell is cast and Hellish Rebuke when damaged, at no other moment', () => {
    const counter = caster('Counterspell', 3, { 3: [2, 1], 5: [1, 0] });
    expect(reactionOptions(counter, 'castSpell')).toEqual([
      { key: 'spell:counterspell', name: 'Counterspell', source: 'spell', hook: { on: 'castSpell', do: 'counter', level: 3, feet: 60, sees: true }, level: 3, slotLevels: [3, 5] },
    ]);
    expect(reactionOptions(caster('Hellish Rebuke', 1, { 1: [1, 0] }), 'damaged').map((o) => o.key)).toEqual(['spell:hellish rebuke']);
    for (const on of ['hit', 'allyAttacked', 'damaged'] as const) expect(reactionOptions(counter, on)).toEqual([]);
  });

  it('deals 2d10 with a Hellish Rebuke of 1st level and 1d10 more for each slot level above: 4d10 at 3rd', () => {
    const sheet = caster('Hellish Rebuke', 1, { 1: [1, 0], 3: [1, 0] });
    const [option] = reactionOptions(sheet, 'damaged');
    expect([1, 3].map((slot) => reboundDice(option, sheet, slot))).toEqual(['2d10', '4d10']);
  });

  it('lets an instance\'s mapping of the spell take its reaction away', () => {
    const rows = [{ kind: 'spell', owner: '*', name: 'counterspell', mapping: { effects: [{ name: 'Counterspell', source: { kind: 'spell' as const, name: 'Counterspell' }, modifiers: [{ kind: 'bonus' as const, target: 'ac' as const, amount: 1 }] }] } }];
    expect(reactionOptions(caster('Counterspell', 3, { 3: [1, 0] }), 'castSpell', rows)).toEqual([]);
  });

  it('offers Protection with a shield in use only', () => {
    const fighter = (inventory: unknown[]) => ({ classes: [{ name: 'Fighter', level: 1 }], featuresAndTraits: [{ name: 'Fighting Style: Protection' }], inventory });
    expect(reactionOptions(fighter([{ name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } }]), 'allyAttacked').map((o) => o.name)).toEqual(['Protection']);
    expect(reactionOptions(fighter([{ name: 'Shield', equipped: false, armor: { kind: 'shield', base: 2 } }]), 'allyAttacked')).toEqual([]);
  });

  it('takes 1d10 + 3 + 5 off with the Deflect Missiles of a 5th-level monk with Dexterity 16', () => {
    const monk = (level: number) => ({ classes: [{ name: 'Monk', level }], stats: { dexterity: { score: 16, modifier: 3 } } });
    const [option] = reactionOptions(monk(5), 'hit');
    expect(option).toMatchObject({ key: 'feature:deflect missiles', hook: { do: 'reduce', attack: 'ranged', weapon: true } });
    expect(option.hook.do === 'reduce' && reactionDice(option.hook, monk(5))).toBe('1d10+8');
    expect(reactionOptions(monk(2), 'hit')).toEqual([]);
  });

  it('reads the number of a stat block\'s Parry, only beside a melee weapon', () => {
    const block = (action: string, text = 'The knight adds 2 to its AC against one melee attack that would hit it.') => ({
      actions: [{ name: action, description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target.' }], reactions: [{ name: 'Parry', description: text }],
    });
    expect(parryOption(block('Greatsword'))).toEqual({ key: 'statblock:parry', name: 'Parry', source: 'statBlock', hook: { on: 'hit', do: 'ac', amount: 2, attack: 'melee', sees: true } });
    expect(reactionEffect(parryOption(block('Greatsword'))!)).toBeNull();
    expect(parryOption(block('Bite'))).toBeNull();
    expect(parryOption(block('Greatsword', 'It turns the blow aside.'))).toBeNull();
    expect(parryOption({ actions: block('Greatsword').actions })).toBeNull();
  });

  it('accepts each as data, with a formula for its amount, and refuses a reduction of nothing', () => {
    const ok = (reaction: unknown) => modifierSchema.safeParse({ kind: 'reaction', reaction }).success;
    expect(ok({ on: 'hit', do: 'ac', amount: { ability: 'dex', min: 1 }, attack: 'melee', sees: true })).toBe(true);
    expect(ok({ on: 'hit', do: 'reduce', dice: { count: 1, sides: 10 }, amount: { sum: [{ ability: 'dex' }, { class: 'monk' }] }, attack: 'ranged', weapon: true })).toBe(true);
    expect(ok({ on: 'castSpell', do: 'counter', level: 3, feet: 60, sees: true })).toBe(true);
    expect(ok({ on: 'allyAttacked', do: 'disadvantage', feet: 5, shield: true })).toBe(true);
    expect(ok({ on: 'damaged', do: 'save', ability: 'dex', dice: { count: 2, sides: 10 }, type: 'fire', perSlot: 1, half: true })).toBe(true);
    expect(ok({ on: 'hit', do: 'reduce' })).toBe(false);
    expect(ok({ on: 'hit', do: 'counter', level: 3 })).toBe(false);
    expect(ok({ on: 'hit', do: 'halve', attack: 'thrown' })).toBe(false);
  });
});

describe('what a feature written as data asks for', () => {
  const holder = (reaction: object, more: object = {}, entry: object = {}) => ({
    classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [{ name: 'Test Ward', effects: [{ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'reaction', reaction }] }], ...entry }], ...more,
  });
  const inUse = (name: string, equipped = true) => ({ inventory: [{ name, equipped }] });

  it('reads the weapons in use by their property, with their reach; a ranged one has none', () => {
    expect(wieldedWith(inUse('Glaive'), 'reach')).toEqual([{ name: 'Glaive', reachFt: 10 }]);
    expect(wieldedWith(inUse('Rapier'), 'finesse')).toEqual([{ name: 'Rapier', reachFt: 5 }]);
    expect(wieldedWith(inUse('Longbow'), 'heavy')).toEqual([{ name: 'Longbow', reachFt: null }]);
    for (const sheet of [inUse('Glaive', false), inUse('Longsword'), {}]) expect(wieldedWith(sheet, 'reach')).toEqual([]);
  });

  it('offers one that needs a finesse weapon only with one in use', () => {
    const hook = { on: 'hit', do: 'ac', amount: { proficiency: true }, wields: 'finesse' };
    expect(reactionOptions(holder(hook, inUse('Rapier')), 'hit').map((o) => o.key)).toEqual(['feature:test ward']);
    expect(reactionOptions(holder(hook, inUse('Greatsword')), 'hit')).toEqual([]);
  });

  it('offers one more d20 as two choices, while the feature has a use left', () => {
    const uses = (used: number) => ({ uses: { max: 3, used, recharge: 'long' } });
    expect(reactionOptions(holder({ on: 'attacked', do: 'd20' }, {}, uses(2)), 'attacked').map((o) => [o.key, o.pick])).toEqual([['feature:test ward:higher', 'higher'], ['feature:test ward:lower', 'lower']]);
    expect(reactionOptions(holder({ on: 'attacked', do: 'd20' }, {}, uses(3)), 'attacked')).toEqual([]);
    expect(reactionOptions(holder({ on: 'attacked', do: 'd20' }), 'attacked')).toEqual([]);
  });

  it('is accepted as data, and refused with a word it does not know or at a moment it is not for', () => {
    const ok = (modifier: unknown) => modifierSchema.safeParse(modifier).success;
    const hook = (reaction: unknown) => ok({ kind: 'reaction', reaction });
    const rule = (r: unknown) => ok({ kind: 'opportunity', rule: r });
    expect(hook({ on: 'allyAttacked', do: 'attack', feet: 5, unlessShared: true })).toBe(true);
    expect(hook({ on: 'castSpell', do: 'attack', feet: 5 })).toBe(true);
    expect(hook({ on: 'attacked', do: 'd20' })).toBe(true);
    expect(hook({ on: 'saved', do: 'evade', shield: true })).toBe(true);
    for (const r of [{ do: 'ignoreDisengage' }, { do: 'onEnter', wields: 'reach' }, { do: 'spell' }, { do: 'notFromAttacked' }, { do: 'hindered' }]) expect(rule(r)).toBe(true);
    for (const bad of [{ on: 'castSpell', do: 'attack', unlessShared: true }, { on: 'hit', do: 'halve', unlessShared: true }, { on: 'attacked', do: 'd20', unlessShared: true }, { on: 'hit', do: 'attack' }, { on: 'hit', do: 'd20' }, { on: 'damaged', do: 'evade' }, { on: 'hit', do: 'halve', wields: 'sharp' }]) expect(hook(bad)).toBe(false);
    for (const bad of [{ do: 'onEnter' }, { do: 'onEnter', wields: 'sharp' }, { do: 'spell', extra: 1 }, { do: 'always' }]) expect(rule(bad)).toBe(false);
  });
});

describe('one that spends another feature\'s use', () => {
  const flare = { source: { kind: 'feature' as const, name: 'Test Glare' }, effectName: 'Test Glare', modifier: { kind: 'reaction' as const, reaction: { on: 'attacked' as const, do: 'disadvantage' as const, feet: 30, sees: true as const, costs: 'Test Light' } } };
  const sheet = (used: number) => ({ classes: [{ name: 'Cleric', level: 6 }], featuresAndTraits: [{ name: 'Test Light', uses: { max: 3, used, recharge: 'long' } }] });
  it('is offered while one is left, and names who pays', () => {
    expect(reactionOptions(sheet(2), 'attacked', [], [flare])).toEqual([expect.objectContaining({ key: 'feature:test glare', payer: 'Test Light' })]);
    expect(reactionOptions(sheet(3), 'attacked', [], [flare])).toEqual([]);
    expect(modifierSchema.safeParse(flare.modifier).success).toBe(true);
  });

  it('pays one more d20 the same way, under the feature\'s own name', () => {
    const twist = { ...flare, modifier: { kind: 'reaction' as const, reaction: { on: 'attacked' as const, do: 'd20' as const, costs: 'Test Light' } } };
    expect(modifierSchema.safeParse(twist.modifier).success).toBe(true);
    expect(reactionOptions(sheet(2), 'attacked', [], [twist])).toEqual((['higher', 'lower'] as const).map((pick) => expect.objectContaining({ pick, payer: 'Test Light', feature: 'Test Glare' })));
    expect(reactionOptions(sheet(3), 'attacked', [], [twist])).toEqual([]);
  });
  it.each([[{ on: 'attacked', do: 'disadvantage', toAttacker: true }, false], [{ on: 'allyAttacked', do: 'disadvantage', feet: 30, toAttacker: true }, true], [{ on: 'hit', do: 'disadvantage' }, false]])('the schema reads %j: %s', (reaction, ok) => {
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction }).success).toBe(ok);
  });
  it('a weapon may be asked for by its kinds', () => {
    const held = (name: string) => ({ inventory: [{ id: 'w', name, quantity: 1, equipped: true }] });
    expect([held('Pike'), held('Longsword')].map((s) => wieldedWith(s, ['Glaive', 'Pike']).length)).toEqual([1, 0]);
    expect(modifierSchema.safeParse({ kind: 'opportunity', rule: { do: 'onEnter', wields: ['Glaive', 'Pike'] } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'opportunity', rule: { do: 'onEnter', wields: [] } }).success).toBe(false);
  });
});

describe('reactions of one feature, for others, and of a type of damage', () => {
  const held = (reactions: object[], more: object = {}) => ({
    classes: [{ name: 'Fighter', level: 5 }], stats: { charisma: { score: 16, modifier: 3 } },
    featuresAndTraits: [{ name: 'Test Ward', effects: [{ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: reactions.map((reaction) => ({ kind: 'reaction', reaction })) }] }], ...more,
  });
  const names = (sheet: object, on: Parameters<typeof reactionOptions>[1]) => reactionOptions(sheet, on).map((o) => [o.key, o.name, o.feature]);

  it('keeps two of one feature, told apart by the type or the outcome, and drops a copy', () => {
    const bolt = (type: string) => ({ on: 'damaged', do: 'save', ability: 'dex', dice: { count: 2, sides: 8 }, type });
    expect(names(held([bolt('lightning'), bolt('thunder'), bolt('thunder')]), 'damaged')).toEqual([
      ['feature:test ward', 'Test Ward: lightning', 'Test Ward'], ['feature:test ward:2', 'Test Ward: thunder', 'Test Ward'],
    ]);
    expect(names(held([{ on: 'hit', do: 'ac', amount: 2 }, { on: 'hit', do: 'halve' }]), 'hit')).toEqual([
      ['feature:test ward', 'Test Ward: Armor Class', 'Test Ward'], ['feature:test ward:2', 'Test Ward: half the damage', 'Test Ward'],
    ]);
  });

  it('names two that differ only in the attack they answer alike, and by their type where there is another', () => {
    const bolt = (type: string, attack: string) => ({ on: 'damaged', do: 'save', ability: 'dex', dice: { count: 2, sides: 8 }, type, attack });
    expect(names(held([bolt('fire', 'melee'), bolt('fire', 'ranged')]), 'damaged')).toEqual([['feature:test ward', 'Test Ward', undefined], ['feature:test ward:2', 'Test Ward', undefined]]);
    expect(names(held([bolt('fire', 'melee'), bolt('fire', 'ranged'), bolt('cold', 'melee')]), 'damaged').map(([, name]) => name)).toEqual(['Test Ward: fire', 'Test Ward: fire', 'Test Ward: cold']);
  });

  it('keeps the key of each whatever of the feature is to be had now: another moment, no use left, a state that is off', () => {
    const cut = { on: 'hit', do: 'reduce', amount: 3 };
    expect(names(held([{ on: 'damaged', do: 'damage', amount: 1, type: 'fire' }, cut]), 'hit')).toEqual([['feature:test ward:2', 'Test Ward', undefined]]);
    expect(names(held([{ on: 'hit', do: 'halve', costs: 'Test Light' }, cut]), 'hit')).toEqual([['feature:test ward:2', 'Test Ward', undefined]]);
    const sheet = held([]) as { featuresAndTraits: Array<{ effects: Array<{ modifiers: object[] }> }> };
    sheet.featuresAndTraits[0].effects[0].modifiers.push({ kind: 'reaction', reaction: { on: 'hit', do: 'halve' }, when: ['state:test-light'] }, { kind: 'reaction', reaction: cut });
    expect(names(sheet, 'hit')).toEqual([['feature:test ward:2', 'Test Ward', undefined]]);
  });

  it('for an ally answers the holder\'s own hit with `self` alone, a failed save with `saves` alone', () => {
    const cut = { on: 'allyHit', do: 'halve', feet: 30 };
    const at = (more: object) => (['hit', 'saved', 'allyHit'] as const).filter((on) => reactionOptions(held([{ ...cut, ...more }]), on).length > 0);
    expect(at({})).toEqual(['allyHit']);
    expect(at({ self: true })).toEqual(['hit', 'allyHit']);
    expect(at({ self: true, saves: true })).toEqual(['hit', 'saved', 'allyHit']);
    expect((['hit', 'saved'] as const).filter((on) => reactionOptions(held([{ on: 'hit', do: 'halve', saves: true }]), on).length > 0)).toEqual(['hit', 'saved']);
  });

  it('takes a die by level and points by the slot, offered only with a slot left', () => {
    const [steps] = reactionOptions(held([{ on: 'hit', do: 'reduce', dice: { count: 1, sides: 6 }, die: { class: 'fighter', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] }, amount: { ability: 'cha' } }]), 'hit');
    expect(steps.hook.do === 'reduce' && reactionDice(steps.hook, held([]))).toBe('1d8+3');
    const slot = { on: 'hit', do: 'reduce', perSlotLevel: 5 };
    expect(reactionOptions(held([slot]), 'hit')).toEqual([]);
    const caster = held([slot], { spellcasting: { slots: slots({ 2: [1, 0] }) } });
    const [option] = reactionOptions(caster, 'hit');
    expect(option.slotLevels).toEqual([2]);
    expect(option.hook.do === 'reduce' && reactionDice(option.hook, caster, 0, 2)).toBe('10');
  });

  it('deals back what was taken, or a flat amount', () => {
    const sheet = held([{ on: 'allyDamaged', do: 'save', ability: 'wis', amount: 'same', type: 'radiant' }]);
    expect(reboundDice(reactionOptions(sheet, 'allyDamaged')[0], sheet, undefined, 14)).toBe('14');
    const flat = held([{ on: 'damaged', do: 'save', ability: 'wis', amount: { ability: 'cha' }, type: 'radiant' }]);
    expect(reboundDice(reactionOptions(flat, 'damaged')[0], flat, undefined, 14)).toBe('3');
  });

  it('is accepted as data, every field kept, and refused where it says nothing or the wrong thing', () => {
    const hook = (reaction: unknown, more: object = {}) => modifierSchema.safeParse({ kind: 'reaction', reaction, ...more });
    const good = [
      { on: 'hit', do: 'halve', types: ['fire', 'cold'], saves: true }, { on: 'allyHit', do: 'halve', feet: 30, self: true, saves: true, sees: true },
      { on: 'hit', do: 'reduce', perSlotLevel: 5 }, { on: 'allyHit', do: 'reduce', dice: { count: 2, sides: 6 }, back: { type: 'force', with: 'Test Echo' } },
      { on: 'hit', do: 'miss' }, { on: 'hit', do: 'miss', die: { sides: 6, min: 4 }, marked: true },
      { on: 'allyHit', do: 'ac', dice: { count: 1, sides: 8 }, orHalve: true }, { on: 'allyHit', do: 'instead', whole: true }, { on: 'allyHit', do: 'instead', half: true },
      { on: 'allyDamaged', do: 'save', ability: 'wis', amount: 'same', type: 'radiant', half: true, dc: 'cha' },
      { on: 'damaged', do: 'damage', amount: { sum: [5, { ability: 'wis' }] }, type: 'radiant', attack: 'melee' },
      { on: 'attackOver', do: 'attack', feet: 5, minSize: 'Large' }, { on: 'attackOver', do: 'attack', afterMiss: 'Test Ward' }, { on: 'saveAsked', do: 'attack', marked: true }, { on: 'foeHit', do: 'attack', feet: 5, sees: true },
      { on: 'savePassed', do: 'save', ability: 'wis', dc: 'cha', gives: ['charmed', 'frightened'], feet: 120, sees: true },
      { on: 'castSpell', do: 'save', ability: 'cha', dc: 'cha', alone: true, sees: true, costs: 'Test Pool' },
      { on: 'hit', do: 'none', ends: 'test-light', saves: true, costs: 'Test Pool' }, { on: 'damaged', do: 'attack', keptBy: 'Relentless Endurance' }, { on: 'castSpell', do: 'save', ability: 'casting', spares: true },
      { on: 'attacked', do: 'divert', to: 'cover' }, { on: 'attacked', do: 'divert', to: 'nearest', ability: 'wis', immuneTo: 'charmed', oncePerTarget: 'long', feet: 30 },
      { on: 'turnStart', do: 'save', ability: 'con', dc: 'wis', dice: { count: 1, sides: 4 }, die: { class: 'druid', steps: [{ level: 2, value: 4 }, { level: 6, value: 6 }] }, type: 'necrotic', feet: 10, sees: true },
      { on: 'turnEnd', do: 'save', ability: 'str', move: 30, maxSize: 'Huge', feet: 30 }, { on: 'comesNear', do: 'save', ability: 'wis', gives: ['charmed', 'incapacitated'], stops: true, feet: 30 }, { on: 'turnEnd', do: 'move', feet: 5 },
      { on: 'saveFailed', do: 'plus', amount: 4 }, { on: 'saveFailed', do: 'plus', dice: { count: 1, sides: 4 }, free: true, costs: 'Test Pool' }, { on: 'allySaveFailed', do: 'reroll', natural1: true, feet: 30 },
      { on: 'allyHit', do: 'normal', self: true, feet: 30, costs: 'Test Pool' }, { on: 'allyHit', do: 'elsewhere', feet: 30 },
      { on: 'savePassed', do: 'save', ability: 'wis', gives: ['charmed'], atAsker: true },
      { on: 'savePassed', do: 'damage', abilities: ['int', 'wis', 'cha'], dice: { count: 2, sides: 8 }, amount: { ability: 'cha' }, type: 'force', feet: 30 },
    ];
    for (const reaction of good) {
      const read = hook(reaction, { when: ['state:rage'] });
      expect(read.success && read.data).toEqual({ kind: 'reaction', reaction, when: ['state:rage'] });
    }
    for (const bad of [
      { on: 'hit', do: 'instead' }, { on: 'allyHit', do: 'instead', whole: true, half: true }, { on: 'hit', do: 'miss', die: { sides: 6, min: 7 } }, { on: 'allyHit', do: 'miss' },
      { on: 'allyHit', do: 'ac' }, { on: 'allyHit', do: 'ac', amount: 2, dice: { count: 1, sides: 8 } }, { on: 'allyHit', do: 'ac', amount: 2, rounds: 1 },
      { on: 'hit', do: 'halve', self: true }, { on: 'hit', do: 'reduce', perSlotLevel: 5, costs: 'Test Pool' }, { on: 'damaged', do: 'save', ability: 'wis', type: 'radiant' },
      { on: 'allyDamaged', do: 'damage', amount: 5, type: 'fire' }, { on: 'hit', do: 'halve', types: ['sharp'] },
      { on: 'foeHit', do: 'attack', minSize: 'Large' }, { on: 'foeHit', do: 'attack', afterMiss: 'Test Ward' }, { on: 'saveAsked', do: 'save', ability: 'wis' }, { on: 'attackOver', do: 'attack', afterMiss: 'Test Ward', costs: 'Test Ward' }, { on: 'foeHit', do: 'attack', marked: true }, { on: 'attackOver', do: 'attack', minSize: 'Big' }, { on: 'attackOver', do: 'damage', amount: 5, type: 'fire' },
      { on: 'savePassed', do: 'save', ability: 'wis', gives: [] }, { on: 'savePassed', do: 'save', ability: 'wis', gives: ['stunned'] }, { on: 'savePassed', do: 'attack' },
      { on: 'allyHit', do: 'none' }, { on: 'hit', do: 'none', ends: 'Test Light' }, { on: 'foeHit', do: 'attack', keptBy: 'Relentless Endurance' }, { on: 'damaged', do: 'save', ability: 'casting', amount: 5, type: 'fire' },
      { on: 'attacked', do: 'divert', to: 'cover', ability: 'wis' }, { on: 'attacked', do: 'divert', to: 'nearest' }, { on: 'hit', do: 'divert', to: 'cover' },
      { on: 'turnStart', do: 'save', ability: 'con', feet: 10 }, { on: 'turnStart', do: 'save', ability: 'con', dice: { count: 1, sides: 4 }, feet: 10 }, { on: 'turnEnd', do: 'save', ability: 'str', move: 30 }, { on: 'turnEnd', do: 'save', ability: 'str', move: 30, stops: true, feet: 30 },
      { on: 'turnStart', do: 'move', feet: 5 }, { on: 'turnEnd', do: 'move' },
      { on: 'saveFailed', do: 'plus' }, { on: 'saveFailed', do: 'plus', amount: 4, free: true }, { on: 'hit', do: 'reroll', natural1: true }, { on: 'hit', do: 'plus', amount: 4 },
      { on: 'allyHit', do: 'elsewhere' }, { on: 'hit', do: 'normal' }, { on: 'savePassed', do: 'damage', abilities: ['wis'], type: 'force' }, { on: 'savePassed', do: 'damage', amount: 5, type: 'force' },
      { on: 'castSpell', do: 'save', ability: 'cha', gives: ['charmed'] }, { on: 'damaged', do: 'save', ability: 'wis', amount: 5, type: 'fire', alone: true },
    ]) expect([bad, hook(bad).success]).toEqual([bad, false]);
    expect(hook(good[0], { when: ['noHeavyArmor'] }).success).toBe(false);
  });
});
