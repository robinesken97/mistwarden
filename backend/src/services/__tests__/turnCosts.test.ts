/**
 * What an attack or a cast takes of the turn (services/turnCosts.ts), as pure changes of the economy.
 */

import { clearedByHand, giveBack, giveRayBack, NET_ALONE, NOT_OPEN, openBonuses, takeTurn, surge, type TurnCost } from '../turnCosts';
import { straightWalk } from '../movement';
import { opensBonus, unlockedDamage, type AttackFacts, type BonusAttackHook, type BonusEvent, type BonusUnlock } from '../../utils/rules/effects/bonusAttacks';
import { multiattackCount, preparedProblem } from '../combatCosts';
import { freshEconomy, type StraightWalk, type TurnEconomy } from '../../websocket/initiativeState';

const attack = (count: number | null = 1, extra: Partial<Extract<TurnCost, { kind: 'attack' }>> = {}): TurnCost => ({ kind: 'attack', count, ...extra });
const cast = (slot: 'action' | 'bonus' | 'reaction' | null, cantrip = false, extra: object = {}): TurnCost => ({ kind: 'cast', slot, cantrip, ...extra });
/** Pay each cost in turn; the ids are a, b, c ... */
function run(costs: TurnCost[], from: TurnEconomy = freshEconomy()) {
  const problems: string[][] = [];
  const economy = costs.reduce((e, cost, i) => {
    const counted = takeTurn(e, String.fromCharCode(97 + i), cost);
    problems.push(counted.problems);
    return counted.economy;
  }, from);
  return { economy, problems };
}

describe('the Attack action', () => {
  it.each([1, 2, 3, 4])('gives %i attacks, then says the turn has no more', (count) => {
    const { economy, problems } = run(Array.from({ length: count + 1 }, () => attack(count)));
    expect(problems.slice(0, count)).toEqual(Array.from({ length: count }, () => []));
    expect(problems[count]).toEqual(['The attacks of this turn are used']);
    expect(economy).toMatchObject({ action: true, bonus: false, attacks: { left: 0, of: count } });
  });

  it('is not there once the action went to something else', () => {
    expect(run([attack(2)], { ...freshEconomy(), action: true }).problems).toEqual([['The action is used this turn']]);
  });

  it('never runs out where the stat block does not say how many it gives', () => {
    const { economy, problems } = run([attack(null), attack(null), attack(null)]);
    expect(problems.flat()).toEqual([]);
    expect(economy.attacks).toEqual({ left: null, of: null });
  });

  it('gets one attack more from Haste, whatever Extra Attack gives, before or after', () => {
    const last = run([attack(2, { hasted: true }), attack(2, { hasted: true }), attack(2, { hasted: true }), attack(2, { hasted: true })]);
    expect(last.problems.map((p) => p.length)).toEqual([0, 0, 0, 1]);
    expect(last.economy).toMatchObject({ hasteUsed: true, attacks: { left: 0, of: 2 } });
    // Asked for first: the action stays free for a cast.
    const first = run([attack(2, { hasted: true, haste: true }), cast('action')]);
    expect(first.problems.flat()).toEqual([]);
    expect(first.economy.attacks).toBeUndefined();
    expect(run([attack(2, { haste: true })]).problems).toEqual([['Haste is not on this creature']]);
  });

  it('is all a net has: before other weapons and after them, but for Haste\'s and Action Surge\'s action', () => {
    const net = (extra: object = {}) => attack(1, { net: true, ...extra });
    expect(run([net(), attack(2)]).problems).toEqual([[], ['The attacks of this turn are used']]);
    const after = run([attack(3), net()]);
    expect(after.problems).toEqual([[], [NET_ALONE]]);
    expect(after.economy.attacks).toEqual({ left: 1, of: 3 });
    expect(giveBack(after.economy, 'b')!.attacks).toEqual({ left: 2, of: 3 });
    expect(run([attack(2), net({ hasted: true })])).toMatchObject({ problems: [[], []], economy: { hasteUsed: true, attacks: { left: 1, of: 2 } } });
    // All its attacks made: used up, as for any weapon.
    expect(run([attack(1), net()]).problems).toEqual([[], ['The attacks of this turn are used']]);
    const surged = surge(run([attack(2), attack(2)]).economy) as TurnEconomy;
    expect(run([net()], surged).problems).toEqual([[]]);
    // One of two made, then Action Surge: the net takes the free action whole, and the other weapon's second attack is still there.
    const half = surge(run([attack(2)]).economy) as TurnEconomy;
    const thrown = takeTurn(half, 'net', net());
    expect(thrown).toMatchObject({ problems: [], economy: { action: true, attacks: { left: 1, of: 2 } } });
    expect(giveBack(thrown.economy, 'net')).toMatchObject({ action: false, attacks: { left: 1, of: 2 } });
    expect(run([net(), attack(2), attack(2)], half).problems).toEqual([[], [], ['The attacks of this turn are used']]);
  });

  it('comes a second time with Action Surge, and what the first has left stays', () => {
    const one = run([attack(2)]).economy;
    const surged = surge(one) as TurnEconomy;
    expect(surged).toMatchObject({ action: false, surged: true, attacks: { left: 1, of: 2 } });
    const { economy, problems } = run([attack(2), attack(2), attack(2), attack(2)], surged);
    expect(problems.map((p) => p.length)).toEqual([0, 0, 0, 1]);
    expect(economy).toMatchObject({ action: true, attacks: { left: 0, of: 2, second: true } });
    expect(surge(economy)).toBe('Action Surge gives one additional action a turn: nothing was spent');
    expect(surge(freshEconomy())).toBe('The action is not used yet: nothing was spent');
  });

  it('holds a Multiattack\'s part that is no attack', () => {
    const { economy, problems } = run([{ kind: 'multiattackUse', count: 3, multi: true }, attack(3), attack(3), attack(3), { kind: 'multiattackUse', count: 3, multi: true }]);
    expect(problems.flat()).toEqual([]);
    expect(economy.attacks).toEqual({ left: 0, of: 3, multi: true });
  });
});

it('a grapple is an attack of the Attack action, not one of a Multiattack', () => {
  const grapple = (count: number) => attack(count, { contest: true });
  expect(run([attack(2), grapple(2)]).problems.flat()).toEqual([]);
  expect(run([attack(3, { multi: true }), grapple(1)]).problems[1]).toHaveLength(1);
  const { economy, problems } = run([grapple(1), attack(3, { multi: true })]);
  expect(problems.map((p) => p.length)).toEqual([0, 1]);
  expect(economy.attacks).toEqual({ left: 0, of: 1 });
});

describe('bonus attacks', () => {
  it('two-weapon fighting asks for a light melee weapon in each hand, the first in the Attack action', () => {
    const off: TurnCost = { kind: 'bonusAttack', by: 'offHand', light: true };
    expect(run([attack(1, { light: true }), off]).problems.flat()).toEqual([]);
    expect(run([attack(1, { light: true }), off]).economy).toMatchObject({ action: true, bonus: true, attacks: { left: 0 } });
    expect(run([off]).problems[0]).toHaveLength(1);
    expect(run([attack(1), off]).problems[1]).toHaveLength(1);
    expect(run([attack(1, { light: true }), { ...off, light: false }]).problems[1]).toHaveLength(1);
    expect(run([attack(1, { light: true }), off, off]).problems[2]).toEqual(['The bonus action is used this turn']);
  });

  it('Martial Arts gives one unarmed strike, Flurry of Blows two for one bonus action', () => {
    expect(run([attack(1, { monk: true }), { kind: 'bonusAttack', by: 'martialArts' }]).problems.flat()).toEqual([]);
    expect(run([attack(1), { kind: 'bonusAttack', by: 'martialArts' }]).problems[1]).toHaveLength(1);
    const flurry: TurnCost = { kind: 'bonusAttack', by: 'flurry' };
    const { economy, problems } = run([attack(1), flurry, flurry, flurry]);
    expect(problems.map((p) => p.length)).toEqual([0, 0, 0, 1]);
    expect(economy.bonusAttacks).toEqual({ left: 0, of: 2 });
  });
});

describe('a cast', () => {
  it('takes the slot of its casting time; one not known takes nothing', () => {
    expect(run([cast('action')]).economy).toMatchObject({ action: true, bonus: false, reaction: false });
    expect(run([cast('bonus')]).economy).toMatchObject({ action: false, bonus: true, reaction: false });
    expect(run([cast('reaction')]).economy).toMatchObject({ action: false, bonus: false, reaction: true });
    expect(run([cast(null)]).economy).toMatchObject({ action: false, bonus: false, reaction: false });
  });

  it('leaves room for a cantrip of 1 action beside a bonus action spell, and for nothing else, in either order', () => {
    expect(run([cast('bonus'), cast('action', true)]).problems.flat()).toEqual([]);
    expect(run([cast('action', true), cast('bonus')]).problems.flat()).toEqual([]);
    expect(run([cast('bonus'), cast('action')]).problems[1]).toHaveLength(1);
    expect(run([cast('action'), cast('bonus')]).problems[1]).toHaveLength(1);
    expect(run([cast('bonus'), cast('reaction')]).problems[1]).toHaveLength(1);
  });

  it('as a reaction on another creature\'s turn is not held to the bonus action spell of its own turn', () => {
    const own = run([cast('bonus')]).economy;
    expect(takeTurn(own, 'z', cast('reaction', false, { offTurn: true }))).toMatchObject({ problems: [], economy: { reaction: true } });
    expect(takeTurn(own, 'z', cast('reaction')).problems).toHaveLength(1);
  });

  it('gone on with is one attack: more of its group are none of it', () => {
    const { problems } = run([{ kind: 'slot', slot: 'bonus', group: 'g' }, { kind: 'ray', group: 'g' }]);
    expect(problems.map((p) => p.length)).toEqual([0, 1]);
  });

  it('counts its rays, and gives one back that was not rolled', () => {
    const ray: TurnCost = { kind: 'ray', group: 'g' };
    const { economy, problems } = run([cast('action', false, { group: 'g', rays: 3 }), ray, ray, ray]);
    expect(problems).toEqual([[], [], [], ['Every ray of this cast is made']]);
    expect(run([ray, ray], giveRayBack(economy, 'g')).problems.map((p) => p.length)).toEqual([0, 1]);
    // A spell that does not say how many it has.
    expect(run([cast('action', true, { group: 'g' }), ray, ray, ray, ray]).problems.flat()).toEqual([]);
  });
});

describe('giving back', () => {
  it('returns an attack, and the action with the last one', () => {
    const { economy } = run([attack(2), attack(2)]);
    const one = giveBack(economy, 'a')!;
    expect(one).toMatchObject({ action: true, attacks: { left: 1, of: 2 } });
    const none = giveBack(one, 'b')!;
    expect(none).toEqual(freshEconomy());
    expect(giveBack(none, 'b')).toBeNull();
  });

  it('returns what each cost took and nothing for one that took nothing', () => {
    for (const cost of [cast('action'), cast('bonus'), cast('reaction'), { kind: 'slot', slot: 'bonus' }, attack(3, { hasted: true, haste: true })] as TurnCost[]) {
      expect(giveBack(run([cost]).economy, 'a')).toEqual(freshEconomy());
    }
    const over = run([attack(1), attack(1)]).economy;
    expect(giveBack(over, 'b')).toMatchObject({ action: true, attacks: { left: 0, of: 1 } });
    const flurry = run([attack(1), { kind: 'bonusAttack', by: 'flurry' }, { kind: 'bonusAttack', by: 'flurry' }]).economy;
    expect(giveBack(flurry, 'c')).toMatchObject({ bonus: true, bonusAttacks: { left: 1, of: 2 } });
    expect(giveBack(giveBack(flurry, 'c')!, 'b')).toMatchObject({ bonus: false });
  });

  it('returns no attack for the part of a Multiattack that was none', () => {
    const { economy } = run([{ kind: 'multiattackUse', count: 2, multi: true }, attack(2)]);
    expect(giveBack(economy, 'a')).toMatchObject({ action: true, attacks: { left: 1, of: 2 } });
    expect(giveBack(economy, 'b')).toMatchObject({ action: true, attacks: { left: 2, of: 2 } });
  });

  it('gives the surge back where the first action is undone while the second is still free', () => {
    const surged = surge(run([cast('action')]).economy) as TurnEconomy;
    const back = giveBack(surged, 'a')!;
    expect(back.action).toBe(false);
    expect(back.surged).toBeUndefined();
  });

  it('keeps neither the creature struck nor the advantage given up of an act a hand freed', () => {
    const aim = { target: 'troll', weapon: 'fists' };
    const { economy } = run([attack(2, { aim, forgo: 'Test Extra' }), { kind: 'bonusAttack', by: 'flurry', aim, more: { feature: 'Test Extra', attacks: 1 } }]);
    const [swing, strike] = clearedByHand(economy, { action: false }).counted!;
    expect(swing).toEqual({ id: 'a', attack: true });
    expect(strike).toMatchObject({ took: 'bonus', aim });
    expect(clearedByHand(economy, { bonus: false }).counted).toEqual([economy.counted![0], { id: 'b' }]);
  });

  it('does not give a slot back twice after a hand freed it', () => {
    const { economy } = run([attack(2)]);
    const freed = { ...clearedByHand(economy, { action: false }), action: false };
    expect(freed.attacks).toBeUndefined();
    const again = takeTurn(freed, 'z', cast('action')).economy;
    expect(giveBack(again, 'a')).toMatchObject({ action: true });
  });
});

it('keeps the act on record without marking where the slot is kept', () => {
  const kept = takeTurn(freshEconomy(), 'a', attack(1, { light: true }), false).economy;
  expect(kept).toMatchObject({ action: false, counted: [{ id: 'a', attack: true, light: true }] });
  expect(kept.attacks).toBeUndefined();
  expect(takeTurn(kept, 'b', { kind: 'bonusAttack', by: 'offHand', light: true }).problems).toEqual([]);
});

describe('the count of a stat block', () => {
  const block = (description?: string) => ({ actions: [...(description ? [{ name: 'Multiattack', description }] : []), { name: 'Claw', description: '' }, { name: 'Bite', description: '' }] });
  it('is its Multiattack\'s, one without it, and unknown where the text does not say', () => {
    expect(multiattackCount(block())).toBe(1);
    expect(multiattackCount(block('The troll makes three attacks: one with its bite and two with its claws.'))).toBe(3);
    expect(multiattackCount(block('The hydra makes as many bite attacks as it has heads.'))).toBeNull();
    // SRD 5.1, Veteran: read in part, so there may be more.
    expect(multiattackCount(block('The veteran makes two longsword attacks. If it has a shortsword drawn, it can also make a shortsword attack.'))).toBeNull();
  });
});

describe('a spell that is not prepared', () => {
  const sheet = (classes: Array<{ name: string; level: number }>, spells: object[], extra: object = {}) => ({ classes, spellcasting: { spells, cantrips: ['Light'] }, ...extra });
  const wizard = (spell: object) => sheet([{ name: 'Wizard', level: 5 }], [{ name: 'Fireball', level: 3, ...spell }]);
  const row = { level: 3, classes: ['Sorcerer', 'Wizard'], ritual: false };
  const told = 'Fireball is not prepared';
  const ask = (data: unknown, from?: Parameters<typeof preparedProblem>[3], r: Parameters<typeof preparedProblem>[2] = row) => preparedProblem(data, { name: 'Fireball' }, r, from);

  it('is told for a class that prepares, not for one prepared, always prepared, or not on the sheet', () => {
    expect(ask(wizard({}))).toBe(told);
    expect(ask(wizard({ prepared: true }))).toBeNull();
    expect(ask(wizard({ alwaysPrepared: true }))).toBeNull();
    expect(preparedProblem(wizard({}), { name: 'Light' }, null, undefined)).toBeNull();
    expect(preparedProblem(wizard({}), { name: 'Shield' }, null, undefined)).toBeNull();
  });

  it('is not told from an item, a scroll or a feature', () => {
    for (const from of ['item', 'scroll', 'feature'] as const) expect(ask(wizard({}), from)).toBeNull();
  });

  it('is not told for a ritual the class may cast so, and is where it may not', () => {
    expect(ask(wizard({ ritual: true }), 'ritual')).toBeNull();
    expect(ask(wizard({}), 'ritual')).toBe(told);
    const cleric = sheet([{ name: 'Cleric', level: 5 }], [{ name: 'Fireball', level: 3, ritual: true }]);
    expect(ask(cleric, 'ritual', null)).toBe(told);
  });

  it('is not told for a class that knows its spells, alone or as the second one', () => {
    expect(ask(sheet([{ name: 'Sorcerer', level: 5 }], [{ name: 'Fireball', level: 3 }]))).toBeNull();
    const two = (spell: object) => sheet([{ name: 'Wizard', level: 5 }, { name: 'Sorcerer', level: 5 }], [{ name: 'Fireball', level: 3, ...spell }]);
    expect(ask(two({ class: 'Sorcerer' }))).toBeNull();
    expect(ask(two({ class: 'Wizard' }))).toBe(told);
  });
});

describe('a bonus action opened by something done this turn', () => {
  const weapon = (extra: Partial<AttackFacts> = {}): AttackFacts => ({ name: 'Longsword', properties: ['versatile'], melee: true, unarmed: false, improvised: false, twoHanded: false, ...extra });
  const wish = (extra: object = {}): TurnCost => ({ kind: 'bonusAttack', by: 'unlocked', wants: { do: 'attack', attack: weapon(), all: false, ...extra } });
  const event = (on: BonusEvent[], hook: { on: BonusEvent; unlock?: BonusUnlock }, extra: object = {}) => ({ id: 'a', on, hooks: [{ feature: 'Test Feat', on: hook.on, unlock: hook.unlock ?? { do: 'attack' as const } }], ...extra });
  const dashed = { ...freshEconomy(), action: true, taken: [{ action: 'dash' as const, spent: true as const }] };
  const charge = event(['dash'], { on: 'dash', unlock: { do: 'attack', straight: { damage: 5 } } }, { id: 'dash' });
  const walk = { step: { x: 1, y: 0 }, feet: 10, at: { x: 3, y: 1 }, acts: 0 };

  it('is open once its event is there, takes the bonus action, and is not open twice', () => {
    const e = { ...freshEconomy(), events: [event(['attackAction', 'hit'], { on: 'hit' })] };
    expect(openBonuses(e, false)).toEqual([{ feature: 'Test Feat', do: 'attack' }]);
    const taken = takeTurn(e, 'b', wish());
    expect(taken).toMatchObject({ problems: [], open: { feature: 'Test Feat' }, economy: { bonus: true, action: false, counted: [{ id: 'b', took: 'bonus', unlocked: 'Test Feat' }] } });
    expect(openBonuses(taken.economy, false)).toEqual([]);
    expect(takeTurn({ ...taken.economy, bonus: false }, 'c', wish()).problems).toEqual([NOT_OPEN]);
    // Given back, it is open again; by hand too.
    expect(openBonuses(giveBack(taken.economy, 'b')!, false)).toHaveLength(1);
    expect(openBonuses({ ...clearedByHand(taken.economy, { bonus: false }), bonus: false }, false)).toHaveLength(1);
  });

  it('is not open without its event, by another name, for another act or with another weapon', () => {
    const missed = { ...freshEconomy(), events: [event(['attackAction'], { on: 'hit' })] };
    expect(takeTurn(missed, 'b', wish()).problems).toEqual([NOT_OPEN]);
    const e = { ...freshEconomy(), events: [event(['attackAction'], { on: 'attackAction', unlock: { do: 'attack', with: [{ names: ['glaive'] }] } })] };
    expect(takeTurn(e, 'b', wish()).problems).toEqual([NOT_OPEN]);
    expect(takeTurn(e, 'b', wish({ attack: weapon({ name: 'Glaive +1' }) })).problems).toEqual([]);
    expect(takeTurn(e, 'b', wish({ attack: weapon({ name: 'Glaive' }), feature: 'Another' })).problems).toEqual([NOT_OPEN]);
    expect(takeTurn(e, 'b', wish({ do: 'shove', attack: undefined })).problems).toEqual([NOT_OPEN]);
  });

  it('goes with the attack that opened it, once that is taken back', () => {
    const { economy } = run([attack(2)], { ...freshEconomy(), events: [event(['attackAction'], { on: 'attackAction' })] });
    expect(openBonuses(economy, false)).toHaveLength(1);
    const back = giveBack(economy, 'a')!;
    expect(back).toMatchObject({ action: false });
    expect(back.events).toBeUndefined();
    expect(giveBack(back, 'a')).toBeNull();
    // By hand nothing is counted, and the event goes all the same.
    expect(giveBack({ ...freshEconomy(), events: [event(['hit'], { on: 'hit' })] }, 'a')).toEqual(freshEconomy());
  });

  it('of an event its player may not know of is the DM\'s alone, marked, and refused in the same words', () => {
    const e = { ...freshEconomy(), events: [event(['attackAction', 'hit', 'meleeCritOrZero'], { on: 'meleeCritOrZero' }, { hidden: ['meleeCritOrZero'] })] };
    expect(openBonuses(e, false)).toEqual([]);
    expect(openBonuses(e, true)).toEqual([{ feature: 'Test Feat', do: 'attack', hidden: true }]);
    expect(takeTurn(e, 'b', wish()).problems).toEqual([NOT_OPEN]);
    expect(takeTurn(e, 'b', wish({ all: true })).problems).toEqual([]);
  });

  it('after Dash adds 5 damage with 10 feet walked straight just before, not with 5, from elsewhere or after another act', () => {
    const e = { ...dashed, events: [charge], straight: walk };
    expect(openBonuses(e, false, walk.at)).toEqual([{ feature: 'Test Feat', do: 'attack', damage: 5 }]);
    const plain = [{ feature: 'Test Feat', do: 'attack' }];
    expect(openBonuses({ ...e, straight: { ...walk, feet: 5 } }, false, walk.at)).toEqual(plain);
    expect(openBonuses(e, false, { x: 4, y: 1 })).toEqual(plain);
    expect(openBonuses({ ...e, counted: [{ id: 'x' }] }, false, walk.at)).toEqual(plain);
    expect(openBonuses({ ...e, straight: undefined }, false)).toEqual(plain);
  });

  it('is not open after a Dash taken back or taken as a bonus action', () => {
    expect(openBonuses({ ...dashed, taken: [], events: [charge] }, false)).toEqual([]);
    expect(openBonuses({ ...dashed, taken: [{ action: 'dash', bonus: true }], events: [charge] }, false)).toEqual([]);
  });

  it('reads a weapon by its kind, its properties and its hands', () => {
    const opens = (hook: Partial<BonusAttackHook>, facts: Partial<AttackFacts> = {}) => opensBonus({ on: 'attackAction', unlock: { do: 'attack' }, ...hook }, weapon(facts));
    expect(opens({ with: [{ hands: 1 }] })).toBe(true);
    expect(opens({ with: [{ hands: 1 }] }, { twoHanded: true })).toBe(false);
    expect(opens({ with: [{ hands: 1 }] }, { unarmed: true })).toBe(false);
    expect(opens({ with: [{ properties: ['light'] }] })).toBe(false);
    expect(opens({ with: [{ properties: ['light'] }] }, { properties: ['Finesse', 'Light'] })).toBe(true);
    expect(opens({ on: 'hit', with: [{ kind: 'unarmed' }, { kind: 'improvised' }] })).toBe(false);
    expect(opens({ on: 'hit', with: [{ kind: 'unarmed' }, { kind: 'improvised' }] }, { unarmed: true })).toBe(true);
    expect(opens({ on: 'hit', with: [{ kind: 'unarmed' }, { kind: 'improvised' }] }, { improvised: true })).toBe(true);
    expect(opens({ on: 'meleeCritOrZero' })).toBe(true);
    expect(opens({ on: 'meleeCritOrZero' }, { melee: false })).toBe(false);
    expect(opens({ on: 'meleeCritOrZero' }, { unarmed: true })).toBe(false);
    for (const on of ['dash', 'cast', 'cantrip', 'spend'] as const) expect(opens({ on })).toBe(false);
  });

  type Damage = Parameters<typeof unlockedDamage>[0];
  it('rolls the dice its feature names in place of the weapon\'s, and adds the straight walk to the weapon\'s part', () => {
    expect(unlockedDamage({ expression: '1d10+4' }, { dice: { count: 1, sides: 4 } })).toEqual({ expression: '1d4+4' });
    expect(unlockedDamage({ expression: '1d10+4+1d6', parts: [{ expression: '1d10+4', type: 'slashing' }, { expression: '1d6', type: 'fire' }] }, { dice: { count: 1, sides: 4 }, type: 'bludgeoning' }))
      .toEqual({ expression: '1d4+4+1d6', parts: [{ expression: '1d4+4', type: 'bludgeoning' }, { expression: '1d6', type: 'fire' }] });
    expect(unlockedDamage<Damage>({ expression: '1d10+4' }, { type: 'bludgeoning' })).toEqual({ expression: '1d10+4', parts: [{ expression: '1d10+4', type: 'bludgeoning' }] });
    expect(unlockedDamage({ expression: '1+4' }, { dice: { count: 1, sides: 4 } })).toEqual({ expression: '1d4+4' });
    expect(unlockedDamage({ expression: '1d8+3+1d6', parts: [{ expression: '1d8+3', type: 'slashing' }, { expression: '1d6', type: 'fire' }] }, { damage: 5 }))
      .toEqual({ expression: '1d8+3+5+1d6', parts: [{ expression: '1d8+3+5', type: 'slashing' }, { expression: '1d6', type: 'fire' }] });
  });
});

describe('a straight walk', () => {
  const frame = { width: 20, height: 20, gridSize: 50, gridType: 'square' as const, gridOffsetX: 0, gridOffsetY: 0 };
  const go = (from: [number, number], to: [number, number], before?: StraightWalk, extra: object = {}) =>
    straightWalk(before, { from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] }, feet: 5 * Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])), level: true, ...extra }, frame, 0);

  it('adds up in one direction, and starts anew at a bend', () => {
    const first = go([1, 1], [2, 1]);
    expect(first).toMatchObject({ feet: 5 });
    expect(go([2, 1], [3, 1], first)).toMatchObject({ feet: 10, at: { x: 3, y: 1 } });
    expect(go([2, 1], [2, 2], first)).toMatchObject({ feet: 5 });
    expect(go([2, 1], [1, 1], first)).toMatchObject({ feet: 5 });
    expect(go([1, 1], [4, 4])).toMatchObject({ feet: 15 });
  });
  it('is none where the server cannot read one: neither row, column nor diagonal, or a change of height', () => {
    expect(go([1, 1], [4, 2])).toBeUndefined();
    expect(go([1, 1], [4, 1], undefined, { level: false })).toBeUndefined();
  });
  it('does not go on from another square, or over an attack', () => {
    const first = go([1, 1], [2, 1])!;
    expect(go([5, 1], [6, 1], first)).toMatchObject({ feet: 5 });
    expect(go([2, 1], [3, 1], { ...first, acts: 1 })).toMatchObject({ feet: 5 });
  });
  it('on hexes runs along an axis', () => {
    const hex = { ...frame, gridType: 'hexPointy' as const };
    const along = straightWalk(undefined, { from: { x: 1, y: 1 }, to: { x: 4, y: 1 }, feet: 15, level: true }, hex, 0);
    const down = straightWalk(undefined, { from: { x: 1, y: 1 }, to: { x: 1, y: 4 }, feet: 15, level: true }, hex, 0);
    expect(along).toMatchObject({ feet: 15 });
    expect(down).toBeUndefined();
  });
});

describe('one more attack by a feature', () => {
  const more = (count: number, ...features: string[]) => attack(count, { extras: features.map((feature) => ({ feature })) });

  it('is taken once the attacks of the action are used, each feature once a turn, and before another action is begun', () => {
    const { economy, problems } = run([more(2, 'A', 'B'), more(2, 'A', 'B'), more(2, 'A', 'B'), more(2, 'A', 'B'), more(2, 'A', 'B')]);
    expect(problems.map((p) => p.length)).toEqual([0, 0, 0, 0, 1]);
    expect(economy.counted?.map((p) => p.extra)).toEqual([undefined, undefined, 'A', 'B', undefined]);
    expect(economy).toMatchObject({ action: true, bonus: false, attacks: { left: 0, of: 2 } });
    const haste = attack(1, { extras: [{ feature: 'A' }], hasted: true });
    expect(run([haste, haste]).economy.hasteUsed).toBeUndefined();
  });

  it('needs an attack of the Attack action before it: Haste\'s alone opens none', () => {
    expect(run([attack(1, { hasted: true, haste: true }), cast('action'), more(1, 'A')]).problems[2]).not.toEqual([]);
  });

  it('taken back it can be made again, and gives the action nothing', () => {
    const { economy } = run([more(1, 'A'), more(1, 'A')]);
    const back = giveBack(economy, 'b')!;
    expect(back).toMatchObject({ action: true, attacks: { left: 0, of: 1 } });
    expect(takeTurn(back, 'c', more(1, 'A')).problems).toEqual([]);
    expect(takeTurn(back, 'c', attack(1)).problems).toHaveLength(1);
  });

  it('goes on with a Flurry of Blows only while each strike is made against another creature', () => {
    const strike = (target: string): TurnCost => ({ kind: 'bonusAttack', by: 'flurry', more: { feature: 'A', attacks: 3 }, aim: { target, weapon: 'unarmed strike' } });
    const all = run([attack(1), ...['v', 'w', 'x', 'y', 'z', 'u'].map(strike)]);
    expect(all.problems.map((p) => p.length)).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(run([attack(1), strike('v'), strike('w'), strike('w')]).problems[3]).toHaveLength(1);
    expect(run([attack(1), strike('v'), strike('v'), strike('w')]).problems[3]).toHaveLength(1);
  });
});
