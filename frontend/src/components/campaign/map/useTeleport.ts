// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The Teleport card's state and the server's answers (token.teleport,
// C-p08): the token that teleports, the spell (Misty Step by default), the
// destination square picked on the map, what the server says of it (range,
// line of sight, how many creatures come along), the creatures taken along,
// Vanishes for 1 round. The server is asked for a preview whenever the token,
// the spell or the destination changes, so the chips and the map's ring say
// what a teleport there would meet; the client keeps no spell table and runs
// no line of sight of its own (a player is not sent the walls).
//
// Without line of sight the DM may still confirm (override, Q3 a); a player's
// Teleport stays off with the reason.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/stores/gameStore';
import type { Cell } from '@/utils/movementCost';
import type { TeleportAck, TeleportCheck, TeleportRequest } from '@/types/movement';
import type { MapTool } from './tools/types';

/** The spell a teleport is cast with. `rangeFt` only for a spell the server does not know (from the library's range). */
export interface TeleportSpell {
  name: string;
  rangeFt?: number;
  level?: number;
  school?: string | null;
  castingTime?: string | null;
  spellId?: string;
}

export const DEFAULT_TELEPORT_SPELL: TeleportSpell = { name: 'Misty Step', level: 2, school: 'Conjuration', castingTime: '1 bonus action' };

interface TeleportSocket {
  teleportToken: (data: TeleportRequest) => Promise<TeleportAck>;
}

export function useTeleport({ mapId, isGM, socket }: { mapId: string | null; isGM: boolean; socket: TeleportSocket | null }) {
  const [tokenId, setTokenId] = useState<string | null>(null);
  const [spell, setSpell] = useState<TeleportSpell>(DEFAULT_TELEPORT_SPELL);
  const [dest, setDest] = useState<Cell | null>(null);
  /** The spell's reach, asked at the token's own square: the ring before a destination is picked. */
  const [reach, setReach] = useState<Pick<TeleportCheck, 'rangeFt' | 'takeAlongMax'> | null>(null);
  const [check, setCheck] = useState<TeleportCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [takeAlong, setTakeAlong] = useState<string[]>([]);
  const [vanish, setVanish] = useState(false);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);

  const close = useCallback(() => {
    setTokenId(null);
    setDest(null);
    setCheck(null);
    setReach(null);
    setProblem(null);
    setTakeAlong([]);
    setVanish(false);
  }, []);
  // Another map: the card's token and destination were this one's.
  useEffect(() => { close(); }, [mapId, close]);

  const open = useCallback((id: string) => {
    close();
    setTokenId(id);
  }, [close]);

  // Ask the server what the spell reaches, and what a teleport to the destination meets.
  useEffect(() => {
    if (!tokenId || !mapId || !socket) return;
    const token = useGameStore.getState().tokens[tokenId];
    if (!token) return;
    const n = ++asked.current;
    const base = { tokenId, mapId, spell: spell.name, ...(spell.rangeFt !== undefined && { rangeFt: spell.rangeFt }), preview: true };
    void (async () => {
      try {
        const own = await socket.teleportToken({ ...base, to: token.position });
        const there = dest ? await socket.teleportToken({ ...base, to: dest }) : null;
        if (n !== asked.current) return;
        const first = there ?? own;
        setReach(own.ok ? { rangeFt: own.check.rangeFt, takeAlongMax: own.check.takeAlongMax } : null);
        setCheck(there?.ok ? there.check : (there && !there.ok && there.check) || null);
        setProblem(first.ok ? null : first.error);
      } catch (err) {
        if (n === asked.current) setProblem(err instanceof Error ? err.message : 'No answer from the server.');
      }
    })();
  }, [tokenId, mapId, socket, spell, dest]);

  // A spell that takes fewer along drops the ones over its count.
  const max = reach?.takeAlongMax ?? 0;
  useEffect(() => { setTakeAlong((ids) => (ids.length > max ? ids.slice(0, max) : ids)); }, [max]);

  const toggleTakeAlong = (id: string, on: boolean) => setTakeAlong((ids) => (on ? (ids.includes(id) || ids.length >= max ? ids : [...ids, id]) : ids.filter((x) => x !== id)));

  /** Whether Teleport may be pressed, and why not. */
  const blocked: string | null = !dest ? 'Tap a square on the map to arrive there.'
    : !check ? problem ?? 'Checking the destination'
      : !check.inRange ? `Out of range: ${check.distanceFt} ft, ${spell.name} reaches ${check.rangeFt} ft`
        : !check.lineOfSight && !isGM ? 'A wall blocks the line of sight. The DM can still confirm it'
          : null;

  const go = async () => {
    if (!tokenId || !mapId || !socket || !dest || blocked) return;
    setBusy(true);
    try {
      const ack = await socket.teleportToken({
        tokenId, mapId, to: dest, spell: spell.name,
        ...(spell.rangeFt !== undefined && { rangeFt: spell.rangeFt }),
        ...(takeAlong.length > 0 && { takeAlong }),
        ...(vanish && { vanish: true }),
        ...(isGM && check && !check.lineOfSight && { override: true }),
      });
      if (ack.ok) close();
      else setProblem(ack.error);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'No answer from the server.');
    } finally {
      setBusy(false);
    }
  };

  /** While the card is open, a press on the map (not a drag, which pans) picks the destination. Escape closes the card. */
  const tool: MapTool = {
    down({ via, gridCoords }) {
      if (!tokenId || via === 'drag') return false;
      setDest({ x: gridCoords.x, y: gridCoords.y });
      return true;
    },
    escape() {
      if (!tokenId) return false;
      close();
      return true;
    },
  };

  return {
    tokenId, open, close, tool,
    spell, setSpell: (next: TeleportSpell) => { setSpell(next); setProblem(null); },
    dest, reach, check, problem, blocked,
    takeAlong, toggleTakeAlong, vanish, setVanish, busy, go,
  };
}

export type Teleport = ReturnType<typeof useTeleport>;
