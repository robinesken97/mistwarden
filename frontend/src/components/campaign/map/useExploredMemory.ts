// ============================================
// Explored memory on the client — which parts of the map the viewer has seen,
// asked for and kept per "whose eyes": a player's own, or the player the GM
// is previewing as.
//
// The reply carries the user it belongs to, and only that user's memory is
// kept. Both effects are keyed on `exploringAs`, so the GM switching the
// preview from one player to another asks again and compares the reply with
// the new choice, never with the one the listener was first registered under.
//
// The answer to a request is the whole memory; what is seen after it comes as
// the new parts alone.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { addParts, addRuns, emptyParts, newParts, type PartRaster } from '@/utils/exploredParts';

/** Remembered ground: the raster it is counted in, and a bit a part (utils/exploredParts.ts). */
export type ExploredMemory = PartRaster & { parts: Uint8Array };

export type ExplorationState = PartRaster & {
  mapId: string;
  /** Whose memory this is; null for a reset, which empties everyone's. */
  userId: string | null;
  /** All of it, in place of what is held; otherwise parts to add. */
  whole: boolean;
} & ({ runs: number[] } | { bits: string });

function memoryIn(data: ExplorationState): ExploredMemory {
  const { cols, rows } = data;
  const parts = emptyParts(data);
  if ('runs' in data) addRuns(parts, data.runs, cols * rows);
  else {
    const bytes = atob(data.bits);
    for (let i = 0; i < parts.length; i++) parts[i] = bytes.charCodeAt(i);
  }
  return { cols, rows, parts };
}

const sameRaster = (a: PartRaster, b: PartRaster) => a.cols === b.cols && a.rows === b.rows;

/** `held` with the parts of `more`, the same object when it holds them all. Parts of another raster are not added. */
function withParts(held: ExploredMemory, more: ExploredMemory): ExploredMemory {
  if (!sameRaster(held, more) || !newParts(more.parts, held.parts)) return held;
  const parts = held.parts.slice();
  addParts(parts, more.parts);
  return { ...held, parts };
}

/** The slice of a socket the memory needs; the real one is socket.io's. */
export interface ExplorationSocket {
  on(event: 'exploration:state', handler: (data: ExplorationState) => void): unknown;
  off(event: 'exploration:state', handler: (data: ExplorationState) => void): unknown;
  emit(event: 'exploration:request', data: { mapId: string; userId?: string }): unknown;
}

export interface ExplorationSocketSource {
  getSocket(): ExplorationSocket | null | undefined;
}

export function useExploredMemory(
  socket: ExplorationSocketSource | null | undefined,
  mapId: string | undefined,
  /** The map's raster (partRaster), or null without a map. */
  raster: PartRaster | null,
  /** Lighting and explored memory are both on for this map. */
  active: boolean,
  /** Whose memory to hold; null when this canvas explores as nobody (the GM's own view). */
  exploringAs: string | null,
  /**
   * 0 until the connection has authenticated into the campaign, and a new
   * number after each re-authentication, so a rejoin asks again. A request
   * sent before the campaign is joined is dropped by the server unanswered.
   */
  joinedEpoch: number
) {
  const [held, setHeld] = useState<ExploredMemory | null>(null);
  // While a request is unanswered, what is seen meanwhile: the answer can have
  // been read before that was stored. A whole memory nobody asked for (the
  // map's picture was resized) stands alone: the places held before are wrong.
  const awaiting = useRef(false);
  const since = useRef<ExploredMemory | null>(null);
  const add = useCallback((more: ExploredMemory) => {
    if (awaiting.current) since.current = since.current && sameRaster(since.current, more) ? withParts(since.current, more) : more;
    setHeld((prev) => prev && withParts(prev, more));
  }, []);

  // What is held belongs to one map and one person. When either changes, it is
  // no longer about anything, so it goes. A rejoin is deliberately not in here:
  // clearing on every reconnect blanked a map that was perfectly good, and the
  // reply to the fresh request puts the same ground back anyway.
  useEffect(() => {
    setHeld(null);
  }, [mapId, active, exploringAs]);

  // Ask when the map, its size, the setting or whose memory it is changes, and
  // again on each rejoin. Off, or nobody to ask for: nothing to hold.
  const cols = raster?.cols;
  const rows = raster?.rows;
  useEffect(() => {
    if (!mapId || !active || !exploringAs || !joinedEpoch) return;
    awaiting.current = true;
    since.current = null;
    socket?.getSocket()?.emit('exploration:request', { mapId, userId: exploringAs });
  }, [socket, mapId, cols, rows, active, exploringAs, joinedEpoch]);

  // The server sends a player's memory to the GM sockets following them, and
  // a socket follows whoever its last request named. When a preview ends,
  // ask as nobody, which stops the following: otherwise the GM went on being
  // sent that player's whole memory on every reveal.
  const followed = useRef<string | null>(null);
  useEffect(() => {
    const was = followed.current;
    followed.current = exploringAs;
    if (was === null || exploringAs !== null || !joinedEpoch) return;
    socket?.getSocket()?.emit('exploration:request', { mapId: mapId ?? '' });
  }, [socket, mapId, exploringAs, joinedEpoch]);

  // Keyed on the rejoin as well: a reconnect throws the socket away and
  // builds a new one, and the request above already follows the rejoin. The
  // listener did not, so the reply arrived with nobody listening and the
  // GM's reset or another tab's reveals never reached this canvas again.
  useEffect(() => {
    const live = socket?.getSocket();
    if (!live || !mapId) return;
    const onState = (data: ExplorationState) => {
      if (data.mapId !== mapId) return;
      if (data.userId !== null && data.userId !== exploringAs) return;
      const memory = memoryIn(data);
      if (!data.whole) return add(memory);
      const meanwhile = data.userId === null ? null : since.current;
      since.current = null;
      if (data.userId !== null) awaiting.current = false;
      setHeld(meanwhile ? withParts(memory, meanwhile) : memory);
    };
    live.on('exploration:state', onState);
    return () => { live.off('exploration:state', onState); };
  }, [socket, mapId, exploringAs, joinedEpoch, add]);

  // What was sent for a size the map no longer has, or not yet, is not shown.
  const explored = held && raster && sameRaster(held, raster) ? held : null;
  /** `addExplored`: what this canvas has just seen for itself, before the server echoes it. */
  return { explored, addExplored: add };
}
