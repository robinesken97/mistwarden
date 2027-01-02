// Added for Mistwarden on 2027-01-02.
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChaseForGm, ChaseForPlayer, ChaseStateEvent } from '@/types/chase';
import { chaseParticipant, chaseSteps, distancesOf, useChaseFeed, useChaseStore } from '../chaseStore';

const player: ChaseForPlayer = {
  id: 'c', round: 2, currentId: 'b', participants: [{ id: 'b', side: 'flees', name: 'Brann', state: 'in', mine: true }, { id: 'w', side: 'follows', name: 'Wolf', state: 'in' }, { id: 'x', side: 'follows', name: 'Bear', state: 'in' }],
  distances: [{ flees: 'b', follows: 'w', feet: 60 }, { flees: 'b', follows: 'x', feet: 20 }],
};

function table() {
  const heard = new Set<(data: ChaseStateEvent) => void>();
  return {
    requestChaseState: vi.fn(),
    on: (_event: 'chase.state', callback: (data: ChaseStateEvent) => void) => { heard.add(callback); },
    off: (_event: 'chase.state', callback: (data: ChaseStateEvent) => void) => { heard.delete(callback); },
    say: (data: ChaseStateEvent) => act(() => { for (const callback of heard) callback(data); }),
    heard,
  };
}

beforeEach(() => useChaseStore.setState({ chase: null }));

describe('the chase on this page', () => {
  it('is asked for once joined and after every rejoin, and is what the server said last', () => {
    const socket = table();
    const { rerender, unmount } = renderHook(({ epoch }) => useChaseFeed(socket, 'camp', epoch), { initialProps: { epoch: 0 } });
    expect(socket.requestChaseState).not.toHaveBeenCalled();
    rerender({ epoch: 1 });
    socket.say({ chase: player });
    expect(useChaseStore.getState().chase).toBe(player);
    // A dropped connection keeps it on screen until the answer.
    rerender({ epoch: 2 });
    expect(socket.requestChaseState).toHaveBeenCalledTimes(2);
    expect(socket.heard.size).toBe(1);
    expect(useChaseStore.getState().chase).toBe(player);
    socket.say({ chase: null });
    expect(useChaseStore.getState().chase).toBeNull();
    socket.say({ chase: player });
    unmount();
    expect([useChaseStore.getState().chase, socket.heard.size]).toEqual([null, 0]);
  });

  it('is never another campaign\'s', () => {
    const socket = table();
    const { rerender } = renderHook(({ campaignId }) => useChaseFeed(socket, campaignId, 1), { initialProps: { campaignId: 'one' } });
    socket.say({ chase: player });
    rerender({ campaignId: 'two' });
    expect(useChaseStore.getState().chase).toBeNull();
  });

  it('names a creature, its distances from the nearest, and what the DM alone is asked', () => {
    expect(chaseParticipant(player, 'w')?.name).toBe('Wolf');
    expect(chaseParticipant(null, 'w')).toBeUndefined();
    expect(distancesOf(player, 'b').map((d) => d.feet)).toEqual([20, 60]);
    expect(chaseSteps(player)).toEqual([]);
    expect(chaseSteps({ steps: [{ id: 's', kind: 'complication', for: 'b' }] } as unknown as ChaseForGm)).toHaveLength(1);
  });
});
