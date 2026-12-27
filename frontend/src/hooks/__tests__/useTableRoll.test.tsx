/**
 * A roll made from a sheet, a roll picker or the map's menus says when it is
 * refused.
 *
 * These sent the roll and forgot it: refused (too many rolls, no connection),
 * nothing happened where it was made, and the Dice panel, which caught every
 * error on the socket, showed the reason in a tab that might not be open.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DiceRollAck, DiceRollEvent } from '@/types';

const showToast = vi.fn();
const rollDice = vi.fn<(roll: DiceRollEvent) => Promise<DiceRollAck>>();
let socket: { rollDice: typeof rollDice } | null = { rollDice };

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import { tokenRollFields, useTableRoll } from '../useTableRoll';
import { useGameStore } from '@/stores/gameStore';
import { useCombatEvents } from '@/stores/combatEventsStore';

beforeEach(() => {
  showToast.mockReset();
  rollDice.mockReset();
  socket = { rollDice };
});

it('makes the roll and says nothing more when it is made', async () => {
  rollDice.mockResolvedValueOnce({ ok: true, id: 'r-1' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20+5', purpose: 'Athletics', characterName: 'Corvel' }); });

  expect(made).toBe(true);
  expect(rollDice).toHaveBeenCalledWith({ expression: '1d20+5', purpose: 'Athletics', characterName: 'Corvel', kind: 'custom', label: 'Athletics' });
  expect(showToast).not.toHaveBeenCalled();
});

it('says why when the roll is refused', async () => {
  rollDice.mockResolvedValueOnce({ ok: false, error: 'Rate limit exceeded. Wait a moment.' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20' }); });

  expect(made).toBe(false);
  expect(showToast).toHaveBeenCalledWith('Roll not made: Rate limit exceeded. Wait a moment.', 'error');
});

it('says so when there is no table to roll on', async () => {
  socket = null;
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20' }); });

  expect(made).toBe(false);
  expect(showToast).toHaveBeenCalledWith('Roll not made: Not connected to server', 'error');
});

// The server rolls by the same parser and would refuse it with the same
// reason, so it is not sent: v1.5.4 sent it and showed the server's answer.
it('sends nothing the dice cannot roll, and says why as the server would', async () => {
  // What the server answers such a roll.
  rollDice.mockResolvedValueOnce({ ok: false, error: 'Invalid dice expression: Missing an operator between "1d8" and "slashing"' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d8 slashing', purpose: 'Longsword Damage' }); });

  expect(made).toBe(false);
  expect(rollDice).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledWith('Roll not made: Invalid dice expression: Missing an operator between "1d8" and "slashing"', 'error');
});

it('names a token for a roll only with its map, never with a null', () => {
  expect(tokenRollFields('tok-1', 'map-1')).toEqual({ tokenId: 'tok-1', mapId: 'map-1' });
  expect(tokenRollFields('tok-1', null)).toEqual({});
  expect(tokenRollFields(undefined, 'map-1')).toEqual({});
});

/** A damage roll names the attack it belongs to; the server checks it (backend services/dice.ts attackOf). */
describe('the attack a damage roll belongs to', () => {
  const sent = () => rollDice.mock.calls.map(([roll]) => roll.attackRollId);
  const make = async (...rolls: DiceRollEvent[]) => {
    let n = 0;
    rollDice.mockImplementation(async () => ({ ok: true, id: `r-${(n += 1)}` }));
    for (const roll of rolls) {
      // A page's own hook each time: the sheet and the roll menu share what was attacked with.
      const { result } = renderHook(() => useTableRoll(socket as never));
      await act(async () => { await result.current(roll); });
    }
    return sent();
  };
  const attack = (name: string, who: Partial<DiceRollEvent>, suffix = ''): DiceRollEvent => ({ expression: '1d20', purpose: `${name} Attack${suffix}`, ...who });
  const damage = (name: string, who: Partial<DiceRollEvent>, suffix = ''): DiceRollEvent => ({ expression: '1d8', purpose: `${name} Damage${suffix}`, ...who });

  it.each([
    ['plain', '', ''],
    ['with the mode and its reason, and a damage line', ' (Advantage: Prone)', ' (slashing)'],
    ['a versatile weapon in two hands', ' (Advantage)', ' (Two-handed)'],
  ])('is sent: %s', async (what, mode, line) => {
    const who = { characterId: `a-${what}` };
    expect(await make(attack('Longsword', who, mode), damage('Longsword', who, line))).toEqual([undefined, 'r-1']);
  });

  it('is the last attack of that creature', async () => {
    const who = { tokenId: 'orc', mapId: 'm' };
    expect(await make(attack('Club', who), attack('Club', who), damage('Club', who))).toEqual([undefined, undefined, 'r-2']);
  });

  it('is left out for another weapon, another creature, damage without an attack, and an attack long ago', async () => {
    const who = { characterId: 'b' };
    expect(await make(attack('Fire', who), damage('Fire Bolt', who), damage('Fire', { characterId: 'c' }), damage('Fire', {}))).toEqual([undefined, undefined, undefined, undefined]);
    rollDice.mockClear();
    vi.useFakeTimers();
    try {
      await make(attack('Dagger', who));
      vi.advanceTimersByTime(11 * 60 * 1000);
      expect(await make(damage('Dagger', who))).toEqual([undefined, undefined]);
    } finally {
      vi.useRealTimers();
    }
  });

  // What the sheets and prompts send for one character: the plain roll its id, the others its name with the id nested, a reaction its token.
  it.each<[string, (id: string) => Partial<DiceRollEvent>]>([
    ['a reroll or a d20 counted as 20', (id) => ({ kind: 'attack', dieAction: { characterId: id, featureIndex: 0, featureName: 'Luck' } })],
    ['an extra d20', (id) => ({ kind: 'attack', extraD20: { characterId: id, featureIndex: 0, featureName: 'Lucky' } })],
    ['a granted die added to it', (id) => ({ kind: 'attack', grantedDie: { characterId: id, index: 0, die: 6, from: 'Lia', featureName: 'Bardic Inspiration' } })],
    ['a foretold d20', (id) => ({ foretold: { characterId: id, value: 17 } })],
    ['a reaction made for the token', (id) => ({ tokenId: `t-${id}`, mapId: 'm', characterId: id })],
    ['one that carries the name alone', () => ({})],
  ])('is the newest, whichever way it names the character: %s', async (what, how) => {
    const id = `e-${what}`;
    const plain = { characterId: id, characterName: `Aldra ${what}` };
    const other: Partial<DiceRollEvent> = { characterName: plain.characterName, ...how(id) };
    // A feature's own use names the attack it is for, whatever it does to it.
    expect(await make(attack('Rapier', plain), attack('Rapier', other, ' (Advantage: Prone)'), damage('Rapier', plain))).toEqual([undefined, other.dieAction ? 'r-1' : undefined, 'r-2']);
    rollDice.mockClear();
    expect(await make(attack('Rapier', other), attack('Rapier', plain), damage('Rapier', plain))).toEqual([other.dieAction ? 'r-2' : undefined, undefined, 'r-2']);
  });

  it('is not that of another creature of the same name', async () => {
    const goblin = (tokenId: string) => ({ tokenId, mapId: 'm', characterName: 'Goblin' });
    expect(await make(attack('Scimitar', goblin('g1')), damage('Scimitar', goblin('g2')), damage('Scimitar', goblin('g1')))).toEqual([undefined, undefined, 'r-1']);
  });

  it('is named by a die rolled alone for it, which leaves the attack as it was', async () => {
    const plain = { characterName: 'Pell' };
    const alone: DiceRollEvent = { expression: '1d6', kind: 'attack', purpose: 'Sling Attack', characterName: 'Pell', grantedDie: { characterId: 'f', index: 0, die: 6, from: 'Lia', featureName: 'Bardic Inspiration', alone: true } };
    expect(await make(attack('Sling', plain), alone, damage('Sling', plain))).toEqual([undefined, 'r-1', 'r-1']);
    rollDice.mockClear();
    const { grantedDie: _granted, ...bare } = alone;
    expect(await make(attack('Sling', plain), { ...bare, dieAction: { characterId: 'f', featureIndex: 1, featureName: 'Aim' } })).toEqual([undefined, 'r-1']);
  });

  // A card's attack is rolled on the server: the die learns its roll from the card as it was sent.
  it('is, for a die rolled alone, the newest attack with that weapon, on a card or rolled here', async () => {
    const card = (id: string, at: number) => ({ id, kind: 'attack', stage: 'applied', createdAt: new Date(at).toISOString(), actor: { tokenId: 't-v', mapId: 'm', characterId: 'v', name: 'Vex' }, weapon: { name: 'Whip' }, roll: { rollId: `card-${id}`, total: 9, face: 9 }, targets: [] });
    const die: DiceRollEvent = { expression: '1d6', kind: 'attack', purpose: 'Whip Attack', characterName: 'Vex', grantedDie: { characterId: 'v', index: 0, die: 6, from: 'Lia', featureName: 'Bardic Inspiration', alone: true } };
    const plain = { characterId: 'v' };
    useCombatEvents.setState({ events: { e1: card('e1', Date.now() - 1000) as never } });
    expect(await make(die)).toEqual(['card-e1']);
    rollDice.mockClear();
    useCombatEvents.setState({ events: { e1: card('e1', Date.now() - 60_000) as never } });
    expect(await make(attack('Whip', plain), die)).toEqual([undefined, 'r-1']);
    rollDice.mockClear();
    // A card that came after the attack made here is the newer one, whatever the two clocks say.
    useCombatEvents.setState({ events: {} });
    expect(await make(attack('Whip', plain))).toEqual([undefined]);
    useCombatEvents.setState({ events: { e3: card('e3', Date.now() - 120_000) as never } });
    rollDice.mockClear();
    expect(await make(die)).toEqual(['card-e3']);
    rollDice.mockClear();
    // A card is no attack for damage: a card's damage is rolled with it.
    useCombatEvents.setState({ events: { e2: card('e2', Date.now() + 1000) as never } });
    expect(await make(damage('Whip', plain))).toEqual(['r-1']);
    useCombatEvents.setState({ events: {} });
  });

  it('is left out where the attack was refused', async () => {
    const who = { characterId: 'd' };
    rollDice.mockResolvedValueOnce({ ok: false, error: 'No.' });
    const { result } = renderHook(() => useTableRoll(socket as never));
    await act(async () => { await result.current(attack('Mace', who)); });
    expect(await make(damage('Mace', who))).toEqual([undefined, undefined]);
  });
});

it('names the attack an attack roll fires, and nothing for any other roll', async () => {
  rollDice.mockResolvedValue({ ok: true, id: 'r-1' });
  const { result } = renderHook(() => useTableRoll(socket as never));
  const sent = async (roll: DiceRollEvent) => {
    rollDice.mockClear();
    await act(async () => { await result.current(roll); });
    return rollDice.mock.calls[0]![0].shot;
  };
  const mine = { characterId: 'c1' };

  expect(await sent({ expression: '1d20+5', purpose: 'Shortbow Attack (Advantage)', ...mine })).toEqual({ characterId: 'c1', attack: 'Shortbow' });
  expect(await sent({ expression: '17', purpose: 'Hand Crossbow (Off-hand) Attack', ...mine })).toEqual({ characterId: 'c1', attack: 'Hand Crossbow (Off-hand)' });
  expect(await sent({ expression: '1d6+3', purpose: 'Shortbow Damage', ...mine })).toBeUndefined();
  // Real dice: the purpose ends in how the total was typed, which is no part of the weapon's name.
  for (const purpose of ['Shortbow Attack (typed)', 'Shortbow Attack (Advantage) (typed, natural 20)', 'Shortbow Attack (Disadvantage: Prone) (typed, natural 1)']) {
    expect(await sent({ expression: '17', purpose, ...mine })).toEqual({ characterId: 'c1', attack: 'Shortbow' });
  }
  expect(await sent({ expression: '7', purpose: 'Shortbow Damage (typed)', ...mine })).toBeUndefined();
  // A second die of the same attack.
  expect(await sent({ expression: '1d20', purpose: 'Shortbow Attack', ...mine, extraD20: { characterId: 'c1', featureIndex: 0, featureName: 'x' } })).toBeUndefined();
  expect(await sent({ expression: '1d20+5', purpose: 'Bite Attack' })).toBeUndefined();
  // A roll from the map's menus names the token alone.
  useGameStore.setState({ tokens: { t1: { id: 't1', characterId: 'c2' } as never } });
  expect(await sent({ expression: '1d20+5', purpose: 'Longbow Attack', tokenId: 't1', mapId: 'm1' })).toEqual({ characterId: 'c2', attack: 'Longbow' });
  useGameStore.setState({ tokens: {} });
});

it('says what the server says of the ammunition', async () => {
  rollDice.mockResolvedValueOnce({ ok: true, id: 'r-1', warning: 'No arrows left for Shortbow' });
  const { result } = renderHook(() => useTableRoll(socket as never));
  await act(async () => { await result.current({ expression: '1d20+5', purpose: 'Shortbow Attack', characterId: 'c1' }); });
  expect(showToast).toHaveBeenCalledWith('No arrows left for Shortbow', 'info');
});
