import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import TeleportCard from '../TeleportCard';
import { useTeleport, type Teleport } from '../useTeleport';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';

const token = { id: 't', name: 'Ilse', type: 'player', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token' } as unknown as Token;
const teleport = {
  spell: { name: 'Misty Step', rangeFt: 30, level: 2, school: 'Conjuration', castingTime: '1 bonus action', spellId: 's' },
  reach: undefined, check: { rangeFt: 30, distanceFt: 45, inRange: false, lineOfSight: false }, dest: { x: 7, y: 2 },
  takeAlong: [], vanish: false, blocked: null, problem: null, busy: false, setSpell: vi.fn(), toggleTakeAlong: vi.fn(), setVanish: vi.fn(), close: vi.fn(), go: vi.fn(),
} as unknown as Teleport;

describe('TeleportCard', () => {
  it('says how far the destination is and whether it is seen, without map coordinates', () => {
    render(<QueryClientProvider client={new QueryClient()}><TeleportCard campaignId="c" isGM token={token} tokens={[token]} inFight={false} teleport={teleport} /></QueryClientProvider>);
    expect(screen.getByText('Out of range 45 ft')).toBeInTheDocument();
    expect(screen.getByText('No line of sight')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('(7, 2)');
    expect(screen.getByRole('button', { name: 'Teleport Ilse to (7, 2)' })).toBeInTheDocument();
  });
});

describe('a teleport by a feature', () => {
  const feature = { name: 'Lantern Road', index: 2, teleport: { kind: 'teleport', feet: 30, action: 'action', who: 'other' } } as const;
  const ally = { ...token, id: 'a', name: 'Borin', position: { x: 2, y: 1 } } as unknown as Token;

  it('has the feature where the spell stood, and a switch for the creature it moves', () => {
    render(<QueryClientProvider client={new QueryClient()}><TeleportCard campaignId="c" isGM token={token} tokens={[token, ally]} inFight teleport={{ ...teleport, feature } as unknown as Teleport} /></QueryClientProvider>);
    expect(screen.getByRole('list', { name: 'Feature' })).toHaveTextContent('Lantern Road');
    expect(screen.queryByRole('button', { name: /Misty Step/ })).toBeNull();
    expect(screen.getByRole('switch', { name: 'Move Borin' })).toBeInTheDocument();
    expect(screen.queryByText(/Vanish/)).toBeNull();
    expect(screen.queryByText(/slot/)).toBeNull();
  });

  it('asks with the feature and the chosen creature, and keeps the press\'s id until it is answered', async () => {
    useGameStore.setState({ tokens: { t: token } } as never);
    const check = { rangeFt: 30, distanceFt: 10, inRange: true, lineOfSight: true, takeAlongMax: 1 };
    const sent = vi.fn().mockImplementation(async (data: { preview?: boolean }) => {
      if (data.preview) return { ok: true, check, moved: false };
      if (sent.mock.calls.filter(([d]) => !d.preview).length === 1) return { ok: false, error: 'No answer from the server.', local: true };
      return { ok: true, check, moved: true, warning: 'No uses left' };
    });
    const onWarning = vi.fn();
    // The same socket on every render: a new one asks for a new preview.
    const socket = { teleportToken: sent };
    const { result } = renderHook(() => useTeleport({ mapId: 'm', isGM: false, socket, onWarning }));
    act(() => result.current.open('t', feature));
    act(() => result.current.toggleTakeAlong('a', true));
    act(() => result.current.tool.down!({ via: 'mouse', gridCoords: { x: 4, y: 1 } } as never));
    await waitFor(() => expect(result.current.check).not.toBeNull());
    await act(() => result.current.go());
    await act(() => result.current.go());
    const real = sent.mock.calls.map(([d]) => d).filter((d) => !d.preview);
    expect(real[0]).toMatchObject({ spell: 'Lantern Road', feature: 2, takeAlong: ['a'], to: { x: 4, y: 1 } });
    expect(real[0]).not.toHaveProperty('rangeFt');
    expect(real[1].requestId).toBe(real[0].requestId);
    expect(result.current.tokenId).toBeNull();
    expect(onWarning).toHaveBeenCalledWith('No uses left');
  });
});
