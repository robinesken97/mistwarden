// Added for Mistwarden on 2026-12-25.
/**
 * Hide as a kept Stealth roll: the server rolls it and keeps the total, this page keeps what it was answered.
 * shortcut: the server says only that an attack or a spell ended it (`stealth.ended`), so a reload or a second device shows Hide again
 * while it stands, and one the DM cleared reads on here until Stop hiding. Read it from an event once there is one.
 */
import { useRef } from 'react';
import { create } from 'zustand';
import type { socketClient } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { RollMode } from '@/utils/rollModes';

/** By token: the total as the server answered it, on the map it was rolled on. */
export const useHidden = create<Record<string, { mapId: string; total: number }>>(() => ({}));

// The server forgets every total as a fight ends, whether or not a sheet is open here.
useGameStore.subscribe((now, before) => { if (before.combat.active && !now.combat.active) useHidden.setState({}, true); });

/** Also as the server says that an attack or a spell ended it (`stealth.ended`, hooks/useCombatEventsSync). */
export const forget = (tokenId: string) => {
  const { [tokenId]: _gone, ...rest } = useHidden.getState();
  useHidden.setState(rest, true);
};

export function useHiding({ tokenId, mapId, socket, rollMode = 'normal', say }: {
  tokenId: string; mapId: string; socket: Pick<typeof socketClient, 'rollStealth' | 'clearStealth'>; rollMode?: RollMode; say: (problem: string) => void;
}) {
  const kept = useHidden((s) => s[tokenId]);
  const busy = useRef(false);
  /** False where the server refused; one that did not answer may have done it. */
  const once = async (job: () => Promise<{ ok: boolean; error?: string; local?: boolean }>): Promise<boolean> => {
    if (busy.current) return true;
    busy.current = true;
    const answer = await job().finally(() => { busy.current = false; });
    if (!answer.ok) say(answer.error ?? 'The server refused it.');
    return answer.ok || !!answer.local;
  };
  return {
    /** The Stealth total while it hides, else null. */
    total: kept && kept.mapId === mapId ? kept.total : null,
    roll: () => once(async () => {
      const answer = await socket.rollStealth({ tokenId, ...(rollMode !== 'normal' && { mode: rollMode }) });
      if (answer.ok) useHidden.setState({ [tokenId]: { mapId, total: answer.total } });
      return answer;
    }),
    stop: () => once(async () => {
      const answer = await socket.clearStealth(tokenId);
      if (answer.ok) forget(tokenId);
      return answer;
    }),
  };
}
