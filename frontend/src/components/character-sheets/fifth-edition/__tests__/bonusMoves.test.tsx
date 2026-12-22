// Added for Mistwarden on 2026-12-22.
/** Cunning Action and Step of the Wind in a fight: Bonus on the turn card's rows and on the token card, ki spent once, the last Dash taken back. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import StandardActions from '../components/StandardActions';
import MovementSlot from '@/components/campaign/tokenCard/MovementSlot';
import { useGameStore } from '@/stores/gameStore';
import { bonusMoves } from '@/utils/bonusMoves';
import type { Token } from '@/types';
import type { TurnEconomy } from '@/types/economy';

const sheets = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const api = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
const socket = vi.hoisted(() => ({
  takeStandardAction: vi.fn(), setEconomy: vi.fn(), on: vi.fn(), off: vi.fn(), startContest: vi.fn(), emitEffectEnd: vi.fn(), fireReady: vi.fn(),
}));
vi.mock('@/services/socket', () => ({ default: socket }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { id: 'c' }, userRole: 'PLAYER' }) }));

const ki = (used: number) => ({ name: 'Ki', description: '', pool: { max: 3, used, recharge: 'short' } });
const monk = (used = 0) => ({ level: 3, featuresAndTraits: [ki(used)] });
const rogue = { level: 2, featuresAndTraits: [{ name: 'Cunning Action', description: '' }] };
const used = () => (sheets.current as ReturnType<typeof monk>).featuresAndTraits[0].pool!.used;

function fight(economy: Partial<TurnEconomy> = {}) {
  useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 'brann', combatants: [{ tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'char', economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30, ...economy } }] } } as never);
}
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const card = () => wrap(<StandardActions characterId="char" fallback={null} />);
const token = { id: 'brann', name: 'Brann', characterId: 'char', conditions: [] } as unknown as Token;
const bonusDash = () => screen.findByRole('button', { name: /^Use Dash as a bonus action/ });
const taken = (ki?: true): TurnEconomy['taken'] => [{ action: 'dash', spent: true }, { action: 'dash', bonus: true, spent: true, ...(ki && { ki }) }];

beforeEach(() => {
  sheets.current = monk();
  api.getCharacter.mockReset().mockImplementation(async () => ({ character: { id: 'char', data: sheets.current, updatedAt: 'now' } }));
  api.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: Record<string, unknown> }) => { sheets.current = body.data; return { character: { id: 'char', data: body.data, updatedAt: 'later' } }; });
  showToast.mockReset();
  socket.takeStandardAction.mockReset().mockResolvedValue({ ok: true });
  socket.setEconomy.mockReset().mockResolvedValue({ ok: true });
  fight();
});
afterEach(() => { cleanup(); useGameStore.getState().clearGameState(); });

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

describe('the turn card', () => {
  it('has no Bonus button without the feature', async () => {
    sheets.current = { featuresAndTraits: ['Extra Attack'] };
    card();
    await waitFor(() => expect(api.getCharacter).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /as a bonus action/ })).toBeNull();
  });

  it('takes Dash, Disengage and Hide as a bonus action with Cunning Action, at no cost', async () => {
    sheets.current = rogue;
    card();
    await userEvent.click(await bonusDash());
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus' });
    expect(screen.getByRole('button', { name: 'Use Hide as a bonus action' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Use Disengage as a bonus action' })).toBeEnabled();
    expect(api.updateCharacter).not.toHaveBeenCalled();
  });

  it('spends 1 ki once for a double tap on Step of the Wind', async () => {
    card();
    const button = await bonusDash();
    expect(screen.queryByRole('button', { name: /Hide as a bonus action/ })).toBeNull();
    await userEvent.dblClick(button);
    await waitFor(() => expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus', ki: true }));
    expect(socket.takeStandardAction).toHaveBeenCalledTimes(1);
    expect(used()).toBe(1);
  });

  it('is off with no ki left, and with the bonus action used', async () => {
    sheets.current = monk(3);
    card();
    expect(await bonusDash()).toBeDisabled();
    expect(screen.getAllByText('No ki left')).not.toHaveLength(0);
    cleanup();
    sheets.current = rogue;
    fight({ bonus: true });
    card();
    expect(await bonusDash()).toBeDisabled();
  });

  it('gives the ki back where the turn refuses, and keeps it spent where no answer came', async () => {
    socket.takeStandardAction.mockResolvedValue({ ok: false, error: 'The bonus action is used this turn.' });
    card();
    await userEvent.click(await bonusDash());
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(2));
    expect(used()).toBe(0);
    cleanup();
    api.updateCharacter.mockClear();
    socket.takeStandardAction.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    card();
    await userEvent.click(await bonusDash());
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No answer from the server. Check the ki left.', 'error'));
    expect(used()).toBe(1);
  });

  it('takes the last Dash back from the slot that took it, and returns its ki', async () => {
    sheets.current = monk(1);
    fight({ action: true, bonus: true, dashed: true, dashes: 2, taken: taken(true) });
    card();
    const active = await screen.findByRole('button', { name: 'Dash as a bonus action is active. Take it back' });
    expect(screen.queryByRole('button', { name: 'Dash is active. Take it back' })).toBeNull();
    await userEvent.dblClick(active);
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledTimes(1);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dash', of: 2 } } });
  });

  it('returns no ki where the Dash was already taken back', async () => {
    sheets.current = monk(1);
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    socket.setEconomy.mockResolvedValue({ ok: false, error: 'Already taken back.' });
    card();
    await userEvent.click(await screen.findByRole('button', { name: 'Dash as a bonus action is active. Take it back' }));
    await waitFor(() => expect(socket.setEconomy).toHaveBeenCalled());
    expect(api.updateCharacter).not.toHaveBeenCalled();
  });

  it('still offers the action for a second Dash after a bonus one', async () => {
    sheets.current = rogue;
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true }] });
    card();
    await screen.findByRole('button', { name: 'Dash as a bonus action is active. Take it back' });
    await userEvent.click(screen.getByRole('button', { name: 'Use Dash' }));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash' });
  });
});

describe('the token card', () => {
  const block = (interactive = true) => wrap(<MovementSlot token={token} gmView={false} mayMove interactive={interactive} docked={false} />);

  it('takes Step of the Wind for 1 ki and takes it back', async () => {
    block();
    await userEvent.click(await bonusDash());
    await waitFor(() => expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash', slot: 'bonus', ki: true }));
    expect(used()).toBe(1);
    cleanup();
    fight({ bonus: true, dashed: true, dashes: 1, taken: [{ action: 'dash', bonus: true, spent: true, ki: true }] });
    block();
    await screen.findByText('Ki 2/3');
    await userEvent.click(screen.getByRole('button', { name: 'Undo Dash' }));
    await waitFor(() => expect(socket.setEconomy).toHaveBeenCalled());
    await waitFor(() => expect(used()).toBe(0));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { undo: { action: 'dash', of: 1 } } });
  });

  it('has no Bonus button for who may not move the token', async () => {
    block(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use Dash' })).toBeDisabled());
    expect(screen.queryByRole('button', { name: /as a bonus action/ })).toBeNull();
  });
});
