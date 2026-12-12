// Added for Mistwarden on 2026-12-12.
/**
 * A 5E character's death saves at the table, for the sheet's notice bar and
 * the table page's notice alike.
 *
 * - `due` is worked out from the state, not from the prompt event: the fight
 *   is on, the acting combatant is this character's token, and the sheet is
 *   at 0 hit points, neither dead nor stable. A reload or a reconnect shows it
 *   again, since the order is asked for on every join (useInitiativeSync).
 * - `roll` has the server roll the d20 (logged as any roll), `rollByHand`
 *   sends one rolled at the table; both through `deathSave.roll`.
 * - `pending` is the last outcome said back: a proposal to accept (suggest),
 *   what to mark by hand (manual), or what was applied (auto). A proposal is
 *   accepted through `deathSave.accept`, or, for one the sheet's own hit point
 *   change made, by `acceptLocal`.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type socketClient from '@/services/socket';
import { useCombatState } from '@/stores/gameStore';
import type { CharacterHpUpdatedBroadcast, DeathSaveResultEvent } from '@/types';
import { makesDeathSave, type DeathSaveChange, type DeathSaves } from '@/utils/rules/hitPoints';

export interface DeathSavePending {
  /** "Rolled 7: 1 failure", "Hit at 0 hit points: 1 failure". */
  text: string;
  /** Present for a proposal: applies it. */
  accept?: () => void;
}

export interface DeathSaveTurn {
  /** It is this character's turn at 0 hit points. */
  due: boolean;
  /** The server rolls the d20; absent where no table is joined. */
  roll?: () => void;
  /** A d20 rolled by hand, 1 to 20. */
  rollByHand?: (d20: number) => void;
  pending: DeathSavePending | null;
  dismiss: () => void;
  /** A proposal the sheet's own hit point change made (suggest), accepted with `apply`. */
  proposeLocal: (change: DeathSaveChange, apply: () => void) => void;
}

/** What the outcome does to the counters, said: "1 failure", "2 failures", "1 success", "back up with 1 hit point", "counters reset". */
export function outcomeText(change: Pick<DeathSaveChange, 'reason' | 'dead' | 'stable'>): string {
  const what = (() => {
    switch (change.reason) {
      case 'nat20': return 'back up with 1 hit point';
      case 'nat1': return '2 failures';
      case 'critical': return '2 failures';
      case 'healed': return 'death saves reset';
      case 'success': return '1 success';
      default: return '1 failure';
    }
  })();
  return `${what}${change.dead ? ', dead' : change.stable ? ', stable' : ''}`;
}

export function useDeathSaves({ socket, characterId, data, mayRoll }: {
  socket?: typeof socketClient | null;
  characterId: string;
  data: { hp?: { current?: number; maximum?: number }; deathSaves?: DeathSaves } | null | undefined;
  /** The owner or the GM, at a joined table. */
  mayRoll: boolean;
}): DeathSaveTurn {
  const combat = useCombatState();
  const [pending, setPending] = useState<DeathSavePending | null>(null);
  const acting = combat.active ? combat.combatants.find((c) => c.tokenId === combat.currentTokenId) : undefined;
  // Once made this turn (the server marks it in the order), not offered again until the turn moves.
  const due = !!acting && acting.characterId === characterId && !combat.deathSaveRolled && makesDeathSave(data?.hp, data?.deathSaves);

  useEffect(() => {
    if (!socket) return;
    const accept = (proposalId?: string) => (proposalId && mayRoll ? () => { setPending(null); socket.emitDeathSaveAccept({ characterId, proposalId }); } : undefined);
    const onResult = (result: DeathSaveResultEvent) => {
      if (result.characterId !== characterId) return;
      const rolled = `Rolled ${result.d20}${result.byHand ? ' by hand' : ''}`;
      if (result.mode === 'auto') setPending({ text: `${rolled}: ${outcomeText(result)}` });
      else if (result.mode === 'suggest') setPending({ text: `${rolled}: ${outcomeText(result)}. Apply it?`, accept: accept(result.proposalId) });
      else setPending({ text: `${rolled}: mark ${outcomeText(result)} by hand` });
    };
    const onHp = (update: CharacterHpUpdatedBroadcast) => {
      if (update.characterId !== characterId || !update.deathSave || update.deathSave.d20 !== undefined) return;
      if (!update.deathSave.applied) setPending({ text: `Hit points changed: ${outcomeText(update.deathSave)}. Apply it?`, accept: accept(update.deathSave.proposalId) });
    };
    socket.on('deathSave.result', onResult);
    socket.on('character.hp.updated', onHp);
    return () => { socket.off('deathSave.result', onResult); socket.off('character.hp.updated', onHp); };
  }, [socket, characterId, mayRoll]);

  const proposeLocal = useCallback((change: DeathSaveChange, apply: () => void) => {
    setPending({ text: `Hit points changed: ${outcomeText(change)}. Apply it?`, accept: () => { setPending(null); apply(); } });
  }, []);

  const can = mayRoll && !!socket;
  return {
    due,
    roll: can ? () => { setPending(null); socket!.emitDeathSaveRoll({ characterId }); } : undefined,
    rollByHand: can ? (d20) => { setPending(null); socket!.emitDeathSaveRoll({ characterId, result: d20 }); } : undefined,
    pending,
    dismiss: () => setPending(null),
    proposeLocal,
  };
}

// ── Sheets open on a character: the table's notice gives way to the sheet's own ──

const openSheets = new Map<string, number>();
const sheetListeners = new Set<() => void>();
const sheetsChanged = () => { for (const listener of sheetListeners) listener(); };

/** A sheet at the table that shows this character's death saves itself, while mounted. */
export function useSheetShowsDeathSaves(characterId: string, shows: boolean) {
  useEffect(() => {
    if (!shows) return;
    openSheets.set(characterId, (openSheets.get(characterId) ?? 0) + 1);
    sheetsChanged();
    return () => {
      const left = (openSheets.get(characterId) ?? 1) - 1;
      if (left > 0) openSheets.set(characterId, left); else openSheets.delete(characterId);
      sheetsChanged();
    };
  }, [characterId, shows]);
}

/** Whether a sheet of this character shows its death saves now. */
export function useDeathSavesOnASheet(characterId: string | null | undefined): boolean {
  return useSyncExternalStore(
    (listener) => { sheetListeners.add(listener); return () => { sheetListeners.delete(listener); }; },
    () => !!characterId && openSheets.has(characterId),
  );
}
