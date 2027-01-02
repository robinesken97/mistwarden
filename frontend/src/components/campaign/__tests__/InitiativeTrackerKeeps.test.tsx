/**
 * The initiative panel lets go of the tokens and the order it was drawn with
 * before. It held a list of every token for each time a token changed and the turn
 * passed, all evening, as two of its callbacks held each other's older renders.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import { collect, weak, type Weak } from '@/test/memory';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ role: 'GM' }));

// Plain functions: a mock that records its calls would hold what it is called with.
vi.mock('@/contexts/CampaignContext', () => {
  const map = { id: 'map-1' };
  return { useCampaign: () => ({ userRole: seat.role, currentMap: map, viewedMap: map }) };
});
vi.mock('@/contexts/AuthContext', () => { const auth = { user: { id: 'alice', platformRole: 'USER' } }; return { useAuth: () => auth }; });
vi.mock('@/contexts/ToastContext', () => { const toast = { showToast: () => undefined }; return { useToast: () => toast }; });
vi.mock('@/contexts/WebSocketContext', () => {
  const value = { socket: { emit: () => undefined, on: () => undefined, off: () => undefined }, isConnected: true };
  return { useWebSocket: () => value };
});

const token = (id: string, x: number): Token => ({
  id, name: id, characterId: null, imageUrl: '', position: { x, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: 'alice', rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null,
});
const entry = (tokenId: string, initiative: number): CombatantEntry => ({
  tokenId, mapId: 'map-1', name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null,
});

beforeEach(() => { useGameStore.getState().clearGameState(); });

describe.each(['GM', 'PLAYER'])('the initiative panel through a fight (%s)', (role) => {
  it('lets go of the tokens and the order of the turns before', async () => {
    seat.role = role;
    useGameStore.getState().setTokens([token('hero', 0), token('ogre', 5)]);
    render(<InitiativeTracker />);
    const changed: Weak[] = [];
    const orders: Weak[] = [];
    for (let n = 1; n <= 12; n++) {
      const combatants = [entry('hero', 18), entry('ogre', 12)];
      orders.push(weak(combatants[0]));
      await act(async () => { useGameStore.getState().setCombatState({ active: n > 1, round: n, currentTokenId: n % 2 ? 'hero' : 'ogre', combatants }); });
      // Any change of a token but its place, which the panel does not follow.
      await act(async () => { useGameStore.getState().patchToken('ogre', { conditions: [`c${n}`] }); });
      changed.push(weak(useGameStore.getState().tokens.ogre));
    }
    await collect();

    expect(screen.getByText('hero')).toBeInTheDocument();
    // The one on screen and the one or two React still has the work of; before, it was all twelve.
    expect(changed.filter((w) => w.deref()).length).toBeLessThanOrEqual(3);
    expect(orders.filter((w) => w.deref()).length).toBeLessThanOrEqual(3);
  });
});
