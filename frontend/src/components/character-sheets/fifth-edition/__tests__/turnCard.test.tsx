// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * The turn card (act mock cards 1 to 14): in a fight the sheet's standard actions are rows with Use, the economy chips
 * set by hand, an action in force reads Active; out of a fight the one line stays. The contest card rolls the side this
 * member rolls for with its bonus; the reaction card spends the reaction and rolls the weapon's attack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AttacksList, orList } from '../components/AttacksList';
import { ContestCard, MoveRefusedCard, ReactionCard, TableTurnPrompts } from '@/components/campaign/TurnPrompts';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { useState } from 'react';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { Contest, ReactionOffer, TurnEconomy } from '@/types/economy';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { activeUntil, checkExpression, contestBonus } from '@/utils/turnActions';

const ok = vi.fn(async () => ({ ok: true }));
const socket = {
  takeStandardAction: vi.fn(async () => ({ ok: true })), setEconomy: vi.fn(async () => ({ ok: true })), startContest: vi.fn(async () => ({ ok: true })),
  rollContest: vi.fn(async () => ({ ok: true })), resolveReaction: vi.fn(async () => ({ ok: true })), rollDice: ok, emitEffectEnd: vi.fn(), emitTokenMoveEnd: vi.fn(), on: vi.fn(), off: vi.fn(),
};
const table = vi.hoisted(() => ({ automation: {} as Record<string, string> }));
vi.mock('@/contexts/CampaignContext', async (original) => ({ ...(await original<object>()), useOptionalCampaign: () => ({ campaign: { automation: table.automation }, userRole: 'PLAYER' }) }));
const heard: Record<string, (data: unknown) => void> = {};
const listen = (event: string) => (cb: (data: never) => void) => { heard[event] = cb as (data: unknown) => void; };
const listening = {
  ...socket, onTokenMoveRefused: listen('refused'), onTokenMoved: listen('moved'), onReactionOffer: listen('offer'), onReactionResolved: listen('resolved'), onContestState: listen('contest'),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }), useWebSocket: () => ({ socket: listening, joinedEpoch: 0 }) }));

const SHEET = { level: 5, proficiencyBonus: 3, speed: 30, stats: { strength: { score: 16 } }, skills: { athletics: { proficient: true } },
  attacks: [{ name: 'Longsword', attackBonus: 5, range: 5, damageRoll: '1d8+3', damageType: 'slashing' }] } as unknown as FifthEditionCharacterData;
const token = (id: string, name: string, extra: Partial<Token> = {}) => ({ id, name, characterId: null, controlledBy: null, ...extra }) as unknown as Token;

function fight(economy: TurnEconomy) {
  useGameStore.setState({
    combat: { active: true, round: 1, currentTokenId: 'brann', combatants: [{ tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'char-brann', economy }] },
  });
}

const wrap = (ui: React.ReactNode) => {
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('char-brann'), SHEET);
  return render(<QueryClientProvider client={client}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
};
const sheetList = () => <AttacksList attacks={[]} turn={{ data: SHEET, characterId: 'char-brann', target: { tokenId: 'fanatic', name: 'Cult Fanatic' } }} />;

beforeEach(() => {
  cleanup();
  for (const f of Object.values(socket)) f.mockClear();
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { brann: token('brann', 'Brann', { characterId: 'char-brann', controlledBy: 'u1' }), fanatic: token('fanatic', 'Cult Fanatic') } });
});

describe('the turn card', () => {
  it('keeps the one line out of a fight', () => {
    wrap(sheetList());
    // Each action is an inline part: its symbol and name, the rows' gist in a tooltip.
    for (const name of ['Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready', 'Search', 'Use an Object', 'Grapple', 'Shove']) expect(screen.getByText(name)).toBeTruthy();
    expect(document.querySelectorAll('.parts-line .library-row-parts > * svg')).toHaveLength(10);
    expect(screen.queryByRole('list', { name: 'Standard actions' })).toBeNull();
  });

  it('offers the ten actions in a fight, takes one, and sets a field by hand', async () => {
    fight({ action: false, bonus: true, reaction: false, movementFt: 10, budgetFt: 30 });
    wrap(sheetList());
    const rows = screen.getByRole('list', { name: 'Standard actions' });
    expect(within(rows).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.getByText('10 / 30 ft')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'This turn' })).toHaveTextContent(/ActionReady.*Bonus.*Used.*ReactionReady.*Mov/);
    await userEvent.click(screen.getByRole('button', { name: 'Use Dash' }));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash' });
    await userEvent.click(screen.getByRole('button', { name: 'Bonus action', pressed: true }));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { bonus: false } });
  });

  it('puts one note under the group head, in every mode, and none under the last row', () => {
    for (const [mode, words] of [['manual', /Use does not mark it/], ['suggest', /Use marks it/], ['auto', /Use marks it/]] as const) {
      table.automation = { standardActions: mode };
      fight({ action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30 });
      const view = wrap(sheetList());
      const note = view.container.querySelector('.group-note')!;
      expect(note.textContent).toMatch(/^What Brann still has this turn\. /);
      expect(note.textContent).toMatch(words);
      expect(note.textContent).toContain('Automation, Standard actions');
      expect(screen.getAllByText(/Automation, Standard actions/)).toHaveLength(1);
      view.unmount();
    }
    table.automation = {};
  });

  it('names one, two or three attacks for an Opportunity Attack with a verb', () => {
    expect(orList(['Bite'])).toBe('Bite');
    expect(orList(['Bite', 'Claws'])).toBe('Bite or Claws');
    expect(orList(['A', 'B', 'C'])).toBe('A, B or C');
  });

  it('says the feet moved alone where the server tells no budget, and no feet with the movement rule off', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 10 });
    wrap(sheetList());
    expect(screen.getByText('Moved 10 ft')).toBeTruthy();
    cleanup();
    table.automation = { movement: 'manual' };
    wrap(sheetList());
    table.automation = {};
    expect(screen.queryByText(/^Moved \d+ ft$|^\d+ \/ \d+ ft$/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reaction', pressed: false })).toBeTruthy();
  });

  it('asks Ready for its trigger and Shove for prone or push, against the selected creature', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(sheetList());
    await userEvent.click(screen.getByRole('button', { name: 'Use Ready' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Trigger' }), 'The door opens');
    await userEvent.click(screen.getByRole('button', { name: 'Ready the action with this trigger' }));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'ready', trigger: 'The door opens' });
    await userEvent.click(screen.getByRole('button', { name: 'Use Shove' }));
    await userEvent.click(screen.getByRole('button', { name: 'Shove Cult Fanatic prone' }));
    expect(socket.startContest).toHaveBeenCalledWith({ tokenId: 'brann', targetTokenId: 'fanatic', mapId: 'm1', kind: 'shove', shove: 'prone' });
  });

  it('reads Dash as Active until the turn ends, and Active takes it back', async () => {
    fight({ action: true, bonus: false, reaction: false, movementFt: 0, dashed: true });
    wrap(sheetList());
    expect(screen.getByText('Until your turn ends')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use Help' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Dash is active. Take it back' }));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { dashed: false } });
  });
});

describe('the contest and reaction cards', () => {
  const contest: Contest = {
    id: 'c1', kind: 'grapple', shove: null, mapId: 'm1', result: null,
    attacker: { tokenId: 'brann', name: 'Brann', skill: 'athletics', total: 17 },
    target: { tokenId: 'fanatic', name: 'Cult Fanatic', skill: null, total: null },
  };

  it('lets the DM roll the target with the skill it picks', async () => {
    useGameStore.setState({ tokens: { ...useGameStore.getState().tokens, fanatic: token('fanatic', 'Cult Fanatic', { statBlock: { abilities: { str: 12, dex: 14 } } as Token['statBlock'] }) } });
    wrap(<ContestCard contest={contest} isGm userId="gm" onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Acrobatics +2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Roll Acrobatics for Cult Fanatic' }));
    expect(socket.rollContest).toHaveBeenCalledWith({ contestId: 'c1', side: 'target', skill: 'acrobatics', expression: '1d20+2' });
  });

  it('spends the reaction and rolls the weapon on Attack', async () => {
    const offer: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };
    wrap(<ReactionCard offer={offer} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    expect(socket.resolveReaction).toHaveBeenCalledWith('r1', 'use');
    expect(ok).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+5', purpose: 'Longsword Attack', tokenId: 'brann', mapId: 'm1', characterId: 'char-brann' }));
  });

  it('asks about a hit in its own words, takes the one reaction offered on one tap and rolls nothing', async () => {
    const offer: ReactionOffer = {
      id: 'r2', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic',
      text: 'Cult Fanatic\'s attack hits you.', mode: 'auto', expiresAt: null, options: [{ key: 'shield', name: 'Shield', slotLevels: [1, 2] }],
    };
    ok.mockClear();
    const { unmount } = wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByRole('heading', { name: 'Reaction' })).toBeTruthy();
    expect(screen.getByText('Cult Fanatic\'s attack hits you.')).toBeTruthy();
    expect(screen.getByText('Shield')).toBeTruthy();
    expect(screen.getByText('1st level')).toBeTruthy();
    expect(screen.queryByText(/readied/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenCalledWith('r2', 'use', { option: 'shield', slotLevel: 1 });
    expect(ok).not.toHaveBeenCalled();
    unmount();
    // The DM, where a player answers: folded, naming who was hit.
    wrap(<ReactionCard offer={offer} isGm />);
    expect(screen.getByRole('button', { name: 'Open the reaction card of Brann' })).toHaveTextContent('Cult Fanatic\'s attack hits Brann');
  });
});

describe('the contest and reaction cards with the switch for real dice', () => {
  const contest: Contest = {
    id: 'c1', kind: 'grapple', shove: null, mapId: 'm1', result: null,
    attacker: { tokenId: 'brann', name: 'Brann', skill: 'athletics', total: null },
    target: { tokenId: 'fanatic', name: 'Cult Fanatic', skill: null, total: null },
  };
  const offer: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };
  beforeEach(() => localStorage.setItem('sheet-view:char-brann', JSON.stringify({ realDice: true })));
  afterEach(() => localStorage.clear());
  const type = async (value: string) => userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), `${value}{Enter}`);

  it('sends the typed total of a grapple, with the sheet\'s bonus added', async () => {
    wrap(<ContestCard contest={contest} isGm={false} userId="u1" onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Roll Athletics for Brann' }));
    expect(socket.rollContest).not.toHaveBeenCalled();
    await type('15');
    expect(socket.rollContest).toHaveBeenCalledExactlyOnceWith({ contestId: 'c1', side: 'attacker', skill: 'athletics', typed: { total: 21 } });
  });

  it('asks for two d20 of a grapple where the server rules it, and says which counts', async () => {
    wrap(<ContestCard contest={{ ...contest, attacker: { ...contest.attacker, d20: { athletics: { mode: 'disadvantage' } } } }} isGm={false} userId="u1" onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Roll Athletics for Brann' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Roll the d20 twice and type the lower.');
    await type('4');
    expect(socket.rollContest).toHaveBeenCalledExactlyOnceWith({ contestId: 'c1', side: 'attacker', skill: 'athletics', typed: { total: 10 } });
  });

  it('asks for the reaction\'s attack before it spends the reaction, and logs the typed total', async () => {
    ok.mockClear();
    wrap(<ReactionCard offer={offer} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(socket.resolveReaction).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Attack' }));
    await type('20');
    expect(socket.resolveReaction).toHaveBeenCalledExactlyOnceWith('r1', 'use');
    expect(ok).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expression: '25', purpose: 'Longsword Attack (typed, natural 20)', characterId: 'char-brann' }));
  });

  it('says what was typed where the card closes under the number window', async () => {
    // The time runs out: the store drops the offer and the card goes, its window with it.
    const Host = () => {
      const [open, setOpen] = useState(true);
      return <>{open && <ReactionCard offer={offer} isGm={false} />}<button type="button" data-testid="time-out" onClick={() => setOpen(false)} /><ToastContainer /></>;
    };
    wrap(<Host />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    await userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), '17');
    fireEvent.click(screen.getByTestId('time-out'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('The reaction closed before Done was pressed. You had typed 17.')).toBeInTheDocument();
  });
});

describe('a reaction with a choice', () => {
  const offer: ReactionOffer = {
    id: 'r3', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic',
    text: 'Cult Fanatic\'s attack hits you.', mode: 'auto', expiresAt: null, options: [{ key: 'dodge', name: 'Uncanny Dodge' }, { key: 'shield', name: 'Shield', slotLevels: [1, 3] }],
  };

  it('waits for the pick, then sends it with the slot chosen, and none where the pick has none', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    socket.resolveReaction.mockClear();
    wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByRole('button', { name: 'Use' })).toHaveProperty('disabled', true);
    expect(screen.queryByText('Reaction ready')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Shield' }));
    await userEvent.click(screen.getByRole('combobox', { name: /Slot for Shield/ }));
    await userEvent.click(screen.getByRole('option', { name: '3rd level slot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'use', { option: 'shield', slotLevel: 3 });
    await userEvent.click(screen.getByRole('radio', { name: 'Uncanny Dodge' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'use', { option: 'dodge' });
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'skip');
  });

  it('says enters where the event does, and rolls no attack where a spell is cast in its place', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const attack: ReactionOffer = { ...offer, id: 'r4', kind: 'opportunityAttack', eventId: undefined, text: 'Cult Fanatic enters your reach.', options: [{ key: 'attack', name: 'Attack' }, { key: 'spell', name: 'Cast a spell' }] };
    ok.mockClear();
    wrap(<ReactionCard offer={attack} isGm={false} />);
    expect(screen.getByRole('region').textContent).toContain('Cult Fanatic enters your reach.');
    expect(screen.queryByText(/Disengage/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Attack' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Cast a spell' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r4', 'use', { option: 'spell' });
    expect(ok).not.toHaveBeenCalled();
  });

  it('says Reaction ready only of a readied action', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(<ReactionCard offer={{ ...offer, id: 'r5', kind: 'ready', text: 'The door opens.', options: undefined }} isGm={false} />);
    expect(screen.getByText('Reaction ready')).toBeTruthy();
  });
});

describe('the DM\'s drop past the speed', () => {
  const move = { tokenId: 'fanatic', mapId: 'm1', x: 4, y: 2, with: [{ tokenId: 'brann', x: 9, y: 2 }], reason: 'That is 40 ft, 30 ft left this turn' };
  it('names the creature held back and the reason, and Place anyway sends the same drop again', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const close = vi.fn();
    wrap(<MoveRefusedCard move={move} onClose={close} />);
    expect(screen.getByText('Brann')).toBeTruthy();
    expect(screen.getByText('That is 40 ft, 30 ft left this turn')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Place anyway' }));
    const { reason: _reason, ...drop } = move;
    expect(socket.emitTokenMoveEnd).toHaveBeenCalledWith({ ...drop, placeAnyway: true });
    expect(close).toHaveBeenCalled();
  });

  it('comes up at the table when the server refuses, stays through the correction, and goes once the token moves or the turn passes', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(<><TableNoticeHost /><TableTurnPrompts userId="gm" isGm /></>);
    const asked = () => screen.queryByRole('button', { name: 'Place anyway' }) !== null;
    const tell = (event: string, data: unknown) => act(() => heard[event]!(data));
    expect(asked()).toBe(false);
    tell('refused', move);
    tell('moved', { tokenId: 'fanatic', mapId: 'm1', x: 1, y: 1, movedBy: null });
    expect(asked()).toBe(true);
    tell('moved', { tokenId: 'fanatic', mapId: 'm1', x: 2, y: 1, movedBy: 'gm' });
    expect(asked()).toBe(false);
    tell('refused', move);
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, currentTokenId: 'fanatic' } })));
    expect(asked()).toBe(false);
  });

  it('is left with nothing sent', async () => {
    const close = vi.fn();
    wrap(<MoveRefusedCard move={move} onClose={close} />);
    await userEvent.click(screen.getByRole('button', { name: 'Leave it' }));
    expect(socket.emitTokenMoveEnd).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
});

describe('turn helpers', () => {
  it('says what is in force and builds a check', () => {
    const e: TurnEconomy = { action: true, bonus: false, reaction: false, movementFt: 0, disengaged: true, readied: { trigger: 'The door opens' } };
    expect(activeUntil('disengage', e, false)).toBe('This turn');
    expect(activeUntil('ready', e, false)).toBe('The door opens');
    expect(activeUntil('dash', e, false)).toBeNull();
    expect(activeUntil('dodge', undefined, true)).toBe('Until your next turn');
    expect(checkExpression(0)).toBe('1d20+0');
    expect(checkExpression(-1)).toBe('1d20-1');
    expect(checkExpression(140)).toBe('1d20+99');
    expect(contestBonus('athletics', null, { abilities: { str: 8 }, skills: { athletics: 4 } } as never)).toBe(4);
    expect(contestBonus('acrobatics', null, { abilities: { dex: 15 } } as never)).toBe(2);
    expect(contestBonus('athletics', null, null)).toBeNull();
  });
});
