// Added for Mistwarden on 2026-12-25.
/** The sheet head's turn line: the ways to move behind the feet, which the token card offered before a press opened the sheet. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/contexts/ToastContext';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import TurnLine from '../TurnLine';
import { aldric } from './fixtures';

const socket = { on: vi.fn(), off: vi.fn(), setEconomy: vi.fn(async () => ({ ok: true })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));

const turn = { action: { left: 1 }, bonus: { left: 1 }, reaction: { left: 1 }, movement: { left: 30 } };
function draw(canAct = true, effects: EffectView[] = []) {
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('c1'), aldric);
  useGameStore.setState({
    effects,
    combat: { active: true, combatants: [{ tokenId: 't', characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30 } }] } as never,
  });
  const { container } = render(<QueryClientProvider client={client}><ToastProvider><TurnLine turn={turn} characterId="c1" canAct={canAct} /></ToastProvider></QueryClientProvider>);
  return () => fireEvent.click(container.querySelectorAll('[data-head-turn] button')[3]);
}

beforeEach(() => { useGameStore.getState().clearGameState(); socket.setEconomy.mockClear(); });

it('offers Climb and Swim behind the feet, and sends the one chosen', () => {
  draw()();
  expect(screen.queryByRole('button', { name: 'Fly' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Swim' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Climb' }));
  expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 't', patch: { moving: 'climb' } });
});

it('offers Fly while an effect gives the speed', () => {
  draw(true, [{ id: 'f', targetCharacterId: 'c1', pending: false, effect: { name: 'Fly', source: { kind: 'spell', name: 'Fly' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 60 }] } } as unknown as EffectView])();
  expect(screen.getByRole('button', { name: 'Fly' })).toBeTruthy();
});

it('says how far and how high the creature jumps, with and without a run', () => {
  draw()();
  // Aldric's Strength is 18.
  expect(screen.getByText('Long jump').parentElement?.parentElement?.textContent).toBe('Long jump18 ft9 ft standing');
  expect(screen.getByText('High jump').parentElement?.parentElement?.textContent).toBe('High jump7 ft3 ft standing');
});

it('gives a reader nothing to press', () => {
  draw(false);
  expect(screen.queryByRole('button')).toBeNull();
});
