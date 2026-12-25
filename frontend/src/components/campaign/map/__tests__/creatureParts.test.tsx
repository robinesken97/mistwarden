// Added for Mistwarden on 2026-12-22.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
// The server's own reading and counting, so that a button sends what the server takes.
import { applyCreatureUpdate, creatureView, type CreatureCombatState } from '../../../../../../backend/src/utils/creatureState';
import StatBlockCards from '../StatBlockCards';
import { useStatBlockCards } from '../statCardSlots';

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
  legendaryDescription: 'The dragon can take 3 legendary actions, choosing from the options below.',
  legendaryActions: [{ name: 'Detect', description: 'The dragon makes a Perception check.' }, { name: 'Wing Attack (Costs 2 Actions)', description: 'The dragon beats its wings.' }],
};

const dragon = (over: Partial<Token> = {}): Token => ({
  id: 'dragon', name: 'Dragon', characterId: null, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 3, height: 3 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, statBlock: block, ...over,
} as Token);

type State = { mapId: string; tokenId: string; creature: unknown };
let heard: ((m: State) => void) | null;
let rolled: ((e: { id: string; result: number }) => void) | null;
let state: CreatureCombatState;
let read: object = block;
const answer = () => ({ ok: true, creature: creatureView(read, state) });
const socket = {
  getCreature: vi.fn(),
  updateCreature: vi.fn(),
  onCreatureState: vi.fn((h: (m: State) => void) => { heard = h; }),
  on: vi.fn((_: string, h: typeof rolled) => { rolled = h; }),
  off: vi.fn(),
  rollDice: vi.fn(),
};

const onRoll = vi.fn();
function open(stored: CreatureCombatState = {}, token = dragon()) {
  state = stored;
  socket.getCreature.mockImplementation(async () => answer());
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
const sent = () => socket.updateCreature.mock.calls.map(([{ mapId: _m, tokenId: _t, ...change }]) => change);
const button = (name: string) => screen.getByRole('button', { name });
/** The entry's own row. */
const row = (name: string) => screen.getByRole('button', { name, expanded: false }).closest<HTMLElement>('[data-row-item]')!;
const press = async (name: string) => { await act(async () => { fireEvent.click(button(name)); }); };

beforeEach(() => {
  vi.clearAllMocks();
  heard = rolled = null;
  read = block;
  socket.updateCreature.mockImplementation(async ({ mapId: _m, tokenId: _t, ...change }) => {
    const next = applyCreatureUpdate(read, state, change);
    if ('error' in next) return { ok: false, error: next.error };
    state = next.state;
    return answer();
  });
});

/** The SRD 5.1's Vampire, cut to its Shapechanger trait and a few entries. */
const vampire = {
  ...block, legendaryDescription: 'The vampire can take 3 legendary actions, choosing from the options below.',
  traits: [{ name: 'Shapechanger', description: 'If the vampire isn\'t in sunlight or running water, it can use its action to polymorph into a Tiny bat or a Medium cloud of mist, or back into its true form.\nWhile in bat form, the vampire can\'t speak. It reverts to its true form if it dies.\nWhile in mist form, the vampire can\'t take any actions, speak, or manipulate objects.' }],
  actions: [
    { name: 'Unarmed Strike (Vampire Form Only)', description: 'Melee Weapon Attack: +9 to hit. Hit: 8 (1d8 + 4) bludgeoning damage.' },
    { name: 'Bite (Bat or Vampire Form Only)', description: 'Melee Weapon Attack: +9 to hit. Hit: 7 (1d6 + 4) piercing damage.' },
  ],
  legendaryActions: [{ name: 'Move', description: 'The vampire moves up to its speed without provoking opportunity attacks.' }],
};

describe('the forms of a Shapechanger trait', () => {
  const openVampire = () => { read = vampire; open({}, dragon({ statBlock: vampire as never })); };
  const choose = async (name: RegExp) => {
    fireEvent.click(await screen.findByRole('combobox', { name: 'Form' }));
    await act(async () => { fireEvent.click(screen.getByRole('option', { name })); });
  };
  const notNow = () => screen.queryAllByText('Not in this form').map((mark) => mark.closest('[data-row-item]')!.querySelector('.row-title')!.textContent);

  it('stand in one select, and a choice marks the entries of the other forms', async () => {
    openVampire();
    await screen.findByRole('combobox', { name: 'Form' });
    expect(notNow()).toEqual([]);
    await choose(/^Bat/);
    expect(sent()).toEqual([{ form: 'bat' }]);
    expect(notNow()).toEqual(['Unarmed Strike (Vampire Form Only)']);
    await choose(/^Mist/);
    expect(notNow()).toEqual(['Unarmed Strike (Vampire Form Only)', 'Bite (Bat or Vampire Form Only)', 'Move']);
    expect(button('Use: Move')).toBeDisabled();
    await choose(/^True form/);
    expect(sent()).toEqual([{ form: 'bat' }, { form: 'mist' }, { form: null }]);
    expect(notNow()).toEqual([]);
  });

  it('give a creature without the trait no select', async () => {
    open();
    await screen.findByRole('button', { name: 'Use: Fire Breath' });
    expect(screen.queryByRole('combobox', { name: 'Form' })).toBeNull();
  });
});

describe("the GM's controls on a stat block card", () => {
  it('stand in the row of their entry, with what is left on them and no lines of their own', async () => {
    open();
    await screen.findByRole('button', { name: 'Use: Fire Breath' });
    expect(row('Fire Breath')).toContainElement(button('Use: Fire Breath'));
    expect(row('Fire Breath')).toContainElement(button('Damage 18d6'));
    expect(button('Use 3 of 3: Legendary Resistance')).toHaveTextContent(/^Use$/);
    expect(row('Legendary Resistance')).toHaveTextContent('3 of 3 today');
    expect(row('Wing Attack')).toHaveTextContent('Costs 2');
    expect(button('Use 2 actions: Wing Attack')).toHaveTextContent(/^Use$/);
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(screen.queryByText(/Ready\.|Costs 1 action|Uses left|Spent/)).toBeNull();
  });

  it('a legendary action that costs more than one is taken by its key, and given back a step at a time', async () => {
    open();
    await screen.findByRole('button', { name: 'Use: Detect' });
    await press('Use 2 actions: Wing Attack');
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(button('Use 2 actions: Wing Attack')).toBeDisabled();
    await press('Undo: legendary action');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(sent()).toEqual([{ legendary: { spend: 'Wing Attack' } }, { legendary: { step: -1 } }]);
  });

  it('counts go out as steps, so two taps on one view count twice', async () => {
    socket.updateCreature.mockImplementation(async () => ({ ok: false, error: '' }));
    open({ resistanceUsed: 1, dailyUsed: { 'Healing Touch': 1 } });
    await screen.findByRole('button', { name: 'Use 2 of 3: Legendary Resistance' });
    await press('Use 2 of 3: Legendary Resistance');
    await press('Undo: Legendary Resistance');
    await press('Use 2 of 3: Healing Touch');
    await press('Use 2 of 3: Healing Touch');
    await press('Undo: Healing Touch');
    expect(sent()).toEqual([
      { resistance: { step: 1 } }, { resistance: { step: -1 } },
      { daily: { key: 'Healing Touch', step: 1 } }, { daily: { key: 'Healing Touch', step: 1 } }, { daily: { key: 'Healing Touch', step: -1 } },
    ]);
  });

  it('an entry at none has only its Undo and is marked Spent', async () => {
    open({ dailyUsed: { 'Healing Touch': 3 } });
    expect(await screen.findByRole('button', { name: 'Undo: Healing Touch' })).toHaveTextContent('Undo');
    expect(screen.queryByRole('button', { name: 'Use 0 of 3: Healing Touch' })).toBeNull();
    expect(screen.getByText('Spent')).toHaveClass('text-warning-ink');
    expect(row('Healing Touch')).toHaveTextContent('0 of 3 today');
  });

  it('Multiattack says its attacks in its second line', async () => {
    open();
    await screen.findByRole('button', { name: 'Use: Fire Breath' });
    for (const step of ['Frightful Presence', '1 Bite', '2 Claws']) expect(row('Multiattack')).toHaveTextContent(step);
  });

  it("rolling the breath's damage spends it", async () => {
    open();
    await screen.findByRole('button', { name: 'Use: Fire Breath' });
    await press('Damage 18d6');
    expect(sent()).toEqual([{ recharge: { key: 'Fire Breath', ready: false } }]);
    expect(screen.getByText('Spent')).toBeInTheDocument();
  });

  it('a roll by hand that falls short is kept with the entry, one that reaches brings it back', async () => {
    socket.rollDice.mockImplementation(async () => { setTimeout(() => rolled?.({ id: 'r1', result: 3 }), 0); return { ok: true, id: 'r1' }; });
    open({ spent: ['Fire Breath'] });
    await screen.findByRole('button', { name: 'Recharge 5-6: Fire Breath' });
    fireEvent.click(button('Recharge 5-6: Fire Breath'));
    await screen.findByText('Rolled 3, still spent.');
    expect(socket.rollDice.mock.calls[0][0]).toMatchObject({ expression: '1d6', purpose: 'Recharge: Fire Breath (Recharge 5-6)', secret: true, tokenId: 'dragon', mapId: 'map1' });

    socket.rollDice.mockImplementation(async () => { setTimeout(() => rolled?.({ id: 'r2', result: 5 }), 0); return { ok: true, id: 'r2' }; });
    fireEvent.click(button('Recharge 5-6: Fire Breath'));
    await screen.findByRole('button', { name: 'Use: Fire Breath' });
    expect(screen.queryByText(/Rolled/)).toBeNull();
    expect(sent()).toEqual([{ recharge: { key: 'Fire Breath', ready: false, rolled: 3 } }, { recharge: { key: 'Fire Breath', ready: true, rolled: 5 } }]);
  });

  it("shows the server's roll at the turn's start in place of an older one by hand", async () => {
    open({ spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': 2 } });
    await screen.findByText('Rolled 2, still spent.');
    state = { spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': 4 } };
    act(() => heard!({ mapId: 'map1', tokenId: 'dragon', creature: creatureView(block, state) }));
    expect(screen.getByText('Rolled 4, still spent.')).toBeInTheDocument();
    expect(screen.queryByText('Rolled 2, still spent.')).toBeNull();
    await press('Undo: Fire Breath');
    expect(screen.queryByText(/Rolled|Spent/)).toBeNull();
  });

  it('follows a change another window made, and only for this token', async () => {
    open();
    await screen.findByRole('button', { name: 'Use 3 of 3: Legendary Resistance' });
    const spent = creatureView(block, { resistanceUsed: 3 });
    act(() => heard!({ mapId: 'map1', tokenId: 'other', creature: spent }));
    expect(row('Legendary Resistance')).toHaveTextContent('3 of 3 today');
    act(() => heard!({ mapId: 'map1', tokenId: 'dragon', creature: spent }));
    expect(row('Legendary Resistance')).toHaveTextContent('0 of 3 today');
  });

  it('a block the server reads nothing in and a refused answer look as before', async () => {
    const plain = { ac: 10, speed: '30 ft.', abilities: block.abilities, actions: [block.actions[1]] };
    socket.getCreature.mockImplementation(async () => ({ ok: true, creature: creatureView(plain, {}) }));
    open({}, dragon({ statBlock: plain }));
    socket.getCreature.mockImplementation(async () => ({ ok: true, creature: creatureView(plain, {}) }));
    await waitFor(() => expect(socket.getCreature).toHaveBeenCalledWith('map1', 'dragon'));
    const card = screen.getByRole('region', { name: 'Dragon stat block' });
    expect(within(card).queryByRole('button', { name: /^Use|^Undo|recharge/i })).toBeNull();
    expect(within(card).queryByText(/left|Spent/)).toBeNull();
  });

  it('a character token is not asked about', () => {
    open({}, dragon({ characterId: 'c1' }));
    expect(socket.getCreature).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Use: Fire Breath' })).toBeNull();
  });
});
