// Added for Mistwarden on 2026-12-25.
/** Help on the own turn (tab-sheet/Actions.tsx): on the map, who is helped and then the enemy or a task; without one, the action alone. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { cancelTargets, pressTarget, rollWithoutTarget, useTargets } from '@/stores/targetStore';
import type { CombatantEntry, Token } from '@/types';
import { TurnActions } from '../tab-sheet/Actions';

const socket = { on: vi.fn(), off: vi.fn(), getSocket: () => null, takeStandardAction: vi.fn(async (_data: unknown) => ({ ok: true })) };
const table = vi.hoisted(() => ({ map: undefined as { id: string } | undefined, mode: 'suggest' }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }), useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/CampaignContext', async (original) => ({ ...(await original<object>()), useOptionalCampaign: () => ({ campaign: { automation: { standardActions: table.mode } }, userRole: 'PLAYER', viewedMap: table.map }) }));

const token = (id: string, name: string) => ({ id, name, characterId: null, controlledBy: null, position: { x: 0, y: 0 } }) as unknown as Token;
const turn = (action = false, byHand?: string) => (
  <QueryClientProvider client={new QueryClient()}><ToastProvider><TurnActions characterId="char-brann" socket={socket as never} byHand={byHand}
    combatant={{ tokenId: 'brann', name: 'Brann', mapId: 'm', economy: { action, bonus: false, reaction: false, movementFt: 0 } } as unknown as CombatantEntry} /></ToastProvider></QueryClientProvider>
);
const press = async () => {
  render(turn());
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.click(screen.getByRole('button', { name: 'Use Help' }));
};
const step = async (tokenId: string) => { await act(async () => pressTarget(tokenId)); };

beforeEach(() => {
  vi.clearAllMocks();
  cancelTargets();
  table.map = { id: 'm' };
  table.mode = 'suggest';
  useGameStore.setState({ tokens: { brann: token('brann', 'Brann'), mira: token('mira', 'Mira'), ogre: token('ogre', 'Ogre') }, effects: [] });
});

describe('Help', () => {
  it('asks who is helped, then the enemy, and says both to the server', async () => {
    await press();
    expect(useTargets.getState().choice?.words?.line).toBe('Choose who you help.');
    await step('mira');
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
    expect(useTargets.getState().choice).toMatchObject({ words: { line: "Choose Mira's enemy, or a task." }, withoutWord: 'A task', reachFt: { near: 5 } });
    await step('ogre');
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'help', help: 'attack', targetTokenId: 'ogre', allyTokenId: 'mira' });
    expect(useTargets.getState().choice).toBeNull();
  });

  it('helps with a task by the button in place of an enemy', async () => {
    await press();
    await step('mira');
    await act(async () => rollWithoutTarget());
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'help', help: 'check', targetTokenId: 'mira' });
  });

  it('marks the action alone where the fight is on no map that shows', async () => {
    table.map = undefined;
    await press();
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'help' });
    expect(useTargets.getState().choice).toBeNull();
  });
});

describe('Search', () => {
  const more = async (byHand?: string) => { const shown = render(turn(false, byHand)); await userEvent.click(screen.getByRole('button', { name: 'More' })); return shown; };
  const row = () => document.querySelector('[data-turn-action="search"]')!;

  it('says what the server rolled, until the action comes back', async () => {
    table.mode = 'auto';
    // The action is marked before the answer arrives.
    socket.takeStandardAction.mockImplementationOnce(async () => { act(() => shown.rerender(turn(true))); return { ok: true, search: { total: 17, rollId: 'r' } }; });
    const shown = await more();
    await userEvent.click(screen.getByRole('button', { name: 'Use Search' }));
    expect(socket.takeStandardAction).toHaveBeenCalledExactlyOnceWith({ tokenId: 'brann', action: 'search' });
    expect(row()).toHaveTextContent('Perception 17');
    shown.rerender(turn(false));
    expect(row()).not.toHaveTextContent('Perception 17');
  });

  it.each([undefined, 'real dice'])('sends the total of real dice in place of the roll (%s)', async (byHand) => {
    table.mode = 'auto';
    socket.takeStandardAction.mockImplementationOnce(async () => { act(() => shown.rerender(turn(true, byHand))); return { ok: true, search: { total: 14, rollId: 'r' } }; });
    const shown = await more(byHand);
    const field = screen.getByRole('textbox', { name: 'Total of Search' });
    await userEvent.type(field, '1x');
    expect(screen.getByRole('button', { name: /Search/ })).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, '14{Enter}');
    expect(socket.takeStandardAction).toHaveBeenCalledExactlyOnceWith({ tokenId: 'brann', action: 'search', typed: { total: 14 } });
    expect(row()).toHaveTextContent('Perception 14');
  });

  it.each([['suggest', undefined], ['auto', 'real dice']])('asks the DM where the table rolls (%s, %s)', async (mode, byHand) => {
    table.mode = mode;
    socket.takeStandardAction.mockImplementationOnce(async () => { act(() => shown.rerender(turn(true, byHand))); return { ok: true }; });
    const shown = await more(byHand);
    await userEvent.click(screen.getByRole('button', { name: 'Search: ask the DM' }));
    expect(row()).toHaveTextContent('The DM was told.');
  });
});
