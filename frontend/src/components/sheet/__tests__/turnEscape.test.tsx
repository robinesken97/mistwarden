// Added for Mistwarden on 2026-12-26.
/** Breaking free on the own turn (tab-sheet/Actions.tsx TurnActions): a button over the actions for each effect that holds the creature. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry } from '@/types';
import type { EffectView } from '@/types/effects';
import { TurnActions } from '../tab-sheet/Actions';

const socket = { on: vi.fn(), off: vi.fn(), getSocket: () => null, escapeEffect: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true, free: true, total: 16, dc: 10 })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }), useWebSocket: () => ({ socket }) }));

const effect = (id: string, effectOf: object, target = 'ogre') => ({ id, targetTokenId: target, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { modifiers: [], tone: 'harmful', ...effectOf } }) as unknown as EffectView;
const NET = effect('net', { name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], escape: { dc: 10, ability: 'str' } });
const HOLD = effect('hold', { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] });
const show = (effects: EffectView[], action = false) => {
  useGameStore.setState({ effects });
  const combatant = { tokenId: 'ogre', name: 'Ogre', mapId: 'm', economy: { action, bonus: false, reaction: false, movementFt: 0 } } as unknown as CombatantEntry;
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ToastContainer /><TurnActions characterId="" combatant={combatant} socket={socket as never} /></ToastProvider></QueryClientProvider>);
};

beforeEach(() => vi.clearAllMocks());

describe('Escape on the turn', () => {
  it('stands over the actions, one for each hold, and says what came of it', async () => {
    show([NET, HOLD, effect('bless', { name: 'Bless', source: { kind: 'spell', name: 'Bless' } }), { ...NET, id: 'theirs', targetTokenId: 'other' }]);
    expect(screen.getAllByRole('button').slice(0, 3).map((b) => b.textContent)).toEqual(['Escape the net', 'Escape the grapple', 'Dash']);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    expect(socket.escapeEffect).toHaveBeenCalledWith({ effectId: 'net', tokenId: 'ogre', requestId: expect.any(String) });
    expect(await screen.findByText('Free: 16 against DC 10.')).toBeTruthy();
  });

  it('is off once the action is used', () => {
    show([NET], true);
    expect(screen.getByRole('button', { name: 'Escape the net' })).toBeDisabled();
  });

  it('is not there for a creature nothing holds', () => {
    show([]);
    expect(screen.queryByRole('button', { name: /^Escape/ })).toBeNull();
  });
});
