/**
 * What an attack or a cast takes of the turn (services/turnCosts.ts), as pure changes of the economy.
 */

import { clearedByHand, giveBack, giveRayBack, takeTurn, surge, type TurnCost } from '../turnCosts';
import { multiattackCount, preparedProblem } from '../combatCosts';
import { freshEconomy, type TurnEconomy } from '../../websocket/initiativeState';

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
