// Added for Mistwarden on 2026-12-14 (p05b): a combatant's hit points open damage by hand under its row, for the GM only.
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useAreasOnScreen } from '../map/areasOnScreen';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useTargets, type TargetChoice } from '@/stores/targetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { scrollToRow } from '@/utils/scrollToRow';

const seat = vi.hoisted(() => ({ role: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' } }),
  useOptionalCampaign: () => ({ campaign: { id: 'camp', automation: {} } }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() }, isConnected: true }),
}));
vi.mock('@/utils/scrollToRow', () => ({ scrollToRow: vi.fn() }));
const emitTokenDamage = vi.hoisted(() => vi.fn(async (_hit: object) => ({ ok: true })));
vi.mock('@/services/socket', () => ({ default: { onTokenDamaged: vi.fn(), on: vi.fn(), off: vi.fn(), emitTokenDamage } }));

const goblin = {
  id: 'g', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 7, max: 7, temp: 0 }, showHpBar: false, notes: '', initiative: null,
} as unknown as Token;
const entry: CombatantEntry = { tokenId: 'g', mapId: 'map-1', name: 'Goblin', imageUrl: '', initiative: 12, hp: { current: 7, max: 7, temp: 0 }, type: 'npc', disposition: null, characterId: null } as CombatantEntry;

beforeEach(() => {
  useGameStore.getState().setTokens([goblin], 'map-1');
  useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [entry] });
});

describe('hit points in the initiative list', () => {
  it('opens the one hit point row under the row from a press on the name, and closes it again', () => {
    seat.role = 'GM';
    render(<InitiativeTracker />);
    const name = screen.getByRole('button', { name: 'Goblin' });
    expect(name).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(name);
    expect(name).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Hit points of Goblin' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    // One press: nothing this goblin has would change the damage.
    expect(emitTokenDamage).toHaveBeenCalledWith(expect.objectContaining({ parts: [expect.objectContaining({ amount: 3 })] }));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More for the hit points' }));
    expect(screen.getByRole('menuitem', { name: 'Remove from initiative' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Goblin' }));
    expect(screen.queryByRole('button', { name: 'More for the hit points' })).not.toBeInTheDocument();
  });

  it('says that new temporary hit points replace the ones held, before it does', () => {
    seat.role = 'GM';
    useGameStore.getState().setTokens([{ ...goblin, hp: { current: 7, max: 7, temp: 10 } }], 'map-1');
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Goblin' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Hit points of Goblin' }), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'More for the hit points' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Temporary hit points' }));
    expect(screen.getByText(/Replaces the 10/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('4')).toBeInTheDocument();
  });

  it('opens nothing for a player, who reads the figures', () => {
    seat.role = 'PLAYER';
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'Goblin' })).not.toBeInTheDocument();
    expect(screen.getByText('7 / 7')).toBeInTheDocument();
  });
});

describe('while an action’s targets are chosen', () => {
  const choice = { mapId: 'map-1', actorTokenId: 'pc', source: { key: 'bless', name: 'Bless', symbol: null }, need: { kind: 'several', max: 3 }, self: false } as unknown as TargetChoice;

  it.each(['GM', 'PLAYER'])('a press on a row takes its creature and opens nothing, for a %s', (role) => {
    seat.role = role;
    useTargets.setState({ choice, marks: [], drawn: new Set(['g']) });
    render(<InitiativeTracker />);
    const name = screen.getByRole('button', { name: 'Goblin' });
    fireEvent.click(name);
    expect(useTargets.getState().marks).toEqual(['g']);
    fireEvent.click(name.closest('.row')!);
    expect(useTargets.getState().marks).toEqual([]);
    expect(screen.queryByRole('textbox', { name: 'Hit points of Goblin' })).toBeNull();
    // One the map does not show this viewer cannot be taken here either.
    act(() => useTargets.setState({ drawn: new Set() }));
    fireEvent.click(name);
    expect(useTargets.getState().marks).toEqual([]);
    act(() => useTargets.setState({ choice: null }));
  });
});

describe('what stands behind a name, and the lair', () => {
  it('shows three state symbols and counts the rest', () => {
    seat.role = 'GM';
    useGameStore.getState().setTokens([{ ...goblin, conditions: ['poisoned', 'prone', 'stunned', 'deafened', 'blinded'] }], 'map-1');
    render(<InitiativeTracker />);
    const marks = document.querySelector('[data-states]')!;
    expect(marks.querySelectorAll('svg')).toHaveLength(3);
    expect(marks).toHaveTextContent('+2');
  });

  it('has Surprised first among them, and alone', () => {
    seat.role = 'GM';
    const order = useGameStore.getState().combat;
    useGameStore.getState().setTokens([{ ...goblin, conditions: ['poisoned', 'prone', 'stunned'] }], 'map-1');
    useGameStore.getState().setCombatState({ ...order, combatants: [{ ...entry, surprised: true }] });
    render(<InitiativeTracker />);
    const marks = () => document.querySelector('[data-states]')!;
    expect(marks().querySelectorAll('svg')).toHaveLength(3);
    expect(marks().querySelector('svg')).toBe(screen.getByRole('img', { name: 'Surprised' }));
    expect(marks()).toHaveTextContent('+1');
    act(() => useGameStore.getState().setTokens([goblin], 'map-1'));
    expect(marks().querySelectorAll('svg')).toHaveLength(1);
  });

  it('shows a player none of a creature the map does not draw for them, and the DM looking as a player neither', () => {
    const held = { id: 'e', targetTokenId: 'g', pending: false, control: { controlledBy: null, remainingRounds: null, endsOnDamage: false }, effect: { name: 'Dominated', source: { kind: 'spell', name: 'Dominate Person' }, modifiers: [] } };
    useGameStore.getState().setTokens([{ ...goblin, conditions: ['poisoned'] }], 'map-1');
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, surprised: true }] });
    act(() => { useGameStore.setState({ effects: [held] as never }); useTargets.setState({ drawn: new Set(['g']) }); });
    seat.role = 'PLAYER';
    const { rerender } = render(<InitiativeTracker />);
    const said = () => [document.querySelectorAll('[data-states]').length, screen.queryAllByText('Controlled by DM').length, screen.queryAllByLabelText('Surprised').length];
    expect(said()).toEqual([1, 1, 1]);
    act(() => useTargets.setState({ drawn: new Set() }));
    expect(said()).toEqual([0, 0, 0]);
    expect(screen.getByText('Goblin')).toBeInTheDocument();
    seat.role = 'GM';
    rerender(<InitiativeTracker key="gm" />);
    expect(said()).toEqual([1, 1, 1]);
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(said()).toEqual([0, 0, 0]);
    act(() => { useTableChrome.setState({ playerPreview: false }); useGameStore.setState({ effects: [] }); useTargets.setState({ drawn: null }); });
  });

  it('shows a player who is surprised only once the fight has started, the DM before', () => {
    const order = (active: boolean) => ({ active, round: 1, currentTokenId: active ? 'g' : null, combatants: [{ ...entry, surprised: true as const }] });
    useGameStore.getState().setCombatState(order(false));
    seat.role = 'PLAYER';
    act(() => useTargets.setState({ drawn: new Set(['g']) }));
    const { rerender } = render(<InitiativeTracker />);
    expect(screen.getByText('Goblin')).toBeInTheDocument();
    expect(screen.queryByLabelText('Surprised')).toBeNull();
    act(() => useGameStore.getState().setCombatState(order(true)));
    expect(screen.getByLabelText('Surprised')).toBeInTheDocument();
    act(() => useGameStore.getState().setCombatState(order(false)));
    seat.role = 'GM';
    rerender(<InitiativeTracker key="gm" />);
    expect(screen.getByLabelText('Surprised')).toBeInTheDocument();
    act(() => useTargets.setState({ drawn: null }));
  });

  it("gives the lair a row of its own at count 20, and its turn in the foot", () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, tokenId: 'fast', name: 'Fast', initiative: 22 }, entry],
      lairs: { g: {} }, lairStop: { turnId: 't', round: 1 },
    } as never);
    render(<InitiativeTracker />);
    const rows = [...document.querySelectorAll('[data-row-item] .row')].map((r) => r.querySelector('.row-title')!.textContent);
    expect(rows).toEqual(['Fast', 'Lair actions', 'Goblin']);
    expect(screen.getByText('Lair’s turn')).toBeInTheDocument();
    expect(document.querySelector('[aria-current="true"]')).toHaveTextContent('Lair actions');
  });

  it('scrolls to the lair once as its turn comes, not with every change of the order', () => {
    seat.role = 'GM';
    const order = (turnId: string) => ({ active: true, round: 1, currentTokenId: 'g', combatants: [entry], lairs: { g: {} }, lairStop: { turnId, round: 1 } }) as never;
    useGameStore.getState().setCombatState(order('t'));
    render(<InitiativeTracker />);
    vi.mocked(scrollToRow).mockClear();
    act(() => useGameStore.getState().setCombatState(order('t')));
    expect(scrollToRow).not.toHaveBeenCalled();
    act(() => useGameStore.getState().setCombatState(order('u')));
    expect(scrollToRow).toHaveBeenCalledTimes(1);
  });
});

describe('a trap in the order', () => {
  const area = (id: string, initiative: number, more: object = {}) => ({ id, kind: 'trigger', label: id, turnOrder: { initiative, actions: 2 }, ...more });
  const titles = () => [...document.querySelectorAll('[data-row-item] .row')].map((r) => r.querySelector('.row-title')!.textContent);
  afterEach(() => useAreasOnScreen.setState({ areas: [] }));

  it('stands after everyone of its count, beside the lair, for the DM alone', () => {
    useAreasOnScreen.setState({ areas: [area('Blades', entry.initiative!), area('Spout', 21), area('Darts', 20, { disabled: true }), { id: 'x', kind: 'trigger', label: 'Pit' }] as never });
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, tokenId: 'fast', name: 'Fast', initiative: 22 }, entry], lairs: { g: {} } } as never);
    seat.role = 'GM';
    const { rerender } = render(<InitiativeTracker />);
    expect(titles()).toEqual(['Fast', 'Spout', 'Lair actions', 'Darts', 'Goblin', 'Blades']);
    expect(document.querySelectorAll('[data-trap-row]')[1]).toHaveTextContent(/2 actions.*Turned off/);
    seat.role = 'PLAYER';
    rerender(<InitiativeTracker key="player" />);
    expect(document.querySelectorAll('[data-trap-row]')).toHaveLength(0);
  });
});

describe('a combatant in a form', () => {
  it('shows the form\'s hit points, then the character\'s own, kept', () => {
    seat.role = 'PLAYER';
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, hp: { current: 31, max: 31, temp: 0, form: { current: 26, max: 34 } } }] });
    render(<InitiativeTracker />);
    expect(screen.getByText('26 / 34')).toBeInTheDocument();
    expect(screen.getByText('Own 31')).toBeInTheDocument();
    expect(screen.queryByText('31 / 31')).not.toBeInTheDocument();
  });

  it('names the form the server sends, in the row and in the hit point note, and never guesses one', () => {
    seat.role = 'PLAYER';
    const hp = { current: 31, max: 31, temp: 0, form: { current: 26, max: 34 } };
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, hp, form: 'Wolf' }] });
    render(<InitiativeTracker />);
    expect(screen.getByText('as Wolf')).toBeInTheDocument();
    expect(screen.getByTitle('Hit points as Wolf.')).toBeInTheDocument();
    cleanup();
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, hp }] });
    render(<InitiativeTracker />);
    expect(screen.getByTitle('Hit points of the form.')).toBeInTheDocument();
    expect(screen.queryByText(/^as /)).not.toBeInTheDocument();
  });
});

describe('a combatant whose hit points a player is not sent', () => {
  it('shows no HP and no NaN for a bound creature with none in the entry or the cache', () => {
    seat.role = 'PLAYER';
    const bound = { ...goblin, characterId: 'npc-sheet', hp: null } as unknown as Token;
    useGameStore.setState({ characterHp: {} });
    useGameStore.getState().setTokens([bound], 'map-1');
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, characterId: 'npc-sheet', hp: null }] });
    const { container } = render(<InitiativeTracker />);
    expect(screen.getByText('Goblin')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d \/ \d|NaN/);
  });
});
