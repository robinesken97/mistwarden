// Added for Mistwarden on 2026-12-22.
/** Cunning Action and Step of the Wind in a fight: the one Use and its menu on the sheet's actions and turn line and on the token card, ki spent once, the last Dash taken back. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TurnActions } from '@/components/sheet/tab-sheet/Actions';
import TurnLine from '@/components/sheet/TurnLine';
import MovementSlot from '@/components/campaign/tokenCard/MovementSlot';
import { useGameStore } from '@/stores/gameStore';
import { bonusMoves } from '@/utils/bonusMoves';
import type { Token } from '@/types';
import type { TurnEconomy } from '@/types/economy';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';

const sheets = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const api = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
const socket = vi.hoisted(() => ({
  takeStandardAction: vi.fn(), setEconomy: vi.fn(), isConnected: vi.fn(), on: vi.fn(), off: vi.fn(), startContest: vi.fn(), emitEffectEnd: vi.fn(), fireReady: vi.fn(),
}));
vi.mock('@/services/socket', () => ({ default: socket }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));
const seat = vi.hoisted(() => ({ role: 'PLAYER' }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { id: 'c' }, userRole: seat.role }) }));

const ki = (used: number) => ({ name: 'Ki', description: '', pool: { max: 3, used, recharge: 'short' } });
const monk = (used = 0) => ({ level: 3, featuresAndTraits: [ki(used)] });
const rogue = { level: 2, featuresAndTraits: [{ name: 'Cunning Action', description: '' }] };
const used = () => (sheets.current as ReturnType<typeof monk>).featuresAndTraits[0].pool!.used;

function fight(economy: Partial<TurnEconomy> = {}, currentTokenId = 'brann') {
  useGameStore.setState({ combat: { active: true, round: 1, currentTokenId, combatants: [{ tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'char', economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30, ...economy } }] } } as never);
}
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
function Card() {
  const combatant = useGameStore((s) => s.combat.combatants[0]!);
  return <TurnActions characterId="char" combatant={combatant} socket={socket as never} />;
}
const card = () => wrap(<Card />);
/** Hide and the checks stand behind More on the sheet. */
const more = () => userEvent.click(screen.getByRole('button', { name: 'More' }));
const token = { id: 'brann', name: 'Brann', characterId: 'char', conditions: [] } as unknown as Token;
const ways = (name = 'Dash') => screen.findByRole('combobox', { name: `Use ${name}` });
/** The menu takes no press for its first moments, so the clock moves between opening it and picking. */
const later = () => vi.setSystemTime(Date.now() + 400);
const open = async (name = 'Dash') => { await userEvent.click(await ways(name)); later(); };
const option = (name: RegExp) => screen.getByRole('option', { name });
const pick = async (way = /^Bonus action/, name = 'Dash') => { await open(name); await userEvent.click(option(way)); };
const taken = (ki?: true): TurnEconomy['taken'] => [{ action: 'dash', spent: true }, { action: 'dash', bonus: true, spent: true, ...(ki && { ki }) }];

beforeEach(() => {
  settle.ms = 350;
  vi.useFakeTimers({ toFake: ['Date'] });
  seat.role = 'PLAYER';
  socket.isConnected.mockReset().mockReturnValue(true);
  sheets.current = monk();
  api.getCharacter.mockReset().mockImplementation(async () => ({ character: { id: 'char', data: sheets.current, updatedAt: 'now' } }));
  api.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: Record<string, unknown> }) => { sheets.current = body.data; return { character: { id: 'char', data: body.data, updatedAt: 'later' } }; });
  showToast.mockReset();
  socket.takeStandardAction.mockReset().mockResolvedValue({ ok: true });
  socket.setEconomy.mockReset().mockResolvedValue({ ok: true });
  fight();
});
afterEach(() => { cleanup(); useGameStore.getState().clearGameState(); vi.useRealTimers(); });

describe('bonusMoves', () => {
  it('reads Cunning Action first, else the ki pool, else nothing', () => {
    expect(Object.keys(bonusMoves(rogue as never))).toEqual(['dash', 'disengage', 'hide']);
    expect(bonusMoves(monk(1) as never).dash).toEqual({ ki: { left: 2, max: 3 } });
    expect(bonusMoves(monk() as never).hide).toBeUndefined();
    expect(bonusMoves({ ...rogue, featuresAndTraits: [...rogue.featuresAndTraits, ki(0)] } as never).dash).toEqual({});
    expect(bonusMoves({ featuresAndTraits: ['Extra Attack'] } as never)).toEqual({});
    expect(bonusMoves(undefined)).toEqual({});
  });
});

describe('the sheet\'s actions', () => {
  it('has one Use per row and no menu without the feature', async () => {
    sheets.current = { featuresAndTraits: ['Extra Attack'] };
    card();
    await waitFor(() => expect(api.getCharacter).toHaveBeenCalled());
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Use Dash' })).toHaveLength(1);
  });

  it('takes Dash, Disengage and Hide as a bonus action with Cunning Action, at no cost', async () => {
    sheets.current = rogue;
    card();
    await pick();
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus' });
    await more();
    await ways('Hide');
    await open('Disengage');
    expect(option(/^Action/)).not.toHaveAttribute('aria-disabled', 'true');
    expect(option(/^Bonus action/)).toHaveTextContent(/^Bonus action$/);
    expect(screen.queryByText(/jump distance/)).toBeNull();
    expect(api.updateCharacter).not.toHaveBeenCalled();
  });

  it('takes nothing from a press on the menu that has just opened', async () => {
    sheets.current = rogue;
    card();
    await userEvent.click(await ways());
    await userEvent.click(option(/^Bonus action/));
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
  });

  it('says what Step of the Wind costs, and spends 1 ki once', async () => {
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('1 ki, 3 left');
    // What Step of the Wind does besides stands in its row, not as a loose sentence under both ways.
    expect(option(/^Bonus action/)).toHaveTextContent('Jump distance doubled');
    expect(option(/^Action/)).not.toHaveTextContent('Jump');
    await userEvent.click(option(/^Bonus action/));
    await more();
    expect(screen.queryByRole('combobox', { name: 'Use Hide' })).toBeNull();
    await waitFor(() => expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus', ki: true }));
    expect(socket.takeStandardAction).toHaveBeenCalledTimes(1);
    expect(used()).toBe(1);
  });

  it('greys a way with no ki left, and with the bonus action used', async () => {
    sheets.current = monk(3);
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('No ki left');
    await userEvent.click(option(/^Bonus action/));
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
    cleanup();
    sheets.current = rogue;
    fight({ bonus: true });
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('Used');
    cleanup();
    fight({ action: true, bonus: true });
    card();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use Dash' })).toBeDisabled());
  });

  it('spends no ki outside the own turn, except for the GM and in a fight with no turn running', async () => {
    fight({}, 'cultist');
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('Not your turn');
    expect(option(/^Action/)).not.toHaveAttribute('aria-disabled', 'true');
    cleanup();
    seat.role = 'GM';
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('1 ki, 3 left');
    cleanup();
    seat.role = 'PLAYER';
    fight({}, '');
    card();
    await open();
    expect(option(/^Bonus action/)).toHaveTextContent('1 ki, 3 left');
    cleanup();
    sheets.current = rogue;
    fight({}, 'cultist');
    card();
    await pick();
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus' });
  });

  it('spends no ki without a connection, and returns it where the connection drops while saving', async () => {
    socket.isConnected.mockReturnValue(false);
    card();
    await pick();
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not connected to server.', 'error'));
    expect(api.updateCharacter).not.toHaveBeenCalled();
    cleanup();
    showToast.mockClear();
    socket.isConnected.mockReturnValueOnce(true).mockReturnValue(false);
    card();
    await pick();
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not connected to server.', 'error'));
    expect(api.updateCharacter).toHaveBeenCalledTimes(2);
    expect(used()).toBe(0);
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
    cleanup();
    showToast.mockClear();
    socket.isConnected.mockReturnValue(false);
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    card();
    await pick(/^Take back/);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not connected to server.', 'error'));
    expect(socket.setEconomy).not.toHaveBeenCalled();
  });

  it('gives the ki back where the turn refuses, and keeps it spent where no answer came', async () => {
    socket.takeStandardAction.mockResolvedValue({ ok: false, error: 'The bonus action is used this turn.' });
    card();
    await pick();
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(2));
    expect(used()).toBe(0);
    cleanup();
    api.updateCharacter.mockClear();
    socket.takeStandardAction.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    card();
    await pick();
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No answer from the server. Check the ki left.', 'error'));
    expect(used()).toBe(1);
  });

  it('says to check the ki where it could not be given back', async () => {
    const down = new Error('Network Error');
    const spendThenFail = () => api.updateCharacter.mockImplementationOnce(async () => ({ character: { id: 'char', data: monk(1), updatedAt: 'later' } })).mockRejectedValueOnce(down);
    const said = (words: string) => waitFor(() => expect(showToast).toHaveBeenCalledWith(words, 'error'));
    socket.isConnected.mockReturnValueOnce(true).mockReturnValue(false);
    spendThenFail();
    card();
    await pick();
    await said('Not connected to server. Check the ki left.');
    cleanup();
    socket.isConnected.mockReset().mockReturnValue(true);
    socket.takeStandardAction.mockResolvedValue({ ok: false, error: 'The bonus action is used this turn.' });
    spendThenFail();
    card();
    await pick();
    await said('The bonus action is used this turn. Check the ki left.');
    cleanup();
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    api.updateCharacter.mockRejectedValueOnce(down);
    card();
    await pick(/^Take back/);
    await said('The ki was not returned. Check the ki left.');
  });

  it('gives back the ki the server took back, not what a second device still shows', async () => {
    sheets.current = monk(1);
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    card();
    await pick(/^Take back/);
    await waitFor(() => expect(socket.setEconomy).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.updateCharacter).not.toHaveBeenCalled();
    cleanup();
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true }] });
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    card();
    await pick(/^Take back/);
    await waitFor(() => expect(used()).toBe(0));
  });

  it('leaves the focus on the button that takes the menu\'s place', async () => {
    sheets.current = rogue;
    fight({ action: true });
    card();
    await pick();
    act(() => fight({ action: true, bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true }] }));
    await waitFor(() => expect(screen.getByRole('button', { name: /is active/ })).toHaveFocus());
  });

  it('locks each move by itself: a Disengage right after a Dash still counts', async () => {
    sheets.current = rogue;
    card();
    await pick();
    await pick(/^Action/, 'Disengage');
    expect(socket.takeStandardAction).toHaveBeenCalledTimes(2);
  });

  it('reads Active once neither way is left, and takes the last Dash back from the slot that took it, with its ki', async () => {
    sheets.current = monk(1);
    fight({ action: true, bonus: true, dashed: true, dashes: 2, taken: taken(true) });
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    card();
    const active = await screen.findByRole('button', { name: 'Dash as a bonus action is active. Take it back' });
    expect(screen.queryByRole('combobox', { name: 'Use Dash' })).toBeNull();
    await userEvent.dblClick(active);
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledTimes(1);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dash', of: 2 } } });
  });

  it('returns no ki where the Dash was already taken back, and says to check it where no answer came', async () => {
    sheets.current = monk(1);
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    socket.setEconomy.mockResolvedValue({ ok: false, error: 'Already taken back.' });
    card();
    await pick(/^Take back/);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Already taken back.', 'error'));
    expect(api.updateCharacter).not.toHaveBeenCalled();
    cleanup();
    socket.setEconomy.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    card();
    await pick(/^Take back/);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No answer from the server. Check the ki left.', 'error'));
  });

  it('takes a Dodge back through the turn, with Patient Defense\'s ki, and only ends the effect where none is on record', async () => {
    sheets.current = monk(1);
    useGameStore.setState({ effects: [{ id: 'dodging', targetCharacterId: 'char', pending: false, canEnd: true, effect: { name: 'Dodging', source: { kind: 'condition', name: 'Dodge' }, modifiers: [] } }] } as never);
    fight({ bonus: true, taken: [{ action: 'dodge', bonus: true, spent: true, ki: true }] });
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    socket.emitEffectEnd.mockReset();
    card();
    await userEvent.click(await screen.findByRole('button', { name: 'Dodge is active. Take it back' }));
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dodge', of: 1 } } });
    expect(socket.emitEffectEnd).not.toHaveBeenCalled();
    cleanup();
    fight();
    card();
    await userEvent.click(await screen.findByRole('button', { name: 'Dodge is active. Take it back' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('dodging');
  });

  it('still offers the action for a second Dash after a bonus one', async () => {
    sheets.current = rogue;
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true }] });
    card();
    await pick(/^Action/);
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash' });
  });
});

describe('the token card', () => {
  const block = (interactive = true) => wrap(<MovementSlot token={token} gmView={false} mayMove interactive={interactive} docked={false} />);

  it('takes Step of the Wind for 1 ki and takes it back', async () => {
    block();
    await pick();
    await waitFor(() => expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus', ki: true }));
    expect(used()).toBe(1);
    cleanup();
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    block();
    // The action is free: only the bonus action is used.
    expect(screen.queryByText('Action used')).toBeNull();
    await pick(/^Undo/);
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dash', of: 1 } } });
  });

  it('has no menu for who may not move the token', async () => {
    block(false);
    // Nothing to press at all, not a dead button (MovementSlot).
    await waitFor(() => expect(screen.getByRole('meter', { name: 'Movement used' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Use Dash' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('a tap on a turn field', () => {
  const one = { left: 1 };
  const head = () => wrap(<TurnLine turn={{ action: one, bonus: one, reaction: one }} characterId="char" canAct />);
  /** The head's field, then what its menu offers: "Undo last" on a used one, "Use" on a free one. */
  const press = async (name: 'Action' | 'Bonus action', item: 'Use' | 'Undo last') => {
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}:`) }));
    later();
    await userEvent.click(screen.getByRole('button', { name: item }));
  };
  const dashed = (economy: Partial<TurnEconomy>) => fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true }], ...economy });

  it('takes back the Dash that marked it, returns its ki, and counts a double tap once', async () => {
    sheets.current = monk(1);
    socket.setEconomy.mockResolvedValue({ ok: true, ki: true });
    dashed({ taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    head();
    await press('Bonus action', 'Undo last');
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dash', of: 1, slot: 'bonus' } } });
    // The server's new state is here already: a second press within the guard's moment must not mark the field by hand.
    act(() => { fight(); });
    vi.setSystemTime(Date.now() - 400);
    await press('Bonus action', 'Use');
    expect(socket.setEconomy).toHaveBeenCalledTimes(1);
    later();
    later();
    await press('Bonus action', 'Use');
    expect(socket.setEconomy).toHaveBeenLastCalledWith({ tokenId: 'brann', patch: { bonus: true } });
  });

  it('only switches the action field, the Dash stays: Action Surge', async () => {
    sheets.current = rogue;
    dashed({ action: true, bonus: false, movementFt: 45, taken: [{ action: 'dash', spent: true }] });
    head();
    await press('Action', 'Undo last');
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { action: false } });
  });

  it('only switches a bonus action field marked by hand, also beside a move on record', async () => {
    dashed({ action: true, taken: [{ action: 'dash', spent: true }] });
    head();
    await press('Bonus action', 'Undo last');
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { bonus: false } });
  });
});
