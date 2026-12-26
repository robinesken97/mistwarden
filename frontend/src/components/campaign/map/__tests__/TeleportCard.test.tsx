import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import TeleportCard from '../TeleportCard';
import type { Teleport } from '../useTeleport';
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
