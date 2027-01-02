// Added for Mistwarden on 2027-01-02.
/** The party sneaks at one press, who hides stands with the total, and the travel pace says why nobody can. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@/contexts/ToastContext';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type Token } from '@/types';
import PaceCard from '../PaceCard';
import PartySneak from '../PartySneak';

const clearTravelPace = vi.hoisted(() => vi.fn());
vi.mock('@/services/socket', () => ({ default: { clearTravelPace } }));

const token = (id: string, name: string, type: TokenType) => ({ id, name, type, layer: TokenLayer.TOKEN, characterId: null, position: { x: 0, y: 0 }, size: { width: 1, height: 1 } }) as unknown as Token;
const socket = { askPartyStealth: vi.fn(), stopPartyStealth: vi.fn() };
const fast = { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } as never;
const show = (byHand = false) => render(<ToastProvider><PartySneak socket={socket} byHand={byHand} /></ToastProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  for (const ask of [...Object.values(socket), clearTravelPace]) ask.mockResolvedValue({ ok: true });
  useBeforeFight.setState(NOTHING_BEFORE);
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('g', 'Goblin', TokenType.NPC), token('a', 'Aria', TokenType.PLAYER)]);
});

describe('PartySneak', () => {
  it('asks the party, then lists who hides, the party first, and stops it', async () => {
    const { rerender } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Sneak' }));
    await waitFor(() => expect(socket.askPartyStealth).toHaveBeenCalled());
    useBeforeFight.setState({ hiding: { mapId: 'm', hidden: [{ tokenId: 'g', total: 12 }, { tokenId: 'a', total: 17 }, { tokenId: 'elsewhere', total: 9 }] } });
    rerender(<ToastProvider><PartySneak socket={socket} /></ToastProvider>);
    expect(screen.getAllByLabelText(/^Stealth \d+$/).map((e) => e.textContent)).toEqual(['17', '12']);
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
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clearTravelPace).toHaveBeenCalled());
  });
});
