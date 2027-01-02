// Added for Mistwarden on 2027-01-02.
// ============================================
// The chase that runs at this table, as this page is sent it (zustand): null for none, or for one the player knows nobody in.
// The server sends the whole of it each time (`chase.state`), so what comes takes the place of what was there, and
// nothing is worked out ahead of the server: a move shows once it is back.
//
// The screen that shows it mounts useChaseFeed; until one does, nothing is asked for.
// ============================================

import { useEffect } from 'react';
import { create } from 'zustand';
import type { ChaseDistance, ChaseForGm, ChaseForPlayer, ChaseParticipantForGm, ChaseParticipantForPlayer, ChaseStateEvent } from '@/types/chase';

export type ChaseOnPage = ChaseForGm | ChaseForPlayer;
type Participant = ChaseParticipantForGm | ChaseParticipantForPlayer;

interface ChaseSocket {
  requestChaseState: () => void;
  on: (event: 'chase.state', callback: (data: ChaseStateEvent) => void) => void;
  off: (event: 'chase.state', callback: (data: ChaseStateEvent) => void) => void;
}

export const useChaseStore = create<{ chase: ChaseOnPage | null }>(() => ({ chase: null }));

/** Keeps the store on this campaign: asks once joined and after every rejoin, and hears what changes. */
export function useChaseFeed(socket: ChaseSocket | null, campaignId: string | undefined, joinedEpoch: number): void {
  useEffect(() => {
    if (!socket || !campaignId || !joinedEpoch) return;
    const heard = ({ chase }: ChaseStateEvent) => useChaseStore.setState({ chase });
    socket.on('chase.state', heard);
    socket.requestChaseState();
    return () => { socket.off('chase.state', heard); };
  }, [socket, campaignId, joinedEpoch]);
  // Another campaign's chase is never shown in this one; a dropped connection keeps what it has.
  useEffect(() => () => useChaseStore.setState({ chase: null }), [campaignId]);
}

export const chaseParticipant = (chase: ChaseOnPage | null, id: string | null): Participant | undefined =>
  (chase?.participants as Participant[] | undefined)?.find((p) => p.id === id);

/** The distances of one creature, the nearest first. */
export const distancesOf = (chase: ChaseOnPage, id: string): ChaseDistance[] =>
  chase.distances.filter((d) => d.flees === id || d.follows === id).sort((a, b) => a.feet - b.feet);

/** What the DM is asked for now, a creature that left the chase aside; none for a player. */
export const chaseSteps = (chase: ChaseOnPage | null): ChaseForGm['steps'] => (chase && 'steps' in chase ? chase.steps : []);
