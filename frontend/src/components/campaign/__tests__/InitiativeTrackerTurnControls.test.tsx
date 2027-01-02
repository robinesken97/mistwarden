// Added for Mistwarden on 2026-12-18.
/**
 * The tracker's turn controls: a player's End turn on their own turn only, sent once per turn; the GM's Next and
 * Next round naming the turn; and the start-combat dialog where the GM marks who is surprised (5E 2014 surprise),
 * skipped under the 2024 rule.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { TURN_CARDS_OPEN } from '@/services/socket';

const seat = vi.hoisted(() => ({ role: 'PLAYER', surprise: undefined as string | undefined }));
const emits = vi.hoisted(() => ({
  emitInitiativeStart: vi.fn(),
  emitInitiativeNext: vi.fn(() => Promise.resolve({ ok: true })),
  emitInitiativePrevious: vi.fn(() => Promise.resolve({ ok: true })),
  emitInitiativeNextRound: vi.fn(() => Promise.resolve({ ok: true })),
  emitInitiativeEndTurn: vi.fn(),
}));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' },
    campaign: { rules: seat.surprise ? { surprise: seat.surprise } : {} },
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn(), ...emits }, isConnected: true }),
}));

/** Next round and End combat stand behind the foot's "...". */
const nextRound = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Next round' }));
};

const token = (id: string, name: string, controlledBy: string | null = null): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null,
});
const entry = (tokenId: string, name: string, initiative: number, extra: Partial<CombatantEntry> = {}): CombatantEntry => ({
  tokenId, mapId: 'map-1', name, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null, ...extra,
});
const fight = (currentTokenId: string, turnId = 'turn-1') => useGameStore.getState().setCombatState({
  active: true, round: 1, currentTokenId, turnId, combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12)],
});

beforeEach(() => {
  seat.role = 'PLAYER';
  seat.surprise = undefined;
  for (const fn of Object.values(emits)) fn.mockReset();
  emits.emitInitiativeEndTurn.mockResolvedValue({ ok: true, advanced: true });
  // Alice controls the Hero.
  useGameStore.getState().setTokens([token('h', 'Hero', 'alice'), token('g', 'Goblin')]);
});

describe("a player's End turn", () => {
  it('shows on their own turn and sends the token and the turn, once', () => {
    fight('h');
    render(<InitiativeTracker />);
    const button = screen.getByRole('button', { name: 'End turn' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(emits.emitInitiativeEndTurn).toHaveBeenCalledTimes(1);
    expect(emits.emitInitiativeEndTurn).toHaveBeenCalledWith({ tokenId: 'h', turnId: 'turn-1' });
    expect(button).toBeDisabled();
  });

  it('is off only while the server has not answered', async () => {
    let answer = (_: { ok: boolean; advanced?: boolean; error?: string }) => {};
    emits.emitInitiativeEndTurn.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    fight('h');
    render(<InitiativeTracker />);
    const button = screen.getByRole('button', { name: 'End turn' });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await act(async () => { answer({ ok: false, error: 'No answer from the server.' }); });
    expect(button).toBeEnabled();
    // Answered as passed with the turn still here: the DM holds it, and may take the hold back without passing it.
    fireEvent.click(button);
    await act(async () => { answer({ ok: true, advanced: true }); });
    expect(button).toBeEnabled();
  });

  it('is offered again on their next turn', () => {
    fight('h');
    const { rerender } = render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    fight('h', 'turn-3');
    rerender(<InitiativeTracker />);
    expect(screen.getByRole('button', { name: 'End turn' })).toBeEnabled();
  });

  it("is not shown on another combatant's turn, outside a fight, or to the GM", () => {
    fight('g');
    const { unmount } = render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    unmount();

    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('h', 'Hero', 18)] });
    const second = render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    second.unmount();

    seat.role = 'GM';
    fight('h');
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
  });
});

describe("the GM's turn controls", () => {
  it('Next names the turn it passes', () => {
    seat.role = 'GM';
    fight('h', 'turn-7');
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Next turn' }));
    expect(emits.emitInitiativeNext).toHaveBeenCalledWith('turn-7');
  });

  it('Next round asks first, saying how many turns it passes, then names the turn', () => {
    seat.role = 'GM';
    fight('h', 'turn-7');
    render(<InitiativeTracker />);
    nextRound();
    expect(emits.emitInitiativeNextRound).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Pass the 1 turn left and start round 2?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next round' }));
    expect(emits.emitInitiativeNextRound).toHaveBeenCalledWith('turn-7');
  });

  it('asks to skip a reaction card the turn still has open, then passes with skipCards', async () => {
    seat.role = 'GM';
    fight('h', 'turn-7');
    emits.emitInitiativeNext.mockResolvedValueOnce({ ok: false, error: TURN_CARDS_OPEN } as never);
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Next turn' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reaction cards are still open. If you pass, they count as Skip: nobody reacts and the attacks and spells waiting on them go on.')).toBeInTheDocument();
    // The turn passes while the dialog is open: the skip still names the refused turn, so the server passes nothing.
    act(() => { fight('g', 'turn-8'); });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Skip and pass' }));
    expect(emits.emitInitiativeNext).toHaveBeenLastCalledWith('turn-7', true);
  });

  it('Previous turn names the turn it leaves, and asks about an open reaction card as Next does', async () => {
    seat.role = 'GM';
    fight('g', 'turn-8');
    emits.emitInitiativePrevious.mockResolvedValueOnce({ ok: false, error: TURN_CARDS_OPEN } as never);
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Previous turn' }));
    expect(emits.emitInitiativePrevious).toHaveBeenCalledWith('turn-8');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip and pass' }));
    expect(emits.emitInitiativePrevious).toHaveBeenLastCalledWith('turn-8', true);
    expect(emits.emitInitiativeNext).not.toHaveBeenCalled();
  });

  it('has Previous turn on at the top of round 1 once somebody stands at a second turn', () => {
    seat.role = 'GM';
    fight('h');
    const combat = useGameStore.getState().combat;
    act(() => useGameStore.getState().setCombatState({ ...combat, combatants: combat.combatants.map((c, i) => (i === 0 ? { ...c, secondTurn: { first: 20, now: true as const } } : c)) }));
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Previous turn' }));
    expect(emits.emitInitiativePrevious).toHaveBeenCalled();
  });

  it('has Previous turn off on the first turn of round 1, on over the start of a later round, and none for a player', () => {
    seat.role = 'GM';
    fight('h');
    const view = render(<InitiativeTracker />);
    const previous = () => {
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      return screen.getByRole('menuitem', { name: 'Previous turn' });
    };
    fireEvent.click(previous());
    expect(emits.emitInitiativePrevious).not.toHaveBeenCalled();
    view.unmount();
    act(() => { fight('h', 'turn-3'); useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, round: 2 }); });
    const later = render(<InitiativeTracker />);
    fireEvent.click(previous());
    expect(emits.emitInitiativePrevious).toHaveBeenCalledWith('turn-3');
    later.unmount();
    seat.role = 'PLAYER';
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('Next round on the last turn passes no other turn and asks nothing', () => {
    seat.role = 'GM';
    fight('g', 'turn-8');
    render(<InitiativeTracker />);
    nextRound();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(emits.emitInitiativeNextRound).toHaveBeenCalledWith('turn-8');
  });

  it('has one labelled button and "..." in the foot, under whose turn it is', () => {
    seat.role = 'GM';
    fight('h');
    render(<InitiativeTracker />);
    const next = screen.getByRole('button', { name: 'Next turn' });
    expect(next).toHaveClass('h-11', 'min-w-0');
    expect(next).not.toHaveAttribute('title');
    expect(next.parentElement?.children).toHaveLength(2);
    expect(screen.getByText('Hero’s turn').closest('[data-turn-line]')?.compareDocumentPosition(next)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Previous turn', 'Next round', 'Pass time', 'End combat']);
  });

  it('says "Your turn" to the player whose turn it is', () => {
    fight('h');
    render(<InitiativeTracker />);
    expect(screen.getByText('Your turn')).toBeInTheDocument();
  });
});

describe('starting combat', () => {
  const ready = () => useGameStore.getState().setCombatState({
    active: false, round: 0, currentTokenId: null,
    combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12, { surprised: true })],
  });

  it('asks who is surprised, with the marks already set, and sends the list', () => {
    seat.role = 'GM';
    ready();
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    expect(emits.emitInitiativeStart).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('switch', { name: 'Goblin surprised' })).toHaveAttribute('aria-checked', 'true');
    const hero = within(dialog).getByRole('switch', { name: 'Hero surprised' });
    expect(hero).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(hero);
    fireEvent.click(within(dialog).getByRole('button', { name: /Start combat/ }));
    expect(emits.emitInitiativeStart).toHaveBeenCalledWith({ surprised: ['h', 'g'] });
  });

  it('has a quiet Start combat until everyone has a value', () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('h', 'Hero', 18), { ...entry('g', 'Goblin', 0), initiative: null }] });
    render(<InitiativeTracker />);
    expect(screen.getByRole('button', { name: /Start combat/ })).not.toHaveClass('bg-accent');
    act(ready);
    expect(screen.getByRole('button', { name: /Start combat/ })).toHaveClass('bg-accent');
  });

  it("gives each row the combat list's picture in its leading slot, the lead text the shared lead class", () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [entry('h', 'Hero', 18, { imageUrl: 'https://example.test/hero.png', type: 'player' }), entry('g', 'Goblin', 12)],
    });
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    const dialog = screen.getByRole('dialog');
    const rows = dialog.querySelectorAll('.row.row-lead');
    expect(rows).toHaveLength(2);
    // A token with a picture shows it; one without shows its symbol or letter, both in the 40 px slot.
    expect(rows[0].querySelector('.row-ring img')).toHaveAttribute('alt', 'Hero');
    expect(rows[1].querySelector('.row-ring')).toHaveTextContent('G');
    expect(dialog.querySelector('.modal-lead')).toHaveTextContent('A surprised creature cannot move');
  });

  it("says why a picture is dimmed: a downed creature says Down behind its name, as in the combat list, the others not", () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12, { down: true })],
    });
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    // Sorted by name inside the one group: Goblin, then Hero.
    const [goblin, hero] = Array.from(screen.getByRole('dialog').querySelectorAll('.row.row-lead'));
    expect(hero).not.toHaveTextContent('Down');
    expect(goblin.querySelector('.row-title')).toHaveTextContent('Down');
  });

  it('lists the creatures under Party, Friendly, Indifferent and Hostile with their counts, names sorted, and no head for one group alone', () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [
        entry('o10', 'Ogre 10', 5, { disposition: 'hostile' }), entry('w', 'Wisp', 9, { disposition: 'neutral' }), entry('o2', 'Ogre 2', 6, { disposition: 'hostile' }),
        entry('h', 'Hero', 18, { type: 'player', disposition: 'friendly' }), entry('m', 'Mule', 4, { disposition: 'friendly' }),
      ],
    });
    const { unmount } = render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Party1', 'Friendly1', 'Indifferent1', 'Hostile2']);
    expect(within(dialog).getAllByRole('switch').map((sw) => sw.getAttribute('aria-label'))).toEqual(
      ['Hero surprised', 'Mule surprised', 'Wisp surprised', 'Ogre 2 surprised', 'Ogre 10 surprised']);
    unmount();

    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('a', 'Ogre', 5, { disposition: 'hostile' }), entry('b', 'Troll', 4, { disposition: 'hostile' })] });
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    expect(within(screen.getByRole('dialog')).queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  });

  it('sends the tokenId of the creature whose switch was pressed, whatever group it stands in', () => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [entry('t-ogre', 'Ogre', 5, { disposition: 'hostile' }), entry('t-hero', 'Hero', 18, { type: 'player', disposition: 'friendly' }), entry('t-mule', 'Mule', 4, { disposition: 'friendly' })],
    });
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Ogre surprised' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Mule surprised' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Start combat/ }));
    expect(emits.emitInitiativeStart).toHaveBeenCalledWith({ surprised: ['t-ogre', 't-mule'] });
  });

  it('starts at once under the 2024 surprise rule', () => {
    seat.role = 'GM';
    seat.surprise = '2024-disadvantage-initiative';
    ready();
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start combat/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(emits.emitInitiativeStart).toHaveBeenCalledWith();
  });
});
