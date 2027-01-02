// Added for Mistwarden on 2027-01-02.
/** The party sneaks at one press, who hides stands with the total, and the travel pace says why nobody can. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@/contexts/ToastContext';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import PaceCard from '../PaceCard';
import PartySneak from '../PartySneak';

const clearTravelPace = vi.hoisted(() => vi.fn());
vi.mock('@/services/socket', () => ({ default: { clearTravelPace } }));

const token = (id: string, name: string, type: TokenType, disposition?: TokenDisposition) => ({ id, name, type, disposition, layer: TokenLayer.TOKEN, characterId: null, position: { x: 0, y: 0 }, size: { width: 1, height: 1 } }) as unknown as Token;
const socket = { askPartyStealth: vi.fn(), stopPartyStealth: vi.fn(), clearStealth: vi.fn() };
const fast = { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } as never;
const show = (byHand = false) => render(<ToastProvider><PartySneak socket={socket} byHand={byHand} /></ToastProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  for (const ask of [...Object.values(socket), clearTravelPace]) ask.mockResolvedValue({ ok: true });
  useBeforeFight.setState(NOTHING_BEFORE);
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('g', 'Goblin', TokenType.NPC, TokenDisposition.HOSTILE), token('w', 'Owl', TokenType.NPC, TokenDisposition.FRIENDLY), token('a', 'Aria', TokenType.PLAYER)]);
});

describe('PartySneak', () => {
  it('asks the party, then lists who hides, the creatures under heads of their own, and stops all or one', async () => {
    const { rerender } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Sneak' }));
    await waitFor(() => expect(socket.askPartyStealth).toHaveBeenCalled());
    useBeforeFight.setState({ hiding: { mapId: 'm', hidden: [{ tokenId: 'g', total: 12 }, { tokenId: 'a', total: 17 }, { tokenId: 'w', total: 14 }, { tokenId: 'elsewhere', total: 9 }] } });
    rerender(<ToastProvider><PartySneak socket={socket} /></ToastProvider>);
    expect(screen.getAllByLabelText(/^Stealth \d+$/).map((e) => e.textContent)).toEqual(['17', '14', '12']);
    expect([...document.querySelectorAll('.group-head')].map((head) => head.textContent)).toEqual(['Sneaking1', 'Friendly1', 'Hostile1']);
    expect(screen.getAllByText('Hiding. You rolled Stealth for them, and only you see the totals.')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Stop hiding: Goblin' }));
    await waitFor(() => expect(socket.clearStealth).toHaveBeenCalledWith({ tokenIds: ['g'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop sneaking' }));
    await waitFor(() => expect(socket.stopPartyStealth).toHaveBeenCalled());
  });

  it('says why nobody sneaks at a fast pace, unless the table plays by hand', () => {
    useBeforeFight.setState({ pace: fast });
    const { unmount } = show();
    expect(screen.getByRole('button', { name: 'Sneak' })).toBeDisabled();
    expect(screen.getByText(/^At a fast pace nobody can sneak/)).toBeInTheDocument();
    unmount();
    show(true);
    expect(screen.getByRole('button', { name: 'Sneak' })).toBeEnabled();
  });
});

describe('PaceCard', () => {
  it('stands while the pace lasts, and ends it', async () => {
    const card = (inRow: boolean) => <ToastProvider><PaceCard inRow={inRow} /></ToastProvider>;
    const { rerender } = render(card(false));
    expect(screen.queryByRole('region', { name: 'Travel pace' })).toBeNull();
    useBeforeFight.setState({ pace: fast });
    rerender(card(false));
    expect(screen.getByText('Fast pace, passive Perception -5')).toBeInTheDocument();
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(screen.queryByText('Fast pace, passive Perception -5')).toBeNull();
    act(() => useTableChrome.setState({ playerPreview: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearTravelPace).toHaveBeenCalled());
  });
});
