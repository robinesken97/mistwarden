// Added for Mistwarden on 2026-12-25.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import FifthEditionStatBlock from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';
import GenericStatBlock from '@/components/campaign/npc-stat-blocks/GenericStatBlock';
import StatBlockCards from '../../StatBlockCards';
import { useStatBlockCards } from '../../statCardSlots';

const block = {
  creatureType: 'Large humanoid (any race)', alignment: 'any alignment', challengeRating: '14', xp: 11500,
  ac: 17, speed: '40 ft., fly 80 ft.', hpMax: 99, hitDice: '18d8+18', armorDescription: 'natural armor', languages: 'Common, Draconic',
  abilities: { str: 12, dex: 15, con: 12, int: 16, wis: 12, cha: 6 }, skills: { perception: 3 }, savingThrows: { dex: 5 },
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
  lairActions: [{ name: 'Magma Burst', description: 'Magma erupts.' }],
  regionalEffects: [{ name: 'Warm Water', description: 'Water sources turn warm.' }],
};
const token = (over: Partial<Token> = {}): Token => ({
  id: 'mage', name: 'Mage', characterId: null, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, statBlock: block, ...over,
} as Token);

const onRoll = vi.fn();
function open(over: Partial<Token> = {}) {
  useGameStore.getState().setTokens([token(over)]);
  useStatBlockCards.setState({ cards: [], slots: 2 });
  render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider>
      <WebSocketContext.Provider value={{ socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() }, joinedEpoch: 0 } as never}>
        <StatBlockCards phone={false} place={{ top: 8, right: 8, bottom: 8 }} gameSystem={GameSystem.FIFTH_EDITION} onRoll={onRoll} />
      </WebSocketContext.Provider>
    </ToastProvider></QueryClientProvider>,
  );
  act(() => { useStatBlockCards.getState().open('mage'); });
  return screen.getByRole('region', { name: 'Mage stat block' });
}
const tab = (name: RegExp) => act(() => { fireEvent.click(screen.getByRole('tab', { name })); });
const fight = (initiative: number) => useGameStore.setState({ combat: { active: true, combatants: [{ tokenId: 'mage', initiative }] } as never });
const tipText = () => document.querySelector('[role="tooltip"]')?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.setState({ combat: { active: false, combatants: [] } as never });
});

describe('the creature block', () => {
  it('heads with "size type | CR", no bracket and no alignment, and rolls Initiative from its bonus', () => {
    const card = open();
    expect(card).toHaveTextContent('Large humanoid');
    expect(card).toHaveTextContent('CR 14');
    expect(card).not.toHaveTextContent(/any race|any alignment/);
    fireEvent.click(within(card).getByRole('button', { name: /Init/ }));
    expect(onRoll).toHaveBeenCalledWith(expect.objectContaining({ id: 'mage' }), '1d20+2', 'Initiative');
  });

  it('in a fight shows the rolled Initiative and the turn row over every tab', () => {
    fight(17);
    const card = open();
    expect(within(card).getByRole('button', { name: /Init/ })).toHaveTextContent('17');
    for (const name of [/Block/, /Effects/, /Info/]) {
      tab(name);
      expect(card.querySelector('[data-head-turn]')).not.toBeNull();
    }
  });

  it('offers the standard actions under Actions, as buttons only in a fight', () => {
    fight(17);
    expect(within(open()).getByRole('button', { name: /Dodge/ })).toBeInTheDocument();
  });

  it('rolls dice joined by "plus" with one die, and "or" with two', () => {
    const card = open({ statBlock: { ...block, actions: [
      { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit. Hit: 17 (2d10 + 6) piercing damage plus 4 (1d8) acid damage.' },
      { name: 'Spear', description: 'Melee Weapon Attack: +3 to hit. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands.' },
    ] } });
    fireEvent.click(within(card).getByRole('button', { name: /^Damage 2d10/ }));
    expect(onRoll).toHaveBeenLastCalledWith(expect.anything(), '2d10+6+1d8', 'Bite Damage');
    expect(within(card).getAllByRole('button', { name: /^Damage 1d[68]/ })).toHaveLength(2);
  });

  it('has no turn row outside a fight', () => {
    expect(open().querySelector('[data-head-turn]')).toBeNull();
  });

  it('keeps Languages and the rest in Info, grouped, with the DM\'s notes, and leaves an empty Description out', () => {
    const card = open({ notes: 'secretly a mimic' } as Partial<Token>);
    expect(card).not.toHaveTextContent('Draconic');
    tab(/Info/);
    for (const text of ['Details', 'any alignment', 'natural armor', 'Common, Draconic', '11.500', 'Notes', 'secretly a mimic']) expect(card).toHaveTextContent(text);
    expect(card).not.toHaveTextContent('Description');
  });

  it('shows the description when the creature has one', () => {
    const card = open({ statBlock: { ...block, description: 'A scholar of the arcane.' } });
    tab(/Info/);
    expect(card).toHaveTextContent('Description');
    expect(card).toHaveTextContent('A scholar of the arcane.');
  });

  it('lists lair actions and regional effects in Block, and so does the library block', () => {
    const card = open();
    for (const text of ['Lair actions', 'Magma Burst', 'Regional effects', 'Warm Water']) expect(card).toHaveTextContent(text);
    const library = render(<FifthEditionStatBlock statBlock={block as never} tokenName="Mage" />).container;
    for (const text of ['Lair Actions', 'Magma Burst', 'Regional Effects', 'Warm Water']) expect(library).toHaveTextContent(text);
  });

  it('breaks a skill and a save down, their attribute first', () => {
    vi.useFakeTimers();
    const card = open();
    for (const [button, ability] of [['Perception +3', 'WIS'], ['DEX save +5', 'DEX']] as const) {
      fireEvent.pointerOver(within(card).getByRole('button', { name: button }), { pointerType: 'mouse' });
      act(() => { vi.advanceTimersByTime(500); });
      expect(tipText()).toContain(ability);
      fireEvent.pointerDown(document.body);
      fireEvent.pointerDown(card);
    }
    vi.useRealTimers();
  });

  it('writes XP with its point from five digits, in the library blocks too', () => {
    for (const Block of [FifthEditionStatBlock, GenericStatBlock]) {
      const { container, unmount } = render(<Block statBlock={block as never} tokenName="Mage" />);
      expect(container).toHaveTextContent('11.500 XP');
      unmount();
    }
  });

  it('shows the token\'s conditions and effects, with Apply effect, in the Effects tab', () => {
    const card = open({ conditions: ['prone'] });
    tab(/Effects/);
    expect(card).toHaveTextContent(/prone/i);
    expect(within(card).getByRole('button', { name: 'Apply effect' })).toBeInTheDocument();
  });
});
