// Added for Mistwarden on 2026-12-22.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import StatBlockCards from '../StatBlockCards';
import { useStatBlockCards } from '../statCardSlots';
import type { CreatureView } from '../creatureParts';

const block = {
  ac: 19, speed: '40 ft.', abilities: { str: 27, dex: 10, con: 25, int: 16, wis: 13, cha: 21 },
  traits: [{ name: 'Legendary Resistance (3/Day)', description: 'If the dragon fails a saving throw, it can choose to succeed instead.' }],
  actions: [
    { name: 'Multiattack', description: 'The dragon can use its Frightful Presence. It then makes three attacks: one with its bite and two with its claws.' },
    { name: 'Bite', description: 'Melee Weapon Attack: +14 to hit. Hit: 19 (2d10 + 8) piercing damage.' },
    { name: 'Claw', description: 'Melee Weapon Attack: +14 to hit. Hit: 15 (2d6 + 8) slashing damage.' },
    { name: 'Frightful Presence', description: 'Each creature of the dragon\'s choice must succeed on a DC 19 Wisdom saving throw.' },
    { name: 'Fire Breath (Recharge 5-6)', description: 'Each creature in that area takes 63 (18d6) fire damage.' },
    { name: 'Healing Touch (3/Day)', description: 'The dragon touches another creature.' },
  ],
  legendaryActions: [{ name: 'Detect', description: 'The dragon makes a Perception check.' }, { name: 'Wing Attack (Costs 2 Actions)', description: 'The dragon beats its wings.' }],
};

const creature = (over: Partial<CreatureView> = {}): CreatureView => ({
  recharge: [{ list: 'actions', name: 'Fire Breath (Recharge 5-6)', key: 'Fire Breath', recharge: { min: 5 }, ready: true }],
  daily: [{ list: 'actions', name: 'Healing Touch (3/Day)', key: 'Healing Touch', max: 3, used: 0, left: 3 }],
  legendary: { max: 3, used: 2, left: 1, actions: [{ name: 'Detect', cost: 1 }, { name: 'Wing Attack (Costs 2 Actions)', cost: 2 }] },
  legendaryResistance: { max: 3, used: 0, left: 3 },
  multiattack: {
    text: block.actions[0].description,
    steps: [
      { count: 1, label: 'Frightful Presence', action: 'Frightful Presence' },
      { count: 1, label: 'bite', action: 'Bite' },
      { count: 2, label: 'claws', action: 'Claw' },
    ],
  },
  ...over,
});

const dragon = (over: Partial<Token> = {}): Token => ({
  id: 'dragon', name: 'Dragon', characterId: null, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 3, height: 3 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, statBlock: block, ...over,
} as Token);

type State = { mapId: string; tokenId: string; creature: CreatureView };
let heard: ((m: State) => void) | null;
let rolled: ((e: { id: string; result: number }) => void) | null;
const socket = {
  getCreature: vi.fn(),
  updateCreature: vi.fn(),
  onCreatureState: vi.fn((h: (m: State) => void) => { heard = h; }),
  on: vi.fn((_: string, h: typeof rolled) => { rolled = h; }),
  off: vi.fn(),
  rollDice: vi.fn(),
};
const answer = (view: CreatureView) => ({ ok: true, creature: view });

const onRoll = vi.fn();
function open(token = dragon(), view = creature()) {
  socket.getCreature.mockResolvedValue(answer(view));
  useGameStore.getState().setTokens([token], 'map1');
  useStatBlockCards.setState({ cards: [], slots: 2 });
  render(
    <ToastProvider>
      <WebSocketContext.Provider value={{ socket, joinedEpoch: 0 } as never}>
        <StatBlockCards phone={false} place={{ top: 8, right: 8, bottom: 8 }} gameSystem={GameSystem.FIFTH_EDITION} onRoll={onRoll} />
      </WebSocketContext.Provider>
    </ToastProvider>,
  );
  act(() => { useStatBlockCards.getState().open(token.id); });
}
const change = (n = 1) => socket.updateCreature.mock.calls[n - 1][0];

beforeEach(() => {
  vi.clearAllMocks();
  heard = rolled = null;
  socket.updateCreature.mockImplementation(async () => ({ ok: false, error: '' }));
});

describe("the GM's controls on a stat block card", () => {
  it('shows what is left, and each button sends its change', async () => {
    open();
    await screen.findByText('Ready.');
    expect(screen.getByText('3 of 3 left.')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 left.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use Fire Breath' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spend a use of Healing Touch, 3 of 3 left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Legendary Resistance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Detect' }));
    fireEvent.click(screen.getByRole('button', { name: 'Give back' }));
    expect(screen.getByRole('button', { name: 'Use Wing Attack (Costs 2 Actions)' })).toBeDisabled();
    expect(socket.updateCreature.mock.calls.map(([c]) => c)).toEqual([
      { mapId: 'map1', tokenId: 'dragon', recharge: { key: 'Fire Breath', ready: false } },
      { mapId: 'map1', tokenId: 'dragon', daily: { key: 'Healing Touch', used: 1 } },
      { mapId: 'map1', tokenId: 'dragon', resistance: { spend: true } },
      { mapId: 'map1', tokenId: 'dragon', legendary: { spend: 'Detect' } },
      { mapId: 'map1', tokenId: 'dragon', legendary: { used: 1 } },
    ]);
  });

  it('a Multiattack step rolls its attack, one without an attack stays words', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: '2 × Claw' }));
    expect(onRoll.mock.calls.map(([t, e, p]) => [t.id, e, p])).toEqual([['dragon', '1d20+14', 'Claw Attack']]);
    expect(screen.queryByRole('button', { name: 'Frightful Presence' })).toBeNull();
    expect(screen.getByText('Frightful Presence', { selector: 'span' })).toBeInTheDocument();
  });

  it("rolling the breath's damage spends it", async () => {
    open();
    await screen.findByText('Ready.');
    fireEvent.click(screen.getByRole('button', { name: 'Damage 18d6' }));
    expect(change()).toMatchObject({ recharge: { key: 'Fire Breath', ready: false } });
  });

  it('spent: says when it is back, and a roll that reaches it makes it ready', async () => {
    const spent = creature({ recharge: [{ ...creature().recharge[0], ready: false }] });
    socket.rollDice.mockImplementation(async () => { setTimeout(() => rolled?.({ id: 'r1', result: 3 }), 0); return { ok: true, id: 'r1' }; });
    open(dragon(), spent);
    await screen.findByText('Recharges on 5-6.');
    fireEvent.click(screen.getByRole('button', { name: 'Roll to recharge Fire Breath' }));
    await screen.findByText('Rolled 3.');
    expect(socket.rollDice.mock.calls[0][0]).toMatchObject({ expression: '1d6', purpose: 'Recharge: Fire Breath (Recharge 5-6)', secret: true, tokenId: 'dragon', mapId: 'map1' });
    expect(socket.updateCreature).not.toHaveBeenCalled();

    socket.rollDice.mockImplementation(async () => { setTimeout(() => rolled?.({ id: 'r2', result: 5 }), 0); return { ok: true, id: 'r2' }; });
    fireEvent.click(screen.getByRole('button', { name: 'Roll to recharge Fire Breath' }));
    await waitFor(() => expect(socket.updateCreature).toHaveBeenCalled());
    expect(change()).toMatchObject({ recharge: { key: 'Fire Breath', ready: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Fire Breath is ready' }));
    expect(change(2)).toMatchObject({ recharge: { key: 'Fire Breath', ready: true } });
  });

  it('follows a change another window made, and only for this token', async () => {
    open();
    await screen.findByText('3 of 3 left.');
    act(() => heard!({ mapId: 'map1', tokenId: 'other', creature: creature({ legendaryResistance: { max: 3, used: 3, left: 0 } }) }));
    expect(screen.queryByText('0 of 3 left.')).toBeNull();
    act(() => heard!({ mapId: 'map1', tokenId: 'dragon', creature: creature({ legendaryResistance: { max: 3, used: 3, left: 0 } }) }));
    expect(screen.getByText('0 of 3 left.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Legendary Resistance' })).toBeDisabled();
  });

  it('a block the server reads nothing in, a refused answer and a character token look as before', async () => {
    open(dragon(), creature({ recharge: [], daily: [], legendary: null, legendaryResistance: null, multiattack: null }));
    await waitFor(() => expect(socket.getCreature).toHaveBeenCalledWith('map1', 'dragon'));
    const card = screen.getByRole('region', { name: 'Dragon stat block' });
    expect(within(card).queryByRole('button', { name: /^Use|ready|recharge|Give back/i })).toBeNull();
    expect(within(card).queryByText(/left\.|Costs 1 action\./)).toBeNull();
  });

  it('a character token is not asked about', () => {
    open(dragon({ characterId: 'c1' }));
    expect(socket.getCreature).not.toHaveBeenCalled();
    expect(screen.queryByText('Ready.')).toBeNull();
  });
});
