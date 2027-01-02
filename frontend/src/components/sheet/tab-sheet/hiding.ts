// Added for Mistwarden on 2026-12-25.
/**
 * Hide as a kept Stealth roll: the server rolls it and keeps the total. Every page of its roller is told of it: as it is kept, by Hide or
 * by a check the DM asked for, and again as the page opens (`stealth.kept`), and as it ends (`stealth.ended`; hooks/useCombatEventsSync).
 */
import { createElement, useRef } from 'react';
import { create } from 'zustand';
import type { socketClient } from '@/services/socket';
import type { RollMode } from '@/utils/rollModes';
import ActionIcon from '@/components/ui/ActionIcon';
import { useTokenCharacter } from '@/components/character/useEscape';
import { useGameStore } from '@/stores/gameStore';
import { useAskRoll } from '../useAskRoll';
import { useSheetView } from '../useSheetView';

/** By token: the total as the server keeps it, on the map it was rolled on. */
export const useHidden = create<Record<string, { mapId: string; total: number }>>(() => ({}));

// The server forgets every total as a fight ends, whether or not a sheet is open here.
useGameStore.subscribe((now, before) => { if (before.combat.active && !now.combat.active) useHidden.setState({}, true); });

/** The server says it keeps this total (`stealth.kept`). */
export const keep = ({ tokenId, mapId, total }: { tokenId: string; mapId: string; total: number }) => useHidden.setState({ [tokenId]: { mapId, total } });

/** Also as the server says that it ended (`stealth.ended`). */
export const forget = (tokenId: string) => {
  const { [tokenId]: _gone, ...rest } = useHidden.getState();
  useHidden.setState(rest, true);
};

export function useHiding({ tokenId, mapId, socket, rollMode = 'normal', say }: {
  tokenId: string; mapId: string; socket: Pick<typeof socketClient, 'askThrow' | 'rollStealth' | 'clearStealth'>; rollMode?: RollMode; say: (problem: string) => void;
}) {
  const kept = useHidden((s) => s[tokenId]);
  const busy = useRef(false);
  const byHand = useSheetView(useTokenCharacter(tokenId) ?? '').realDice;
  const asked = useAskRoll();
  /** False where the server refused or the number window was cancelled (null); one that did not answer may have done it. */
  const once = async (job: () => Promise<{ ok: boolean; error?: string; local?: boolean } | null>): Promise<boolean> => {
    if (busy.current) return true;
    busy.current = true;
    const answer = await job().finally(() => { busy.current = false; });
    if (!answer) return false;
    if (!answer.ok) say(answer.error ?? 'The server refused it.');
    return answer.ok || !!answer.local;
  };
  return {
    /** The number window, with real dice. */
    dialog: asked.dialog,
    /** The Stealth total while it hides, else null. */
    total: kept && kept.mapId === mapId ? kept.total : null,
    roll: () => once(async () => {
      const data = { tokenId, ...(rollMode !== 'normal' && { mode: rollMode }) };
      const thrown = byHand ? await asked.serverRoll(socket.askThrow('stealth.roll', data), 'Stealth', { icon: createElement(ActionIcon, { name: 'hide', size: 20 }) }) : undefined;
      if (thrown === null) return null;
      // Asking rolls and spends nothing: a lost one is not `local`, so the action comes back.
      if (thrown && !thrown.ok) return { ok: false, error: thrown.error };
      const answer = await socket.rollStealth({ ...data, ...(thrown && { typed: thrown.typed }) });
      if (answer.ok) keep({ tokenId, mapId, total: answer.total });
      return answer;
    }),
    stop: () => once(async () => {
      const answer = await socket.clearStealth(tokenId);
      if (answer.ok) forget(tokenId);
      return answer;
    }),
  };
}
